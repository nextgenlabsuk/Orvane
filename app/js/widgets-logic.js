/* ==========================================================================
   DAYMATE — Home dashboard layout: pure logic (no DOM, no storage; tests/widgets_logic_test.mjs)
   A layout is { order: [every widget id, in display order], hidden: [ids], sizes: { id: 's'|'m'|'l' } }.
   Only widgets that show real DAYMATE data are in the registry. Widgets for features that don't exist yet
   (health & activity, a daily AI briefing, a month calendar) are deliberately not listed.
   ========================================================================== */
export const SIZES = ['s', 'm', 'l'];
export const SIZE_LABEL = { s: 'Small', m: 'Medium', l: 'Large' };

/** icon names come from the sprite in index.html. `sizes` lists the sizes a widget really supports (it changes how much it shows). */
export const WIDGETS = [
  { id: 'overview',  title: 'Daily overview',    desc: 'Today at a glance: progress, what’s left and reminders', icon: 'sparkles', def: true },
  { id: 'weather',   title: 'Weather',           desc: 'Today’s forecast for your saved location', icon: 'target', def: true, legacy: 'showWeather' },
  { id: 'quick',     title: 'Quick actions',     desc: 'Add a task, a reminder, shopping or open the planner', icon: 'plus', def: true },
  { id: 'ask',       title: 'Ask Daymate AI',    desc: 'Open the assistant from Home', icon: 'sparkles', def: true },
  { id: 'schedule',  title: 'Today’s appointments', desc: 'A timeline of today with “next up”', icon: 'calendar', def: true, legacy: 'showSchedule', sizes: ['s', 'm', 'l'] },
  { id: 'tasks',     title: 'Tasks',             desc: 'Your task list with filters', icon: 'list', def: true },
  { id: 'upcoming',  title: 'Upcoming reminders', desc: 'Reminders and appointments coming up', icon: 'bell', def: true },
  { id: 'shopping',  title: 'Shopping list',     desc: 'What’s left to buy', icon: 'basket', def: true, legacy: 'showShopping', sizes: ['s', 'm', 'l'] },
  { id: 'summary',   title: 'Daily summary',     desc: 'A short summary of your day', icon: 'chart', def: true },
  { id: 'household', title: 'Household',         desc: 'Chores due, next key date and notes count', icon: 'home', def: false, sizes: ['m', 'l'] },
  { id: 'wellbeing', title: 'Wellbeing',         desc: 'Log today’s mood and water in one tap', icon: 'heart', def: false, sizes: ['m', 'l'] },
  { id: 'routines',  title: 'Daily routines',    desc: 'Tick off today’s routines, step by step', icon: 'list', def: false },
  { id: 'notes',     title: 'Notes',             desc: 'Your latest household notes, in full', icon: 'list', def: false, sizes: ['m', 'l'] },
];
export const IDS = WIDGETS.map((w) => w.id);
export const meta = (id) => WIDGETS.find((w) => w.id === id) || null;
export const defaultSize = () => 'l';

export function defaultLayout() {
  return { order: IDS.slice(), hidden: WIDGETS.filter((w) => !w.def).map((w) => w.id), sizes: {} };
}
export function normaliseLayout(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const known = new Set(IDS); const seen = new Set(); const order = [];
  (Array.isArray(r.order) ? r.order : []).forEach((id) => { if (known.has(id) && !seen.has(id)) { seen.add(id); order.push(id); } });
  const d = defaultLayout(); const stored = Array.isArray(r.order) && r.order.length > 0;
  IDS.forEach((id) => { if (!seen.has(id)) { seen.add(id); order.push(id); } });                // a widget added in a later version appears at the end
  const hidden = new Set((Array.isArray(r.hidden) ? r.hidden : []).filter((id) => known.has(id)));
  if (!stored && !Array.isArray(r.hidden)) d.hidden.forEach((id) => hidden.add(id));
  else IDS.forEach((id) => { if (!(Array.isArray(r.order) && r.order.includes(id)) && !meta(id).def) hidden.add(id); });   // new widgets start hidden
  const sizes = {};
  if (r.sizes && typeof r.sizes === 'object') Object.keys(r.sizes).forEach((id) => { const m = meta(id); if (m && m.sizes && m.sizes.includes(r.sizes[id]) && r.sizes[id] !== defaultSize()) sizes[id] = r.sizes[id]; });
  return { order, hidden: order.filter((id) => hidden.has(id)), sizes };
}
export const sizeOf = (layout, id) => { const m = meta(id); const s = layout.sizes && layout.sizes[id]; return m && m.sizes && m.sizes.includes(s) ? s : defaultSize(); };
export const isHidden = (layout, id) => layout.hidden.includes(id);
export const visibleIds = (layout) => layout.order.filter((id) => !layout.hidden.includes(id));
export const hiddenIds = (layout) => layout.order.filter((id) => layout.hidden.includes(id));
export const isDefaultLayout = (layout) => JSON.stringify(normaliseLayout(layout)) === JSON.stringify(defaultLayout());

const clone = (l) => ({ order: l.order.slice(), hidden: l.hidden.slice(), sizes: { ...l.sizes } });
/** Swap with the neighbouring VISIBLE widget (hidden ones keep their place in the background order). */
export function move(layout, id, delta) {
  const vis = visibleIds(layout); const i = vis.indexOf(id); const j = i + delta;
  if (i < 0 || j < 0 || j >= vis.length) return layout;
  const l = clone(layout); const a = l.order.indexOf(id), b = l.order.indexOf(vis[j]);
  [l.order[a], l.order[b]] = [l.order[b], l.order[a]]; return l;
}
/** Put the visible widgets in this exact order (used after a drag). Hidden widgets keep their slots. */
export function setVisibleOrder(layout, ids) {
  const vis = visibleIds(layout); const want = ids.filter((x) => vis.includes(x)); if (want.length !== vis.length) return layout;
  const l = clone(layout); let k = 0; l.order = l.order.map((id) => (l.hidden.includes(id) ? id : want[k++])); return l;
}
export function hide(layout, id) { if (!meta(id) || layout.hidden.includes(id)) return layout; const l = clone(layout); l.hidden = l.order.filter((x) => x === id || l.hidden.includes(x)); return l; }
/** Restoring puts the widget at the end of what's shown. */
export function show(layout, id) {
  if (!meta(id) || !layout.hidden.includes(id)) return layout;
  const l = clone(layout); l.hidden = l.hidden.filter((x) => x !== id); l.order = l.order.filter((x) => x !== id);
  const last = l.order.reduce((n, x, i) => (l.hidden.includes(x) ? n : i), -1); l.order.splice(last + 1, 0, id); return l;
}
export function setSize(layout, id, size) {
  const m = meta(id); if (!m || !m.sizes || !m.sizes.includes(size)) return layout;
  const l = clone(layout); if (size === defaultSize()) delete l.sizes[id]; else l.sizes[id] = size; return l;
}
export const nextSize = (layout, id) => { const m = meta(id); if (!m || !m.sizes) return null; const i = m.sizes.indexOf(sizeOf(layout, id)); return m.sizes[(i + 1) % m.sizes.length]; };
