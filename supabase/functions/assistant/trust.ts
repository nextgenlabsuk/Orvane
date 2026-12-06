// DAYMATE assistant — "an AI you can trust" helpers (pure functions, no network, easy to test).
// What the assistant says must match what the app actually did, and the person must be told when it could not see everything.
import { estimateTokens, weekdayName, type Proposal } from "./logic.ts";

/** How many proposals the model actually sent (before anything was filtered out). */
export const countRaw = (raw: unknown): number => (Array.isArray(raw) ? raw.filter((x) => x && typeof x === "object").length : 0);

/** Honest note when some of what the model suggested was dropped (unknown item, bad date, over the cap…). "" when nothing was dropped. */
export function droppedNote(rawCount: number, kept: number): string {
  const n = rawCount - kept;
  if (n <= 0) return "";
  return n === 1 ? "I couldn’t apply 1 of those." : `I couldn’t apply ${n} of those.`;
}

/** The reply may say "I've added it" while the card is still waiting for a day. Say plainly that nothing has been added yet. */
export function undatedNote(proposals: Proposal[]): string {
  const open = proposals.filter((p) => p.op === "add" && !p.date && p.needs_clarification && !["shopping", "home_note"].includes(p.kind));
  if (!open.length) return "";
  return open.length === 1 ? `Nothing is added yet: I need a day for \u201c${open[0].title}\u201d. Pick one on the card and tap Add.` : `Nothing is added yet: I need a day for ${open.length} of these. Pick one on each card and tap Add.`;
}

/** Note for when the planner context was cut to fit the input budget. */
export function trimmedNote(daysSeen: number): string {
  return `I could only see the next ${daysSeen} day${daysSeen === 1 ? "" : "s"} of your planner for this one.`;
}

export type FittedContext = { text: string; daysSeen: number; trimmed: boolean };
/**
 * Build the planner context within a token budget. Trims the FARTHEST dates first (shrinking the horizon), then memories,
 * and never below `minDays`. `build(days, memoryLimit)` renders the context for a given horizon.
 */
export function fitContext(build: (days: number, memoryLimit: number) => string, fullDays: number, budgetTokens: number, minDays = 3): FittedContext {
  let days = fullDays, mem = 40;
  let text = build(days, mem);
  if (estimateTokens(text) <= budgetTokens) return { text, daysSeen: days, trimmed: false };
  for (const m of [20, 10, 0]) { mem = m; text = build(days, mem); if (estimateTokens(text) <= budgetTokens) return { text, daysSeen: days, trimmed: true }; }
  while (days > minDays) {
    days = days > 14 ? Math.max(minDays, days - 7) : days - 1;
    text = build(days, mem);
    if (estimateTokens(text) <= budgetTokens) break;
  }
  return { text, daysSeen: days, trimmed: true };
}

/** More room for long lists ("add milk, eggs… ×30") so the reply is not cut off mid-JSON. Never below the configured base, never above 2400. */
export function outputTokensFor(message: string, base: number): number {
  const parts = message.split(/[\n,;]|\band\b/i).filter((s) => s.trim().length > 1).length;
  if (parts <= 6 || base >= 2400) return base;
  return Math.min(2400, Math.max(base, 350 + parts * 60));
}

const DAY = (d: string) => weekdayName(d).slice(0, 3);
/**
 * Two or more date moves from one message become ONE group that always waits for a tap ("Move 3 items from Thu to Fri").
 * Returns a warning line for the reply when a group was made.
 */
export function groupMoves(proposals: Proposal[]): string {
  const moves = proposals.filter((p) => p.op === "update" && p.changes?.date && !p.ask_date);
  if (moves.length < 2) return "";
  const froms = new Set(moves.map((p) => p.target?.date || ""));
  const tos = new Set(moves.map((p) => p.changes!.date));
  const from = froms.size === 1 && [...froms][0] ? DAY([...froms][0]) : "";
  const to = tos.size === 1 ? DAY([...tos][0]) : "";
  const label = `Move ${moves.length} items${from ? ` from ${from}` : ""}${to ? ` to ${to}` : ""}`;
  for (const p of moves) { p.group = label; p.requires_confirm = true; }
  return "Check these before you confirm: if any of them repeat, only that one day is moved.";
}

/** Join the honest notes onto the model's reply (each on its own line, never duplicated). */
export function appendNotes(reply: string, notes: string[]): string {
  let out = reply;
  for (const n of notes) if (n && !out.includes(n)) out += `\n\n${n}`;
  return out.slice(0, 3200);
}
