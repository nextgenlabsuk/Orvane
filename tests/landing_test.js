// Public landing page (/) and how it hands over to the app (/app/).   Run: node tests/landing_test.js
// Serves the WHOLE repository from its root, like GitHub Pages does, so the real /, /app/ and legal-page paths are exercised.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const STANDALONE = () => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const open = async (opts = {}, url = base, init) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...opts });
    const external = []; const errors = [];
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { external.push(r.request().url()); r.abort(); });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    await page.goto(url); await page.waitForTimeout(500);
    return { ctx, page, external, errors };
  };

  // ---------- 1. the page itself ----------
  { const { ctx, page, external, errors } = await open();
    ok('landing page is served at the site root and stays there', new URL(page.url()).pathname === '/');
    ok('title and headline', /Orvane/.test(await page.title()) && /Your day\.\s*Organised\./.test(await page.textContent('h1')));
    ok('hero supporting text is the agreed wording', (await page.textContent('.hero .lead')).includes('Take control of everyday life with one simple place for your plans, reminders, shopping, household and wellbeing.'));
    ok('hero buttons: Get started free and Explore Orvane', (await page.textContent('.hero__btns')).includes('Get started free') && (await page.textContent('.hero__btns')).includes('Explore Orvane'));
    const meta = (sel) => page.getAttribute(sel, 'content');
    ok('meta description set', ((await meta('meta[name=description]')) || '').length > 60);
    ok('social sharing tags (Open Graph + Twitter) present', !!(await meta('meta[property="og:title"]')) && !!(await meta('meta[property="og:image"]')) && (await meta('meta[name="twitter:card"]')) === 'summary_large_image');
    ok('canonical link points at the public site', /nextgenlabsuk\.github\.io\/daymate-\/$/.test(await page.getAttribute('link[rel=canonical]', 'href')));
    const og = (await meta('meta[property="og:image"]')).replace(/^https:\/\/nextgenlabsuk\.github\.io\/daymate-\//, '');
    ok('social preview image exists (1200x630)', fs.existsSync(path.join(ROOT, og)) && fs.readFileSync(path.join(ROOT, og)).readUInt32BE(16) === 1200 && fs.readFileSync(path.join(ROOT, og)).readUInt32BE(20) === 630);
    ok('exactly one h1; sections have headings', (await page.$$('h1')).length === 1 && (await page.$$('main h2')).length >= 6);
    ok('favicon + apple-touch icon declared and present', ['link[rel=icon][type="image/svg+xml"]', 'link[rel=apple-touch-icon]'].every(Boolean) && (await page.$$eval('link[rel~=icon], link[rel=apple-touch-icon]', (l) => l.map((x) => x.getAttribute('href')))).every((h) => fs.existsSync(path.join(ROOT, h))));
    ok('the landing page is not installable (no manifest, so it can never become the installed app)', (await page.$$('link[rel=manifest]')).length === 0);
    // every in-page link has a target; every link to a local file exists
    const ids = await page.$$eval('[id]', (e) => e.map((x) => x.id));
    const hrefs = await page.$$eval('a[href]', (a) => a.map((x) => x.getAttribute('href')));
    const bad = hrefs.filter((h) => (h.startsWith('#') && h.length > 1 && !ids.includes(h.slice(1))) || (!/^(#|mailto:|https?:)/.test(h) && !fs.existsSync(path.join(ROOT, h.split('?')[0].replace(/\/$/, '/index.html') || 'index.html'))));
    ok('every link goes somewhere real', bad.length === 0, bad.join(','));
    const navText = (await page.textContent('.nav')).replace(/\s+/g, ' ');
    ok('navigation has logo, Features, How it works, Pricing, Log in, Get started free', ['Features', 'How it works', 'Pricing', 'Log in', 'Get started free'].every((t) => navText.includes(t)) && await page.isVisible('.nav__logo img'));
    ok('Get started free → app, sign-up form first', (await page.getAttribute('.nav__cta .btn--primary', 'href')) === 'app/?mode=signup');
    ok('Log in → app, sign-in form first', (await page.getAttribute('.nav__cta .btn--text', 'href')) === 'app/?mode=signin');
    ok('pricing shows the configured price and both plans', /£2\.99/.test(await page.textContent('#pricing')) && /Free/.test(await page.textContent('#pricing')) && /Premium/.test(await page.textContent('#pricing')));
    const billing = fs.readFileSync(path.join(ROOT, 'app/js/billing.js'), 'utf8'); const label = (billing.match(/PRICE_LABEL\s*=\s*'([^']+)'/) || [])[1] || '';
    ok('pricing matches the price the app itself charges', label.includes('2.99'), label);
    ok('Premium button opens the existing purchase flow via the app', (await page.getAttribute('.plan--pro .btn', 'href')) === 'app/?upgrade=1');
    ok('FAQ has the seven required questions', ['What is Orvane', 'Is Orvane free', 'What is included in Premium', 'Can I install it on my phone', 'Does it work offline', 'How do subscriptions work', 'How do I cancel Premium'].every((q) => new RegExp(q).test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))));
    await page.click('.faq details:first-child summary'); ok('FAQ opens', await page.$eval('.faq details:first-child', (d) => d.open));
    const foot = (await page.textContent('.foot')).replace(/\s+/g, ' ');
    ok('footer: Privacy, Terms, Contact, Login, Get Started', ['Privacy policy', 'Terms and conditions', 'Contact', 'Log in', 'Get started'].every((t) => foot.includes(t)));
    ok('no features advertised that are not built', !/open banking|bank connection|link your bank|crypto|invest/i.test(await page.textContent('main')));
    // images
    await page.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach((i) => { i.loading = 'eager'; })); await page.waitForTimeout(900);
    const broken = await page.$$eval('img', (im) => im.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src')));
    ok('all images load', broken.length === 0, broken.join(','));
    ok('every image has alt text, width and height (no layout jump)', await page.$$eval('img', (im) => im.every((i) => i.hasAttribute('alt') && i.width > 0 && i.getAttribute('height'))));
    ok('screenshots are small enough for fast loading (each < 80 KB)', fs.readdirSync(path.join(ROOT, 'site/shots')).every((f) => fs.statSync(path.join(ROOT, 'site/shots', f)).size < 80 * 1024));
    ok('no tracking, ads or third-party requests of any kind', external.length === 0, external.join(','));
    ok('no cookies or storage written by the landing page', (await ctx.cookies()).length === 0 && (await page.evaluate(() => localStorage.length)) === 0);
    ok('no console / page errors', errors.length === 0, errors.join('|'));
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); ok('390px: no sideways scrolling', w[0] <= w[1], w.join('/'));
    // mobile menu
    await page.click('#navMenu'); ok('mobile menu opens', await page.isVisible('#navLinks')); await page.click('#navLinks a[href="#pricing"]'); await page.waitForTimeout(500);
    ok('menu link scrolls to Pricing and the menu closes', !(await page.isVisible('#navLinks')) && (await page.$eval('#pricing', (e) => e.getBoundingClientRect().top)) < 200);
    // install tabs
    await page.click('#tab-android'); ok('install tabs switch (Android)', await page.isVisible('#panel-android') && !(await page.isVisible('#panel-ios')) && (await page.getAttribute('#tab-android', 'aria-selected')) === 'true');
    await page.click('#tab-desktop'); ok('install tabs switch (Desktop)', await page.isVisible('#panel-desktop'));
    ok('install button hands over to the app', (await page.getAttribute('#install .btn--primary', 'href')) === 'app/?install=1');
    await ctx.close(); }

  { const { ctx, page, errors } = await open({ viewport: { width: 320, height: 640 } });
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); ok('320px: no sideways scrolling', w[0] <= w[1], w.join('/'));
    ok('320px: nav buttons visible', await page.isVisible('.nav__cta .btn--primary') && await page.isVisible('#navMenu'));
    await ctx.close(); }
  for (const scheme of ['light', 'dark']) { const { ctx, page } = await open({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
    const logo = await page.$eval('.nav__logo img', (i) => i.currentSrc.split('/').pop());
    ok(`desktop ${scheme}: correct logo variant for the background`, logo === (scheme === 'dark' ? 'orvane-logo-dark.svg' : 'orvane-logo-light.svg'), logo);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ok(`desktop ${scheme}: ${scheme} page background`, scheme === 'dark' ? bg === 'rgb(10, 18, 48)' : bg === 'rgb(245, 247, 251)', bg);
    ok(`desktop ${scheme}: nav links visible, menu button hidden`, await page.isVisible('.nav__links') && !(await page.isVisible('#navMenu')));
    await ctx.close(); }
  { const { ctx, page } = await open({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', hasTouch: true });
    ok('iPhone visitors see the iPhone install steps first', await page.isVisible('#panel-ios') && /Share/.test(await page.textContent('#panel-ios')) && /Open as Web App/.test(await page.textContent('#panel-ios'))); await ctx.close(); }
  { const { ctx, page } = await open({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36' });
    ok('Android visitors see the Android steps first', await page.isVisible('#panel-android')); await ctx.close(); }
  { const { ctx, page } = await open({ reducedMotion: 'reduce' });
    ok('reduced motion: content visible straight away', (await page.$$eval('.reveal', (e) => e.every((x) => getComputedStyle(x).opacity === '1')))); await ctx.close(); }

  // ---------- 2. hand-over: installed app, old links, e-mail links ----------
  { const { ctx, page } = await open({}, base, STANDALONE);
    ok('installed app (standalone) opening the old root address goes straight to /app/', new URL(page.url()).pathname === '/app/', page.url()); await ctx.close(); }
  { const { ctx, page } = await open({}, base + '#/planner');
    ok('old bookmark / notification link (/#/planner) lands in the app on that screen', new URL(page.url()).pathname === '/app/' && new URL(page.url()).hash === '#/planner', page.url()); await ctx.close(); }
  { const { ctx, page } = await open({}, base + '?code=abc123');
    ok('e-mail confirmation link that lands on the root is forwarded to the app with its code', new URL(page.url()).pathname === '/app/' && new URL(page.url()).searchParams.get('code') === 'abc123', page.url()); await ctx.close(); }
  { const { ctx, page } = await open({}, base + '#access_token=x&type=recovery');
    ok('password-reset link on the root is forwarded to the app', new URL(page.url()).pathname === '/app/' && /type=recovery/.test(page.url()), page.url()); await ctx.close(); }

  // ---------- 3. the app lives at /app/ and is installable from there ----------
  { const { ctx, page } = await open({}, base + 'app/');
    await page.waitForFunction(() => window.DAYMATE, null, { timeout: 8000 });
    ok('app is served from /app/', new URL(page.url()).pathname === '/app/');
    const man = await page.evaluate(async () => { const href = document.querySelector('link[rel=manifest]').href; const m = await (await fetch(href)).json(); return { href, m, start: new URL(m.start_url, href).pathname, scope: new URL(m.scope, href).pathname, icons: m.icons.map((i) => new URL(i.src, href).pathname) }; });
    ok('manifest start_url and scope are the app, never the landing page', man.start === '/app/' && man.scope === '/app/', JSON.stringify([man.start, man.scope]));
    ok('manifest: standalone, theme and background colours, icons all exist', man.m.display === 'standalone' && !!man.m.theme_color && !!man.m.background_color && man.icons.length >= 3 && man.icons.every((i) => fs.existsSync(path.join(ROOT, i))), JSON.stringify(man.icons));
    ok('manifest has a maskable icon', man.m.icons.some((i) => /maskable/.test(i.purpose)));
    await page.waitForTimeout(1500);
    const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? { scope: new URL(r.scope).pathname, script: new URL((r.active || r.installing || r.waiting || {}).scriptURL || '').pathname } : null; });
    ok('app service worker is registered for /app/ only', sw && sw.scope === '/app/' && sw.script === '/app/service-worker.js', JSON.stringify(sw));
    ok('app asks search engines not to index it', (await page.getAttribute('meta[name=robots]', 'content')) === 'noindex');
    const pre = await page.evaluate(async () => { const k = (await caches.keys()).find((x) => /^daymate-app-v/.test(x)); if (!k) return null; const c = await caches.open(k); return (await c.keys()).map((r) => new URL(r.url).pathname); });
    ok('app cache holds the app, never the landing page', pre && pre.length > 10 && !pre.includes('/') && !pre.includes('/index.html') && pre.some((p) => p.startsWith('/app/')), JSON.stringify((pre || []).slice(0, 4)));
    ok('legal pages stay reachable from the app (links point to ../privacy.html)', (await page.$$eval('#authGate a', (a) => a.map((x) => x.pathname))).every((p) => ['/privacy.html', '/terms.html'].includes(p)));
    await ctx.close(); }

  // ---------- 4. the retired root worker cleans up and steps aside ----------
  { const { ctx, page } = await open({}, base + 'privacy.html');
    const r = await page.evaluate(async () => {
      await caches.open('daymate-v0.22.3').then((c) => c.put('/x', new Response('old')));          // what the old root worker left behind
      const reg = await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
      await new Promise((res) => { const w = reg.installing || reg.waiting || reg.active; if (w && w.state === 'activated') return res(); w.addEventListener('statechange', () => (w.state === 'activated' || w.state === 'redundant') && res()); });
      await new Promise((res) => setTimeout(res, 800));
      return { regs: (await navigator.serviceWorker.getRegistrations()).filter((x) => new URL(x.scope).pathname === '/').length, old: (await caches.keys()).filter((k) => /^daymate-v\d/.test(k)).length };
    });
    ok('retired root worker removes itself and the old root caches', r.regs === 0 && r.old === 0, JSON.stringify(r));
    ok('retired root worker never caches anything', !/caches\.(open|put|add)/.test(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8')) && !/addEventListener\('fetch'/.test(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8')));
    await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
