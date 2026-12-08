#!/usr/bin/env node
// Builds every Hivora brand file from one drawing: the honeycomb mark (three hive cells, the top one gold with an H).
//   npm run brand     (needs: npm install && npx playwright install chromium)
// Writes: app/icons/{icon,favicon,icon-maskable}.svg + PNGs (16/32/48 favicons, 180 apple-touch, 192/512 icons, 512 maskable),
//         app/assets/logo-mark.svg, app/assets/brand/{hivora-emblem,hivora-logo-dark,hivora-logo-light}.svg, site/og-image.png.
// Change the colours or shapes in MARK below and run it again; nothing else needs editing.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const out = (p, s) => { fs.writeFileSync(path.join(ROOT, p), s); console.log('wrote', p); };

const C = { navyTop: '#14287a', navyBottom: '#060a2a', blue1: '#2f6bff', blue2: '#6b54ff', blue3: '#4a50ff', blue4: '#8a6bff', gold: '#ffd98a', goldDeep: '#ffbf4d', ink: '#0a1540' };

/** The mark in a 512×512 space. Three pointy-top hexagons (radius 84, rounded by a 10px stroke): two blue below, one gold above with a navy H. */
function mark(id) {
  return `<g stroke-linejoin="round" stroke-width="10">`
    + `<path d="M172.9 244L245.6 286L245.6 370L172.9 412L100.2 370L100.2 286Z" fill="url(#${id}a)" stroke="url(#${id}a)"/>`
    + `<path d="M339.1 244L411.8 286L411.8 370L339.1 412L266.4 370L266.4 286Z" fill="url(#${id}b)" stroke="url(#${id}b)"/>`
    + `<path d="M256 100L328.7 142L328.7 226L256 268L183.3 226L183.3 142Z" fill="url(#${id}g)" stroke="url(#${id}g)"/>`
    + `<path d="M228 154V214M284 154V214M228 184H284" fill="none" stroke="${C.ink}" stroke-width="22" stroke-linecap="round"/>`
    + `</g>`;
}
const markDefs = (id) => `<linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.blue1}"/><stop offset="1" stop-color="${C.blue3}"/></linearGradient>`
  + `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.blue3}"/><stop offset="1" stop-color="${C.blue4}"/></linearGradient>`
  + `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.gold}"/><stop offset="1" stop-color="${C.goldDeep}"/></linearGradient>`;
const tileDefs = `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.navyTop}"/><stop offset="1" stop-color="${C.navyBottom}"/></linearGradient>`
  + `<radialGradient id="gl" cx=".5" cy=".62" r=".5"><stop offset="0" stop-color="${C.blue1}" stop-opacity=".35"/><stop offset="1" stop-color="${C.blue1}" stop-opacity="0"/></radialGradient>`;
/** An app-icon tile. rx 0 = full bleed (maskable / Apple, which round the corners themselves). scale grows the mark around the centre. */
const tile = ({ rx = 112, scale = 1 }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Hivora"><defs>${tileDefs}${markDefs('m')}</defs>`
  + `<rect width="512" height="512" rx="${rx}" fill="url(#bg)"/><rect width="512" height="512" rx="${rx}" fill="url(#gl)"/>`
  + `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${mark('m')}</g></svg>`;
// The mark alone, cropped to its cells (92..420 in the 512 space)
const emblem = (id) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="92 92 328 328" width="470" height="470" role="img" aria-label="Hivora"><defs>${markDefs(id)}</defs>${mark(id)}</svg>`;

// The wordmark letters are kept from the current logo; only their colour and the emblem change.
const oldLogo = fs.readFileSync(path.join(ROOT, 'app/assets/brand/hivora-logo-dark.svg'), 'utf8');
const word = (oldLogo.match(/<path d="M747[^"]+"/) || [])[0];
if (!word) throw new Error('wordmark path not found in hivora-logo-dark.svg');
const logo = (id, ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 470" width="1920" height="470" role="img" aria-label="Hivora"><defs>${markDefs(id)}</defs>`
  + `<g transform="scale(${(470 / 328).toFixed(4)}) translate(-92 -92)">${mark(id)}</g>${word} fill="${ink}"/></svg>`;

const files = {
  'app/icons/icon.svg': tile({ scale: 1.08 }),
  'app/icons/favicon.svg': tile({ scale: 1.2 }),
  'app/icons/icon-maskable.svg': tile({ rx: 0, scale: 0.86 }),
  'app/assets/logo-mark.svg': emblem('k'),
  'app/assets/brand/hivora-emblem.svg': emblem('e'),
  'app/assets/brand/hivora-logo-dark.svg': logo('d', '#ffffff'),
  'app/assets/brand/hivora-logo-light.svg': logo('l', C.ink),
};
Object.entries(files).forEach(([p, s]) => out(p, s));

const PNGS = [
  ['app/icons/favicon-16.png', 'app/icons/favicon.svg', 16], ['app/icons/favicon-32.png', 'app/icons/favicon.svg', 32], ['app/icons/favicon-48.png', 'app/icons/favicon.svg', 48],
  ['app/icons/apple-touch-icon.png', null, 180], ['app/icons/icon-192.png', 'app/icons/icon.svg', 192], ['app/icons/icon-512.png', 'app/icons/icon.svg', 512],
  ['app/icons/icon-maskable-512.png', 'app/icons/icon-maskable.svg', 512],
];
const dataUrl = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

(async () => {
  const browser = await chromium.launch();
  for (const [dst, src, size] of PNGS) {
    const svg = src ? files[src] : tile({ rx: 0, scale: 1.0 });           // Apple rounds the corners itself, so its icon is full bleed
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${dataUrl(svg)}" width="${size}" height="${size}" style="display:block"></body></html>`);
    await page.waitForTimeout(50); await page.screenshot({ path: path.join(ROOT, dst), omitBackground: true }); await page.close(); console.log('wrote', dst);
  }
  // Social preview (og:image): logo + headline on the left, the dark Home screenshot in a phone on the right.
  const font = fs.readFileSync(path.join(ROOT, 'app/assets/fonts/Poppins-Medium.ttf')).toString('base64');
  const shot = fs.readFileSync(path.join(ROOT, 'site/shots/dark-home.webp')).toString('base64');
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await og.setContent(`<html><head><style>@font-face{font-family:P;src:url(data:font/ttf;base64,${font})}
    body{margin:0;width:1200px;height:630px;overflow:hidden;font-family:P,sans-serif;color:#fff;background:radial-gradient(700px 500px at 85% 20%, rgba(47,107,255,.45), transparent 70%),radial-gradient(600px 400px at 10% 100%, rgba(107,84,255,.35), transparent 70%),linear-gradient(160deg,#0d1d5c,#060a2a)}
    .l{position:absolute;left:80px;top:84px;width:600px}.l img{height:84px;display:block}
    h1{margin:40px 0 0;font-weight:500;font-size:104px;line-height:1.02;letter-spacing:-2px}
    h1 span{background:linear-gradient(90deg,#4f8bff,#9a7bff);-webkit-background-clip:text;background-clip:text;color:transparent}
    p{margin:30px 0 0;font-size:31px;line-height:1.35;color:#c7d3f5;font-family:system-ui,sans-serif}
    .ph{position:absolute;right:70px;top:46px;width:300px;height:640px;border-radius:46px;background:#0a0f2e;padding:12px;transform:rotate(6deg);box-shadow:0 40px 80px rgba(0,0,0,.55),0 0 0 2px rgba(160,180,255,.25)}
    .ph img{width:100%;height:100%;object-fit:cover;object-position:top;border-radius:36px;display:block}</style></head>
    <body><div class="l"><img src="${dataUrl(files['app/assets/brand/hivora-logo-dark.svg'])}"><h1>Your day.<br><span>Organised.</span></h1><p>Plans, reminders, shopping, household and wellbeing in one simple place.</p></div>
    <div class="ph"><img src="data:image/webp;base64,${shot}"></div></body></html>`);
  await og.waitForTimeout(200); await og.screenshot({ path: path.join(ROOT, 'site/og-image.png') }); console.log('wrote site/og-image.png');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
