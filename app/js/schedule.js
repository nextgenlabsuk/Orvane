/* ==========================================================================
   DAYMATE — in-app notification rules (pure, testable)

   This mirrors the SQL function due_notification_candidates() so that the
   in-app notification centre and the server's push notifications agree and
   share the same dedupe keys (the same alert is never created twice).
   It only fills the in-app centre while DAYMATE is open. Phone (push)
   notifications are scheduled and sent by the server, never by browser timers.
   ========================================================================== */
export const CATCHUP_MIN = 120;      // same window the server uses
export const MISSED_AFTER_MIN = 60;  // a reminder still not done this long after its time counts as missed
export const MISSED_MAX_DAYS = 7;

const pad = (n) => String(n).padStart(2, '0');

export function dueLocal(date, time, defaultTime) { return `${date}T${time || defaultTime}`; }

export function dueAt(date, time, defaultTime) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || defaultTime).split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

export function leadBody(lead, note) {
  const tail = note ? ` · ${note}` : '';
  if (lead === 0) return `Due now${tail}`;
  if (lead < 60) return `Due in ${lead} min${tail}`;
  return `Due in ${Math.floor(lead / 60)} h${tail}`;
}

export function activeLeads(prefs, premium) {
  const leads = Array.isArray(prefs.leadMinutes) && prefs.leadMinutes.length ? prefs.leadMinutes : [0];
  return premium ? leads : leads.slice(0, 1);
}

/** Which in-app notifications should exist right now that don't already? */
export function computeNotifications({ now, tasks, reminders, prefs, premium, existingKeys }) {
  const out = [];
  const nowMs = now.getTime();
  const have = new Set(existingKeys);
  const leads = activeLeads(prefs, premium);

  const consider = (sourceType, notifType, enabled, item, itemTitle, note, date, time) => {
    if (!enabled) return;
    const due = dueAt(date, time, prefs.defaultTime);
    const dl = dueLocal(date, time, prefs.defaultTime);
    const dueMs = due.getTime();
    const hhmm = `${pad(due.getHours())}:${pad(due.getMinutes())}`;

    for (const lead of leads) {
      const notifyMs = dueMs - lead * 60000;
      if (notifyMs > nowMs) continue;                          // not yet
      if (nowMs > dueMs + MISSED_AFTER_MIN * 60000) continue;  // too old: "missed" handles it
      const key = `${sourceType}:${item.id}:L${lead}:${dl}`;
      if (have.has(key)) continue;
      have.add(key);
      out.push({ type: notifType, title: itemTitle, body: leadBody(lead, note), sourceType, sourceId: item.id, dedupeKey: key });
    }

    // Missed: reminders, appointments and bills only (overdue tasks already show as "Overdue" on Home).
    if (sourceType !== 'task') {
      const ageMs = nowMs - dueMs;
      if (ageMs >= MISSED_AFTER_MIN * 60000 && ageMs <= MISSED_MAX_DAYS * 86400000) {
        const key = `missed:${sourceType}:${item.id}:${dl}`;
        if (!have.has(key)) {
          have.add(key);
          out.push({ type: 'missed', title: `Missed: ${itemTitle}`, body: `Was due ${date} at ${hhmm}`, sourceType, sourceId: item.id, dedupeKey: key });
        }
      }
    }
  };

  tasks.forEach((t) => { if (!t.completed) consider('task', 'task', prefs.tasks, t, t.title, '', t.date, t.time); });
  reminders.forEach((r) => {
    if (r.done) return;
    if (r.kind === 'event') consider('appointment', 'appointment', prefs.appointments, r, r.title, r.note, r.date, r.time);
    else if (r.kind === 'bill') consider('reminder', 'bill', prefs.bills, r, r.title, r.note, r.date, r.time);
    else consider('reminder', 'reminder', prefs.reminders, r, r.title, r.note, r.date, r.time);
  });
  return out.slice(0, 25);   // never flood the inbox in one pass
}

/* ==========================================================================
   Stage 8 additions: evening summary, key dates, chores.
   Exact twins of the SQL functions evening_summary_candidates(), key_date_candidates() and chore_candidates()
   (supabase/migrations/012_notifications_upgrade.sql). Same windows, wording and dedupe keys, so the app and the
   server can never create the same alert twice. Verified by tests/schedule_parity_test.mjs.
   ========================================================================== */
import { occursOn, addDays as hhAddDays, isDate } from './household-logic.js';

export const KEY_DATE_LEADS = [7, 0];            // days before; 0 = on the day
const WINDOW_MS = CATCHUP_MIN * 60000;            // same 2 h catch-up window everywhere
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localAt = (day, hhmm) => dueAt(day, hhmm, hhmm);
const inWindow = (startMs, nowMs) => startMs <= nowMs && nowMs < startMs + WINDOW_MS;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Evening unfinished-task summary. Premium only, once per local day, from the chosen time for 2 h, and only if something is unfinished.
 *  Counts (like the morning briefing): tasks due today or earlier, plus today's reminders and bills. Returns an array of 0 or 1. */
export function computeEveningSummary({ now, tasks, reminders, prefs, premium, existingKeys = [] }) {
  if (!premium || !prefs.eveningSummary) return [];
  const have = new Set(existingKeys);
  const out = [];
  for (const g of [0, 1]) {                                         // today, and yesterday (a 23:30 setting runs past midnight)
    const day = hhAddDays(ymd(now), -g);
    if (!inWindow(localAt(day, prefs.eveningTime || '19:00').getTime(), now.getTime())) continue;
    const t = tasks.filter((x) => !x.completed && x.date <= day).length;
    const r = reminders.filter((x) => !x.done && x.kind === 'reminder' && x.date === day).length;
    const b = reminders.filter((x) => !x.done && x.kind === 'bill' && x.date === day).length;
    if (t + r + b === 0) continue;
    const key = `evening:${day}`;
    if (have.has(key)) continue;
    const parts = [t > 0 && plural(t, 'task', 'tasks'), r > 0 && plural(r, 'reminder', 'reminders'), b > 0 && plural(b, 'bill', 'bills')].filter(Boolean);
    out.push({ type: 'evening', title: 'Evening check-in', body: `${parts.join(', ')} still to do today`, sourceType: '', sourceId: '', dedupeKey: key });
  }
  return out;
}

/** Household key dates: 7 days before and on the day, at the "time for items without a time". Free and Premium. */
export function computeKeyDateNotifications({ now, household, prefs, existingKeys = [] }) {
  if (!prefs.dates) return [];
  const have = new Set(existingKeys);
  const out = [];
  for (const item of household) {
    if (item.kind !== 'date' || !isDate(item.date)) continue;
    for (const lead of KEY_DATE_LEADS) {
      for (const g of [0, 1]) {
        const base = hhAddDays(ymd(now), -g);
        if (!inWindow(localAt(base, prefs.defaultTime).getTime(), now.getTime())) continue;
        const occ = hhAddDays(base, lead);
        if (!occursOn(item, occ)) continue;
        const key = `date:${item.id}:L${lead}:${occ}`;
        if (have.has(key)) continue;
        have.add(key);
        out.push({ type: 'date', title: item.title, body: `${lead === 0 ? 'Today' : `In ${lead} days`}${item.text ? ` · ${item.text}` : ''}`, sourceType: 'household', sourceId: item.id, dedupeKey: key });
      }
    }
  }
  return out;
}

/** Household chores: on the day a chore is due, if it isn't done. No nagging once overdue. */
export function computeChoreNotifications({ now, household, prefs, existingKeys = [] }) {
  if (!prefs.chores) return [];
  const have = new Set(existingKeys);
  const out = [];
  for (const c of household) {
    if (c.kind !== 'chore' || c.done || !isDate(c.due)) continue;
    if (!inWindow(localAt(c.due, prefs.defaultTime).getTime(), now.getTime())) continue;
    const key = `chore:${c.id}:${c.due}`;
    if (have.has(key)) continue;
    have.add(key);
    out.push({ type: 'chore', title: c.title, body: `Due today${c.text ? ` · ${c.text}` : ''}`, sourceType: 'household', sourceId: c.id, dedupeKey: key });
  }
  return out;
}
