/* ==========================================================================
   Hivora — Home dashboard layout: pure logic (no DOM, no storage; tests/widgets_logic_test.mjs)
   A layout is { order: [every widget id, in display order], hidden: [ids], sizes: { id: 's'|'m'|'l' }, tall?: [ids] }.
   Grid (Android-style): the dashboard is a grid of 1, 2 or 4 columns depending on the width it has (colsFor).
     Small  = 1 column, compact content       Medium = 2 columns, compact (full width on a phone, but shorter)
     Large  = the full width, everything      Tall   = 2 rows high (widgets that list things)
   Widgets are placed in order, left to right, top to bottom, never going back to fill a hole (CSS grid's normal
   "sparse" flow; pack() below is the same algorithm so it can be tested). So nothing overlaps and the reading order
   is always the saved order. Older saved layouts have no `tall`; they normalise to "nothing tall".
   Only widgets that show real Hivora data are in the registry. Widgets for features that don't exist yet
   (health & activity, a daily AI briefing, a month calendar) are deliberately not listed.
   ========================================================================== */
export const SIZES = ['s', 'm', 'l'];
export const SIZE_LABEL = { s: 'Small', m: 'Medium', l: 'Large' };
const SPAN = { s: 1, m: 2 };

/** icon names come from the sprite in index.html. `sizes` lists the sizes a widget supports: its width on the grid and how much it shows.
 *  Small is only offered where the widget stays readable at one column. `tall` = it can be two rows high. */
export const WIDGETS = [
  { id: 'today',     title: 'Today',             desc: 'Your day at a glance: bills, plans, tea, shopping and stars', icon: 'bolt', def: true, first: true, sizes: ['m', 'l'] },
  { id: 'overview',  title: 'Daily overview',    desc: 'Today at a glance: progress, what’s left and reminders', icon: 'calendar-check', def: true, sizes: ['m', 'l'] },
  { id: 'weather',   title: 'Weather',           desc: 'Today’s forecast for your saved location', icon: 'sun', def: true, legacy: 'showWeather', sizes: ['s', 'm', 'l'] },
  { id: 'quick',     title: 'Quick actions',     desc: 'Add a task, a reminder, shopping or open the planner', icon: 'plus', def: true, sizes: ['m', 'l'] },
  { id: 'ask',       title: 'Ask Hivora AI',    desc: 'Open the assistant from Home', icon: 'sparkles', def: true, sizes: ['m', 'l'] },
  { id: 'schedule',  title: 'Today’s appointments', desc: 'A timeline of today with “next up”', icon: 'calendar', def: true, legacy: 'showSchedule', sizes: ['s', 'm', 'l'], tall: true },
  { id: 'tasks',     title: 'Tasks',             desc: 'Your task list with filters', icon: 'list', def: true, sizes: ['m', 'l'], tall: true },
  { id: 'upcoming',  title: 'Upcoming reminders', desc: 'Reminders and appointments coming up', icon: 'bell', def: true, sizes: ['m', 'l'], tall: true },
  { id: 'shopping',  title: 'Shopping list',     desc: 'What’s left to buy', icon: 'basket', def: true, legacy: 'showShopping', sizes: ['s', 'm', 'l'], tall: true },
  { id: 'summary',   title: 'Daily summary',     desc: 'A short summary of your day', icon: 'chart', def: true, sizes: ['m', 'l'] },
  { id: 'household', title: 'Household',         desc: 'Chores due, next key date and notes count', icon: 'sofa', def: false, sizes: ['s', 'm', 'l'], tall: true },
  { id: 'wellbeing', title: 'Wellbeing',         desc: 'Log today’s mood and water in one tap', icon: 'heart', def: false, sizes: ['m', 'l'] },
  { id: 'routines',  title: 'Daily routines',    desc: 'Tick off today’s routines, step by step', icon: 'repeat', def: false, sizes: ['m', 'l'], tall: true },
  { id: 'notes',     title: 'Notes',             desc: 'Your latest household notes, in full', icon: 'pencil', def: false, sizes: ['s', 'm', 'l'], tall: true },
];
/** Columns for a dashboard this many CSS pixels wide. One column below 300px (iPhone SE and zoomed-in text): nothing gets too narrow to read. */
export const colsFor = (width) => (width >= 720 ? 4 : width >= 300 ? 2 : 1);

/** All the layout rules for one set of widgets (Home, or any other page). Every page gets the same grid, sizes and moves. */
export function createLogic(WIDGETS, opts = {}) {
  const compactMedium = !!opts.compactMedium;   // Home (0.65.0): Medium is a compact look, so it's a real choice even when as wide as Large
  const IDS = WIDGETS.map((w) => w.id);
  const meta = (id) => WIDGETS.find((w) => w.id === id) || null;
  const defaultSize = () => 'l';

  function defaultLayout() {
    return { order: IDS.slice(), hidden: WIDGETS.filter((w) => !w.def).map((w) => w.id), sizes: {} };
  }
  function normaliseLayout(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const known = new Set(IDS); const seen = new Set(); const order = [];
    (Array.isArray(r.order) ? r.order : []).forEach((id) => { if (known.has(id) && !seen.has(id)) { seen.add(id); order.push(id); } });
    const d = defaultLayout(); const stored = Array.isArray(r.order) && r.order.length > 0;
    IDS.forEach((id) => { if (!seen.has(id)) { seen.add(id); order.push(id); } });                // a widget added in a later version appears at the end
    const hidden = new Set((Array.isArray(r.hidden) ? r.hidden : []).filter((id) => known.has(id)));
    if (!stored && !Array.isArray(r.hidden)) d.hidden.forEach((id) => hidden.add(id));
    else IDS.forEach((id) => { if (!(Array.isArray(r.order) && r.order.includes(id)) && !meta(id).def) hidden.add(id); });   // new widgets start hidden
    // 0.61.0: a widget marked `first` (the Today card) goes to the top of a saved layout that has never seen it, shown.
    if (stored) WIDGETS.filter((w) => w.first && !r.order.includes(w.id)).reverse().forEach((w) => { order.splice(order.indexOf(w.id), 1); order.unshift(w.id); hidden.delete(w.id); });
    const sizes = {};
    if (r.sizes && typeof r.sizes === 'object') Object.keys(r.sizes).forEach((id) => { const m = meta(id); if (m && m.sizes && m.sizes.includes(r.sizes[id]) && r.sizes[id] !== defaultSize()) sizes[id] = r.sizes[id]; });
    const tall = new Set((Array.isArray(r.tall) ? r.tall : []).filter((id) => meta(id) && meta(id).tall));
    const out = { order, hidden: order.filter((id) => hidden.has(id)), sizes };
    if (tall.size) out.tall = order.filter((id) => tall.has(id));
    return out;
  }
  const sizeOf = (layout, id) => { const m = meta(id); const s = layout.sizes && layout.sizes[id]; return m && m.sizes && m.sizes.includes(s) ? s : defaultSize(); };
  const isHidden = (layout, id) => layout.hidden.includes(id);
  const visibleIds = (layout) => layout.order.filter((id) => !layout.hidden.includes(id));
  const hiddenIds = (layout) => layout.order.filter((id) => layout.hidden.includes(id));
  const isDefaultLayout = (layout) => JSON.stringify(normaliseLayout(layout)) === JSON.stringify(defaultLayout());

  const clone = (l) => { const c = { order: l.order.slice(), hidden: l.hidden.slice(), sizes: { ...l.sizes } }; if (l.tall && l.tall.length) c.tall = l.tall.slice(); return c; };
  const isTall = (layout, id) => !!(layout.tall && layout.tall.includes(id) && meta(id) && meta(id).tall);
  /** Swap with the neighbouring VISIBLE widget (hidden ones keep their place in the background order). */
  function move(layout, id, delta) {
    const vis = visibleIds(layout); const i = vis.indexOf(id); const j = i + delta;
    if (i < 0 || j < 0 || j >= vis.length) return layout;
    const l = clone(layout); const a = l.order.indexOf(id), b = l.order.indexOf(vis[j]);
    [l.order[a], l.order[b]] = [l.order[b], l.order[a]]; return l;
  }
  /** Put the visible widgets in this exact order (used after a drag). Hidden widgets keep their slots. */
  function setVisibleOrder(layout, ids) {
    const vis = visibleIds(layout); const want = ids.filter((x) => vis.includes(x)); if (want.length !== vis.length) return layout;
    const l = clone(layout); let k = 0; l.order = l.order.map((id) => (l.hidden.includes(id) ? id : want[k++])); return l;
  }
  function hide(layout, id) { if (!meta(id) || layout.hidden.includes(id)) return layout; const l = clone(layout); l.hidden = l.order.filter((x) => x === id || l.hidden.includes(x)); return l; }
  /** Restoring puts the widget at the end of what's shown. */
  function show(layout, id) {
    if (!meta(id) || !layout.hidden.includes(id)) return layout;
    const l = clone(layout); l.hidden = l.hidden.filter((x) => x !== id); l.order = l.order.filter((x) => x !== id);
    const last = l.order.reduce((n, x, i) => (l.hidden.includes(x) ? n : i), -1); l.order.splice(last + 1, 0, id); return l;
  }
  function setSize(layout, id, size) {
    const m = meta(id); if (!m || !m.sizes || !m.sizes.includes(size)) return layout;
    const l = clone(layout); if (size === defaultSize()) delete l.sizes[id]; else l.sizes[id] = size; return l;
  }
  /** The next size round. With `cols`, only sizes that look different on that grid (null if there is just one). */
  const nextSize = (layout, id, cols) => {
    if (cols) { const ch = widthChoices(layout, id, cols); if (ch.length < 2) return null; const i = ch.findIndex((c) => c.size === shownSize(layout, id, cols)); return ch[(i + 1) % ch.length].size; }
    const m = meta(id); if (!m || !m.sizes) return null; const i = m.sizes.indexOf(sizeOf(layout, id)); return m.sizes[(i + 1) % m.sizes.length]; };
  function setTall(layout, id, on) {
    const m = meta(id); if (!m || !m.tall || isTall(layout, id) === !!on) return layout;
    const l = clone(layout); const t = new Set(l.tall || []); if (on) t.add(id); else t.delete(id);
    if (t.size) l.tall = l.order.filter((x) => t.has(x)); else delete l.tall; return l;
  }
  /** One size smaller / larger than now (null at the end of the range). */
  function stepSize(layout, id, delta, cols) {
    if (cols) { const ch = widthChoices(layout, id, cols); const i = ch.findIndex((c) => c.size === shownSize(layout, id, cols)) + delta; return i >= 0 && i < ch.length ? ch[i].size : null; }
    const m = meta(id); if (!m || !m.sizes) return null; const i = m.sizes.indexOf(sizeOf(layout, id)) + delta;
    return i >= 0 && i < m.sizes.length ? m.sizes[i] : null;
  }

  /* ---- the grid ---- */
  /** Grid cells a widget covers: { w: columns, h: rows }. */
  function spanOf(layout, id, cols) {
    const s = sizeOf(layout, id); const c = Math.max(1, cols | 0);
    return { w: s === 'l' ? c : Math.min(SPAN[s] || c, c), h: isTall(layout, id) ? 2 : 1 };
  }
  /** The sizes that really look different on a grid of `cols` columns, narrowest first: [{ size, w }].
      On a phone (2 columns) Medium and Large are both full width, so only one of them is offered; on a very narrow
      screen (1 column) every size is the same and there is nothing to choose. Where sizes tie, the largest names it. */
  function widthChoices(layout, id, cols) {
    const m = meta(id); if (!m || !m.sizes) return [];
    const out = [];
    ['s', 'm', 'l'].filter((s) => m.sizes.includes(s)).forEach((s) => {
      const w = spanOf({ ...layout, sizes: { ...layout.sizes, [id]: s } }, id, cols).w; const prev = out[out.length - 1];
      if (prev && prev.w === w && (prev.size === 's' || !compactMedium)) out.pop();   // same width, same look: the larger size names it
      out.push({ size: s, w });
    });
    return out;
  }
  /** The size name to show for a widget on this grid. */
  const shownSize = (layout, id, cols) => { const s = sizeOf(layout, id); const ch = widthChoices(layout, id, cols); if (ch.some((c) => c.size === s)) return s; const w = spanOf(layout, id, cols).w; const c = ch.find((x) => x.w === w); return c ? c.size : s; };
  /** "2 × 1" style label of what a widget covers on this grid. */
  const dimsLabel = (layout, id, cols) => { const d = spanOf(layout, id, cols); return `${d.w} × ${d.h}`; };
  /** The size whose width is closest to `wantCols` columns (used while dragging a resize handle). Ties keep the current size. */
  function fitSize(layout, id, wantCols, cols) {
    const m = meta(id); if (!m || !m.sizes) return null; const cur = sizeOf(layout, id);
    const w = (s) => spanOf({ ...layout, sizes: { ...layout.sizes, [id]: s } }, id, cols).w;
    let best = cur; let bestD = Math.abs(w(cur) - wantCols);
    m.sizes.forEach((s) => { const d = Math.abs(w(s) - wantCols); if (d < bestD) { best = s; bestD = d; } });
    return best;
  }
  /** Where each visible widget lands: [{ id, col, row, w, h }] (0-based). Same rules as CSS grid auto-placement (sparse, row by row). */
  function pack(layout, cols, ids = visibleIds(layout)) {
    const c = Math.max(1, cols | 0); const busy = []; const used = (r, k) => !!(busy[r] && busy[r][k]);
    const out = []; let cr = 0, cc = 0;
    ids.forEach((id) => {
      const { w, h } = spanOf(layout, id, c); let r = cr, k = cc;
      for (;;) {
        if (k + w > c) { r++; k = 0; continue; }
        let free = true; for (let y = r; y < r + h && free; y++) for (let x = k; x < k + w; x++) if (used(y, x)) { free = false; break; }
        if (free) break; k++;
      }
      for (let y = r; y < r + h; y++) { busy[y] = busy[y] || []; for (let x = k; x < k + w; x++) busy[y][x] = true; }
      out.push({ id, col: k, row: r, w, h }); cr = r; cc = k + w;
    });
    return out;
  }
  /** Move one visible widget to a new place in the visible order (used by drag and drop). */
  function moveTo(layout, id, index) {
    const vis = visibleIds(layout); const i = vis.indexOf(id); if (i < 0) return layout;
    const j = Math.max(0, Math.min(vis.length - 1, index | 0)); if (i === j) return layout;
    const next = vis.filter((x) => x !== id); next.splice(j, 0, id); return setVisibleOrder(layout, next);
  }
  return { WIDGETS, IDS, meta, defaultSize, defaultLayout, normaliseLayout, sizeOf, isHidden, visibleIds, hiddenIds, isDefaultLayout, isTall, move, setVisibleOrder, hide, show, setSize, nextSize, setTall, stepSize, spanOf, dimsLabel, fitSize, pack, moveTo, widthChoices, shownSize };
}

/* Home */
const HOME = createLogic(WIDGETS, { compactMedium: true });
/** Starter layouts (0.37.0): one tap in Settings › Personalisation gives Home a sensible shape. Each is an ordinary layout,
 *  so it can be edited afterwards like any other. Anything not listed in `order` is hidden. */
export const STARTERS = [
  { id: 'parent', name: 'Busy parent', desc: 'Today, the school run, chores and the shopping list up front',
    order: ['today', 'overview', 'quick', 'schedule', 'tasks', 'shopping', 'household', 'upcoming', 'weather'], sizes: { shopping: 'm', household: 'm' }, tall: ['tasks'] },
  { id: 'wellbeing', name: 'Look after me', desc: 'Mood, water and routines first, then your day',
    order: ['today', 'overview', 'wellbeing', 'routines', 'tasks', 'upcoming', 'weather', 'ask'], sizes: { weather: 'm' } },
  { id: 'minimal', name: 'Just the essentials', desc: 'Your day at a glance, your tasks and what’s coming up. Nothing else',
    order: ['today', 'overview', 'tasks', 'upcoming'], sizes: {} },
];
export function starterLayout(id) {
  const st = STARTERS.find((x) => x.id === id); if (!st) return null;
  const rest = WIDGETS.map((w) => w.id).filter((w) => !st.order.includes(w));
  return HOME.normaliseLayout({ order: [...st.order, ...rest], hidden: rest, sizes: st.sizes, tall: st.tall || [] });
}
export const { IDS, meta, defaultSize, defaultLayout, normaliseLayout, sizeOf, isHidden, visibleIds, hiddenIds, isDefaultLayout, isTall, move, setVisibleOrder, hide, show, setSize, nextSize, setTall, stepSize, spanOf, dimsLabel, fitSize, pack, moveTo, widthChoices, shownSize } = HOME;
