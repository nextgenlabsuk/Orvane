/* Hivora — "Send feedback" strip at the bottom of every page (0.37.2).
   Same two emails as Settings > Help & About, so feedback lands in the same Gmail labels.
   Hidden on the Assistant page (its message box sits at the bottom) and when no contact email is set. */
import { CONFIG } from './config.js';

const HIDE_ON = new Set(['assistant']);

export function feedbackLinks(mail, version, ua) {
  const feedback = `mailto:${mail}?subject=${encodeURIComponent(`Hivora ${version} feedback`)}`;
  const problem = `mailto:${mail}?subject=${encodeURIComponent(`Hivora ${version} — problem report`)}`
    + `&body=${encodeURIComponent(`What happened:\n\n\nWhat I expected:\n\n\n(Version ${version}, ${ua})`)}`;
  return { feedback, problem };
}

export function initFeedbackFoot(DM) {
  const mail = CONFIG.contactEmail || '';
  const main = document.getElementById('main');
  if (!mail || !main) return;
  const { icon } = DM.helpers;
  const links = feedbackLinks(mail, DM.APP.version, navigator.userAgent);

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
}
