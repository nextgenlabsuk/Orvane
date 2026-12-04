// Run: node --experimental-strip-types tests/delete_account_logic_test.mjs
// Part 1: pure rules (logic.ts).  Part 2: the whole Edge Function run against a fake RevenueCat + fake Supabase (no network, no real accounts).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { fromV1, fromV2, chargingRisk, planCancellation, manualCancelHelp, localRecordSaysSubscribed } from '../supabase/functions/delete-account/logic.ts';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const NOW = Date.UTC(2026, 11, 4), D = 86400000;

// ---- Part 1
const v2 = (o) => ({ id: 'sub_1', store: 'rc_billing', status: 'active', gives_access: true, auto_renewal_status: 'will_renew', environment: 'production', ...o });
ok(chargingRisk(fromV2([v2({})])).length === 1, 'active renewing web sub can charge');
ok(chargingRisk(fromV2([v2({ auto_renewal_status: 'will_not_renew' })])).length === 0, 'already cancelled (will_not_renew) cannot charge → idempotent');
ok(chargingRisk(fromV2([v2({ status: 'expired', gives_access: false })])).length === 0, 'expired cannot charge');
ok(chargingRisk(fromV2([v2({ status: 'in_billing_retry', gives_access: false })])).length === 1, 'billing retry can still charge');
ok(chargingRisk(fromV2([v2({ environment: 'sandbox' })])).length === 0, 'sandbox ignored by default');
ok(chargingRisk(fromV2([v2({ environment: 'sandbox' })]), { allowSandbox: true }).length === 1, 'sandbox counted when testing switched on');
ok(fromV2(null).length === 0 && fromV2([null, {}, { id: 5 }]).length === 0, 'junk input is ignored safely');
let p = planCancellation(fromV2([v2({}), v2({ id: 'sub_2', store: 'app_store' })]), { canCancelViaApi: true });
ok(p.cancel.length === 1 && p.cancel[0].id === 'sub_1' && p.manual.length === 1 && p.manual[0].store === 'app_store', 'web sub cancelled by us; App Store sub is the person’s to cancel');
p = planCancellation(fromV2([v2({})]), { canCancelViaApi: false });
ok(p.cancel.length === 0 && p.manual.length === 1, 'without the v2 key nothing is cancelled by us (detection only → person must act)');
const h = manualCancelHelp([{ id: 'x', store: 'app_store', live: true, renewing: true, sandbox: false }]);
ok(h.manage_url.includes('apps.apple.com') && /cancel it first/.test(h.message) && /Nothing has been deleted/.test(h.message), 'App Store help: link + plain message');
ok(manualCancelHelp([{ id: 'x', store: 'play_store', live: true, renewing: true, sandbox: false }]).manage_url.includes('play.google.com'), 'Google Play link');
ok(manualCancelHelp([{ id: 'a', store: 'app_store', live: true, renewing: true, sandbox: false }, { id: 'b', store: 'play_store', live: true, renewing: true, sandbox: false }]).manage_url === '', 'two stores → no single link');
const v1 = (s) => ({ subscriber: { subscriptions: { 'dm.premium.monthly': { store: 'app_store', expires_date: new Date(NOW + 10 * D).toISOString(), unsubscribe_detected_at: null, is_sandbox: false, ...s } } } });
ok(chargingRisk(fromV1(v1({}), NOW)).length === 1, 'v1: live and renewing');
ok(chargingRisk(fromV1(v1({ unsubscribe_detected_at: '2026-12-01T00:00:00Z' }), NOW)).length === 0, 'v1: unsubscribed');
ok(chargingRisk(fromV1(v1({ expires_date: new Date(NOW - D).toISOString() }), NOW)).length === 0, 'v1: expired');
ok(fromV1({}, NOW).length === 0, 'v1: empty');
ok(localRecordSaysSubscribed({ source: 'revenuecat', plan: 'premium', status: 'active', will_renew: true }) && !localRecordSaysSubscribed({ source: 'lifetime', plan: 'premium', status: 'active', will_renew: false }) && !localRecordSaysSubscribed(null) && !localRecordSaysSubscribed({ source: 'revenuecat', plan: 'free', status: 'canceled', will_renew: false }), 'local-record fallback');

// ---- Part 2: the Edge Function end to end
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-del-')); fs.copyFileSync('supabase/functions/delete-account/logic.ts', path.join(tmp, 'logic.ts'));
let src = fs.readFileSync('supabase/functions/delete-account/index.ts', 'utf8').replace('import { createClient } from "npm:@supabase/supabase-js@2";', 'import { createClient } from "./fake-supabase.ts";');
fs.writeFileSync(path.join(tmp, 'index.ts'), src);
fs.writeFileSync(path.join(tmp, 'fake-supabase.ts'), `export const state: any = { user: 'USER-A', deleted: [], removed: [], row: null, calls: [] };
export function createClient(_u: string, key: string, opts: any) { const authed = !!opts?.global?.headers; return {
  auth: { getUser: async () => (authed && opts.global.headers.Authorization === 'Bearer good') ? { data: { user: { id: state.user } }, error: null } : { data: null, error: { message: 'bad' } },
          admin: { deleteUser: async (id: string) => { state.deleted.push(id); return { error: state.deleteError ? { message: 'x' } : null }; } } },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }) }),
  storage: { from: () => ({ remove: async (p: string[]) => { state.removed.push(...p); return {}; } }) } }; }`);
let handler; globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
let ENV = {};
const mod = await import(pathToFileURL(path.join(tmp, 'index.ts')).href); const { state } = await import(pathToFileURL(path.join(tmp, 'fake-supabase.ts')).href);

// fake RevenueCat
let RC; const realFetch = globalThis.fetch;
const newRC = (subs, o = {}) => ({ subs, log: [], listFail: o.listFail || 0, cancelStatus: o.cancelStatus ?? 200, cancelWorks: o.cancelWorks !== false, notFound: !!o.notFound });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url); RC.log.push((init.method || 'GET') + ' ' + u.replace('https://api.revenuecat.com', ''));
  let m;
  if ((m = u.match(/\/v2\/projects\/([^/]+)\/customers\/([^/?]+)\/subscriptions/))) {
    if (RC.listFail > 0) { RC.listFail--; return new Response('{}', { status: 500 }); }
    if (RC.notFound) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ items: RC.subs, next_page: null }), { status: 200 });
  }
  if ((m = u.match(/\/v2\/projects\/([^/]+)\/subscriptions\/([^/]+)\/actions\/cancel/))) {
    if (RC.cancelStatus !== 200) return new Response('{}', { status: RC.cancelStatus });
    const s = RC.subs.find((x) => x.id === decodeURIComponent(m[2]));
    if (!s) return new Response('{}', { status: 404 });
    if (RC.cancelWorks) s.auto_renewal_status = 'will_not_renew';
    return new Response(JSON.stringify(s), { status: 200 });
  }
  if ((m = u.match(/\/v1\/subscribers\/([^/?]+)/))) { if (RC.notFound) return new Response('{}', { status: 404 }); return new Response(JSON.stringify(RC.v1 || { subscriber: { subscriptions: {} } }), { status: 200 }); }
  return new Response('{}', { status: 599 });
};
const call = async (auth = 'Bearer good') => { const r = await handler(new Request('https://x/delete-account', { method: 'POST', headers: { Authorization: auth }, body: '{"user_id":"EVIL-USER","customer_id":"EVIL-USER"}' })); return { status: r.status, body: await r.json() }; };
const reset = (env, rc, extra = {}) => { ENV = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', ...env }; RC = rc; state.deleted = []; state.removed = []; state.row = extra.row ?? null; state.deleteError = false; };
const V2 = { REVENUECAT_V2_SECRET_KEY: 'sk_v2', REVENUECAT_PROJECT_ID: 'proj1' };
const web = (o = {}) => v2({ id: 'sub_web', ...o });

let r;
reset(V2, newRC([web()])); r = await call('Bearer bad'); ok(r.status === 401 && !state.deleted.length && !RC.log.length, 'not signed in → 401, no RevenueCat call, nothing deleted');
reset(V2, newRC([web()])); r = await call();
ok(r.status === 200 && state.deleted.join() === 'USER-A', 'active web subscription → cancelled, re-checked, THEN account deleted');
ok(RC.log.some((l) => l.startsWith('POST') && l.includes('/subscriptions/sub_web/actions/cancel')), 'the cancel call was made for the subscription RevenueCat listed');
ok(RC.log.every((l) => !/EVIL-USER/.test(l)) && RC.log.filter((l) => l.includes('/customers/USER-A/')).length === 2, 'only the verified user id is used (request-body ids ignored); list → cancel → re-list');
ok(state.removed.join() === 'USER-A/avatar.jpg', 'profile photo removed as before');
reset(V2, newRC([web({ auto_renewal_status: 'will_not_renew' })])); r = await call();
ok(r.status === 200 && !RC.log.some((l) => l.startsWith('POST')), 'idempotent: already-cancelled subscription → no cancel call, account deleted');
reset(V2, newRC([web({ status: 'expired', gives_access: false })])); r = await call(); ok(r.status === 200, 'expired subscription → deleted');
reset(V2, newRC([], { notFound: true })); r = await call(); ok(r.status === 200 && state.deleted.length === 1, 'RevenueCat has never heard of them (free user) → deleted');
reset(V2, newRC([web()], { cancelStatus: 500 })); r = await call();
ok(r.status === 503 && r.body.error === 'billing_check_failed' && !state.deleted.length, 'cancel API fails → NOT deleted, clear retry message');
ok(/nothing has been deleted/i.test(r.body.message) && /try again/i.test(r.body.message), 'failure message says nothing deleted and what to do');
reset(V2, newRC([web()], { cancelWorks: false })); r = await call(); ok(r.status === 503 && !state.deleted.length, 'cancel "succeeds" but still renewing on re-check → NOT deleted');
reset(V2, newRC([web()], { listFail: 1 })); r = await call(); ok(r.status === 503 && !state.deleted.length && !RC.log.some((l) => l.startsWith('POST')), 'RevenueCat down on first check → NOT deleted, nothing cancelled');
reset(V2, newRC([web()], { listFail: 0 })); { const orig = RC.listFail; let n = 0; const f = globalThis.fetch; globalThis.fetch = async (u, i) => { if (String(u).includes('/customers/') && ++n === 2) return new Response('{}', { status: 500 }); return f(u, i); }; r = await call(); globalThis.fetch = f; }
ok(r.status === 503 && !state.deleted.length, 'RevenueCat fails on the re-check → NOT deleted');
reset(V2, newRC([web({ id: 'sub_ios', store: 'app_store' })])); r = await call();
ok(r.status === 409 && r.body.error === 'subscription_active' && r.body.manage_url.includes('apps.apple.com') && !state.deleted.length && !RC.log.some((l) => l.startsWith('POST')), 'App Store subscription → refused with how to cancel, nothing cancelled or deleted');
reset(V2, newRC([web(), web({ id: 'sub_ios', store: 'play_store' })])); r = await call(); ok(r.status === 409 && !state.deleted.length && !RC.log.some((l) => l.startsWith('POST')), 'mixed web + store: refuse first, cancel nothing');
reset(V2, newRC([web({ environment: 'sandbox' })])); r = await call(); ok(r.status === 200 && !RC.log.some((l) => l.startsWith('POST')), 'sandbox subscription never charges → ignored');
reset({ REVENUECAT_SECRET_API_KEY: 'sk_v1' }, Object.assign(newRC([]), { v1: { subscriber: { subscriptions: { p: { store: 'rc_billing', expires_date: new Date(Date.now() + 5 * D).toISOString(), unsubscribe_detected_at: null } } } } })); r = await call();
ok(r.status === 409 && !state.deleted.length, 'v1 key only (cannot cancel): live renewing sub → refused, not deleted');
reset({ REVENUECAT_SECRET_API_KEY: 'sk_v1' }, Object.assign(newRC([]), { v1: { subscriber: { subscriptions: {} } } })); r = await call(); ok(r.status === 200, 'v1 key only, no subscriptions → deleted');
reset({}, newRC([]), { row: { source: 'revenuecat', plan: 'premium', status: 'active', will_renew: true } }); r = await call(); ok(r.status === 503 && !state.deleted.length && !RC.log.length, 'RevenueCat not configured + record says subscribed → refused');
reset({}, newRC([]), { row: { source: 'lifetime', plan: 'premium', status: 'active', will_renew: false } }); r = await call(); ok(r.status === 200, 'RevenueCat not configured + lifetime/free record → deleted');
reset(V2, newRC([web()])); state.deleteError = true; r = await call(); ok(r.status === 500 && r.body.error === 'could not delete account', 'auth delete failing after cancel → clean error');
reset(V2, newRC([web()])); r = await handler(new Request('https://x', { method: 'GET' })); ok(r.status === 405, 'GET refused');
globalThis.fetch = realFetch;
console.log(`delete_account: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
