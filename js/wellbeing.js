/* ==========================================================================
   DAYMATE — Wellbeing (Stage 7)
   Daily mood, water, sleep, simple habits and personal notes, plus a look back over 7 or 30 days.
   Local-first like everything else; saved to the user's own account rows only.
   Deliberately plain: no scores, no targets imposed, no advice. Not a medical tool.
   ========================================================================== */
import { MOODS, HABIT_STARTERS, LIMITS, DEFAULT_GOALS, entryFor, duplicatesOf, habits, notes, today as todayView, history, fmtSleep, splitSleep, moodLabel, normalise, rounded } from './wellbeing-logic.js';
import { getPref, setPref } from './prefs.js';
import { initRoutines } from './routines.js';

export function initWellbeing(DM) {
  const { Store, UI, Modal } = DM;
  const { $, esc, icon, cleanText, cleanMultiline, todayStr, plural } = DM.helpers;
  const form = $('#wbForm');
  if (!form) return;
  let rt = { card: () => '', page: () => '', isPage: () => false };
  try { rt = initRoutines(DM); } catch (err) { console.error('[DAYMATE] Routines failed to start:', err); }
  let sheet = null;                                  // { mode, id }
  const col = () => Store.state.wellbeing;
  const clampInt = (v, [lo, hi], d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
  const waterGoal = () => clampInt(getPref('wbWater'), LIMITS.waterGoal, DEFAULT_GOALS.water);
  const sleepGoalH = () => clampInt(getPref('wbSleep'), LIMITS.sleepGoal, DEFAULT_GOALS.sleepHours);
  const range = () => (getPref('wbRange') === 30 ? 30 : 7);
  const fmtDay = (d, o) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', o); } catch (_) { return d; } };

  /* ---- writing (one entry per day + kind; newest wins; stray duplicates are tidied) ---- */
  function setEntry(kind, value, ref = '') {
    const day = todayStr();
    const cur = entryFor(col(), day, kind, ref);
    if (cur) Store.update('wellbeing', cur.id, { value });
    else Store.add('wellbeing', { kind, day, ref, value, text: '' });
    duplicatesOf(col(), day, kind, ref).forEach((d) => Store.remove('wellbeing', d.id));
  }
  function clearEntry(kind, ref = '') {
    const day = todayStr();
    col().filter((e) => e.day === day && e.kind === kind && (e.ref || '') === ref).forEach((e) => Store.remove('wellbeing', e.id));
  }

  /* ---- screen ---- */
  const bar = (pct, label, cls = '') => `<span class="wb-bar ${cls}" role="presentation" title="${esc(label)}" style="--h:${Math.max(0, Math.min(100, pct))}%"></span>`;
  function chart(kind, title, h, vals, max, goalPct, summary) {
    const n = h.days.length;
    const bars = h.days.map((r, i) => { const v = vals[i]; return bar(v ? (v / max) * 100 : 0, `${fmtDay(r.day, { weekday: 'short', day: 'numeric', month: 'short' })}: ${v ? summary.fmt(v) : 'not logged'}`, `${v ? '' : 'is-empty'}`); }).join('');
    return `<div class="wb-chart wb-chart--${kind}">
      <div class="wb-chart__head"><h4>${esc(title)}</h4><span>${esc(summary.text)}</span></div>
      <div class="wb-bars" role="img" aria-label="${esc(`${title} over the last ${n} days. ${summary.text}.`)}" style="--n:${n}">${goalPct ? `<i class="wb-goal" style="--g:${goalPct}%"></i>` : ''}${bars}</div>
      <div class="wb-axis"><span>${esc(fmtDay(h.days[0].day, { day: 'numeric', month: 'short' }))}</span><span>Today</span></div>
    </div>`;
  }

  function historyHtml() {
    const n = range();
    const h = history(col(), todayStr(), n);
    const seg = `<div class="seg wb-range" role="group" aria-label="Time range">${[7, 30].map((d) => `<button type="button" data-action="wb-range" data-n="${d}" class="${n === d ? 'is-on' : ''}" aria-pressed="${n === d}">${d} days</button>`).join('')}</div>`;
    if (!h.loggedDays) return `<section class="section" aria-labelledby="wb-h-hist"><div class="section__head"><h2 id="wb-h-hist">Your progress</h2></div>${seg}<div class="card wb-empty"><p>Log a few days and your mood, water, sleep and habits will show up here.</p></div></section>`;
    const wMax = Math.max(waterGoal(), h.maxWater), sMax = Math.max(sleepGoalH() * 60, h.maxSleep);
    const moodAvg = h.avgMood === null ? 'No check-ins yet' : `Average: ${moodLabel(Math.round(h.avgMood))} (${h.moodDays} ${h.moodDays === 1 ? 'day' : 'days'})`;
    const wAvg = h.avgWater === null ? 'Nothing logged' : `Average: ${rounded(h.avgWater)} glasses`;
    const sAvg = h.avgSleep === null ? 'Nothing logged' : `Average: ${fmtSleep(Math.round(h.avgSleep))}`;
    const habs = h.habitStats.length ? `<div class="wb-chart"><div class="wb-chart__head"><h4>Habits</h4><span>${n} days</span></div><ul class="wb-habstats">${h.habitStats.map((s) => `<li><div class="wb-habstats__top"><strong>${esc(s.name)}</strong><span>${s.done}/${s.of} days${s.streak > 1 ? ` · ${s.streak}-day streak` : ''}</span></div><div class="wb-dots" role="img" aria-label="${esc(`${s.name}: done ${s.done} of the last ${n} days`)}" style="--n:${n}">${s.dots.map((d) => `<i class="${d ? 'is-on' : ''}"></i>`).join('')}</div></li>`).join('')}</ul></div>` : '';
    return `<section class="section" aria-labelledby="wb-h-hist"><div class="section__head"><h2 id="wb-h-hist">Your progress</h2></div>${seg}
      <div class="card wb-hist">
        <p class="wb-hist__lead">${plural(h.loggedDays, 'day', 'days')} logged in the last ${n}.</p>
        ${chart('mood', 'Mood', h, h.days.map((r) => r.mood), 5, 0, { text: moodAvg, fmt: (v) => moodLabel(v) })}
        ${chart('water', 'Water', h, h.days.map((r) => r.water), wMax, Math.round((waterGoal() / wMax) * 100), { text: wAvg, fmt: (v) => `${v} glasses` })}
        ${chart('sleep', 'Sleep', h, h.days.map((r) => r.sleep || 0), sMax, Math.round((sleepGoalH() * 60 / sMax) * 100), { text: sAvg, fmt: (v) => fmtSleep(v) })}
        ${habs}
      </div></section>`;
  }

  function render(host) {
    if (rt.isPage()) { host.innerHTML = rt.page(); return; }
    const day = todayStr();
    const t = todayView(col(), day);
    const hs = habits(col());
    const goal = waterGoal();
    const glasses = Array.from({ length: Math.max(goal, t.water) }, (_, i) => `<i class="${i < t.water ? 'is-on' : ''}"></i>`).join('');
    const moodRow = MOODS.map(([v, label, face]) => `<button type="button" class="wb-mood${t.mood === v ? ' is-on' : ''}" data-action="wb-mood" data-v="${v}" aria-pressed="${t.mood === v}" aria-label="${label}"><span aria-hidden="true">${face}</span><small>${label}</small></button>`).join('');
    const habitRows = hs.map((h) => `<li class="wb-habit" data-id="${esc(h.id)}"><button type="button" class="check" role="checkbox" aria-checked="${t.habitsDone.has(h.id)}" data-action="wb-habit" aria-label="${t.habitsDone.has(h.id) ? 'Untick' : 'Tick'}: ${esc(h.text)}">${icon('check')}</button><button type="button" class="wb-habit__name" data-action="wb-habit-edit" aria-label="Edit ${esc(h.text)}">${esc(h.text)}</button></li>`).join('');
    const starters = !hs.length ? `<div class="hh-starters">${HABIT_STARTERS.slice(0, 4).map((s) => `<button type="button" class="chip" data-action="wb-habit-new" data-name="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : '';
    const nts = notes(col());
    const noteList = nts.length ? `<ul class="wb-notes">${nts.slice(0, 20).map((n) => `<li data-id="${esc(n.id)}"><button type="button" data-action="wb-note-edit" aria-label="Edit note from ${esc(fmtDay(n.day, { day: 'numeric', month: 'short' }))}"><small>${esc(fmtDay(n.day, { weekday: 'short', day: 'numeric', month: 'short' }))}</small><span>${esc(n.text)}</span></button></li>`).join('')}</ul>${nts.length > 20 ? `<p class="fine">Showing your latest 20 notes.</p>` : ''}` : `<div class="card wb-empty"><p>A private place to jot down how things are going. Only you can see it.</p></div>`;
    host.innerHTML = `<div class="wb">
      ${rt.card()}
      <section class="card wb-today" aria-label="Today">
        <div class="wb-today__top"><span class="wb-ico">${icon('heart')}</span><div><h2>How are you today?</h2><p>${esc(fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div></div>
        <div class="wb-moods" role="group" aria-label="Mood">${moodRow}</div>
        <div class="wb-tiles">
          <div class="wb-tile" aria-label="Water">
            <div class="wb-tile__head"><strong>Water</strong><span>${t.water} / ${goal}</span></div>
            <div class="wb-glasses" aria-hidden="true">${glasses}</div>
            <div class="wb-stepper"><button type="button" class="btn btn--ghost" data-action="wb-water" data-d="-1" aria-label="One glass less"${t.water ? '' : ' disabled'}>−</button><button type="button" class="btn btn--primary" data-action="wb-water" data-d="1" aria-label="One more glass">+ Glass</button></div>
          </div>
          <div class="wb-tile" aria-label="Sleep">
            <div class="wb-tile__head"><strong>Sleep</strong><span>${t.sleep !== null && t.sleep > 0 ? esc(fmtSleep(t.sleep)) : 'Not logged'}</span></div>
            <p class="wb-tile__sub">${t.sleep ? `Goal ${sleepGoalH()}h` : 'Last night'}</p>
            <div class="wb-stepper"><button type="button" class="btn btn--primary" data-action="wb-sleep">${t.sleep ? 'Change' : 'Log sleep'}</button></div>
          </div>
        </div>
        <div class="wb-habits">
          <div class="wb-habits__head"><strong>Habits</strong><button type="button" class="chip-btn" data-action="wb-habit-new"${hs.length >= LIMITS.maxHabits ? ' disabled' : ''}>${icon('plus')}Add</button></div>
          ${hs.length ? `<ul class="wb-habitlist">${habitRows}</ul>` : `<p class="wb-muted">Small things you’d like to do most days.</p>${starters}`}
        </div>
      </section>
      ${historyHtml()}
      <section class="section" aria-labelledby="wb-h-notes"><div class="section__head"><h2 id="wb-h-notes">Notes</h2><button type="button" class="chip-btn" data-action="wb-note-new">${icon('plus')}Add</button></div>${noteList}</section>
      <div class="wb-foot"><button type="button" class="chip-btn" data-action="wb-targets">${icon('sliders')}Targets</button>
        <p class="fine">Just for you: private to your account and never sent to Daymate AI. DAYMATE doesn’t give medical advice and isn’t a medical tool.</p></div>
    </div>`;
  }
  DM.registerRoute('wellbeing', { render });

  /* ---- sheet ---- */
  const f = { hours: $('#wbHours'), mins: $('#wbMins'), name: $('#wbName'), text: $('#wbText'), wg: $('#wbWaterGoal'), sg: $('#wbSleepGoal') };
  f.hours.innerHTML = Array.from({ length: 17 }, (_, i) => `<option value="${i}">${i} h</option>`).join('');
  f.mins.innerHTML = [0, 15, 30, 45].map((m) => `<option value="${m}">${m} min</option>`).join('');
  const show = (id, on) => { $(id).hidden = !on; };
  const setErr = (m) => { $('#wbError').textContent = m || ''; };

  function open(mode, { id = '', name = '' } = {}) {
    const cur = id ? col().find((e) => e.id === id) : null;
    sheet = { mode, id: cur ? cur.id : '' };
    setErr('');
    show('#wbSleepField', mode === 'sleep'); show('#wbNameField', mode === 'habit'); show('#wbTextField', mode === 'note'); show('#wbTargetsField', mode === 'targets');
    let title = 'Sleep', save = 'Save', canDelete = false;
    if (mode === 'sleep') {
      const e = entryFor(col(), todayStr(), 'sleep'); const sp = splitSleep(e ? e.value : 450);
      f.hours.value = String(sp.h); f.mins.value = String(sp.m); canDelete = !!e; sheet.id = e ? e.id : '';
      $('#wbSleepLabel').textContent = 'How long did you sleep last night?';
    } else if (mode === 'habit') { title = cur ? 'Edit habit' : 'New habit'; f.name.value = cur ? cur.text : name; canDelete = !!cur; save = cur ? 'Save' : 'Add habit'; }
    else if (mode === 'note') { title = cur ? 'Edit note' : 'New note'; f.text.value = cur ? cur.text : ''; canDelete = !!cur; save = cur ? 'Save' : 'Add note'; }
    else { title = 'Your targets'; f.wg.value = String(waterGoal()); f.sg.value = String(sleepGoalH()); }
    $('#wbSheetTitle').textContent = title; $('#wbSave').textContent = save; $('#wbDelete').hidden = !canDelete;
    $('#wbDelete').textContent = mode === 'sleep' ? 'Clear' : 'Delete';
    Modal.open('m-wellbeing', { focus: mode === 'habit' ? '#wbName' : mode === 'note' ? '#wbText' : mode === 'targets' ? '#wbWaterGoal' : '#wbHours' });
  }
  const close = () => { Modal.close('m-wellbeing'); sheet = null; };

  form.addEventListener('submit', (e) => {
    e.preventDefault(); if (!sheet) return; setErr('');
    const { mode, id } = sheet;
    if (mode === 'sleep') {
      const mins = Number(f.hours.value) * 60 + Number(f.mins.value);
      if (!mins) { setErr('Pick how long you slept, or tap Clear.'); return; }
      setEntry('sleep', mins); close(); UI.toast(`Sleep saved: ${fmtSleep(mins)}`); return;
    }
    if (mode === 'habit') {
      const name = cleanText(f.name.value, LIMITS.habit);
      if (!name) { setErr('Give your habit a name.'); f.name.focus(); return; }
      if (id) Store.update('wellbeing', id, { text: name });
      else {
        if (habits(col()).length >= LIMITS.maxHabits) { setErr(`You can track up to ${LIMITS.maxHabits} habits.`); return; }
        if (habits(col()).some((h) => h.text.toLowerCase() === name.toLowerCase())) { setErr('You’re already tracking that.'); return; }
        const rec = normalise({ kind: 'habit_def', day: todayStr(), text: name }); Store.add('wellbeing', rec);
      }
      close(); return;
    }
    if (mode === 'note') {
      const text = cleanMultiline(f.text.value, LIMITS.note);
      if (!text) { setErr('Write something first.'); f.text.focus(); return; }
      if (id) Store.update('wellbeing', id, { text }); else Store.add('wellbeing', { kind: 'note', day: todayStr(), ref: '', value: 0, text });
      close(); UI.toast('Note saved'); return;
    }
    const wg = clampInt(f.wg.value, LIMITS.waterGoal, 0), sg = clampInt(f.sg.value, LIMITS.sleepGoal, 0);
    if (!wg || !sg) { setErr(`Water goal: ${LIMITS.waterGoal.join('–')} glasses. Sleep goal: ${LIMITS.sleepGoal.join('–')} hours.`); return; }
    setPref('wbWater', wg); setPref('wbSleep', sg); close(); DM.views.renderAll(); UI.toast('Targets saved');
  });

  const rerender = () => DM.views.renderAll();
  DM.registerActions({
    'wb-mood': (el) => { const v = Number(el.dataset.v); const cur = entryFor(col(), todayStr(), 'mood'); if (cur && cur.value === v) clearEntry('mood'); else setEntry('mood', v); },
    'wb-water': (el) => { const d = Number(el.dataset.d); const cur = entryFor(col(), todayStr(), 'water'); const v = Math.max(0, Math.min(LIMITS.maxWater, (cur ? cur.value : 0) + d)); if (v === 0) clearEntry('water'); else setEntry('water', v); },
    'wb-sleep': () => open('sleep'),
    'wb-sleep-quick': (el) => { f.hours.value = el.dataset.h; f.mins.value = '0'; },
    'wb-habit': (el) => {
      const id = (el.closest('[data-id]') || {}).dataset.id; if (!id) return;
      const cur = entryFor(col(), todayStr(), 'habit', id); if (cur) clearEntry('habit', id); else setEntry('habit', 1, id);
    },
    'wb-habit-new': (el) => open('habit', { name: el.dataset.name || '' }),
    'wb-habit-edit': (el) => open('habit', { id: (el.closest('[data-id]') || {}).dataset.id }),
    'wb-note-new': () => open('note'),
    'wb-note-edit': (el) => open('note', { id: (el.closest('[data-id]') || {}).dataset.id }),
    'wb-targets': () => open('targets'),
    'wb-range': (el) => { setPref('wbRange', Number(el.dataset.n) === 30 ? 30 : 7); rerender(); },
    'wb-delete': () => {
      if (!sheet) return; const { mode, id } = sheet;
      if (mode === 'sleep') { clearEntry('sleep'); close(); UI.toast('Sleep cleared'); return; }
      if (mode === 'note' && id) { const r = Store.remove('wellbeing', id); close(); if (r) UI.toast('Note deleted', { action: { label: 'Undo', fn: () => Store.restore('wellbeing', r.item, r.index) } }); return; }
      if (mode === 'habit' && id) {
        const removed = [];
        col().filter((e) => e.id === id || (e.kind === 'habit' && e.ref === id)).forEach((e) => { const r = Store.remove('wellbeing', e.id); if (r) removed.push(r); });
        close(); UI.toast('Habit deleted', { action: { label: 'Undo', fn: () => removed.reverse().forEach((r) => Store.restore('wellbeing', r.item, r.index)) } });
      }
    },
  });
}
