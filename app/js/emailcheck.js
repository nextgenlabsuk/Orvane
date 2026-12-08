/* Hivora — "Did you mean …?" for mistyped email addresses (0.38.3).
   Only looks at the part after the @. If it is a near miss of a common provider (gmial.com, hotmial.co.uk,
   gmail.con, outlook.co …) it suggests the fixed address. It never blocks anyone: they can keep what they typed.
   Bounced sign-up emails count against the app's email sender, so catching typos matters. */

export const COMMON_DOMAINS = [
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'outlook.co.uk', 'live.com', 'live.co.uk',
  'msn.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'aol.co.uk',
  'btinternet.com', 'sky.com', 'virginmedia.com', 'talktalk.net', 'ntlworld.com', 'protonmail.com', 'proton.me', 'gmx.com', 'mail.com',
];

const TLD_FIXES = [
  [/\.(con|cpm|cim|xom|vom|clm|comm|coom|cmo|ocm|om|cm|co\.m|c0m)$/, '.com'],
  [/\.(co\.ul|co\.uj|co\.yk|co\.k|co\.ukk|couk|co\.uk\.com)$/, '.co.uk'],
  [/\.(nett|ne|nt|bet)$/, '.net'],
];

function distance(a, b) {
  if (a === b) return 0;
  const m = a.length; const n = b.length; if (!m) return n; if (!n) return m;
  let prevPrev = null; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prevPrev[j - 2] + 1);   // swapped letters count as one
      cur.push(v);
    }
    prevPrev = prev; prev = cur;
  }
  return prev[n];
}

/** Returns the corrected address, or null if it looks fine (or isn't a near miss of anything we know). */
export function suggestEmail(input) {
  const email = String(input || '').trim();
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  const local = email.slice(0, at);
  const typed = email.slice(at + 1).toLowerCase();
  if (COMMON_DOMAINS.includes(typed)) return null;

  let domain = typed.replace(/\.+$/, '').replace(/\.{2,}/g, '.');
  for (const [re, fix] of TLD_FIXES) domain = domain.replace(re, fix);
  if (!domain.includes('.')) {                                         // "gmailcom" / "hotmailcouk"
    const glued = COMMON_DOMAINS.find((d) => d.replace(/\./g, '') === domain);
    if (glued) domain = glued;
  }
  if (COMMON_DOMAINS.includes(domain)) return `${local}@${domain}`;

  let best = null; let bestD = Infinity;
  for (const d of COMMON_DOMAINS) {
    const dist = distance(domain, d);
    if (dist < bestD) { best = d; bestD = dist; }
  }
  const limit = domain.length <= 7 ? 1 : 2;                            // short names need a closer match
  if (best && bestD > 0 && bestD <= limit) return `${local}@${best}`;
  if (domain !== typed && /\.[a-z]{2,}$/.test(domain)) return `${local}@${domain}`;   // only the ending was wrong, e.g. myjob.con
  return null;
}
