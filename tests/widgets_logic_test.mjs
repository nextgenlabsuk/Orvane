import * as W from '../app/js/widgets-logic.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const vis = (l) => W.visibleIds(l).join(',');

// registry: only widgets that show real data; nothing pretending to be a feature that doesn't exist
const ids = W.WIDGETS.map((w) => w.id);
['overview', 'weather', 'quick', 'ask', 'schedule', 'tasks', 'upcoming', 'shopping', 'summary', 'household', 'wellbeing', 'routines', 'notes'].forEach((id) => ok(ids.includes(id), `has ${id}`));
['health', 'activity', 'calendar', 'briefing', 'fitness'].forEach((id) => ok(!ids.includes(id), `does not fake ${id}`));
ok(new Set(ids).size === ids.length, 'unique ids'); ok(W.WIDGETS.every((w) => w.title && w.desc && w.icon), 'every widget is described');
// the default layout is exactly how Home has always been ordered; the new widgets start hidden so nothing changes for existing users
eq(vis(W.defaultLayout()), 'today,overview,weather,quick,ask,schedule,tasks,upcoming,shopping,summary', 'default order = today’s Home');
eq(W.defaultLayout().hidden, ['household', 'wellbeing', 'routines', 'notes'], 'new widgets hidden by default');
eq(W.normaliseLayout(null), W.defaultLayout(), 'null → default'); eq(W.normaliseLayout({}), W.defaultLayout(), '{} → default'); eq(W.normaliseLayout('x'), W.defaultLayout(), 'junk → default');
ok(W.isDefaultLayout(W.defaultLayout()) && W.isDefaultLayout(null), 'isDefaultLayout');

// normalising: unknown ids, duplicates and missing widgets are repaired
let l = W.normaliseLayout({ order: ['tasks', 'tasks', 'bogus', 'overview'], hidden: ['bogus', 'overview'], sizes: { schedule: 'm', tasks: 'm', shopping: 'xl', bogus: 's' } });
eq(l.order.slice(0, 3), ['today', 'tasks', 'overview'], 'kept stored order (Today card put first), dropped dupes + unknowns'); ok(l.order.length === ids.length && new Set(l.order).size === ids.length, 'every widget present exactly once');
ok(l.hidden.includes('overview') && !l.hidden.includes('bogus'), 'hidden filtered'); ok(['household', 'wellbeing', 'routines', 'notes'].every((id) => l.hidden.includes(id)), 'widgets missing from a stored layout start hidden');
ok(l.sizes.schedule === 'm' && l.sizes.tasks === 'm' && !l.sizes.shopping && !l.sizes.bogus, 'only valid sizes for widgets that support them');
// a later version adding a widget: it appears at the end, visible only if it's a default widget
const old = { order: ids.filter((x) => x !== 'notes'), hidden: [], sizes: {} }; l = W.normaliseLayout(old); eq(l.order[l.order.length - 1], 'notes', 'new widget goes last'); ok(W.isHidden(l, 'notes'), 'new optional widget starts hidden');

// move up/down among visible widgets (hidden ones are skipped)
l = W.defaultLayout();
l = W.move(l, 'tasks', -1); eq(vis(l).split(',').slice(5, 8), ['tasks', 'schedule', 'upcoming'], 'move up');
l = W.move(l, 'tasks', 1); l = W.move(l, 'tasks', 1); eq(vis(l).split(',').slice(5, 8), ['schedule', 'upcoming', 'tasks'], 'move down twice');
eq(W.move(W.defaultLayout(), 'today', -1), W.defaultLayout(), 'first can’t go up'); eq(W.move(W.defaultLayout(), 'summary', 1), W.defaultLayout(), 'last can’t go down'); eq(W.move(W.defaultLayout(), 'nope', 1), W.defaultLayout(), 'unknown id no-op');
l = W.hide(W.defaultLayout(), 'quick'); l = W.move(l, 'weather', 1); eq(vis(l).split(',').slice(1, 4), ['overview', 'ask', 'weather'], 'move skips a hidden widget');
const before = JSON.stringify(W.defaultLayout()); W.move(W.defaultLayout(), 'tasks', -1); eq(JSON.stringify(W.defaultLayout()), before, 'no mutation');

// hide / restore / add
l = W.hide(W.defaultLayout(), 'weather'); ok(W.isHidden(l, 'weather') && !vis(l).includes('weather'), 'hide'); eq(W.hide(l, 'weather'), l, 'hide twice no-op');
l = W.show(l, 'weather'); ok(!W.isHidden(l, 'weather') && W.visibleIds(l).pop() === 'weather', 'restore goes to the end of what is shown');
l = W.show(W.defaultLayout(), 'wellbeing'); l = W.show(l, 'notes'); eq(vis(l).split(',').slice(-3), ['summary', 'wellbeing', 'notes'], 'add widgets from the library, in order added');
eq(W.show(W.defaultLayout(), 'tasks'), W.defaultLayout(), 'showing a visible widget is a no-op'); eq(W.hiddenIds(W.defaultLayout()), ['household', 'wellbeing', 'routines', 'notes'], 'hiddenIds');

// drag result
l = W.setVisibleOrder(W.defaultLayout(), ['summary', 'today', 'overview', 'weather', 'quick', 'ask', 'schedule', 'tasks', 'upcoming', 'shopping']); eq(vis(l).split(',')[0], 'summary', 'drag to top');
eq(W.setVisibleOrder(W.defaultLayout(), ['summary']), W.defaultLayout(), 'incomplete drag result ignored');
l = W.show(W.defaultLayout(), 'notes'); l = W.hide(l, 'tasks'); l = W.setVisibleOrder(l, W.visibleIds(l).slice().reverse()); ok(W.isHidden(l, 'tasks') && W.visibleIds(l)[0] === 'notes', 'drag keeps hidden widgets hidden');

// sizes
l = W.setSize(W.defaultLayout(), 'schedule', 'm'); eq(W.sizeOf(l, 'schedule'), 'm', 'set size'); eq(W.sizeOf(l, 'tasks'), 'l', 'default size is large');
eq(W.setSize(l, 'tasks', 's'), l, 'a size the widget doesn’t support is ignored (Tasks has no Small)'); eq(W.setSize(l, 'schedule', 'huge'), l, 'invalid size ignored'); l = W.setSize(l, 'schedule', 'l'); ok(W.isDefaultLayout(l), 'back to Large = default again');
eq(W.nextSize(W.defaultLayout(), 'schedule'), 's', 'cycle l → s'); eq(W.nextSize(W.setSize(W.defaultLayout(), 'schedule', 's'), 'schedule'), 'm', 'cycle s → m'); eq(W.nextSize(W.defaultLayout(), 'tasks'), 'm', 'Tasks cycles Large → Medium (it has no Small)'); eq(W.nextSize(W.defaultLayout(), 'nope'), null, 'unknown widget: no size');
ok(W.WIDGETS.filter((w) => w.sizes).every((w) => w.sizes.includes('l')), 'every sizeable widget supports Large');

// round trip through JSON (what the database stores) and stays small
l = W.show(W.setSize(W.move(W.defaultLayout(), 'tasks', -2), 'schedule', 's'), 'routines'); const back = W.normaliseLayout(JSON.parse(JSON.stringify(l)));
eq(back, W.normaliseLayout(l), 'JSON round trip'); ok(JSON.stringify(l).length < 800, 'layout JSON is small');
// ---- the Android-style grid ----
ok(W.WIDGETS.every((w) => w.sizes && w.sizes.includes('l') && w.sizes.includes('m')), 'every widget can be Medium or Large');
ok(['weather', 'schedule', 'shopping', 'household', 'notes'].every((id) => W.meta(id).sizes.includes('s')) && ['overview', 'quick', 'ask', 'tasks', 'upcoming', 'summary', 'wellbeing', 'routines'].every((id) => !W.meta(id).sizes.includes('s')), 'Small only where the widget stays readable at one column');
eq([W.colsFor(288), W.colsFor(299), W.colsFor(300), W.colsFor(346), W.colsFor(499), W.colsFor(719), W.colsFor(720), W.colsFor(1100)], [1, 1, 2, 2, 2, 2, 4, 4], 'columns from width (iPhone SE gets one column)');
l = W.setSize(W.setSize(W.defaultLayout(), 'weather', 's'), 'schedule', 'm');
eq(W.spanOf(l, 'weather', 4), { w: 1, h: 1 }, 'Small = 1 column'); eq(W.spanOf(l, 'schedule', 4), { w: 2, h: 1 }, 'Medium = 2 columns'); eq(W.spanOf(l, 'tasks', 4), { w: 4, h: 1 }, 'Large = full width');
eq(W.spanOf(l, 'schedule', 2), { w: 2, h: 1 }, 'Medium on a phone grid = full width'); eq(W.spanOf(l, 'weather', 1), { w: 1, h: 1 }, 'one-column grid: everything full width'); eq(W.spanOf(l, 'schedule', 1), { w: 1, h: 1 }, 'span never wider than the grid');
eq(W.dimsLabel(l, 'schedule', 4), '2 × 1', 'dims label');
// tall
ok(!W.isTall(l, 'schedule'), 'not tall by default'); l = W.setTall(l, 'schedule', true); ok(W.isTall(l, 'schedule') && W.spanOf(l, 'schedule', 2).h === 2, 'Tall = 2 rows');
eq(W.setTall(l, 'quick', true), l, 'widgets that can’t be tall ignore it'); eq(W.setTall(l, 'schedule', true), l, 'tall twice no-op');
ok(!('tall' in W.setTall(l, 'schedule', false)), 'turning the last tall off leaves no empty key'); ok(W.isDefaultLayout(W.setTall(W.setTall(W.defaultLayout(), 'tasks', true), 'tasks', false)), 'tall on then off = default again');
eq(W.normaliseLayout({ order: W.IDS, hidden: [], sizes: {}, tall: ['tasks', 'quick', 'bogus', 'tasks'] }).tall, ['tasks'], 'normalise keeps only valid tall widgets');
// placement: in order, no overlaps, never wider than the grid
const overl = (p) => { const cells = new Set(); for (const it of p) for (let y = it.row; y < it.row + it.h; y++) for (let x = it.col; x < it.col + it.w; x++) { const k = `${x},${y}`; if (cells.has(k)) return true; cells.add(k); } return false; };
l = W.setSize(W.setSize(W.defaultLayout(), 'weather', 's'), 'schedule', 's'); l = W.moveTo(l, 'schedule', 3);
let p = W.pack(l, 2); const at = (id) => p.find((x) => x.id === id);
eq([at('weather').row, at('weather').col, at('schedule').row, at('schedule').col], [2, 0, 2, 1], 'two Small widgets sit side by side (weather + schedule)');
ok(at('quick').row === 3 && at('quick').w === 2, 'the next Large widget goes full width beneath them');
p = W.pack(l, 1); ok(p.every((x) => x.w === 1) && new Set(p.map((x) => x.row)).size === p.length, 'one-column grid: one widget per row');
l = W.setTall(W.setSize(W.setSize(W.setSize(W.defaultLayout(), 'shopping', 's'), 'schedule', 's'), 'weather', 's'), 'shopping', true);
l = W.setVisibleOrder(l, ['today', 'overview', 'shopping', 'schedule', 'weather', 'quick', 'ask', 'tasks', 'upcoming', 'summary']); p = W.pack(l, 2);
const sh = p.find((x) => x.id === 'shopping'), sc = p.find((x) => x.id === 'schedule'), we = p.find((x) => x.id === 'weather');
ok(sh.h === 2 && sh.col === 0 && sc.col === 1 && we.col === 1 && we.row === sc.row + 1 && sc.row === sh.row, 'a Tall widget beside two Small ones stacked');
for (const cols of [1, 2, 4]) for (let seed = 1; seed <= 60; seed++) {          // random layouts: never overlapping, never wider than the grid, always in order
  let r = seed * 9301; const rnd = (n) => { r = (r * 49297 + 233280) % 1e9; return r % n; }; let x = W.defaultLayout();
  W.IDS.forEach((id) => { const m = W.meta(id); x = W.setSize(x, id, m.sizes[rnd(m.sizes.length)]); if (m.tall && rnd(2)) x = W.setTall(x, id, true); if (rnd(4) === 0) x = W.show(x, id); });
  x = W.setVisibleOrder(x, W.visibleIds(x).sort(() => (rnd(2) ? 1 : -1)));
  const q = W.pack(x, cols); const okOrder = q.every((it, i) => i === 0 || it.row > q[i - 1].row || (it.row === q[i - 1].row && it.col > q[i - 1].col));
  if (overl(q) || q.some((it) => it.col + it.w > cols) || !okOrder) { ok(false, `pack cols=${cols} seed=${seed}`); break; }
}
ok(true, 'random layouts pack without overlaps, inside the grid, in order');
// fitSize: dragging the edge handle to a column count picks the nearest size the widget has
l = W.defaultLayout(); eq(W.fitSize(l, 'weather', 1, 4), 's', '1 column → Small'); eq(W.fitSize(l, 'weather', 2, 4), 'm', '2 → Medium'); eq(W.fitSize(l, 'weather', 4, 4), 'l', '4 → Large'); eq(W.fitSize(l, 'weather', 3, 4), 'l', '3 → Large (keeps current on a tie)');
eq(W.fitSize(l, 'tasks', 1, 4), 'm', 'Tasks can’t go below Medium'); eq(W.fitSize(l, 'weather', 2, 2), 'l', 'phone: full width keeps the current size');
eq(W.stepSize(l, 'weather', -1), 'm', 'step smaller'); eq(W.stepSize(l, 'weather', 1), null, 'nothing bigger than Large');
// only sizes that look different on this screen are offered (on a phone Medium and Large are both full width)
l = W.defaultLayout();
eq(W.widthChoices(l, 'weather', 4).map((c) => c.size), ['s', 'm', 'l'], 'desktop: Small, Medium and Large all differ');
eq(W.widthChoices(l, 'weather', 2), [{ size: 's', w: 1 }, { size: 'm', w: 2 }, { size: 'l', w: 2 }], 'phone: Small, Medium (full width, compact) and Large are all offered');
eq(W.widthChoices(l, 'overview', 2).map((c) => c.size), ['m', 'l'], 'phone: every widget can be Medium or Large');
eq(W.widthChoices(l, 'weather', 1).map((c) => c.size), ['m', 'l'], 'very narrow: Small adds nothing, Medium and Large still differ');
eq(W.shownSize(W.setSize(l, 'weather', 'm'), 'weather', 2), 'm', 'phone: a Medium widget reads as Medium');
eq(W.shownSize(W.setSize(l, 'weather', 'm'), 'weather', 4), 'm', 'desktop: still Medium');
eq(W.nextSize(l, 'overview', 2), 'm', 'phone: Large cycles round to Medium');
eq(W.nextSize(W.setSize(l, 'weather', 'm'), 'weather', 2), 'l', 'phone: Medium cycles to Large');
eq(W.stepSize(l, 'weather', 1, 2), null, 'phone: nothing bigger than Large');
eq(W.stepSize(l, 'weather', -1, 2), 'm', 'phone: one step smaller than Large is Medium');
eq(W.stepSize(W.setSize(l, 'weather', 'm'), 'weather', -1, 2), 's', 'phone: one step smaller than Medium is Small');
eq(W.nextSize(l, 'weather'), 's', 'without a grid width, cycling is unchanged');
// moveTo (drag and drop)
eq(W.visibleIds(W.moveTo(W.defaultLayout(), 'summary', 0))[0], 'summary', 'moveTo the front'); eq(W.visibleIds(W.moveTo(W.defaultLayout(), 'overview', 99)).pop(), 'overview', 'moveTo past the end = last');
eq(W.moveTo(W.defaultLayout(), 'household', 0), W.defaultLayout(), 'hidden widget can’t be dragged');
// existing users: a layout saved by an older version (no tall, old sizes) loads unchanged
const legacy = { order: ['tasks', 'overview', 'weather', 'quick', 'ask', 'schedule', 'upcoming', 'shopping', 'summary', 'household', 'wellbeing', 'routines', 'notes'], hidden: ['upcoming', 'household', 'routines', 'notes'], sizes: { schedule: 's', wellbeing: 'm' } };
l = W.normaliseLayout(legacy); eq(l.order, ['today', ...legacy.order], 'old order kept, Today card added first (0.61.0)'); eq(l.hidden, legacy.hidden, 'old hidden kept'); eq(l.sizes, legacy.sizes, 'old sizes kept'); ok(!('tall' in l), 'no tall key added');
{ const t1 = W.normaliseLayout({ order: ['overview', 'today', ...W.IDS.filter((x) => !['overview', 'today'].includes(x))], hidden: ['today'], sizes: {} });
  eq(t1.order.slice(0, 2), ['overview', 'today'], 'Today card: a layout that already has it keeps its place'); ok(W.isHidden(t1, 'today'), 'Today card: hiding it sticks'); }
l = W.setTall(l, 'tasks', true); ok(JSON.stringify(l).length < 900, 'layout with tall stays small');
// starter layouts (0.37.0)
for (const st of W.STARTERS) { const sl = W.starterLayout(st.id); ok(sl && W.visibleIds(sl).join() === st.order.join(), `${st.id}: shows exactly its widgets, in order`); ok(sl.order.length === W.IDS.length, `${st.id}: every widget is still in the layout (hidden ones can be added back)`); eq(W.normaliseLayout(sl), sl, `${st.id}: already normal`); }
ok(W.starterLayout('nope') === null, 'unknown starter -> null');
ok(new Set(W.WIDGETS.map((w) => w.icon)).size >= 10, 'widgets have their own icons');
console.log(`widgets_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
