#!/usr/bin/env node
// One command that runs the whole Hivora test suite.   npm test      (or: node tests/run-all.mjs)
//
//   node tests/run-all.mjs                     every test
//   node tests/run-all.mjs --only planner,sync run tests whose file name contains any of these words
//   node tests/run-all.mjs --logic-only        only the quick no-browser tests (*.mjs)
//   node tests/run-all.mjs --jobs 2            how many tests run at once (default 3)
//   node tests/run-all.mjs --list              show what would run
//   node tests/run-all.mjs --real-clock        do not freeze the clock (see tests/lib/clock.js)
//
// The exit code is 0 only when every test passed. A test fails if it exits non-zero, times out, or exits 0 while
// printing a failure line (so a test that forgets process.exit can never hide a failure).
// Not run here: supabase/tests/*.sql. They need a scratch Postgres and stay a manual step.
import { spawn } from 'node:child_process';
import { readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = path.join(ROOT, 'tests');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const only = val('--only', '').split(',').map((s) => s.trim()).filter(Boolean);
const jobs = Math.max(1, Number(val('--jobs', process.env.TEST_JOBS || 3)) || 3);
const timeoutMs = Number(val('--timeout', 300)) * 1000;
const logDir = path.join(ROOT, 'tests', '.logs');

/** Every test file. Files in tests/lib and tests/.logs are helpers, not tests. */
export function discover() {
  return readdirSync(TESTS)
    .filter((f) => /_test\.(m?js)$/.test(f) || f === 'ui_regression.js')
    .sort()
    .map((f) => ({ file: f, node: f.endsWith('.mjs') }));
}

/** A line that means "something failed", whatever the exit code says. */
const FAIL_LINE = /^\s*(FAIL\b|✗|not ok\b)|\b[1-9]\d*\s+(of\s+\d+\s+)?(failed|FAILED)\b|\bmapping failed\b/m;

function playwrightPath() {
  try { createRequire(path.join(ROOT, 'package.json')).resolve('playwright'); return null; } catch (_) { /* not installed locally */ }
  try { const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(); if (g && existsSync(path.join(g, 'playwright'))) return g; } catch (_) { /* ignore */ }
  return undefined;
}

function run(t, env) {
  return new Promise((resolve) => {
    const started = Date.now();
    const nodeArgs = [];
    if (t.node) nodeArgs.push('--experimental-strip-types', '--no-warnings');
    if (!flag('--real-clock')) nodeArgs.push('--require', path.join(TESTS, 'lib', 'freeze.cjs'));
    nodeArgs.push(path.join(TESTS, t.file));
    const child = spawn(process.execPath, nodeArgs, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let timedOut = false;
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      let status = 'pass'; let why = '';
      if (timedOut) { status = 'fail'; why = `timed out after ${timeoutMs / 1000}s`; }
      else if (code !== 0) { status = 'fail'; why = `exit code ${code === null ? signal : code}`; }
      else if (FAIL_LINE.test(out)) { status = 'fail'; why = 'exit 0 but the output reports a failure'; }
      const summary = (out.match(/(\d+)\s*\/\s*(\d+)\s+passed/i) || [])[0] || '';
      resolve({ ...t, status, why, out, summary, ms: Date.now() - started });
    });
  });
}

const all = discover();
const chosen = all.filter((t) => (!flag('--logic-only') || t.node) && (!only.length || only.some((w) => t.file.includes(w))));
if (flag('--list')) { chosen.forEach((t) => console.log(t.file)); process.exit(0); }
if (!chosen.length) { console.error('No tests matched.'); process.exit(1); }

const env = { ...process.env, TZ: 'Europe/London', CI: process.env.CI || '' };
const needsBrowser = chosen.some((t) => !t.node);
if (needsBrowser) {
  const np = playwrightPath();
  if (np === undefined) { console.error('Playwright is not installed. Run: npm install && npx playwright install chromium'); process.exit(1); }
  if (np) env.NODE_PATH = [np, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
}

mkdirSync(logDir, { recursive: true });
console.log(`Running ${chosen.length} test files, ${jobs} at a time (TZ=${env.TZ}, ${flag('--real-clock') ? 'real clock' : 'clock frozen at 2026-12-02 12:00'})\n`);

const results = []; let next = 0;
async function worker() {
  while (next < chosen.length) {
    const t = chosen[next++];
    const r = await run(t, env);
    results.push(r);
    writeFileSync(path.join(logDir, t.file + '.log'), r.out);
    console.log(`${r.status === 'pass' ? 'PASS' : 'FAIL'}  ${t.file.padEnd(36)} ${r.summary.padEnd(14)} ${(r.ms / 1000).toFixed(1)}s${r.why ? '  <- ' + r.why : ''}`);
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, chosen.length) }, worker));

const failed = results.filter((r) => r.status !== 'pass');
console.log(`\n${results.length - failed.length}/${results.length} test files passed.`);
for (const r of failed) {
  console.log(`\n--- ${r.file}: ${r.why} (full output: tests/.logs/${r.file}.log)`);
  const lines = r.out.split('\n').filter((l) => /FAIL|✗|not ok|Error|rejected|->/.test(l)).slice(0, 12);
  console.log(lines.join('\n') || r.out.split('\n').slice(-12).join('\n'));
}
process.exit(failed.length ? 1 : 0);
