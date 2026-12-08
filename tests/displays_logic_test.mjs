// Kitchen Display pairing (0.41.0): small pure helpers on both sides. Run: node tests/displays_logic_test.mjs
const D = await import('../app/js/displays.js');
const P = await import('../app/js/display-pair.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
ok(D.normaliseCode('123 456') === '123456' && D.normaliseCode(' 12-34-56 ') === '123456' && D.normaliseCode('1234567') === '123456' && D.normaliseCode('abc') === '', 'codes: spaces and dashes ignored, 6 digits');
ok(D.minsToHm(1320) === '22:00' && D.minsToHm(360) === '06:00' && D.minsToHm(0) === '00:00' && D.minsToHm(1439) === '23:59', 'minutes → HH:MM');
ok(D.hmToMins('22:00') === 1320 && D.hmToMins('6:05') === 365 && D.hmToMins('24:00') === null && D.hmToMins('') === null, 'HH:MM → minutes');
const now = Date.parse('2026-12-08T19:00:00Z');
ok(D.seenLabel(null, now) === 'Not used yet' && D.seenLabel('2026-12-08T18:59:00Z', now) === 'Showing now', 'seen: never / now');
ok(D.seenLabel('2026-12-08T18:30:00Z', now) === 'Last seen 30 min ago' && D.seenLabel('2026-12-08T14:00:00Z', now) === 'Last seen 5 h ago' && D.seenLabel('2026-12-01T19:00:00Z', now) === 'Last seen 7 days ago', 'seen: minutes, hours, days');
ok(D.displayAddress('https://nextgenlabsuk.github.io/orvane/app/#/household') === 'nextgenlabsuk.github.io/orvane/display/', 'address shown on the phone: ' + D.displayAddress('https://nextgenlabsuk.github.io/orvane/app/#/household'));
ok(D.displayAddress('https://nextgenlabsuk.github.io/orvane/app/index.html?x=1#/more') === 'nextgenlabsuk.github.io/orvane/display/', 'address from index.html too');
ok(P.pairLink('123456', 'https://nextgenlabsuk.github.io/orvane/app/display/?theme=day') === 'https://nextgenlabsuk.github.io/orvane/app/#/pair/123456', 'QR link opens the app’s pair screen: ' + P.pairLink('123456', 'https://nextgenlabsuk.github.io/orvane/app/display/'));
ok(P.spacedCode('123456') === '123 456', 'code shown as 123 456');
const t = P.makeToken(), t2 = P.makeToken();
ok(/^[A-Za-z0-9_-]{43}$/.test(t) && t !== t2, 'display secret: 43 url-safe characters (256 bits), different every time');
ok(/^[A-Za-z0-9_-]{32,128}$/.test(t), '…and passes the database’s format check');
ok(D.pairError('invalid_code').includes('isn’t right') && D.pairError('unavailable').includes('coming soon') && D.pairError('weird').includes('went wrong'), 'error messages');
console.log(`displays_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
