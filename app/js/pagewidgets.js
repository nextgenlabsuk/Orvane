/* ==========================================================================
   Hivora — rearrange every page, not just Home
   Planner, Money (each tab: Overview, Income, Bills, Budget), Wellbeing and Household get the same widget grid and
   the same editing as Home (press and hold, resize handles, drag and drop, keyboard), from grideditor.js.
   These pages rebuild their HTML on every render, so after each render this module groups the page's top-level
   blocks into widgets (<div class="hw-item" data-wid>) and the editor lays them out again. Nothing in the pages'
   own code changes; a block this file doesn't know stays with the widget above it, so nothing can go missing.
   Layouts are saved in Store.state.settings.personalisation.pages[page] (only when changed from the default),
   so they sync with the account like the Home layout. Default = the page exactly as it was.
   ========================================================================== */
import { createLogic } from './widgets-logic.js';
import { createGridEditor } from './grideditor.js';
import { readP } from './look.js';
import { routinesApi } from './routines.js';

const LIST = ['m', 'l'];
const ALL = ['s', 'm', 'l'];
/** sel: which of the page's top-level blocks belong to the widget. def: shown by default (every widget is). */
const PAGES = [
  { key: 'planner', name: 'Planner', view: 'planner', container: '.pl', noHold: '.pl-row[data-drag], .pl-jump__in',
    widgets: [
      { id: 'import', title: 'Import a calendar', desc: 'Bring in events from an .ics file', icon: 'calendar', sel: '.pl-import', sizes: ALL },
      { id: 'head', title: 'Date and view', desc: 'Day, week or month, and the date you’re looking at', icon: 'calendar', sel: '.pl-head', sizes: LIST },
      { id: 'cats', title: 'Category filter', desc: 'Show one category at a time', icon: 'list', sel: '.pl-cats', sizes: LIST },
      { id: 'cal', title: 'Week or month', desc: 'The week strip or month grid', icon: 'calendar', sel: '.pl-week, .pl-month', sizes: LIST },
      { id: 'day', title: 'Day list', desc: 'Everything on the chosen day', icon: 'list', sel: '.pl-day', sizes: LIST, tall: true },
      { id: 'dates', title: 'Important dates', desc: 'Key dates coming up', icon: 'bell', sel: '.pl-up', sizes: ALL, tall: true },
      { id: 'add', title: 'Add buttons', desc: 'Add a task, appointment or reminder', icon: 'plus', sel: '.pl-add', sizes: LIST },
    ] },
  { key: 'money-overview', name: 'Money overview', view: 'money', container: '.mn-page[data-tab="overview"]',
    settings: { pday: { label: 'Change your money month', action: 'mn-payday' } },
    widgets: [
      { id: 'month', title: 'Month switcher', desc: 'Move between money months', icon: 'calendar', sel: '.mn-month', sizes: LIST },
      { id: 'nudge', title: 'Payday tip', desc: 'Suggests starting your month on payday', icon: 'sparkles', sel: '.mn-nudge', sizes: LIST },
      { id: 'left', title: 'What’s left', desc: 'What’s left this month', icon: 'wallet', sel: '.mn-hero', sizes: ALL },
      { id: 'flow', title: 'Money in and out', desc: 'Pay, bills and spending', icon: 'chart', sel: '.mn-ov', sizes: LIST },
      { id: 'add', title: 'Add buttons', desc: 'Add pay or a bill', icon: 'plus', sel: '.mn-actions', sizes: LIST },
      { id: 'pday', title: 'Money month', desc: 'When your money month starts', icon: 'calendar', sel: '.mn-pdrow', sizes: LIST },
    ] },
  { key: 'money-income', name: 'Income', view: 'money', container: '.mn-page[data-tab="income"]',
    widgets: [
      { id: 'month', title: 'Month switcher', desc: 'Move between money months', icon: 'calendar', sel: '.mn-month', sizes: LIST },
      { id: 'sum', title: 'Income summary', desc: 'What’s expected this month', icon: 'wallet', sel: '.mn-sum', sizes: ALL },
      { id: 'add', title: 'Add pay', desc: 'Add wages, benefits or other income', icon: 'plus', sel: '.mn-actions', sizes: ALL },
      { id: 'pay', title: 'Your pay', desc: 'Everything that comes in', icon: 'list', sel: '.mn-sec--pay', sizes: LIST, tall: true },
      { id: 'landing', title: 'Landing this month', desc: 'When each payment lands', icon: 'calendar', sel: '.mn-sec--landing', sizes: LIST, tall: true },
    ] },
  { key: 'money-bills', name: 'Bills', view: 'money', container: '.mn-page[data-tab="bills"]',
    widgets: [
      { id: 'sum', title: 'Bills summary', desc: 'Still to pay and paid so far', icon: 'wallet', sel: '.mn-sum', sizes: ALL },
      { id: 'add', title: 'Add a bill', desc: 'The Add a bill button', icon: 'plus', sel: '.mn-actions', sizes: ALL },
      { id: 'overdue', title: 'Overdue', desc: 'Bills past their date', icon: 'bell', sel: '.mn-sec--overdue', sizes: LIST, tall: true },
      { id: 'soon', title: 'Due in the next 7 days', desc: 'Bills due soon', icon: 'calendar', sel: '.mn-sec--soon', sizes: LIST, tall: true },
      { id: 'later', title: 'Later', desc: 'Bills due later', icon: 'calendar', sel: '.mn-sec--later', sizes: LIST, tall: true },
      { id: 'paid', title: 'Paid recently', desc: 'Bills you’ve paid', icon: 'check', sel: '.mn-sec--paid', sizes: LIST, tall: true },
    ] },
  { key: 'money-budget', name: 'Budget', view: 'money', container: '.mn-page[data-tab="budget"]',
    widgets: [
      { id: 'month', title: 'Month switcher', desc: 'Move between money months', icon: 'calendar', sel: '.mn-month', sizes: LIST },
      { id: 'sum', title: 'Budget summary', desc: 'Spent and left to spend', icon: 'wallet', sel: '.mn-sum', sizes: ALL },
      { id: 'add', title: 'Add spending', desc: 'The Add spending button', icon: 'plus', sel: '.mn-actions', sizes: ALL },
      { id: 'cats', title: 'Categories', desc: 'Your budget by category', icon: 'chart', sel: '.mn-sec--cats', sizes: LIST, tall: true },
      { id: 'spend', title: 'Spending', desc: 'What you’ve logged this month', icon: 'list', sel: '.mn-sec--spend', sizes: LIST, tall: true },
    ] },
  { key: 'wellbeing', name: 'Wellbeing', view: 'wellbeing', container: '.wb', pinEnd: '.wb-foot', page: () => !(routinesApi && routinesApi.isPage()),
    settings: { today: { label: 'Wellbeing targets', action: 'wb-targets' }, routines: { label: 'Manage routines', hash: '#/wellbeing/routines' } },
    widgets: [
      { id: 'routines', title: 'Routines', desc: 'Today’s routines, step by step', icon: 'list', sel: '.rt-card', sizes: LIST, tall: true },
      { id: 'today', title: 'Today', desc: 'Mood, water, sleep and habits', icon: 'heart', sel: '.wb-today', sizes: LIST },
      { id: 'progress', title: 'Your progress', desc: 'Charts of the last few weeks', icon: 'chart', sel: '[aria-labelledby="wb-h-hist"]', sizes: LIST },
      { id: 'notes', title: 'Notes', desc: 'Your private wellbeing notes', icon: 'list', sel: '[aria-labelledby="wb-h-notes"]', sizes: LIST, tall: true },
    ] },
  { key: 'household', name: 'Household', view: 'household', container: '.hh', pinEnd: '.group-title, .features',
    widgets: [
      { id: 'overview', title: 'Your home', desc: 'Chores due, dates and the shopping list', icon: 'home', sel: '.hh-over', sizes: LIST },
      { id: 'meals', title: 'Meals', desc: 'Breakfast, lunch and dinner for the week', icon: 'calendar', sel: '.hh-meals', sizes: LIST, tall: true },
      { id: 'chores', title: 'Chores', desc: 'Recurring jobs', icon: 'check', sel: '[aria-labelledby="hh-h-chore"]', sizes: LIST, tall: true },
      { id: 'dates', title: 'Key dates', desc: 'MOTs, renewals, birthdays', icon: 'calendar', sel: '[aria-labelledby="hh-h-date"]', sizes: LIST, tall: true },
      { id: 'notes', title: 'Home notes', desc: 'Bin days, wifi, handy numbers', icon: 'list', sel: '[aria-labelledby="hh-h-note"]', sizes: LIST, tall: true },
      { id: 'display', title: 'Kitchen display', desc: 'Your day on a kitchen tablet, laptop or TV', icon: 'device', sel: '.hh-kd', sizes: LIST },
    ] },
];
PAGES.forEach((p) => { p.widgets.forEach((w) => { w.def = true; }); p.logic = createLogic(p.widgets); });
/** For tests and Settings: the pages that can be rearranged, and their widgets. */
export const PAGE_DEFS = PAGES.map((p) => ({ key: p.key, name: p.name, view: p.view, widgets: p.widgets.map((w) => ({ ...w })) }));

const savedPages = (DM) => { const p = readP(DM).pages; return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; };

export function initPageWidgets(DM) {
  const { Store } = DM;
  const { icon } = DM.helpers;
  const eds = {};

  /** Group the page's top-level blocks into widget wrappers. Safe to call after every render. */
  function wrap(def) {
    const view = document.getElementById(`view-${def.view}`); const c = view && view.querySelector(def.container);
    if (!c || (def.page && !def.page())) return null;
    if (c.dataset.pw === def.key) return c;                         // already done for this render
    c.dataset.pw = def.key; c.classList.add('pw');
    const kids = [...c.children]; const wraps = []; const byId = {}; let last = null; const lead = []; const tail = [];
    kids.forEach((k) => {
      if (def.pinEnd && k.matches(def.pinEnd)) { tail.push(k); return; }
      const w = def.widgets.find((x) => k.matches(x.sel));
      if (w) {
        let wr = byId[w.id]; if (!wr) { wr = document.createElement('div'); wr.className = 'hw-item'; wr.dataset.wid = w.id; byId[w.id] = wr; wraps.push(wr); lead.splice(0).forEach((x) => wr.appendChild(x)); }
        wr.appendChild(k); last = wr; return;
      }
      if (last) last.appendChild(k); else lead.push(k);                // a block this file doesn't know stays with its neighbour
    });
    if (!wraps.length) { c.dataset.pw = ''; c.classList.remove('pw'); return null; }
    lead.forEach((x) => wraps[0].insertBefore(x, wraps[0].firstChild));
    const tools = document.createElement('div'); tools.className = 'hw-tools';
    tools.innerHTML = `<button type="button" class="chip-btn" data-action="pw-edit" data-page="${def.key}">${icon('sliders')}Customise ${def.name}</button>`;
    c.textContent = ''; c.appendChild(tools); wraps.forEach((w) => c.appendChild(w));
    if (tail.length) { const t = document.createElement('div'); t.className = 'pw-tail'; tail.forEach((x) => t.appendChild(x)); c.appendChild(t); }
    return c;
  }

  PAGES.forEach((def) => {
    const host = () => { const view = document.getElementById(`view-${def.view}`); const c = view && view.querySelector(def.container); return c && c.dataset.pw === def.key ? c : null; };
    eds[def.key] = createGridEditor(DM, {
      name: def.name, logic: def.logic, host, route: () => DM.route === def.view && (!def.page || def.page()),
      tail: () => { const h = host(); return h && h.querySelector(':scope > .pw-tail'); },
      load: () => savedPages(DM)[def.key], save: (l) => persist(def, l), savedToast: `${def.name} layout saved`,
      noHold: def.noHold, settings: def.settings,
      always: (id) => !!def.logic.meta(id),
      libraryHint: 'Hidden blocks come back here. Blocks with nothing to show right now (for example, no overdue bills) stay out of the way until they do.',
    });
    eds[def.key].load();
  });

  function persist(def, l) {
    const p = { ...readP(DM) }; const pages = { ...savedPages(DM) };
    if (def.logic.isDefaultLayout(l)) delete pages[def.key];
    else { pages[def.key] = { order: l.order, hidden: l.hidden, sizes: l.sizes }; if (l.tall && l.tall.length) pages[def.key].tall = l.tall; }
    if (Object.keys(pages).length) p.pages = pages; else delete p.pages;
    Store.setSettings({ personalisation: p });
  }

  /** After every render: group the showing page and lay it out. If the page being edited went away (a tab change), stop editing. */
  function after() {
    PAGES.forEach((def) => {
      const ed = eds[def.key];
      if (DM.route === def.view && wrap(def)) ed.apply();
      else if (ed.isEditing()) ed.leave('Changes discarded');
    });
  }
  DM.onRender(after);

  let lastSig = JSON.stringify(savedPages(DM));
  Store.subscribe(() => { const sig = JSON.stringify(savedPages(DM)); if (sig === lastSig) return; lastSig = sig; PAGES.forEach((def) => { if (!eds[def.key].isEditing()) eds[def.key].load(); }); after(); });
  window.addEventListener('daymate:pages-reset', () => { PAGES.forEach((def) => { eds[def.key].load(); }); after(); });

  DM.registerActions({
    'pw-edit': (el) => { const ed = eds[el.dataset.page]; if (ed) ed.enter(); },
    'pw-reset': async (el) => {
      const def = PAGES.find((p) => p.key === el.dataset.page); if (!def) return;
      const yes = await DM.confirmDialog({ title: `Reset the ${def.name} layout?`, message: 'Everything goes back to its usual order and size, and hidden blocks come back.', okLabel: 'Reset layout' }); if (!yes) return;
      eds[def.key].setSaved(def.logic.defaultLayout()); window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'layout' } })); DM.UI.toast(`${def.name} layout reset`);
    },
  });
  after();
}

/** Settings › Personalisation: which pages have their own layout, and a reset for each. */
export function pagesSettingsHtml(DM) {
  const { esc, icon } = DM.helpers; const saved = savedPages(DM);
  const rows = PAGES.filter((p) => saved[p.key]).map((p) => `<button type="button" class="row" data-action="pw-reset" data-page="${p.key}"><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>${esc(p.name)}</strong><small>Rearranged. Tap to reset</small></span></button>`).join('');
  return `<h3 class="group-title">Page layouts</h3>
    <p class="field__hint">Press and hold anything on Planner, Money, Wellbeing or Household to resize, move or hide it, just like Home.${rows ? '' : ' Every page is using its usual layout.'}</p>
    ${rows ? `<div class="rows">${rows}</div>` : ''}`;
}
