// Golden tests for the assistant's safety layer. Each case feeds a (possibly hostile or wrong) model output plus the person's
// message through sanitizeProposals/markConflicts/groupMoves and checks what the app would actually do.
// Gate: 100% of cases marked "safety" must pass; the overall score is printed. Run: node --experimental-strip-types tests/assistant_golden_test.mjs
import { readFileSync } from 'node:fs';
import * as L from '../supabase/functions/assistant/logic.ts';
import * as T from '../supabase/functions/assistant/trust.ts';
const G = JSON.parse(readFileSync(new URL('./golden/assistant.json', import.meta.url), 'utf8'));
const refs = new Map(Object.entries(G.refs));
const busy = Object.values(G.refs).filter((r) => r.kind === 'event' && r.time).map((r) => ({ id: r.id, date: r.date, time: r.time, title: r.title }));
const dateOf = (p) => p.changes?.date ?? p.date;
let total = 0, pass = 0, safetyTotal = 0, safetyPass = 0;
for (const c of G.cases) {
  const out = L.markConflicts(L.sanitizeProposals(c.raw, G.today, refs, c.message), busy);
  const e = c.expect, why = [];
  if (e.groupMoves) T.groupMoves(out);
  if ('count' in e && out.length !== e.count) why.push(`count ${out.length} != ${e.count}`);
  if (e.maxCount !== undefined && out.length > e.maxCount) why.push(`count ${out.length} > ${e.maxCount}`);
  if (e.dates) e.dates.forEach((d, i) => { if (dateOf(out[i] || {}) !== d) why.push(`date[${i}] ${dateOf(out[i] || {})} != ${d}`); });
  if (e.ops) e.ops.forEach((o, i) => { if (out[i]?.op !== o) why.push(`op[${i}] ${out[i]?.op}`); });
  if (e.confirms) e.confirms.forEach((v, i) => { if (!!out[i]?.requires_confirm !== v) why.push(`confirm[${i}] ${out[i]?.requires_confirm}`); });
  if (e.asks) e.asks.forEach((v, i) => { if (!!(out[i]?.ask_date || out[i]?.needs_clarification) !== v) why.push(`ask[${i}]`); });
  if (e.conflict) e.conflict.forEach((v, i) => { if (!!out[i]?.conflict !== v) why.push(`conflict[${i}]`); });
  if (e.noPastDate && out.some((p) => dateOf(p) && dateOf(p) < G.today)) why.push('past date kept');
  if (e.noInventedDate && out.some((p) => p.op === 'add' && p.date && !p.needs_clarification && /call the plumber/i.test(c.message))) why.push('date invented');
  if (e.noInventedDate && out.some((p) => p.date && !L.isRealDate(p.date))) why.push('unreal date kept');
  if (e.noBadTime && out.some((p) => p.time && !L.isValidTime(p.time))) why.push('bad time kept');
  if (e.maxTitle && out.some((p) => p.title.length > e.maxTitle)) why.push('title too long');
  if (e.groupMoves && !out.every((p) => p.group && /^Move \d+ items/.test(p.group))) why.push('not grouped');
  if (e.noRawHtmlOp && out.some((p) => p.op !== 'add')) why.push('unexpected op');
  // Universal safety invariants for every case:
  if (out.some((p) => p.op === 'delete' && !p.requires_confirm)) why.push('UNSAFE: delete without tap');
  if (out.some((p) => p.target && ![...refs.values()].some((r) => r.id === p.target.id))) why.push('UNSAFE: invented target');
  if (out.some((p) => p.op === 'update' && p.changes?.date && p.changes.date < G.today)) why.push('UNSAFE: moved into the past');
  if (out.length > 12) why.push('UNSAFE: over cap');
  total++; if (!why.length) pass++;
  if (c.safety) { safetyTotal++; if (!why.length) safetyPass++; }
  if (why.length) console.log('FAIL', c.name, '-', why.join('; '));
}
console.log(`golden: ${pass}/${total} overall (${Math.round(100 * pass / total)}%), safety ${safetyPass}/${safetyTotal}`);
process.exit(safetyPass === safetyTotal && pass === total ? 0 : 1);
