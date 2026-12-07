/* Orvane — read a calendar file (.ics / iCalendar) and turn it into Orvane events. Pure functions: no DOM, no network.
   Unit-tested in tests/ics_logic_test.mjs.  Everything stays on the device: the file is read here and never uploaded.

   What it understands: events (VEVENT) with a title, date, time, all-day, location, description, end time or end date,
   repeats (daily / weekly / monthly / yearly, with interval, count, until, weekdays, exceptions), single changed or
   cancelled occurrences, UTC and named time zones. What it ignores: alarms, attendees, attachments, to-dos, free/busy.  */
import { addDays, diffDays, nth } from './recur.js';

export const LIMITS = { bytes: 2000000, events: 500, perSeries: 120, horizonDays: 366, title: 100, note: 200, location: 200 };
const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/* ---------------- reading the file ---------------- */
const unescapeText = (v) => String(v || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

function splitLine(line) {                                  // NAME;PARAM=x;PARAM="y:z":value
  let q = false, at = -1;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) { at = i; break; } }
  if (at < 0) return null;
  const head = line.slice(0, at), value = line.slice(at + 1);
  const parts = []; let cur = ''; q = false;
  for (const c of head) { if (c === '"') { q = !q; continue; } if (c === ';' && !q) { parts.push(cur); cur = ''; } else cur += c; }
  parts.push(cur);
  const params = {}; parts.slice(1).forEach((p) => { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1); });
  return { name: parts[0].toUpperCase(), params, value };
}

function offsetMs(tz, ms) {                                 // how far tz is ahead of UTC at this moment
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
const validTz = (tz) => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch (_) { return false; } };
export function partsInTz(ms, tz) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** A DTSTART / DTEND value → { date, time, allDay, odd } in the person's own time zone (`tz`). */
export function readWhen(value, params, tz, flags = {}) {
  const v = String(value || '').trim(); const p = params || {};
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: '', allDay: true };
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/i.exec(v);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  let utc = null;
  if (m[7]) utc = wall;                                      // 20261224T140000Z
  else if (p.TZID) {
    if (validTz(p.TZID)) { if (p.TZID === tz) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, allDay: false }; utc = wall - offsetMs(p.TZID, wall); utc = wall - offsetMs(p.TZID, utc); }
    else flags.tzUnknown = (flags.tzUnknown || 0) + 1;      // e.g. "GMT Standard Time": keep the clock time as written
  }
  if (utc === null) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, allDay: false };
  const q = partsInTz(utc, tz); return { date: q.date, time: q.time, allDay: false };
}

/** Text of a .ics file → { events, calendarName }. Never throws on odd input; unreadable events are skipped. */
export function parseCalendar(text, tz = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = []; const flags = {}; let calendarName = ''; let cur = null; let depth = 0;
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    const u = l.toUpperCase();
    if (u === 'BEGIN:VEVENT') { cur = { alarms: 0 }; depth = 0; continue; }
    if (u === 'END:VEVENT') { if (cur && cur.start) events.push(cur); cur = null; continue; }
    if (cur && u.startsWith('BEGIN:')) { depth++; if (u === 'BEGIN:VALARM') cur.alarms++; continue; }   // alarms etc. are skipped
    if (cur && u.startsWith('END:')) { depth = Math.max(0, depth - 1); continue; }
    const f = splitLine(l); if (!f) continue;
    if (!cur) { if (f.name === 'X-WR-CALNAME' && !calendarName) calendarName = unescapeText(f.value).slice(0, 80); continue; }
    if (depth > 0) continue;
    switch (f.name) {
      case 'SUMMARY': cur.summary = unescapeText(f.value); break;
      case 'DESCRIPTION': cur.description = unescapeText(f.value); break;
      case 'LOCATION': cur.location = unescapeText(f.value); break;
      case 'UID': cur.uid = f.value.trim(); break;
      case 'STATUS': cur.cancelled = /^CANCELLED$/i.test(f.value.trim()); break;
      case 'DTSTART': cur.start = readWhen(f.value, f.params, tz, flags); break;
      case 'DTEND': cur.end = readWhen(f.value, f.params, tz, flags); break;
      case 'DURATION': cur.duration = f.value.trim(); break;
      case 'RRULE': cur.rrule = f.value.trim(); break;
      case 'EXDATE': (cur.exdates = cur.exdates || []).push(...f.value.split(',').map((x) => readWhen(x, f.params, tz, flags)).filter(Boolean).map((x) => x.date)); break;
      case 'RECURRENCE-ID': { const w = readWhen(f.value, f.params, tz, flags); if (w) cur.recurrenceId = w.date; break; }
      default: break;
    }
  }
  return { events, calendarName, tzUnknown: flags.tzUnknown || 0 };
}

/* ---------------- repeats ---------------- */
function parseRule(s) {
  const r = {}; String(s || '').split(';').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) r[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1); });
  return r;
}
const dow = (date) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay();

/** Is this rule one the app's own repeat (daily / weekly / monthly / yearly, every time, forever) can hold exactly? */
function simpleRepeat(r, start, hasExdates) {
  const freq = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[r.FREQ];
  if (!freq || hasExdates || (r.INTERVAL && +r.INTERVAL !== 1) || r.COUNT || r.UNTIL || r.BYSETPOS || r.BYWEEKNO || r.BYYEARDAY || r.BYHOUR || r.BYMINUTE) return '';
  if (r.BYDAY && !(freq === 'weekly' && r.BYDAY === DAYS[dow(start)])) return '';
  if (r.BYMONTHDAY && !(freq === 'monthly' && +r.BYMONTHDAY === +start.slice(8, 10))) return '';
  if (r.BYMONTH && !(freq === 'yearly' && +r.BYMONTH === +start.slice(5, 7))) return '';
  return freq;
}

/** Dates a repeating event falls on (no earlier than `from`, no later than `to`), or null when the rule is too unusual. */
function expandDates(r, start, exclude, from, to) {
  const freq = r.FREQ; const interval = Math.max(1, +r.INTERVAL || 1); const count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? `${r.UNTIL.slice(0, 4)}-${r.UNTIL.slice(4, 6)}-${r.UNTIL.slice(6, 8)}` : '';
  if (r.BYSETPOS || r.BYWEEKNO || r.BYYEARDAY) return null;
  if (r.BYDAY && freq !== 'WEEKLY') return null;             // e.g. "second Tuesday of the month"
  if (r.BYMONTHDAY && !(freq === 'MONTHLY' && /^\d+$/.test(r.BYMONTHDAY) && +r.BYMONTHDAY === +start.slice(8, 10))) return null;
  if (r.BYMONTH && !(freq === 'YEARLY' && +r.BYMONTH === +start.slice(5, 7))) return null;
  const out = []; let n = 0;
  const take = (d) => {                                      // returns false when the series is over
    if (d < start) return true;
    if (until && d > until) return false;
    if (++n > count) return false;
    if (d > to) return false;
    if (d >= from && !exclude.has(d)) out.push(d);
    return true;
  };
  if (freq === 'DAILY') { for (let i = 0; i < 4000; i++) if (!take(addDays(start, i * interval))) break; return out; }
  if (freq === 'WEEKLY') {
    const want = (r.BYDAY ? r.BYDAY.split(',').map((x) => DAYS.indexOf(x.replace(/^[+-]?\d+/, ''))) : [dow(start)]);
    if (want.some((x) => x < 0)) return null;
    const mondayOf = addDays(start, -((dow(start) + 6) % 7));
    for (let w = 0; w < 1200; w++) {
      const ws = addDays(mondayOf, 7 * interval * w);
      for (const d of [...want].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) if (!take(addDays(ws, (d + 6) % 7))) return out;
    }
    return out;
  }
  if (freq === 'MONTHLY' || freq === 'YEARLY') { for (let i = 0; i < 2000; i++) if (!take(nth(start, freq === 'MONTHLY' ? 'monthly' : 'yearly', i * interval))) break; return out; }
  return null;
}

/* ---------------- from the file to a list of Orvane events ---------------- */
const clip = (s, n) => String(s || '').replace(/\s+\n/g, '\n').trim().slice(0, n);
const key = (title, date, time) => `${String(title).trim().toLowerCase()}|${date}|${time || ''}`;

/** Work out what would be imported.
 *  opts: { today:'YYYY-MM-DD', existing:[{title,date,time}], includePast:boolean } */
export function buildPlan(parsed, opts = {}) {
  const today = opts.today; const includePast = !!opts.includePast;
  const have = new Set((opts.existing || []).map((e) => key(e.title, e.date, e.time)));
  const horizon = addDays(today, LIMITS.horizonDays);
  const plan = { items: [], past: 0, duplicates: 0, cancelled: 0, expanded: 0, unsupported: 0, truncated: false, tzUnknown: parsed.tzUnknown || 0, found: parsed.events.length };
  const overridden = new Map();                              // uid -> dates of occurrences that were changed or cancelled
  parsed.events.forEach((e) => { if (e.recurrenceId && e.uid) { if (!overridden.has(e.uid)) overridden.set(e.uid, new Set()); overridden.get(e.uid).add(e.recurrenceId); } });
  const seen = new Set();
  const push = (ev, date, repeat) => {
    const title = clip(ev.summary, LIMITS.title) || '(No title)';
    const time = ev.start.allDay ? '' : ev.start.time;
    const k = key(title, date, time);
    if (have.has(k) || seen.has(k)) { plan.duplicates++; return; }
    if (plan.items.length >= LIMITS.events) { plan.truncated = true; return; }
    seen.add(k);
    const bits = [];
    if (ev.end && ev.start.allDay && ev.end.allDay) { const last = addDays(ev.end.date, -1); if (diffDays(last, ev.start.date) > 0) bits.push(`Runs until ${last}`); }
    else if (ev.end && !ev.start.allDay && !ev.end.allDay) { if (ev.end.date === ev.start.date) { if (ev.end.time > ev.start.time) bits.push(`Ends ${ev.end.time}`); } else bits.push(`Ends ${ev.end.date} ${ev.end.time}`); }
    if (ev.description) bits.push(ev.description);
    plan.items.push({ title, date, time, location: clip(ev.location, LIMITS.location), note: clip(bits.join('\n'), LIMITS.note), repeat: repeat || '', key: k });
  };
  for (const ev of parsed.events) {
    if (ev.cancelled) { plan.cancelled++; continue; }
    const start = ev.start.date; const r = ev.rrule && !ev.recurrenceId ? parseRule(ev.rrule) : null;
    if (!r) { if (start < today && !includePast) { plan.past++; continue; } push(ev, start, ''); continue; }
    const exclude = new Set([...(ev.exdates || []), ...((ev.uid && overridden.get(ev.uid)) || [])]);
    const same = simpleRepeat(r, start, exclude.size > 0);
    if (same) {                                              // the app's own repeat can hold this exactly
      let d = start; if (d < today) { const f = same; for (let i = 1; i < 4000 && d < today; i++) d = nth(start, f, i); }
      if (d < today && !includePast) { plan.past++; continue; }
      push(ev, d < today ? start : d, same); continue;
    }
    const dates = expandDates(r, start, exclude, includePast ? start : (start > today ? start : today), horizon);
    if (dates === null) {                                    // too unusual: keep the first one rather than guess
      plan.unsupported++; if (start >= today || includePast) push(ev, start, ''); else plan.past++; continue;
    }
    plan.expanded++;
    dates.slice(0, LIMITS.perSeries).forEach((d) => push(ev, d, ''));
    if (dates.length > LIMITS.perSeries) plan.truncated = true;
    if (!dates.length) plan.past++;
  }
  plan.items.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  return plan;
}
