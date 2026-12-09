// Unit tests: reading email links (0.46.2). Run: node tests/auth_link_test.mjs
import { readAuthLink } from '../app/js/auth-link.js';
let bad = 0, n = 0; const t = (name, cond, d = '') => { n++; if (!cond) { bad++; console.log('FAIL', name, d); } };
const r = (s, h) => readAuthLink(s, h);
t('recovery token_hash', JSON.stringify(r('?token_hash=pkce_abc123DEF&type=recovery')) === JSON.stringify({ kind: 'otp', tokenHash: 'pkce_abc123DEF', type: 'recovery' }));
t('signup email type', r('?token_hash=abcdef12&type=email').type === 'email');
t('type case-insensitive', r('?token_hash=abcdef12&type=Recovery').kind === 'otp');
t('unknown type ignored', r('?token_hash=abcdef12&type=hack').kind === 'none');
t('weird token ignored', r('?token_hash=<script>&type=recovery').kind === 'none');
t('missing type ignored', r('?token_hash=abcdef12').kind === 'none');
t('old pkce code', r('?code=1234-5678').kind === 'code');
t('query error expired', JSON.stringify(r('?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')) === JSON.stringify({ kind: 'error', expired: true, fromHash: false }));
t('hash error', (() => { const x = r('', '#error=access_denied&error_code=otp_expired'); return x.kind === 'error' && x.expired && x.fromHash; })());
t('normal route hash ignored', r('', '#/planner').kind === 'none');
t('nothing', r('', '').kind === 'none' && r().kind === 'none');
console.log(bad ? `${bad} FAILED` : `${n}/${n} passed`); process.exit(bad ? 1 : 0);
