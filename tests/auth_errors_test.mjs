// Unit tests: auth error messages (0.46.1). Run: node tests/auth_errors_test.mjs
import { authErrorMessage, waitSeconds } from '../app/js/auth-errors.js';
let bad = 0, n = 0; const t = (name, cond, d = '') => { n++; if (!cond) { bad++; console.log('FAIL', name, d); } };
const e = (message, extra = {}) => Object.assign(new Error(message), extra);
// The exact error Supabase gave Luke on 9 Dec (second reset tap within 60 s).
const real = e('For security purposes, you can only request this after 25 seconds.', { status: 429, code: 'over_email_send_rate_limit' });
t('real 429 seconds', waitSeconds(real) === 25);
t('real 429 message', authErrorMessage(real) === 'We’ve just sent you an email. Please wait 25 seconds before asking for another.', authErrorMessage(real));
t('message alone (no status)', waitSeconds(e('For security purposes, you can only request this after 5 seconds.')) === 5);
t('one second', /wait a second/.test(authErrorMessage(e('you can only request this after 1 seconds.', { status: 429 }))));
t('429 without seconds', authErrorMessage(e('Email rate limit exceeded', { status: 429 })) === 'Too many attempts. Please wait a minute and try again.');
t('code only', waitSeconds(e('x', { code: 'over_email_send_rate_limit' })) === 0);
t('not limited', waitSeconds(e('Invalid login credentials', { status: 400 })) === null);
t('bad login kept', /don’t match/.test(authErrorMessage(e('Invalid login credentials'))));
t('unconfirmed kept', /confirm your email/.test(authErrorMessage(e('Email not confirmed'))));
t('exists kept', /already exists/.test(authErrorMessage(e('User already registered'))));
t('weak password kept', /at least 8 characters/.test(authErrorMessage(e('Password should be at least 8 characters'))));
t('offline', /Couldn’t reach/.test(authErrorMessage(e('boom'), 8, false)));
t('network', /Couldn’t reach/.test(authErrorMessage(e('Failed to fetch'))));
t('fallback', authErrorMessage(e('weird')) === 'Something went wrong. Please try again.');
t('session missing', /timed out/.test(authErrorMessage(e('Auth session missing!'))));
t('null safe', authErrorMessage(null) === 'Something went wrong. Please try again.');
console.log(bad ? `${bad} FAILED` : `${n}/${n} passed`); process.exit(bad ? 1 : 0);
