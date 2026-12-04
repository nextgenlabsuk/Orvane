// Run: node --experimental-strip-types tests/revenuecat_webhook_test.mjs
// The revenuecat Edge Function end to end with a fake database: webhooks for a deleted account must not make RevenueCat retry forever.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-rc-')); fs.copyFileSync('supabase/functions/revenuecat/logic.ts', path.join(tmp, 'logic.ts'));
fs.writeFileSync(path.join(tmp, 'index.ts'), fs.readFileSync('supabase/functions/revenuecat/index.ts', 'utf8').replace('import { createClient } from "npm:@supabase/supabase-js@2";', 'import { createClient } from "./fake.ts";'));
fs.writeFileSync(path.join(tmp, 'fake.ts'), `export const st: any = { cur: null, upsertError: null, upserts: [] };
export function createClient() { return { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.cur, error: null }) }) }), upsert: async (row: any) => { if (st.upsertError) return { error: st.upsertError }; st.upserts.push(row); return { error: null }; } }) }; }`);
let handler; let ENV = { SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', REVENUECAT_WEBHOOK_AUTH: 'secret-123' };
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
await import(pathToFileURL(path.join(tmp, 'index.ts')).href); const { st } = await import(pathToFileURL(path.join(tmp, 'fake.ts')).href);
const U = '0b271515-f8b4-4dc0-b31e-9319d40671b6';
const hook = async (ev, auth = 'secret-123') => { const r = await handler(new Request('https://x', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify({ event: { type: 'CANCELLATION', app_user_id: U, entitlement_ids: ['premium'], event_timestamp_ms: Date.now(), expiration_at_ms: Date.now() + 86400000, store: 'RC_BILLING', ...ev } }) })); return { status: r.status, body: await r.json() }; };
const reset = () => { st.cur = null; st.upsertError = null; st.upserts = []; };
let r;
reset(); r = await hook({}); ok(r.status === 200 && r.body.result === 'ok' && st.upserts.length === 1 && st.upserts[0].will_renew === false, 'cancellation for a live account is recorded (will not renew, access until period end)');
reset(); r = await hook({}, 'wrong'); ok(r.status === 401 && !st.upserts.length, 'wrong secret → 401, nothing written');
reset(); st.upsertError = { code: '23503', message: 'violates foreign key constraint' }; r = await hook({});
ok(r.status === 200 && r.body.result === 'unknown_user', 'event for a DELETED account → 200 (RevenueCat stops retrying), nothing written');
reset(); st.upsertError = { code: '08006', message: 'db down' }; r = await hook({}); ok(r.status === 500, 'a real database failure still returns 500 so RevenueCat retries');
reset(); st.cur = { source: 'lifetime', last_event_ms: 0 }; r = await hook({}); ok(r.status === 200 && r.body.result === 'lifetime' && !st.upserts.length, 'lifetime accounts are still untouchable');
reset(); st.cur = { source: 'revenuecat', last_event_ms: Date.now() + 99999 }; r = await hook({}); ok(r.body.result === 'stale' && !st.upserts.length, 'out-of-order older events are still ignored');
reset(); r = await hook({ type: 'EXPIRATION', expiration_at_ms: Date.now() - 1000 }); ok(r.status === 200 && st.upserts[0].plan === 'free', 'expiry still downgrades to free');
console.log(`revenuecat_webhook: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
