// Release guard. Checks the things that, when forgotten, break installed copies of the app without any error:
//   1. the app version and the service-worker version match
//   2. every file the app needs is in the service worker's offline list (APP_SHELL), and nothing in it is missing
//   3. every file in app/ is either precached or listed below as deliberately not precached
//   4. config.js still requires sign-in
//   5. (CI only) a pull request that changes app/ also changes the version
//   6. the app and site use the Hivora name
// Run: node --experimental-strip-types tests/release_guard_test.mjs     (or npm run guard)
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const read = (f) => readFileSync(f, 'utf8');
const results = [];
const ok = (name, cond, detail = '') => results.push([name, !!cond, detail]);

/** Files that live in app/ on purpose but are not needed offline. Each needs a reason. */
export const NOT_PRECACHED = {
  'service-worker.js': 'the worker itself is never cached',
  'assets/brand/hivora-emblem.svg': 'brand artwork, not referenced by the app',
  'icons/favicon-16.png': 'extra favicon size, not referenced by the app',
  'icons/favicon-48.png': 'extra favicon size, not referenced by the app',
  'icons/icon-maskable.svg': 'source artwork for the maskable PNG, not referenced by the app',
};

export function parseShell(swSource) {
  const m = swSource.match(/const APP_SHELL = \[([\s\S]*?)\n\];/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
/** './js/x.js' is relative to app/; '../terms.html' is in the repo root. Returns a path relative to ROOT. */
const shellToRepoPath = (u) => path.posix.normalize(path.posix.join('app', u === './' ? 'index.html' : u));

const sw = read(path.join(APP, 'service-worker.js'));
const appJs = read(path.join(APP, 'app.js'));

// 1. versions
const swVersion = (sw.match(/const VERSION = '([^']+)'/) || [])[1];
const appVersion = (appJs.match(/\bversion:\s*'([^']+)'/) || [])[1];
ok('service worker has a VERSION', !!swVersion);
ok('app.js has APP.version', !!appVersion);
ok(`app version (${appVersion}) matches service-worker version (${swVersion})`, appVersion && swVersion && `v${appVersion}` === swVersion);
ok('cache name keeps the "daymate-" prefix the cleanup relies on', /const CACHE = `daymate-app-\$\{VERSION\}`/.test(sw));

// 2. the shell list
const shell = parseShell(sw);
ok('APP_SHELL can be read from the service worker', Array.isArray(shell) && shell.length > 10);
const shellPaths = new Set((shell || []).map(shellToRepoPath));
const dupes = (shell || []).filter((u, i, a) => a.indexOf(u) !== i);
ok('APP_SHELL has no duplicate entries', dupes.length === 0, dupes.join(', '));
const missingOnDisk = [...shellPaths].filter((p) => !existsSync(path.join(ROOT, p)));
ok('every APP_SHELL entry exists on disk (a missing one makes the whole install fail)', missingOnDisk.length === 0, missingOnDisk.join(', '));
ok('APP_SHELL includes the page and the offline entry point', shellPaths.has('app/index.html'));

// Everything the app actually uses, discovered from the code rather than a hand-kept list.
const needed = new Map(); // repo path -> where it was found
const need = (p, from) => { if (!needed.has(p)) needed.set(p, from); };
const isLocal = (u) => u && !/^([a-z][a-z0-9+.-]*:|\/\/|#|data:)/i.test(u);
const clean = (u) => u.split('#')[0].split('?')[0];
const resolveFrom = (dirRepo, u) => path.posix.normalize(path.posix.join(dirRepo, clean(u)));

const html = read(path.join(APP, 'index.html'));
for (const m of html.matchAll(/\b(?:src|href)\s*=\s*"([^"]+)"/g)) {
  if (!isLocal(m[1]) || !clean(m[1])) continue;
  const p = resolveFrom('app', m[1]);
  if (path.posix.extname(p)) need(p, 'index.html');
}
for (const css of ['styles.css', 'assistant.css']) {
  for (const m of read(path.join(APP, css)).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    if (isLocal(m[1]) && clean(m[1])) need(resolveFrom('app', m[1]), css);
  }
}
const manifest = JSON.parse(read(path.join(APP, 'manifest.json')));
for (const i of manifest.icons || []) need(resolveFrom('app', i.src), 'manifest.json');
const jsFiles = ['app.js', ...readdirSync(path.join(APP, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f)];
for (const f of jsFiles) {
  need('app/' + f, 'app/js folder');
  const dir = path.posix.dirname('app/' + f);
  const src = read(path.join(APP, f));
  for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) need(resolveFrom(dir, m[1]), f);
  // picture and font files named in code, e.g. 'assets/brand/hivora-logo-dark.svg' or './icons/icon-192.png'
  for (const m of src.matchAll(/['"`]((?:\.\/)?(?:assets|icons)\/[A-Za-z0-9_./-]+\.(?:svg|png|jpg|jpeg|webp|ttf|woff2?))['"`]/g)) need(resolveFrom('app', m[1]), f);
}
for (const m of sw.matchAll(/['"`]((?:\.\/)?(?:assets|icons)\/[A-Za-z0-9_./-]+\.(?:svg|png|jpg|jpeg|webp|ttf|woff2?))['"`]/g)) need(resolveFrom('app', m[1]), 'service-worker.js');
need('app/manifest.json', 'index.html'); need('app/styles.css', 'index.html');

const neededButNotCached = [...needed].filter(([p]) => p !== 'app/service-worker.js' && !shellPaths.has(p));
ok('every file the app loads is precached (so it works offline and cannot be half-updated)', neededButNotCached.length === 0,
  neededButNotCached.map(([p, from]) => `${p} (used by ${from})`).join('; '));
const neededButMissing = [...needed].filter(([p]) => !existsSync(path.join(ROOT, p)));
ok('every file the app refers to exists', neededButMissing.length === 0, neededButMissing.map(([p, from]) => `${p} (used by ${from})`).join('; '));

// 3. every file under app/ is accounted for
const walk = (d) => readdirSync(d).flatMap((n) => { const f = path.join(d, n); return statSync(f).isDirectory() ? walk(f) : [path.relative(APP, f).split(path.sep).join('/')]; });
const unaccounted = walk(APP).filter((rel) => !shellPaths.has('app/' + rel) && !(rel in NOT_PRECACHED));
ok('every file in app/ is either precached or listed as deliberately not precached', unaccounted.length === 0, unaccounted.join(', '));
const staleAllow = Object.keys(NOT_PRECACHED).filter((rel) => !existsSync(path.join(APP, rel)) || (shellPaths.has('app/' + rel) && rel !== 'service-worker.js'));
ok('the "not precached" list has no stale entries', staleAllow.length === 0, staleAllow.join(', '));
const usedButAllowed = Object.keys(NOT_PRECACHED).filter((rel) => needed.has('app/' + rel) && rel !== 'service-worker.js');
ok('nothing the app loads is on the "not precached" list', usedButAllowed.length === 0, usedButAllowed.join(', '));

// 4. sign-in stays required (tests rewrite this flag on the fly, so a stray "false" would otherwise ship unnoticed)
const cfg = read(path.join(APP, 'js', 'config.js'));
ok('config.js has requireLogin: true', /requireLogin:\s*true/.test(cfg));

// the old root worker must keep cleaning up after itself and never cache anything
const rootSw = read(path.join(ROOT, 'service-worker.js'));
ok('the retired root service worker never caches (it only cleans up)', !/caches\.(open|put|add)/.test(rootSw) && /unregister\(\)/.test(rootSw));

// 5. CI: changing the app must change the version
const base = process.env.BASE_REF;
if (base) {
  try {
    const changed = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`, '--', 'app'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    if (changed.length) {
      const before = execFileSync('git', ['show', `${base}:app/service-worker.js`], { cwd: ROOT, encoding: 'utf8' }).match(/const VERSION = '([^']+)'/);
      ok(`app files changed (${changed.length}) so the version must change (was ${before && before[1]}, now ${swVersion})`, before && before[1] !== swVersion);
    } else ok('no app files changed, so no version change needed', true);
  } catch (e) { ok(`could not compare with ${base}`, false, e.message.split('\n')[0]); }
} else console.log('(version-bump check skipped: set BASE_REF, as CI does for pull requests)');

// 6. the name: Hivora (made by Haycock Labs). The old name may only appear in the note that explains the change,
//    the 0.32.0 release note and the legal pages' "formerly Orvane" line. Storage keys like 'orvane:…' stay (renaming them would lose data).
{
  const files = [];
  const walk = (d) => readdirSync(d).forEach((f) => { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(html|js|css|json|svg)$/.test(f)) files.push(p); });
  walk(APP); ['index.html', 'privacy.html', 'terms.html', 'site/landing.js', 'site/landing.css'].forEach((f) => files.push(path.join(ROOT, f)));
  const allowed = /Orvane is now (Hivora|the name everywhere)|\(formerly Orvane\)|Orvane is now Hivora/;
  const left = files.flatMap((f) => read(f).split('\n').filter((l) => /\bOrvane\b|\bDayMate\b|\bDaymate\b/.test(l) && !allowed.test(l)).map((l) => `${path.relative(ROOT, f)}: ${l.trim().slice(0, 80)}`));
  ok('the app and site say Hivora, not Orvane or DayMate', left.length === 0, left.slice(0, 5).join(' | '));
  const man = JSON.parse(read(path.join(APP, 'manifest.json')));
  ok('the manifest is named Hivora', /^Hivora\b/.test(man.name) && man.short_name === 'Hivora');
}

let bad = 0;
for (const [n, c, d] of results) { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || !d ? '' : '  -> ' + d)); }
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
