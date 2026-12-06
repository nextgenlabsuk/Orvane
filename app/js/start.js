/* ==========================================================================
   Orvane — js/start.js : the first-run Home
   A brand-new account has nothing to show, so Home becomes one welcoming card with three clear first steps
   (add a task, create a reminder, try Orvane AI) instead of a wall of zeros. The empty statistics, widgets and the
   duplicate Quick Actions are hidden by CSS while the account is empty (#view-home.is-first-run). Nothing is
   deleted: they all come back the moment there is something to show.

   Reads the Store only. Writes nothing to it and nothing to the database: the small "skipped / tried AI" flags
   live on this device only.
   ========================================================================== */
const KEY = 'daymate:getting-started';

export function initStart(DM) {
  const { Store, Account } = DM;
  const { esc, icon, safeLS } = DM.helpers;
  const home = document.getElementById('view-home');
  if (!home) return;

  const read = () => { try { const v = JSON.parse(safeLS.get(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const write = (v) => { try { safeLS.set(KEY, JSON.stringify(v)); } catch (_) { /* best effort */ } };
  let flags = read();

  const sec = document.createElement('section');
  sec.className = 'gs'; sec.id = 'gettingStarted'; sec.setAttribute('aria-labelledby', 'gsTitle'); sec.hidden = true;
  home.insertBefore(sec, home.firstChild);

  /** Is the account completely empty? Then Home is the welcome. */
  const isEmpty = () => { const S = Store.state; return !S.tasks.length && !S.reminders.length && !S.shopping.length; };

  let last = '';
  function draw() {
    const S = Store.state;
    // While a signed-in account's cloud copy is still arriving the local store can look empty. Don't guess: leave
    // Home exactly as it is until the sync settles, so nothing flashes and "started" is never recorded by mistake.
    if (Account.user && Account.syncState === 'syncing') return;
    const empty = isEmpty();
    if (empty && !flags.started) { flags = { ...flags, started: true }; write(flags); }
    const steps = { task: S.tasks.length > 0, reminder: S.reminders.length > 0, ai: !!flags.ai };
    const doneCount = Object.values(steps).filter(Boolean).length;
    // Always real booleans: classList.toggle(name, undefined) FLIPS the class, which made Home blink on every render.
    const show = !flags.dismissed && doneCount < 3 && (empty || !!flags.started);
    const firstRun = show && empty;
    if (home.classList.contains('is-first-run') !== firstRun) home.classList.toggle('is-first-run', firstRun);
    const sig = JSON.stringify([show, steps, S.settings.name || '']);
    sec.hidden = !show;
    if (!show || sig === last) { if (!show) last = sig; return; }
    last = sig;
    const name = S.settings.name ? esc(S.settings.name) : '';
    const row = (key, ic, title, sub, action) => `<li><button type="button" class="gs__step${steps[key] ? ' is-done' : ''}" data-action="${action}"${steps[key] ? ' aria-label="' + esc(title) + ', done"' : ''}>
        <span class="gs__ico" aria-hidden="true">${icon(steps[key] ? 'check' : ic)}</span>
        <span class="gs__txt"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
        <span class="gs__go" aria-hidden="true">${icon('chevron')}</span></button></li>`;
    sec.innerHTML = `<div class="gs__card">
      <span class="gs__orb" aria-hidden="true"></span>
      <p class="eyebrow gs__eyebrow">Welcome${name ? ', ' + name : ''}</p>
      <h2 id="gsTitle">Your day, calmly organised</h2>
      <p class="gs__lead">Three quick steps and Orvane is ready for you. Take them in any order.</p>
      <ol class="gs__steps">
        ${row('task', 'check', 'Add a task', 'Something you want to get done today', 'add-task')}
        ${row('reminder', 'bell', 'Create a reminder', 'A nudge at just the right moment', 'add-reminder')}
        ${row('ai', 'sparkles', 'Try Orvane AI', 'Say it in your own words and it is planned', 'gs-ai')}
      </ol>
      <div class="gs__foot"><span class="gs__count" role="status">${doneCount} of 3 done</span><button type="button" class="link-btn" data-action="gs-skip">Skip for now</button></div>
    </div>`;
  }

  // Opening Orvane AI from anywhere counts as having tried it.
  new MutationObserver(() => { if (document.body.classList.contains('ai-open') && !flags.ai) { flags = { ...flags, ai: true }; write(flags); draw(); } })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });

  DM.registerActions({
    'gs-ai': () => { const b = document.createElement('button'); b.type = 'button'; b.hidden = true; b.dataset.action = 'open-ai'; document.body.appendChild(b); b.click(); b.remove(); },
    'gs-skip': () => { flags = { ...flags, dismissed: true }; write(flags); draw(); },
  });
  DM.onRender(draw);
  draw();

  // Quick Add shrinks slightly while scrolling down so it never sits over content.
  let lastY = window.scrollY; let tick = false;
  window.addEventListener('scroll', () => {
    if (tick) return; tick = true;
    requestAnimationFrame(() => {
      const y = window.scrollY; document.body.classList.toggle('is-scrolling-down', y > lastY + 4 && y > 80);
      if (y < lastY - 4) document.body.classList.remove('is-scrolling-down');
      lastY = y; tick = false;
    });
  }, { passive: true });
}
