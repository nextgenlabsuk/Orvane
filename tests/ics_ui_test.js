// Import a calendar (.ics): Settings > Privacy & Data > Import a calendar.   Run: node tests/ics_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const ICS = (n = 0) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Family calendar\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Parents evening\r\nDTSTART:20261209T170000Z\r\nDTEND:20261209T180000Z\r\nLOCATION:Sam's school\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:2\r\nSUMMARY:Nativity play\r\nDTSTART:20261216T140000Z\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:3\r\nSUMMARY:Bins\r\nDTSTART:20260105T080000Z\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:4\r\nSUMMARY:Last year's party\r\nDTSTART:20250601T120000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London' }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Amy' }); DAYMATE.Modal.close('m-welcome'); window.location.hash = '#/more/privacy'; });
  try { await page.waitForSelector('[data-action=ics-import]', { timeout: 8000 }); }       // under heavy load the first draw can be missed: nudge the route once
  catch (e) { await page.evaluate(() => { window.location.hash = '#/home'; }); await page.waitForTimeout(300); await page.evaluate(() => { window.location.hash = '#/more/privacy'; }); await page.waitForSelector('[data-action=ics-import]', { timeout: 60000 }); }
  ok('Settings has an Import a calendar row', /Import a calendar/.test(await page.innerText('[data-page=privacy]')));

  const pickFile = async (name, text) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action=ics-import]')]);
    await chooser.setFiles({ name, mimeType: 'text/calendar', buffer: Buffer.from(text) });
  };
  await pickFile('family.ics', ICS());
  await page.waitForSelector('#m-ics:not([hidden]) .ics__lead');
  let body = await page.innerText('#icsBody');
  ok('shows the calendar name and counts', /Family calendar/.test(body) && /Found 4 events/.test(body) && /3 events will be added/.test(body), body);
  ok('says the past event was left out', /1 past event left out/.test(body), body);
  ok('previews the events', /Parents evening/.test(body) && /Nativity play/.test(body) && /repeats weekly/.test(body), body);
  await page.check('#icsPast');
  await page.waitForFunction(() => /4 events will be added/.test(document.getElementById('icsBody').innerText));
  ok('"include past events" adds the old one', /Import 4 events/.test(await page.innerText('#icsGo')));
  await page.uncheck('#icsPast');
  await page.waitForFunction(() => /3 events will be added/.test(document.getElementById('icsBody').innerText));
  const before = await page.evaluate(() => DAYMATE.Store.state.reminders.length);
  ok('nothing is added until Import is tapped', before === 0, String(before));
  await page.click('#icsGo');
  await page.waitForFunction(() => DAYMATE.Store.state.reminders.length === 3);
  const items = await page.evaluate(() => DAYMATE.Store.state.reminders.map((r) => ({ t: r.title, k: r.kind, d: r.date, h: r.time, rep: r.repeat, loc: r.location, note: r.note })).sort((a, b) => a.d.localeCompare(b.d)));
  ok('events are added as planner events with date, time and place', items.length === 3 && items.every((i) => i.k === 'event') && items.find((i) => i.t === 'Parents evening').h === '17:00' && items.find((i) => i.t === 'Parents evening').loc === "Sam's school" && /Ends 18:00/.test(items.find((i) => i.t === 'Parents evening').note), JSON.stringify(items));
  ok('a weekly event comes in as a repeating event on its next date', items.find((i) => i.t === 'Bins').rep === 'weekly' && items.find((i) => i.t === 'Bins').d === '2026-12-07', JSON.stringify(items.find((i) => i.t === 'Bins')));
  await page.waitForFunction(() => document.getElementById('m-ics').hidden, null, { timeout: 5000 }).catch(() => {});
  ok('the sheet closes', await page.evaluate(() => document.getElementById('m-ics').hidden));

  await pickFile('family.ics', ICS());
  await page.waitForSelector('#m-ics:not([hidden]) .ics__lead');
  body = await page.innerText('#icsBody');
  ok('importing the same file again adds nothing', /0 events will be added/.test(body) && /3 events already in Hivora were left out/.test(body) && await page.isDisabled('#icsGo'), body);
  await page.click('#m-ics [data-action=close-modal] >> nth=0', { force: true }).catch(() => {});
  await page.evaluate(() => DAYMATE.Modal.close('m-ics'));

  await pickFile('notes.ics', 'this is not a calendar');
  await page.waitForSelector('#m-ics:not([hidden]) .ics__lead');
  ok('a file that is not a calendar gets a clear message', /doesn.t look like a calendar/.test(await page.innerText('#icsBody')) && await page.isDisabled('#icsGo'));
  ok('still only the 3 imported events exist', (await page.evaluate(() => DAYMATE.Store.state.reminders.length)) === 3);
  await page.evaluate(() => { window.location.hash = '#/planner'; });
  await page.waitForSelector('.pl .pl-import', { timeout: 20000 });
  ok('the Calendar page has an Import button above the top widget', await page.evaluate(() => { const b = document.querySelector('.pl .pl-import'), h = document.querySelector('.pl .pl-head'); return !!b && !!h && (b.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && /Import a calendar/.test(b.innerText); }));
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), page.click('.pl .pl-import')]);
  ok('tapping it opens the file picker', !!chooser2);
  if (chooser2) { await chooser2.setFiles({ name: 'more.ics', mimeType: 'text/calendar', buffer: Buffer.from(ICS().replace('Parents evening', 'Swimming gala')) }); await page.waitForSelector('#m-ics:not([hidden]) .ics__lead'); ok('and shows the preview', /Swimming gala/.test(await page.innerText('#icsBody'))); }
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
