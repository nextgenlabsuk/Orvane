// DAYMATE — permanently delete the signed-in user's account.
// Deleting the auth user cascades to every table (all foreign keys are ON DELETE CASCADE).
//
// SAFETY: an account is never deleted while a subscription could still charge the person.
//   1. Ask RevenueCat what this user's subscriptions are (customer id = the verified user id from their JWT, never from the request body).
//   2. Web (RevenueCat Billing) subscriptions are cancelled here. App Store / Google Play ones can only be cancelled by the person,
//      so we stop and tell them how (nothing is deleted).
//   3. Re-check with RevenueCat. Only when nothing can charge any more is the account deleted.
//   If RevenueCat can't be reached or the result can't be confirmed, nothing is deleted and the person is told to try again.
// Safe to retry: already-cancelled subscriptions are skipped, and the final re-check is the source of truth.
// Secrets: REVENUECAT_V2_SECRET_KEY (v2 key with customer_information:subscriptions:read_write) + REVENUECAT_PROJECT_ID  → can cancel.
//          REVENUECAT_SECRET_API_KEY (existing v1 key) → detection only.  Optional ALLOW_RC_SANDBOX=true (testing only).
import { createClient } from "npm:@supabase/supabase-js@2";
import { chargingRisk, fromV1, fromV2, localRecordSaysSubscribed, manualCancelHelp, planCancellation, type Sub } from "./logic.ts";
// (CORS headers are inlined so this file can be pasted on its own into the Supabase dashboard editor.)
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });


const RC = "https://api.revenuecat.com";
type Lookup = { ok: true; subs: Sub[] } | { ok: false };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "not configured" }, 500);

  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data, error } = await asUser.auth.getUser();
  if (error || !data?.user) return json({ error: "unauthorised" }, 401);
  const userId = data.user.id;                       // the ONLY id ever sent to RevenueCat

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const v2Key = Deno.env.get("REVENUECAT_V2_SECRET_KEY") ?? "", project = Deno.env.get("REVENUECAT_PROJECT_ID") ?? "";
  const v1Key = Deno.env.get("REVENUECAT_SECRET_API_KEY") ?? "";
  const allowSandbox = Deno.env.get("ALLOW_RC_SANDBOX") === "true";
  const canCancelViaApi = !!(v2Key && project);
  const unconfirmed = (why: string) => { console.error("delete-account: subscription check not confirmed:", why); return json({ error: "billing_check_failed", message: "We couldn’t confirm your subscription status just now, so nothing has been deleted. Please try again in a few minutes. If this keeps happening, contact support from the privacy page and we’ll sort it out." }, 503); };

  /** Ask RevenueCat what this user has. 404 = RevenueCat has never heard of them (nothing to cancel). */
  async function lookup(): Promise<Lookup | "unconfigured"> {
    try {
      if (canCancelViaApi) {
        const subs: Sub[] = []; let after = "";
        for (let page = 0; page < 5; page++) {
          const r = await fetch(`${RC}/v2/projects/${encodeURIComponent(project)}/customers/${encodeURIComponent(userId)}/subscriptions?limit=100${after ? `&starting_after=${encodeURIComponent(after)}` : ""}`,
            { headers: { Authorization: `Bearer ${v2Key}` }, signal: AbortSignal.timeout(10000) });
          if (r.status === 404) return { ok: true, subs: [] };
          if (!r.ok) { console.error("rc v2 list", r.status); return { ok: false }; }
          const j = await r.json(); subs.push(...fromV2(j.items));
          if (!j.next_page || !Array.isArray(j.items) || !j.items.length) return { ok: true, subs };
          after = String(j.items[j.items.length - 1].id);
        }
        return { ok: false };                         // absurdly many pages: refuse rather than guess
      }
      if (v1Key) {
        const r = await fetch(`${RC}/v1/subscribers/${encodeURIComponent(userId)}`, { headers: { Authorization: `Bearer ${v1Key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10000) });
        if (r.status === 404) return { ok: true, subs: [] };
        if (!r.ok) { console.error("rc v1 get", r.status); return { ok: false }; }
        return { ok: true, subs: fromV1(await r.json()) };
      }
    } catch (e) { console.error("rc lookup failed", String((e as Error)?.message ?? e).slice(0, 120)); return { ok: false }; }
    return "unconfigured";
  }

  const first = await lookup();
  if (first === "unconfigured") {
    // RevenueCat isn't set up on this server: fall back to our own record. Refuse if it says someone is subscribed.
    const { data: row } = await admin.from("entitlements").select("source,plan,status,will_renew").eq("user_id", userId).maybeSingle();
    if (localRecordSaysSubscribed(row)) return unconfirmed("billing not configured but a subscription is on record");
  } else if (!first.ok) {
    return unconfirmed("lookup failed");
  } else {
    const plan = planCancellation(first.subs, { allowSandbox, canCancelViaApi });
    if (plan.manual.length) return json({ error: "subscription_active", ...manualCancelHelp(plan.manual) }, 409);
    for (const s of plan.cancel) {
      // Cancels at the end of the paid period (RevenueCat Web Billing). Failure is not fatal here: the re-check below decides.
      try {
        const r = await fetch(`${RC}/v2/projects/${encodeURIComponent(project)}/subscriptions/${encodeURIComponent(s.id)}/actions/cancel`, { method: "POST", headers: { Authorization: `Bearer ${v2Key}` }, signal: AbortSignal.timeout(10000) });
        if (!r.ok) console.error("rc cancel", r.status);
      } catch (e) { console.error("rc cancel failed", String((e as Error)?.message ?? e).slice(0, 120)); }
    }
    if (plan.cancel.length) {
      const again = await lookup();
      if (again === "unconfigured" || !again.ok) return unconfirmed("re-check failed after cancelling");
      const left = chargingRisk(again.subs, { allowSandbox });
      if (left.length) return unconfirmed(`${left.length} subscription(s) still renewing after cancel`);
    }
  }

  // Best effort: remove the profile photo first (storage objects are not covered by table cascades).
  try { await admin.storage.from("avatars").remove([`${userId}/avatar.jpg`]); } catch (_) { /* ignore */ }
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) { console.error("delete failed", delErr.message); return json({ error: "could not delete account" }, 500); }
  return json({ ok: true });
});
