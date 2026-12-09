// Email links (0.46.2). Pure, so it can be unit tested.
// readAuthLink(search, hash) tells the app what kind of email link opened it:
//   { kind: 'otp', tokenHash, type }  ?token_hash=…&type=recovery|email|…  works in ANY browser (verifyOtp)
//   { kind: 'code' }                  ?code=…  old PKCE link: only works in the browser that asked for it
//   { kind: 'error', expired }        ?error=… or #error=…  Supabase couldn't verify the link
//   { kind: 'none' }
export const OTP_TYPES = ['recovery', 'email', 'signup', 'invite', 'magiclink', 'email_change'];

export function readAuthLink(search = '', hash = '') {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const tokenHash = q.get('token_hash'); const type = (q.get('type') || '').toLowerCase();
  if (tokenHash && /^[A-Za-z0-9_\-.]{6,200}$/.test(tokenHash) && OTP_TYPES.includes(type)) return { kind: 'otp', tokenHash, type };
  const h = String(hash || '').replace(/^#\/?/, '');
  const hq = /^(error|error_code|error_description)=/.test(h) ? new URLSearchParams(h) : null;
  const err = q.get('error') || q.get('error_code') || (hq && (hq.get('error') || hq.get('error_code')));
  if (err) {
    const code = q.get('error_code') || (hq && hq.get('error_code')) || '';
    const desc = q.get('error_description') || (hq && hq.get('error_description')) || '';
    return { kind: 'error', expired: /otp_expired|expired|invalid/i.test(code + ' ' + desc), fromHash: !!hq && !q.get('error') && !q.get('error_code') };
  }
  if (q.get('code')) return { kind: 'code' };
  return { kind: 'none' };
}

export const LINK_MESSAGES = {
  expired: 'That link has expired or has already been used. Ask for a new one below.',
  otherBrowser: 'That link couldn’t finish here. Ask for a new link below, then tap it straight from your email.',
  failed: 'That link didn’t work. Ask for a new one below.',
};
