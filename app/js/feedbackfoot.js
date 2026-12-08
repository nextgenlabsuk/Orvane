/* Hivora — feedback emails.
   0.37.2: "Send feedback" strip at the bottom of every page (same two emails as Settings > Help & About, so feedback
           lands in the same Gmail labels). Hidden on the Assistant page and when no contact email is set.
   0.37.3: any link to the contact address (this strip and the Help & About rows) opens a small chooser instead:
           Gmail first, then "Other email app" (the phone's default mail app) and "Copy email address".
           Every email starts with a short template to fill in (feedbackLinks). */
import { CONFIG } from './config.js';

const HIDE_ON = new Set(['assistant']);

/** Short, readable device name for the email footer, e.g. "iPhone" or "Android". */
export function deviceLabel(ua = '') {
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua) || (/macintosh/i.test(ua) && /mobile/i.test(ua))) return 'iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/windows/i.test(ua)) return 'Windows';
  if (/macintosh|mac os/i.test(ua)) return 'Mac';
  return 'Other device';
}

/** The three support emails, each with a subject the Gmail filters sort on and a starter message to fill in. */
export function feedbackLinks(mail, version, ua) {
  const tag = `(Hivora ${version} · ${deviceLabel(ua)})`;
  const link = (subject, body) => `mailto:${mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return {
    feedback: link(`Hivora ${version} feedback`,
      `Hi Hivora team,\n\nWhat I like:\n\n\nWhat I'd change or add:\n\n\nAnything else:\n\n\n${tag}`),
    problem: link(`Hivora ${version} — problem report`,
      `Hi Hivora team,\n\nWhat happened:\n\n\nWhat I was trying to do:\n\n\nDoes it happen every time? (yes / sometimes / just once)\n\n\n${tag}\n${ua}`),
    support: link('Hivora support', `Hi Hivora team,\n\nI need help with:\n\n\n${tag}`),
  };
}

/** Splits a mailto: link into { to, subject, body }. */
export function parseMailto(href) {
  const raw = String(href || '').replace(/^mailto:/i, '');
  const [toPart, query = ''] = raw.split('?');
  const params = new URLSearchParams(query.replace(/\+/g, '%2B'));
  return { to: decodeURIComponent(toPart), subject: params.get('subject') || '', body: params.get('body') || '' };
}

/** Where "Open in Gmail" goes on each kind of device. `web` is the fallback that works anywhere you're signed in to Google. */
export function gmailTargets({ to, subject, body }, platform) {
  const q = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const web = `https://mail.google.com/mail/?view=cm&fs=1&${q({ to, su: subject, body })}`;
  if (platform === 'ios') return { app: `googlegmail:///co?${q({ to, subject, body })}`, web };
  if (platform === 'android') {
    return { app: `intent:${encodeURIComponent(to).replace('%40', '@')}?${q({ subject, body })}#Intent;scheme=mailto;package=com.google.android.gm;S.browser_fallback_url=${encodeURIComponent(web)};end`, web };
  }
  return { app: '', web };
}

const SHEET = `
  <div class="modal__scrim" data-action="close-modal"></div>
  <section class="sheet sheet--confirm" role="dialog" aria-modal="true" aria-labelledby="mailPickTitle">
    <div class="sheet__head"><span class="sheet__grab" aria-hidden="true"></span></div>
    <div class="sheet__form">
      <div class="sheet__scroll confirm">
        <h2 id="mailPickTitle">Send with…</h2>
        <p id="mailPickText"></p>
      </div>
      <div class="sheet__actions sheet__actions--stack">
        <button type="button" class="btn btn--primary" id="mailPickGmail">Open in Gmail</button>
        <a class="btn btn--ghost" id="mailPickOther" href="#">Other email app</a>
        <button type="button" class="btn btn--ghost" id="mailPickCopy">Copy email address</button>
      </div>
    </div>
  </section>`;

export function initFeedbackFoot(DM) {
  const mail = CONFIG.contactEmail || '';
  const main = document.getElementById('main');
  if (!mail || !main) return;
  const { icon, isIOS } = DM.helpers;
  const links = feedbackLinks(mail, DM.APP.version, navigator.userAgent);
  const platform = isIOS() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'other';

  /* ---- the strip ---- */
  const foot = document.createElement('aside');
  foot.className = 'feedback-foot';
  foot.id = 'feedbackFoot';
  foot.setAttribute('aria-label', 'Feedback');
  foot.innerHTML = `
    <p class="feedback-foot__text">Got an idea, or something not working?</p>
    <div class="feedback-foot__btns">
      <a class="feedback-foot__btn" data-fb="feedback" href="${links.feedback}">${icon('sparkles')}<span>Send feedback</span></a>
      <a class="feedback-foot__btn" data-fb="problem" href="${links.problem}">${icon('flag')}<span>Report a problem</span></a>
    </div>`;
  main.appendChild(foot);
  const sync = () => { foot.hidden = HIDE_ON.has(DM.route); };
  DM.onRender(sync);
  sync();

  /* ---- the chooser ---- */
  const modal = document.createElement('div');
  modal.className = 'modal'; modal.id = 'm-mailpick'; modal.hidden = true; modal.innerHTML = SHEET;
  document.body.appendChild(modal);
  const text = modal.querySelector('#mailPickText');
  const other = modal.querySelector('#mailPickOther');
  let current = null;

  // Tests set window.__hivoraMailGo to see where we would go without leaving the page.
  const go = (url) => { if (typeof window.__hivoraMailGo === 'function') window.__hivoraMailGo(url); else window.location.href = url; };
  const openWeb = (url) => { if (typeof window.__hivoraMailGo === 'function') { window.__hivoraMailGo(url); return; } const w = window.open(url, '_blank', 'noopener'); if (!w) window.location.href = url; };

  modal.querySelector('#mailPickGmail').addEventListener('click', () => {
    if (!current) return;
    const t = gmailTargets(current, platform);
    DM.Modal.close('m-mailpick');
    if (!t.app) { openWeb(t.web); return; }
    go(t.app);
    if (platform === 'ios') {
      // If the Gmail app isn't installed nothing happens and we're still on screen: fall back to Gmail on the web.
      const left = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', left); };
      const timer = setTimeout(() => { document.removeEventListener('visibilitychange', left); if (document.visibilityState === 'visible') openWeb(t.web); }, 1600);
      document.addEventListener('visibilitychange', left);
    }
  });
  other.addEventListener('click', () => { setTimeout(() => DM.Modal.close('m-mailpick'), 300); });
  modal.querySelector('#mailPickCopy').addEventListener('click', async () => {
    let done = false;
    try { await navigator.clipboard.writeText(mail); done = true; } catch (_) { /* clipboard blocked */ }
    DM.Modal.close('m-mailpick');
    if (DM.UI && typeof DM.UI.toast === 'function') DM.UI.toast(done ? `Copied ${mail}` : `Our email: ${mail}`);
  });

  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="mailto:"]');
    if (!a || a.id === 'mailPickOther') return;
    const parts = parseMailto(a.getAttribute('href'));
    if (parts.to.toLowerCase() !== mail.toLowerCase()) return;       // only our own support address
    e.preventDefault();
    current = parts;
    text.textContent = `It goes to ${mail}.`;
    other.setAttribute('href', a.getAttribute('href'));
    DM.Modal.open('m-mailpick', { focus: '#mailPickGmail' });
  }, true);
}
