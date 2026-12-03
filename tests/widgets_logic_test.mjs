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
eq(vis(W.defaultLayout()), 'overview,weather,quick,ask,schedule,tasks,upcoming,shopping,summary', 'default order = today’s Home');
eq(W.defaultLayout().hidden, ['household', 'wellbeing', 'routines', 'notes'], 'new widgets hidden by default');
eq(W.normaliseLayout(null), W.defaultLayout(), 'null → default'); eq(W.normaliseLayout({}), W.defaultLayout(), '{} → default'); eq(W.normaliseLayout('x'), W.defaultLayout(), 'junk → default');
ok(W.isDefaultLayout(W.defaultLayout()) && W.isDefaultLayout(null), 'isDefaultLayout');

// normalising: unknown ids, duplicates and missing widgets are repaired
let l = W.normaliseLayout({ order: ['tasks', 'tasks', 'bogus', 'overview'], hidden: ['bogus', 'overview'], sizes: { schedule: 'm', tasks: 'm', shopping: 'xl', bogus: 's' } });
eq(l.order.slice(0, 2), ['tasks', 'overview'], 'kept stored order, dropped dupes + unknowns'); ok(l.order.length === ids.length && new Set(l.order).size === ids.length, 'every widget present exactly once');
ok(l.hidden.includes('overview') && !l.hidden.includes('bogus'), 'hidden filtered'); ok(['household', 'wellbeing', 'routines', 'notes'].every((id) => l.hidden.includes(id)), 'widgets missing from a stored layout start hidden');
ok(l.sizes.schedule === 'm' && !l.sizes.tasks && !l.sizes.shopping && !l.sizes.bogus, 'only valid sizes for widgets that support them');
// a later version adding a widget: it appears at the end, visible only if it's a default widget
const old = { order: ids.filter((x) => x !== 'notes'), hidden: [], sizes: {} }; l = W.normaliseLayout(old); eq(l.order[l.order.length - 1], 'notes', 'new widget goes last'); ok(W.isHidden(l, 'notes'), 'new optional widget starts hidden');

// move up/down among visible widgets (hidden ones are skipped)
l = W.defaultLayout();
l = W.move(l, 'tasks', -1); eq(vis(l).split(',').slice(4, 7), ['tasks', 'schedule', 'upcoming'], 'move up');
l = W.move(l, 'tasks', 1); l = W.move(l, 'tasks', 1); eq(vis(l).split(',').slice(4, 7), ['schedule', 'upcoming', 'tasks'], 'move down twice');
eq(W.move(W.defaultLayout(), 'overview', -1), W.defaultLayout(), 'first can’t go up'); eq(W.move(W.defaultLayout(), 'summary', 1), W.defaultLayout(), 'last can’t go down'); eq(W.move(W.defaultLayout(), 'nope', 1), W.defaultLayout(), 'unknown id no-op');
l = W.hide(W.defaultLayout(), 'quick'); l = W.move(l, 'weather', 1); eq(vis(l).split(',').slice(0, 3), ['overview', 'ask', 'weather'], 'move skips a hidden widget');
const before = JSON.stringify(W.defaultLayout()); W.move(W.defaultLayout(), 'tasks', -1); eq(JSON.stringify(W.defaultLayout()), before, 'no mutation');

// hide / restore / add
l = W.hide(W.defaultLayout(), 'weather'); ok(W.isHidden(l, 'weather') && !vis(l).includes('weather'), 'hide'); eq(W.hide(l, 'weather'), l, 'hide twice no-op');
l = W.show(l, 'weather'); ok(!W.isHidden(l, 'weather') && W.visibleIds(l).pop() === 'weather', 'restore goes to the end of what is shown');
l = W.show(W.defaultLayout(), 'wellbeing'); l = W.show(l, 'notes'); eq(vis(l).split(',').slice(-3), ['summary', 'wellbeing', 'notes'], 'add widgets from the library, in order added');
eq(W.show(W.defaultLayout(), 'tasks'), W.defaultLayout(), 'showing a visible widget is a no-op'); eq(W.hiddenIds(W.defaultLayout()), ['household', 'wellbeing', 'routines', 'notes'], 'hiddenIds');

// drag result
l = W.setVisibleOrder(W.defaultLayout(), ['summary', 'overview', 'weather', 'quick', 'ask', 'schedule', 'tasks', 'upcoming', 'shopping']); eq(vis(l).split(',')[0], 'summary', 'drag to top');
eq(W.setVisibleOrder(W.defaultLayout(), ['summary']), W.defaultLayout(), 'incomplete drag result ignored');
l = W.show(W.defaultLayout(), 'notes'); l = W.hide(l, 'tasks'); l = W.setVisibleOrder(l, W.visibleIds(l).slice().reverse()); ok(W.isHidden(l, 'tasks') && W.visibleIds(l)[0] === 'notes', 'drag keeps hidden widgets hidden');

// sizes
l = W.setSize(W.defaultLayout(), 'schedule', 'm'); eq(W.sizeOf(l, 'schedule'), 'm', 'set size'); eq(W.sizeOf(l, 'tasks'), 'l', 'default size is large');
eq(W.setSize(l, 'tasks', 's'), l, 'widget without sizes ignores size'); eq(W.setSize(l, 'schedule', 'huge'), l, 'invalid size ignored'); l = W.setSize(l, 'schedule', 'l'); ok(W.isDefaultLayout(l), 'back to Large = default again');
eq(W.nextSize(W.defaultLayout(), 'schedule'), 's', 'cycle l → s'); eq(W.nextSize(W.setSize(W.defaultLayout(), 'schedule', 's'), 'schedule'), 'm', 'cycle s → m'); eq(W.nextSize(W.defaultLayout(), 'tasks'), null, 'no size cycle for fixed widgets');
ok(W.WIDGETS.filter((w) => w.sizes).every((w) => w.sizes.includes('l')), 'every sizeable widget supports Large');

// round trip through JSON (what the database stores) and stays small
l = W.show(W.setSize(W.move(W.defaultLayout(), 'tasks', -2), 'schedule', 's'), 'routines'); const back = W.normaliseLayout(JSON.parse(JSON.stringify(l)));
eq(back, W.normaliseLayout(l), 'JSON round trip'); ok(JSON.stringify(l).length < 800, 'layout JSON is small');
console.log(`widgets_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
