// Plain-English messages for Supabase Auth errors (0.46.1). Pure, so it can be unit tested.
// authErrorMessage(err, minPassword, online) -> string shown under the sign-in form.

// Supabase only lets an account ask for one email (reset, confirm) every 60 s and answers
// 429 "For security purposes, you can only request this after N seconds."
export function waitSeconds(err) {
  const msg = String((err && err.message) || err || '');
  const code = String((err && (err.code || err.error_code)) || '');
  const limited = (err && err.status === 429) || /over_email_send_rate_limit|over_request_rate_limit/.test(code)
    || /security purposes|request this after|rate limit|too many/i.test(msg);
  if (!limited) return null;
  const m = msg.match(/after (\d+) seconds?/i);
  return m ? Math.max(1, parseInt(m[1], 10)) : 0;     // 0 = limited, time unknown
}

export function authErrorMessage(err, minPassword = 8, online = true) {
  const msg = String((err && err.message) || err || '');
  if (/invalid login|invalid credentials/i.test(msg)) return 'That email and password don’t match. Check them and try again.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link we sent.';
  if (/already registered|already been registered/i.test(msg)) return 'An account with that email already exists. Try signing in instead.';
  if (/session missing|session_not_found|refresh token/i.test(msg)) return 'This link has timed out. Ask for a new reset link and use it straight away.';
  const wait = waitSeconds(err);
  if (wait !== null) {
    if (wait > 1) return `We’ve just sent you an email. Please wait ${wait} seconds before asking for another.`;
    if (wait === 1) return 'We’ve just sent you an email. Please wait a second before asking for another.';
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (/password/i.test(msg) && /(weak|short|least|characters|each|contain)/i.test(msg)) return `Your password needs at least ${minPassword} characters, with both letters and numbers.`;
  if (/failed to fetch|network|load failed/i.test(msg) || !online) return 'Couldn’t reach Hivora. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}
