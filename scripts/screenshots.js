#!/usr/bin/env node
// Retake the landing-page screenshots in site/shots (8 screens × dark and light, 520×1125 WebP).
//   npm run shots            (needs: npm install && npx playwright install chromium, plus Python 3 with Pillow for WebP)
// The app is served locally with demo data seeded into this browser only; nothing touches Supabase or the live site.
// Optional: node scripts/screenshots.js --out /tmp/shots   (write somewhere else, e.g. to look before replacing)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', 'app');
const argOut = process.argv.indexOf('--out');
const OUT = argOut > 0 ? path.resolve(process.argv[argOut + 1]) : path.resolve(__dirname, '..', 'site', 'shots');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hivora-shots-'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res);
});

const pad = (n) => String(n).padStart(2, '0');
const day = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ymd1 = (monthOff, dom) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + monthOff); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(dom)}`; };

/** Believable demo data for a busy family (all made up). */
function demo() {
  const today = day(0); let n = 0; const id = () => `demo${++n}`;
  const t = (title, extra = {}) => ({ id: id(), title, priority: 'medium', category: 'personal', date: today, ...extra });
  const r = (title, kind, extra = {}) => ({ id: id(), title, kind, date: today, ...extra });
  const bills = [r('Rent', 'bill', { date: ymd1(0, 1), repeat: 'monthly', category: 'bills', done: true }), r('Council tax', 'bill', { date: day(3), repeat: 'monthly', category: 'bills' }),
    r('Energy', 'bill', { date: day(6), repeat: 'monthly', category: 'bills' }), r('Phone', 'bill', { date: day(12), repeat: 'monthly', category: 'bills' })];
  const pences = [82500, 15600, 9800, 1800];
  return {
    settings: { name: 'Alex', onboarded: true, memoryPaused: true, personalisation: { payDay: 28 } },
    tasks: [t('Book Sam’s swimming lessons', { priority: 'high', category: 'family', time: '10:00' }), t('Return the parcel', { category: 'errands' }), t('Pay school dinner money', { category: 'bills', completed: true, completedOn: today, completedAt: new Date().toISOString() }),
      t('Plan meals for the week', { date: day(1), category: 'home' })],
    reminders: [r('Dentist check-up', 'event', { time: '14:00', category: 'health', location: 'High Street Dental' }), r('Bins out', 'reminder', { time: '19:00', category: 'home' }), r('Parents’ evening', 'event', { date: day(2), time: '17:30', category: 'family' }), ...bills],
    shopping: ['Milk', 'Bread', 'Bananas', 'Chicken thighs', 'Pasta', 'Washing-up liquid'].map((name, i) => ({ id: id(), name, category: ['dairy', 'bakery', 'produce', 'meat', 'pantry', 'household'][i], checked: i === 1 })),
    household: [
      { id: id(), kind: 'chore', title: 'Hoover downstairs', every: 'weekly', due: today }, { id: id(), kind: 'chore', title: 'Change the bedding', every: 'fortnightly', due: day(2) },
      { id: id(), kind: 'chore', title: 'Clean the fridge', every: 'monthly', due: day(5) }, { id: id(), kind: 'date', title: 'Mum’s birthday', date: day(9), repeat: 'yearly' },
      { id: id(), kind: 'note', title: 'Wi-Fi password', text: 'On the back of the router' }, { id: id(), kind: 'income', title: 'Wages', pence: 175000, date: ymd1(0, 28), freq: 'monthly' },
      ...bills.map((b, i) => ({ id: id(), kind: 'amount', title: b.id, pence: pences[i] })),
    ],
    wellbeing: [{ id: id(), kind: 'mood', day: today, value: 4 }, { id: id(), kind: 'water', day: today, value: 5 }, { id: id(), kind: 'sleep', day: today, value: 445 },
      { id: id(), kind: 'habit_def', day: today, text: 'Walk 20 minutes' }, { id: id(), kind: 'habit_def', day: today, text: 'Read before bed' }],
  };
}

const SHOTS = [
  ['home', '#/home'], ['planner', '#/planner'], ['money-overview', '#/money'], ['household', '#/household'], ['wellbeing', '#/wellbeing'],
  ['more-appearance', '#/more/appearance'], ['shopping', 'shopping'], ['assistant', 'assistant'],
];

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); fs.mkdirSync(OUT, { recursive: true });
  for (const mode of ['dark', 'light']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 520 / 390, hasTouch: true, isMobile: true, colorScheme: mode, locale: 'en-GB', timezoneId: 'Europe/London' });
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|open-meteo|postcodes\.io|googlesyndication/, (r) => r.abort());
    await ctx.addInitScript(([m, data]) => { try {
      localStorage.setItem('daymate:consent', '{"analytics":false}'); localStorage.setItem('daymate:adsConsent', '{"ads":"deny"}');
      localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:theme', m);
      if (!localStorage.getItem('daymate:v1')) localStorage.setItem('daymate:v1', JSON.stringify(data));
      localStorage.setItem('daymate:saveNudgeSnooze', String(Date.now())); localStorage.setItem('daymate:installNudge', '1');
    } catch (_) { /* ignore */ } }, [mode, demo()]);
    const page = await ctx.newPage(); page.setDefaultTimeout(30000);
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
    await page.evaluate(() => { document.querySelectorAll('.whatsnew, #whatsNew, .install-nudge, .toast').forEach((e) => e.remove()); });
    for (const [name, where] of SHOTS) {
      await page.evaluate(() => { window.scrollTo(0, 0); });
      if (where.startsWith('#')) { await page.evaluate((h) => { location.hash = h; }, where); await page.waitForTimeout(700); }
      else if (where === 'shopping') { await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(500); await page.evaluate(() => { const b = document.querySelector('[data-action="open-shopping"]'); if (b) b.click(); }); await page.waitForTimeout(700); }
      else if (where === 'assistant') await stubAssistant(page);
      await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('.toast').forEach((e) => e.remove()); });
      await page.waitForTimeout(250);
      const png = path.join(TMP, `${mode}-${name}.png`); await page.screenshot({ path: png });
      if (where === 'shopping') { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
      console.log('shot', mode, name);
    }
    await ctx.close();
  }
  await browser.close(); server.close();
  // PNG -> WebP (quality chosen to stay under the landing test's 80 KB per file)
  execFileSync('python3', ['-c', `import sys,glob,os
from PIL import Image
src,out=sys.argv[1],sys.argv[2]
for f in sorted(glob.glob(os.path.join(src,'*.png'))):
    im=Image.open(f).convert('RGB').resize((520,1125), Image.LANCZOS); dst=os.path.join(out,os.path.basename(f)[:-4]+'.webp')
    for q in (80,72,64,56):
        im.save(dst,'WEBP',quality=q,method=6)
        if os.path.getsize(dst) < 78*1024: break
    print(os.path.basename(dst), os.path.getsize(dst)//1024, 'KB')`, TMP, OUT], { stdio: 'inherit' });
})().catch((e) => { console.error(e); process.exit(1); });

/** The assistant screen with a made-up conversation (the AI is stubbed in this browser; no request leaves it). */
async function stubAssistant(page) {
  await page.evaluate(async () => {
    const { session } = await import('./js/session.js');
    const q = (table) => { const b = { select() { return b; }, order() { return b; }, limit() { return b; }, eq() { return b; }, not() { return b; }, update() { return b; }, delete() { return b; },
      maybeSingle() { return Promise.resolve({ data: { ai_consent_at: new Date().toISOString() }, error: null }); },
      then(res, rej) { return Promise.resolve({ data: table === 'ai_conversations' ? [] : null, error: null }).then(res, rej); } }; return b; };
    const fri = (() => { const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7)); return d.toISOString().slice(0, 10); })();
    window.__shotNext = { data: { conversationId: 'c1', messageId: 'a1', reply: 'Done! I’ve added milk and bread to your shopping list and set a reminder to ring the garage on Friday at 2pm.', plan: 'free', used: 1, limit: 5, today: fri, proposals: [
      { kind: 'reminder', title: 'Ring the garage', date: fri, time: '14:00', priority: 'medium', category: 'personal', repeat: '', important: false, note: '', date_basis: 'Friday', needs_clarification: null, conflict: null }] }, error: null };
    session.client = { from: q, functions: { invoke: async (name, { body }) => (body && body.action === 'status' ? { data: { plan: 'free', used: 0, limit: 5, resetsAt: new Date(Date.now() + 3600e3).toISOString() }, error: null } : window.__shotNext) } };
    session.user = { id: 'demo', email: 'alex@example.com' };
    DAYMATE.Account.set({ configured: true, user: { id: 'demo', email: 'alex@example.com' } });
    location.hash = '#/assistant';
  });
  await page.waitForTimeout(800);
  const c = await page.$('[data-action="ai-consent"]'); if (c) { await c.click(); }
  await page.waitForSelector('#aiInput', { timeout: 8000 });
  await page.fill('#aiInput', 'Remind me to ring the garage on Friday at 2pm'); await page.click('.ai-send');
  await page.waitForTimeout(1200);
}
