// Feedback strip (0.37.2): every page ends with Send feedback / Report a problem, except the Assistant.
// Run: node tests/feedback_foot_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const STUB = `export function createClient() { const q = () => { const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: [], error: null }).then(res) : () => o }); return o; };
  return { auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} }; }`;

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Alex', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
  await page.waitForTimeout(500);

  const version = await page.evaluate(() => DAYMATE.APP.version);
  for (const route of ['home', 'planner', 'money', 'wellbeing', 'household', 'more']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route); await page.waitForTimeout(500);
    const s = await page.evaluate(() => {
      const f = document.getElementById('feedbackFoot'); if (!f) return null;
      const views = [...document.querySelectorAll('#main > .view')].filter((v) => !v.hidden);
      const fr = f.getBoundingClientRect(); const lastView = views[views.length - 1];
      return { route: DAYMATE.route, shown: !f.hidden && fr.height > 0, belowView: lastView ? fr.top >= lastView.getBoundingClientRect().bottom - 1 : false,
        fb: f.querySelector('[data-fb="feedback"]').getAttribute('href'), pr: f.querySelector('[data-fb="problem"]').getAttribute('href') };
    });
    ok(`${route}: strip shown at the bottom`, s && s.route === route && s.shown && s.belowView, JSON.stringify(s));
    if (route === 'home') {
      ok('feedback link has the in-app subject', s.fb.startsWith('mailto:') && decodeURIComponent(s.fb).includes(`subject=Hivora ${version} feedback`), s.fb);
      ok('feedback email starts with a template', decodeURIComponent(s.fb).includes("What I'd change or add:") && decodeURIComponent(s.fb).includes(`(Hivora ${version} · `), s.fb);
      ok('problem link has subject + template', decodeURIComponent(s.pr).includes(`Hivora ${version} — problem report`) && decodeURIComponent(s.pr).includes('What happened:'), s.pr);
    }
  }
  // Scrolled to the very bottom, the buttons sit above the bottom bar / Orb, not under it.
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
  const clear = await page.evaluate(() => {
    const b = document.querySelector('#feedbackFoot [data-fb="problem"]').getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(hit && hit.closest('#feedbackFoot'));
  });
  ok('bottom of page: buttons are tappable (not under the nav/Orb)', clear);
  await page.screenshot({ path: '/tmp/feedback_foot_home.png' });

  await page.evaluate(() => { location.hash = '#/assistant'; }); await page.waitForTimeout(500);
  ok('assistant: strip hidden', await page.evaluate(() => DAYMATE.route !== 'assistant' || document.getElementById('feedbackFoot').hidden));

  // 0.37.3: tapping a feedback button opens the chooser, Gmail first.
  await page.evaluate(() => { location.hash = '#/home'; window.__went = []; window.__hivoraMailGo = (u) => window.__went.push(u); }); await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#feedbackFoot [data-fb="problem"]').scrollIntoView());
  await page.click('#feedbackFoot [data-fb="problem"]'); await page.waitForTimeout(500);
  const pick = await page.evaluate(() => { const m = document.getElementById('m-mailpick'); const btns = [...m.querySelectorAll('.sheet__actions > *')].map((b) => b.textContent.trim());
    return { open: m.classList.contains('is-open'), btns, other: document.getElementById('mailPickOther').getAttribute('href'), still: location.hash }; });
  ok('chooser opens instead of the mail app', pick.open && pick.still === '#/home', JSON.stringify(pick));
  ok('Gmail is the first choice', pick.btns[0] === 'Open in Gmail' && pick.btns[1] === 'Other email app' && pick.btns[2] === 'Copy email address', JSON.stringify(pick.btns));
  ok('Other email app keeps the original email', pick.other.startsWith('mailto:') && decodeURIComponent(pick.other).includes('problem report'));
  await page.click('#mailPickGmail'); await page.waitForTimeout(400);
  const went = await page.evaluate(() => window.__went);
  const g = went[0] || ''; const gu = (() => { try { return new URL(g); } catch (_) { return null; } })();
  ok('Gmail opens a compose with our address, subject and template', !!gu && gu.host === 'mail.google.com' && gu.searchParams.get('to') === 'Luke.haycock93@gmail.com'
    && gu.searchParams.get('su') === `Hivora ${version} — problem report` && (gu.searchParams.get('body') || '').startsWith('Hi Hivora team,') && gu.searchParams.get('body').includes('What happened:'), g);
  ok('chooser closes after picking', await page.evaluate(() => !document.getElementById('m-mailpick').classList.contains('is-open')));

  // Settings > Help & About rows use the same chooser.
  await page.evaluate(() => { location.hash = '#/more/help'; }); await page.waitForTimeout(600);
  const helpLink = await page.$('#view-more a[href^="mailto:"]');
  if (helpLink) { await helpLink.click(); await page.waitForTimeout(500); }
  const helpHrefs = await page.evaluate(() => [...document.querySelectorAll('#view-more a[href^="mailto:"]')].map((a) => decodeURIComponent(a.getAttribute('href'))));
  ok('Help & About: all three emails have templates', helpHrefs.length === 3 && helpHrefs.every((h) => h.includes('body=Hi Hivora team,')) && helpHrefs.some((h) => h.includes('I need help with:')), JSON.stringify(helpHrefs));
  ok('Help & About email rows open the chooser too', !!helpLink && await page.evaluate(() => document.getElementById('m-mailpick').classList.contains('is-open')));
  await page.evaluate(() => DAYMATE.Modal.close('m-mailpick')); await page.waitForTimeout(300);

  // Where Gmail goes on each phone.
  const targets = await page.evaluate(async () => { const m = await import('./js/feedbackfoot.js'); const p = { to: 'a@b.com', subject: 'Hi there', body: 'x' };
    return { ios: m.gmailTargets(p, 'ios'), android: m.gmailTargets(p, 'android'), parsed: m.parseMailto('mailto:a@b.com?subject=Hivora%200.37.3%20%E2%80%94%20x&body=a%0Ab') }; });
  ok('iPhone: Gmail app link', targets.ios.app.startsWith('googlegmail:///co?to=a%40b.com&subject=Hi%20there'), targets.ios.app);
  ok('Android: Gmail app intent with web fallback', targets.android.app.includes('package=com.google.android.gm') && targets.android.app.includes('browser_fallback_url=https%3A%2F%2Fmail.google.com'), targets.android.app);
  ok('mailto is read back correctly', targets.parsed.to === 'a@b.com' && targets.parsed.subject === 'Hivora 0.37.3 — x' && targets.parsed.body === 'a\nb', JSON.stringify(targets.parsed));
  ok('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
