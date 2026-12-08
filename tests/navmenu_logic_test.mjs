// Navigation styles (0.38.0): pure logic in app/js/navmenu.js
const N = await import('../app/js/navmenu.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
ok(N.normaliseNav('menu') === 'menu' && N.normaliseNav('orb') === 'orb', 'known styles kept');
ok(N.normaliseNav(undefined) === 'orb' && N.normaliseNav('tabs') === 'orb' && N.normaliseNav('') === 'orb', 'anything else falls back to the Orb (the default)');
ok(N.NAV_STYLES.map((s) => s.id).join() === 'orb,menu', 'two styles, Orb first');
ok(N.MENU_ITEMS.map((m) => m.id).join() === 'home,planner,money,household,wellbeing,assistant,more', 'menu lists every page');
ok(N.MENU_ITEMS.every((m) => /^#\/[a-z]+$/.test(m.href)), 'menu items are plain routes');
ok(N.itemForRoute('planner') === 'planner' && N.itemForRoute('notifications') === 'more' && N.itemForRoute('memory') === 'more' && N.itemForRoute('nope') === 'home', 'current page mapping');
ok(N.isEdgeSwipe(5, 300, 80, 310), 'edge swipe right opens');
ok(!N.isEdgeSwipe(40, 300, 140, 300), 'not from the edge: ignored');
ok(!N.isEdgeSwipe(5, 300, 40, 300), 'too short: ignored');
ok(!N.isEdgeSwipe(5, 300, 70, 400), 'mostly vertical (scrolling): ignored');
console.log(`navmenu_logic: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
