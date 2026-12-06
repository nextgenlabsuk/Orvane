// Stage 3 unit tests: honest notes, context budget, output budget, moves. Run: node --experimental-strip-types tests/assistant_trust_test.mjs
import * as L from '../supabase/functions/assistant/logic.ts';
import * as T from '../supabase/functions/assistant/trust.ts';
import * as P from '../supabase/functions/assistant/providers.ts';
let bad = 0, n = 0; const t = (name, cond, d = '') => { n++; if (!cond) { bad++; console.log('FAIL', name, d); } };
const TODAY = '2026-11-24'; // Tuesday

// 1. dropped-actions note
t('no note when all applied', T.droppedNote(3, 3) === '');
t('note for one', /couldn.t apply 1 of those/.test(T.droppedNote(3, 2)));
t('note for many', /couldn.t apply 2 of those/.test(T.droppedNote(4, 2)));
t('countRaw ignores junk', T.countRaw([{ a: 1 }, null, 'x', { b: 2 }]) === 2 && T.countRaw('nope') === 0);
t('appendNotes adds once', T.appendNotes('Hi', ['A.', 'A.', '']) === 'Hi\n\nA.');

// 2. context budget trims farthest dates first, never refuses
const items = [];
for (let d = 0; d < 30; d++) for (let k = 0; k < 4; k++) items.push({ id: `i${d}-${k}`, tkind: 'task', date: L.addDays(TODAY, d), time: '', label: `Task number ${d}-${k} with a fairly long title`, done: false, kind: 'task', category: 'personal', priority: 'normal' });
const refs = L.assignRefs(items, [], [], []);
const build = (days, mem) => L.buildContext({ today: TODAY, items, memories: [], plan: 'premium', shopping: [], weather: '', home: [], habits: [], horizonDays: days, memoryLimit: mem });
const full = build(30, 40);
const fit = T.fitContext(build, 30, 400);
t('trimmed when over budget', fit.trimmed && fit.daysSeen < 30 && fit.daysSeen >= 3, JSON.stringify([fit.trimmed, fit.daysSeen]));
t('trim keeps nearest dates', fit.text.includes(L.addDays(TODAY, 1)) && !fit.text.includes(L.addDays(TODAY, 29)));
const roomy = T.fitContext(build, 30, 100000);
t('not trimmed when roomy', !roomy.trimmed && roomy.daysSeen === 30 && roomy.text === full);
t('never below 3 days', T.fitContext(build, 30, 1).daysSeen === 3);
t('trimmed note wording', /next 12 days/.test(T.trimmedNote(12)) && /next 1 day /.test(T.trimmedNote(1)));
t('context says horizon used', /NEXT 5 DAYS/.test(build(5, 0)));

// too_long only concerns the message: history can shrink to nothing, never null
t('fitHistory empty history is fine', Array.isArray(L.fitHistory([], 100, 6000)));

// 3. output tokens
t('short message keeps base', T.outputTokensFor('add milk', 1000) === 1000);
const big = Array.from({ length: 40 }, (_, i) => `item${i}`).join(', ');
t('big list raises output', T.outputTokensFor(big, 1000) > 1000 && T.outputTokensFor(big, 1000) <= 2400);
t('never lowers base', T.outputTokensFor(big, 3000) === 3000);

// provider truncation flags
const realFetch = globalThis.fetch;
const mock = (body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 }); };
const env = (m) => ({ get: (k) => m[k] });
let flag = null;
mock({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"rep' }] } }] });
await P.getProvider(env({ GEMINI_API_KEY: 'k' })).complete({ system: 's', messages: [], onFinish: (f) => { flag = f.truncated; } });
t('gemini truncated flag', flag === true);
mock({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{}' }] } }] });
await P.getProvider(env({ GEMINI_API_KEY: 'k' })).complete({ system: 's', messages: [], onFinish: (f) => { flag = f.truncated; } });
t('gemini normal not truncated', flag === false);
mock({ stop_reason: 'max_tokens', content: [{ text: '{' }] });
await P.getProvider(env({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' })).complete({ system: 's', messages: [], onFinish: (f) => { flag = f.truncated; } });
t('anthropic truncated flag', flag === true);
mock({ choices: [{ finish_reason: 'length', message: { content: '{' } }] });
await P.getProvider(env({ AI_PROVIDER: 'openai-compatible', AI_API_KEY: 'k' })).complete({ system: 's', messages: [], onFinish: (f) => { flag = f.truncated; } });
t('openai truncated flag', flag === true);
globalThis.fetch = realFetch;

// 4. moves
const mk = (id, kind, title, date, time) => ({ id, kind, title, date, time });
const refMap = new Map([['t1', mk('a', 'task', 'Dentist forms', '2026-11-26', null)], ['t2', mk('b', 'event', 'Swimming', '2026-11-26', '16:00')], ['t3', mk('c', 'event', 'Cubs', '2026-11-27', '16:30')]]);
const mv = (ref, extra = {}) => ({ op: 'update', ref, ...extra });
const one = L.sanitizeProposals([mv('t1', { date: '2026-11-27' })], TODAY, refMap, 'move the dentist forms to friday');
t('single move keeps date, no confirm', one.length === 1 && one[0].changes.date === '2026-11-27' && !one[0].requires_confirm);
const rel = L.sanitizeProposals([mv('t1', { date: '2026-11-10' })], TODAY, refMap, 'move the dentist forms to friday');
t("invalid model date replaced by the day written", rel[0].changes.date === '2026-11-27', JSON.stringify(rel[0].changes));
const noDate = L.sanitizeProposals([mv('t1', { needs_clarification: 'Which day?' })], TODAY, refMap, 'move the dentist forms to tomorrow');
t('relative date on update with no model date', noDate[0].changes?.date === '2026-11-25', JSON.stringify(noDate[0]));
const ask = L.sanitizeProposals([mv('t1', { date: '2026-11-27' })], TODAY, refMap, 'move the dentist forms');
t('no date written keeps model date', ask[0].changes?.date === '2026-11-27');
// clash on move
const moved = L.sanitizeProposals([mv('t3', { date: '2026-11-26' })], TODAY, refMap, 'move cubs to thursday');
const flagged = L.markConflicts(moved, [{ id: 'b', date: '2026-11-26', time: '16:00', title: 'Swimming' }, { id: 'c', date: '2026-11-27', time: '16:30', title: 'Cubs' }]);
t('move onto a clash is flagged', /Swimming/.test(flagged[0].conflict || ''), JSON.stringify(flagged[0]));
const self = L.sanitizeProposals([mv('t2', { date: '2026-11-26', time: '16:30' })], TODAY, refMap, 'move swimming to 4.30');
t('move never clashes with itself', !L.markConflicts(self, [{ id: 'b', date: '2026-11-26', time: '16:00', title: 'Swimming' }])[0].conflict);
// grouping
const many = L.sanitizeProposals([mv('t1', { date: '2026-11-27' }), mv('t2', { date: '2026-11-27' })], TODAY, refMap, 'move everything on thursday to friday');
const warn = T.groupMoves(many);
t('multi-move grouped, needs tap', many.length === 2 && many.every((p) => p.requires_confirm && p.group === 'Move 2 items from Thu to Fri'), JSON.stringify(many.map((p) => p.group)));
t('multi-move warns about repeats', /repeat/.test(warn));
t('single move not grouped', T.groupMoves(one) === '' && one[0].group === '');

const mkU = (o) => ({ op: 'add', kind: 'event', title: 'Sam', date: null, needs_clarification: 'Which day should this be on?', ...o });
t('undated add says nothing is added yet', T.undatedNote([mkU({})]).includes('Nothing is added yet'));
t('dated add: no note', T.undatedNote([mkU({ date: '2026-12-18', needs_clarification: null })]) === '');
t('shopping: no note', T.undatedNote([mkU({ kind: 'shopping' })]) === '');

console.log(bad ? `${bad} FAILED of ${n}` : `${n}/${n} passed`); process.exit(bad ? 1 : 0);
