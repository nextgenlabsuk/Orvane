// Browser test: header Search sheet + calendar export. Run: node tests/search_ui_test.js
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'app'); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); f.endsWith('js/config.js') ? r.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(r); });
let pass = 0, fail = 0; const ok = (m, c) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }); await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500);
  await page.evaluate(() => { const S = DAYMATE.Store; S.add('tasks', { title: 'Buy birthday card', priority: 'medium', category: 'personal', repeat: 'none', date: '2027-01-02', time: '', completed: false, completedOn: '', completedAt: '' }); S.add('reminders', { title: 'Dentist check-up', kind: 'event', category: 'personal', repeat: 'none', important: false, date: '2027-01-20', time: '11:00', note: '', location: 'Leeds', organisation: '', building: '', phone: '', parking: '', done: false }); S.add('shopping', { name: 'Oat milk', checked: false }); });
  ok('search button is in the header', await page.isVisible('#searchBtn'));
  await page.click('#searchBtn'); await page.waitForSelector('#m-search.is-open');
  ok('sheet opens with a hint', /Type to search/.test(await page.textContent('#searchResults')));
  await page.fill('#searchInput', 'dent'); await page.waitForTimeout(100);
  ok('finds the appointment', /Dentist check-up/.test(await page.textContent('#searchResults')));
  await page.fill('#searchInput', 'milk'); ok('finds the shopping item', /Oat milk/.test(await page.textContent('#searchResults')));
  await page.fill('#searchInput', 'zzzz'); ok('says when nothing matches', /Nothing found/.test(await page.textContent('#searchResults')));
  await page.fill('#searchInput', 'birthday'); await page.click('#searchResults [data-search="0"]'); await page.waitForSelector('#m-task.is-open', { timeout: 3000 });
  ok('tapping a task opens it for editing', (await page.inputValue('#taskTitle')) === 'Buy birthday card');
  await page.evaluate(() => DAYMATE.Modal.close('m-task')); await page.waitForTimeout(400);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { const b = document.createElement('button'); b.dataset.action = 'export-ics'; document.body.appendChild(b); b.click(); b.remove(); })]);
  ok('calendar export downloads an .ics file', /^orvane-calendar-\d{4}-\d{2}-\d{2}\.ics$/.test(dl.suggestedFilename()));
  const txt = fs.readFileSync(await dl.path(), 'utf8'); ok('file holds the appointment', /SUMMARY:Dentist check-up/.test(txt) && /DTSTART:20270120T110000/.test(txt));
  ok('no script errors', errors.length === 0); console.log(errors.join('|'));
  await b.close(); srv.close(); console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
})();
