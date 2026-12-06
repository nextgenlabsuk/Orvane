// DAYMATE — Edge Function: assistant
// POST { message, conversationId? }  (JWT required; the person is identified from the token, never from the body)
// Secrets: GEMINI_API_KEY (or AI_API_KEY) · optional AI_PROVIDER, AI_MODEL, AI_BASE_URL
// Injected by Supabase: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
import { countRaw, droppedNote, trimmedNote, fitContext, outputTokensFor, groupMoves, appendNotes, undatedNote } from "./trust.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { getProvider, ProviderError } from "./providers.ts";
import {
  assignRefs, buildContext, buildSystemPrompt, clampHistory, dailyLimitFor, decodeHousehold, estimateTokens, fitHistory, nextResetUtc, sanitizeAiSettings, formatWeather, markConflicts, parseModelJson, PLAN_LIMITS, sanitizeMemorySuggestions, sanitizeProposals, todayIn, type HabitDef, type HomeItem, type Item,
} from "./logic.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "", anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "", service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "not_configured" }, 500);

  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: u, error: uErr } = await asUser.auth.getUser();
  if (uErr || !u?.user) return json({ error: "unauthorised" }, 401);
  const userId = u.user.id;

  let body: { message?: unknown; conversationId?: unknown; action?: unknown };
  try { body = await req.json(); } catch (_) { return json({ error: "bad_request" }, 400); }
  const db = createClient(url, service, { auth: { persistSession: false } });
  // Central limits (admin-only table). If it can't be read, the built-in defaults apply — never "unlimited".
  const { data: setRows } = await db.rpc("dm_ai_settings");
  const cfg = sanitizeAiSettings(setRows);

  // Read-only: "N of M remaining today". Uses no allowance and calls no AI.
  if (body.action === "status") {
    const [{ data: pr }, { data: st }] = await Promise.all([db.rpc("is_premium", { p_user: userId }), db.rpc("dm_ai_status", { p_user: userId })]);
    const pl: "free" | "premium" = pr === true ? "premium" : "free";
    const row = Array.isArray(st) ? st[0] : st;
    return json({ plan: pl, used: row?.used ?? 0, limit: dailyLimitFor(pl, cfg), resetsAt: nextResetUtc() });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return json({ error: "empty_message" }, 400);
  if (message.length > 2500 || estimateTokens(message) > cfg.maxInputTokens) return json({ error: "too_long", max: 2500 }, 400);
  const convIn = typeof body.conversationId === "string" && /^[0-9a-f-]{36}$/i.test(body.conversationId) ? body.conversationId : "";

  const provider = getProvider(Deno.env);
  if (!provider) return json({ error: "ai_not_configured" }, 503);

  // Consent, profile and plan — all read on the server.
  const [{ data: prefs }, { data: profile }, { data: prem }] = await Promise.all([
    db.from("user_preferences").select("ai_consent_at, memory_collection_paused, home_name, home_lat, home_lon").eq("user_id", userId).maybeSingle(),
    db.from("profiles").select("display_name, timezone").eq("id", userId).maybeSingle(),
    db.rpc("is_premium", { p_user: userId }),
  ]);
  if (!prefs?.ai_consent_at) return json({ error: "consent_required" }, 403);
  const plan: "free" | "premium" = prem === true ? "premium" : "free";
  // Memory suggestions: Premium only, and only when the person has switched collection on (never while paused).
  const suggestMemories = plan === "premium" && prefs.memory_collection_paused === false;
  const tz = profile?.timezone || "Europe/London";
  const today = todayIn(tz);

  // Atomic, server-side allowance (UTC day). Nothing the browser sends can change it.
  const limitToday = dailyLimitFor(plan, cfg);
  const { data: bump, error: bErr } = await db.rpc("dm_ai_reserve", { p_user: userId, p_limit: limitToday });
  if (bErr) return json({ error: "server_error" }, 500);
  const b = Array.isArray(bump) ? bump[0] : bump;
  if (!b?.allowed) return json({ error: "limit_reached", limit: limitToday, used: b?.used ?? limitToday, plan, resetsAt: nextResetUtc() }, 429);
  const day: string = b.day;
  const giveBack = () => db.rpc("dm_ai_refund", { p_user: userId, p_day: day });

  // Conversation
  let conversationId = convIn;
  if (conversationId) {
    const { data: c } = await db.from("ai_conversations").select("id").eq("user_id", userId).eq("id", conversationId).maybeSingle();
    if (!c) conversationId = "";
  }
  if (!conversationId) {
    const { data: c, error } = await db.from("ai_conversations").insert({ user_id: userId, title: message.slice(0, 60) }).select("id").single();
    if (error || !c) { await giveBack(); return json({ error: "server_error" }, 500); }
    conversationId = c.id;
  }
  const { data: past } = await db.from("ai_messages").select("role, content").eq("user_id", userId).eq("conversation_id", conversationId)
    .order("created_at", { ascending: false }).limit(12);
  const fullHistory = clampHistory((past ?? []).reverse());

  // Planner context (their own data, limited by plan)
  const lim = PLAN_LIMITS[plan];
  const from = new Date(Date.parse(today) - 14 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.parse(today) + (lim.horizonDays + 1) * 86400000).toISOString().slice(0, 10);
  const [tasks, appts, rems, mems, shop, homeRows, habitRows] = await Promise.all([
    db.from("tasks").select("id, title, due_date, due_time, completed, priority, category").eq("user_id", userId).is("deleted_at", null).gte("due_date", from).lte("due_date", to).limit(200),
    db.from("appointments").select("id, title, appt_date, appt_time, done, category, location").eq("user_id", userId).is("deleted_at", null).gte("appt_date", from).lte("appt_date", to).limit(200),
    db.from("reminders").select("id, title, remind_date, remind_time, done, category, category_tag").eq("user_id", userId).is("deleted_at", null).gte("remind_date", from).lte("remind_date", to).limit(200),
    lim.useMemory
      ? db.from("memories").select("category, content").eq("user_id", userId).eq("sensitive", false).is("deleted_at", null).order("updated_at", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] as { category: string; content: string }[] }),
    db.from("shopping_items").select("id, name, checked, quantity, category").eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: false }).limit(100),
    // Household notes (titles only are used), key dates and chores. Own rows only; capped by plan below.
    db.from("household_info").select("id, label, value, category").eq("user_id", userId).is("deleted_at", null).in("category", ["note", "date", "chore"]).order("created_at", { ascending: false }).limit(200),
    // Wellbeing: ONLY the names of the habits the person tracks (so "I did my walk" can be matched). No moods, sleep, water, notes or history ever leave the database.
    db.from("wellbeing_entries").select("id, text").eq("user_id", userId).eq("kind", "habit_def").is("deleted_at", null).order("created_at", { ascending: true }).limit(PLAN_LIMITS[plan].maxHabits),
  ]);
  const hm = (t: string | null) => (t ? t.slice(0, 5) : "");
  const items: Item[] = [
    ...(tasks.data ?? []).map((t) => ({ id: t.id, tkind: "task", date: t.due_date, time: hm(t.due_time), label: t.title, done: t.completed, kind: "task", category: t.category, priority: t.priority })),
    ...(appts.data ?? []).map((a) => ({ id: a.id, tkind: "event", date: a.appt_date, time: hm(a.appt_time), label: a.title, done: a.done, kind: "appointment", category: a.category, location: a.location ?? "" })),
    ...(rems.data ?? []).map((r) => ({ id: r.id, tkind: r.category === "bill" ? "bill" : "reminder", date: r.remind_date, time: hm(r.remind_time), label: r.title, done: r.done, kind: r.category === "bill" ? "bill" : "reminder", category: r.category_tag || "personal" })),
  ];
  const shopping = (shop.data ?? []).map((x) => ({ id: x.id as string, name: x.name as string, checked: !!x.checked, quantity: (x.quantity as string) ?? "", category: (x.category as string) ?? "" }));
  const home: HomeItem[] = (homeRows.data ?? []).map(decodeHousehold).filter((h): h is HomeItem => !!h);
  const habits: HabitDef[] = (habitRows.data ?? []).filter((h) => typeof h.id === "string" && typeof h.text === "string" && h.text).map((h) => ({ id: h.id as string, name: h.text as string }));
  const refs = assignRefs(items, shopping, home, habits);
  // Weather for their home town (free Open-Meteo service). Best effort: any failure just means no weather.
  let weather = "";
  if (typeof prefs.home_lat === "number" && typeof prefs.home_lon === "number") {
    try {
      const q = new URLSearchParams({
        latitude: String(prefs.home_lat), longitude: String(prefs.home_lon), timezone: tz, forecast_days: "7",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max",
      });
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(4000) });
      if (r.ok) weather = formatWeather(prefs.home_name || "their home town", (await r.json())?.daily);
    } catch (_) { /* no weather this time */ }
  }
  const system = buildSystemPrompt({ today, tz, name: (profile?.display_name || "").slice(0, 30), plan, suggestMemories, hasWeather: !!weather });
  // Cost protection: the planner context is trimmed (farthest dates first) to leave room for the message; it never causes a refusal.
  const baseCtx = (days: number, memoryLimit: number) => buildContext({ today, items, memories: mems.data ?? [], plan, shopping, weather, home, habits, horizonDays: days, memoryLimit });
  const ctxBudget = cfg.maxInputTokens - estimateTokens(system) - estimateTokens(message) - 200 - Math.min(600, Math.floor(cfg.maxInputTokens * 0.1));
  const fitted = fitContext(baseCtx, lim.horizonDays, Math.max(300, ctxBudget));
  const wrapped = `<planner_data>\n${fitted.text}\n</planner_data>\n\nPerson says: ${message}`;
  // Keep as much recent conversation as fits. Only the message itself being too big is a refusal (checked earlier); an empty history is always allowed.
  // The one real refusal: the bare prompt + the message alone is over the admin cap. Planner size and history never cause it.
  if (estimateTokens(system) + estimateTokens(message) > cfg.maxInputTokens) { await giveBack(); return json({ error: "too_long", max: 2500 }, 400); }
  const history = fitHistory(fullHistory, system.length + wrapped.length, cfg.maxInputTokens) ?? [];
  const messages = [...history, { role: "user" as const, content: wrapped }];

  // Ask the model (one retry for temporary failures)
  let text = "";
  let usage = { input: 0, output: 0 };
  let truncated = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { text = await provider.complete({ system, messages, signal: AbortSignal.timeout(25000), withMemory: suggestMemories, maxOutputTokens: outputTokensFor(message, cfg.maxOutputTokens), onUsage: (u) => { usage = u; }, onFinish: (f) => { truncated = f.truncated; } }); break; }
    catch (e) {
      const pe = e as ProviderError;
      console.error("provider error", provider.name, pe.status, String(pe.message).slice(0, 120));
      if (attempt === 1 || !pe.retryable) {
        // Give the message back: a failed call must not use up the person's allowance.
        await giveBack();
        return json({ error: pe.status === 429 ? "provider_busy" : "provider_error" }, 502);
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  // Usage accounting (best effort: a logging problem never blocks the reply). If the provider gave no numbers, fall back to the estimate.
  const inTok = usage.input || estimateTokens(system) + messages.reduce((n, m) => n + estimateTokens(m.content), 0);
  const outTok = usage.output || estimateTokens(text);
  const { error: recErr } = await db.rpc("dm_ai_record", { p_user: userId, p_day: day, p_in: inTok, p_out: outTok, p_model: `${provider.name}:${provider.model}` });
  if (recErr) console.error("usage record failed", recErr.code);

  // A reply cut off by the output limit is unusable: give the message back so it does not cost the person an allowance.
  if (truncated) await giveBack();
  const parsed = truncated ? null : parseModelJson(text);   // a cut-off reply is never acted on
  const baseReply = (parsed?.reply || "").trim().slice(0, 3000) || (truncated ? "That was too much to do in one go. Could you split it into smaller messages?" : "Sorry, I couldn't put that together. Could you try rephrasing?");
  const proposals = parsed ? markConflicts(
    sanitizeProposals(parsed.proposals, today, refs, message, fullHistory.filter((m) => m.role === "user").slice(-3).map((m) => m.content).join("\n")),
    items.filter((i) => i.kind === "appointment" && !i.done && i.time).map((i) => ({ id: i.id, date: i.date, time: i.time, title: i.label })),
  ) : [];

  // Diagnostics (no personal text): for each thing the model sent, its op/kind and whether the item reference and a date were present, plus how many survived.
  try {
    const rawAll = Array.isArray(parsed?.proposals) ? parsed.proposals : [];
    console.log("proposals:", rawAll.map((x: Record<string, unknown>) => `${x?.op ?? "?"}/${x?.kind ?? "-"}/ref=${refs.has(String(x?.ref ?? "")) ? "ok" : "none"}/date=${x?.date ? "y" : "n"}`).join(" "), "kept=", proposals.length);
  } catch (_) { /* diagnostics only */ }

  const moveWarn = groupMoves(proposals);
  const reply = appendNotes(baseReply, [droppedNote(countRaw(parsed?.proposals), proposals.length), moveWarn, undatedNote(proposals), fitted.trimmed ? trimmedNote(fitted.daysSeen) : ""]);

  // Diagnostics (no personal text): which appointment fields the model returned vs what survived. Shows in the function logs.
  try {
    const rawEv = (Array.isArray(parsed?.proposals) ? parsed.proposals : []).filter((x: Record<string, unknown>) => x && x.kind === "event" && (x.op ?? "add") === "add");
    if (rawEv.length) {
      const F = ["organisation", "building", "location", "phone", "parking", "time"];
      const got = (o: Record<string, unknown>) => F.filter((k) => typeof o[k] === "string" && (o[k] as string).trim()).join(",") || "none";
      const kept = proposals.filter((x) => x.op === "add" && x.kind === "event").map((x) => got(x as unknown as Record<string, unknown>)).join(" | ");
      console.log("appointment fields: model=", rawEv.map(got).join(" | "), "final=", kept);
    }
  } catch (_) { /* diagnostics only */ }

  // Suggestions wait for approval in memory_candidates; nothing becomes a memory until the person taps Save.
  let memorySuggestions: { id: string; category: string; content: string }[] = [];
  if (suggestMemories && parsed) {
    const [{ data: kept }, { data: pend }] = await Promise.all([
      db.from("memories").select("content").eq("user_id", userId).is("deleted_at", null).limit(100),
      db.from("memory_candidates").select("content").eq("user_id", userId).in("status", ["pending", "rejected"]).limit(100),
    ]);
    const fresh = sanitizeMemorySuggestions(parsed.memories, [...(kept ?? []), ...(pend ?? [])].map((r) => r.content as string));
    if (fresh.length && (pend ?? []).filter(() => true).length < 100) {
      const rows = fresh.map((m) => ({ user_id: userId, id: crypto.randomUUID(), category: m.category, content: m.content, status: "pending" }));
      const { error: mErr } = await db.from("memory_candidates").insert(rows);
      if (mErr) console.error("memory candidates", mErr.code); else memorySuggestions = rows.map((r) => ({ id: r.id, category: r.category, content: r.content }));
    }
  }

  const now = Date.now();
  const messageId = crypto.randomUUID();
  // Every row carries the same keys (a bulk insert with differing keys would null out the missing ones).
  const { error: saveErr } = await db.from("ai_messages").insert([
    { user_id: userId, id: crypto.randomUUID(), conversation_id: conversationId, role: "user", content: message, proposals: null, created_at: new Date(now).toISOString() },
    { user_id: userId, id: messageId, conversation_id: conversationId, role: "assistant", content: reply, proposals: proposals.length ? proposals : null, created_at: new Date(now + 1).toISOString() },
  ]);
  if (saveErr) console.error("could not save chat", saveErr.code, saveErr.message);
  await db.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", conversationId);

  return json({ conversationId, messageId, reply, proposals, memorySuggestions, plan, used: truncated ? Math.max(0, b.used - 1) : b.used, limit: limitToday, today, resetsAt: nextResetUtc(), context_trimmed: fitted.trimmed ? { days: fitted.daysSeen } : null, truncated });
});
