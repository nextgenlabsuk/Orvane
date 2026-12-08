// Notes display: full text, wrapping, no clipping, edit/reopen, both themes. Run: node tests/notes_display_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  ← ' + d}`); };
const wait = (p, ms = 350) => p.waitForTimeout(ms);
const SHORT = 'Bins out Thursday';
const LONG = 'The boiler engineer is Dave from Manchester Heating and he comes between 8 and 12. Ring him first if the pressure drops below one bar, then check the radiators, then the water meter in the cupboard under the stairs, then the stopcock by the front door. Spare key is with the neighbour at number 14. Alarm code is on the fridge.';
const PARAS = 'First paragraph about the boiler.\n\nSecond paragraph about the bins.\n\nThird paragraph about the key.';
const URLW = 'https://www.example.com/a/really/long/path/' + 'segment-'.repeat(25) + 'end and Supercalifragilisticexpialidocious' + 'x'.repeat(60);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const theme of ['dark', 'light']) for (const w of [320, 390]) {
    const tag = `[${theme} ${w}px]`;
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } }); await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
    await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', '{"analytics":false}'); localStorage.setItem('daymate:theme', t); } catch (_) {} }, theme);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await wait(page, 600);
    // ---- Household notes
    await page.evaluate(([S, L, P, U]) => { const St = DAYMATE.Store; [['Short', S], ['Long', L], ['Paragraphs', P], ['Url', U]].forEach(([t, x]) => St.add('household', { kind: 'note', title: t, text: x })); }, [SHORT, LONG, PARAS, URLW]);
    await page.evaluate(() => { location.hash = '#/household/notes'; }); await wait(page, 600);
    const hh = await page.evaluate(() => [...document.querySelectorAll('.hh-note')].map((li) => { const s = li.querySelector('.hh-note__btn span'); const r = li.getBoundingClientRect(); const lr = li.parentElement.getBoundingClientRect();
      return { title: li.querySelector('strong').textContent, text: s ? s.textContent : '', clipped: s ? s.scrollHeight > s.clientHeight + 1 : false, wide: s ? s.scrollWidth > s.clientWidth + 1 : false, inside: r.right <= lr.right + 1 && r.left >= lr.left - 1, ws: s ? getComputedStyle(s).whiteSpace : '', lines: s ? Math.round(s.clientHeight / parseFloat(getComputedStyle(s).lineHeight)) : 0 }; }));
    const by = (t) => hh.find((x) => x.title === t) || {};
    ok(`${tag} household: all 4 notes listed`, hh.length === 4, JSON.stringify(hh.map((x) => x.title)));
    ok(`${tag} household: long note shows its FULL text`, by('Long').text === LONG, by('Long').text.length + ' vs ' + LONG.length);
    ok(`${tag} household: long note is not clipped and card grew past 3 lines`, !by('Long').clipped && by('Long').lines > 3, JSON.stringify(by('Long')));
    ok(`${tag} household: paragraph breaks kept and rendered`, by('Paragraphs').text === PARAS && by('Paragraphs').ws === 'pre-wrap');
    ok(`${tag} household: long URL/word wraps inside its card`, by('Url').text === URLW && !by('Url').wide && by('Url').inside, JSON.stringify(by('Url')));
    ok(`${tag} household: short note unchanged`, by('Short').text === SHORT);
    ok(`${tag} household: no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    // edit + reopen keeps everything
    await page.evaluate(() => [...document.querySelectorAll('.hh-note')].find((x) => /Paragraphs/.test(x.textContent)).querySelector('.hh-note__btn').click()); await wait(page, 600);
    ok(`${tag} household: reopening shows the full text with paragraphs`, await page.inputValue('#hhText') === PARAS, JSON.stringify(await page.inputValue('#hhText')));
    await page.fill('#hhText', PARAS + '\n\nFourth paragraph added.'); await page.evaluate(() => document.querySelector('#hhForm [type=submit], #m-household [type=submit]').click()); await wait(page, 600);
    ok(`${tag} household: edit saved with paragraphs intact`, await page.evaluate(() => DAYMATE.Store.state.household.find((h) => h.title === 'Paragraphs').text) === PARAS + '\n\nFourth paragraph added.');
    // survives reload
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 700);
    ok(`${tag} household: persists after refresh unchanged`, await page.evaluate((L) => DAYMATE.Store.state.household.find((h) => h.title === 'Long').text === L, LONG));

    // ---- Wellbeing notes
    await page.evaluate(([L, P, U]) => { const St = DAYMATE.Store, d = DAYMATE.helpers.todayStr(); [L, P, U].forEach((t) => St.add('wellbeing', { kind: 'note', day: d, ref: '', value: 0, text: t })); }, [LONG, PARAS, URLW]);
    await page.evaluate(() => { location.hash = '#/wellbeing'; }); await wait(page, 600);
    const wb = await page.evaluate(() => [...document.querySelectorAll('.wb-notes li')].map((li) => { const s = li.querySelector('span'); return { text: s.textContent, clipped: s.scrollHeight > s.clientHeight + 1, wide: s.scrollWidth > s.clientWidth + 1 || li.scrollWidth > li.clientWidth + 1 }; }));
    ok(`${tag} wellbeing: all 3 notes shown in full`, wb.length === 3 && [LONG, PARAS, URLW].every((t) => wb.some((x) => x.text === t)), JSON.stringify(wb.map((x) => x.text.length)));
    ok(`${tag} wellbeing: nothing clipped or overflowing`, wb.every((x) => !x.clipped && !x.wide), JSON.stringify(wb));
    await page.evaluate(() => document.querySelector('.wb-notes [data-action="wb-note-edit"]').click()); await wait(page, 600);
    const opened = await page.inputValue('#wbText'); ok(`${tag} wellbeing: reopening a note gives the full text`, [LONG, PARAS, URLW].includes(opened), opened.length);
    await page.keyboard.press('Escape'); await wait(page, 450);
    ok(`${tag} wellbeing: no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    // ---- Reminder notes keep their line breaks
    await page.evaluate(() => DAYMATE.Store.add('reminders', { kind: 'reminder', title: 'Call dentist', date: DAYMATE.helpers.todayStr(), time: '', note: 'Line one\nLine two\n\nLine four', done: false, category: 'personal', repeat: '', important: false }));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 700);
    ok(`${tag} reminder note keeps line breaks after reload`, await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Call dentist').note) === 'Line one\nLine two\n\nLine four');
    ok(`${tag} no page errors`, errors.length === 0, errors.join('|'));
    await ctx.close();
  }
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
