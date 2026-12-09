/* ==========================================================================
   Hivora — local ⇄ cloud record mapping (pure functions, no DOM, no network)

   Local collections:  tasks · reminders · shopping · shoplists (saved lists) · memories · notifications
   Cloud tables:       tasks · appointments + reminders · shopping_items · memories · notifications
   A local "reminder" is stored in `appointments` when kind === 'event', otherwise in
   `reminders` (category 'bill' or 'general').
   ========================================================================== */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

const hm = (t) => (typeof t === 'string' && t ? t.slice(0, 5) : '');
const orNull = (v) => (v ? v : null);
import { KINDS, encode, decode, normalise } from './household-logic.js';
import { normalise as wbNormalise } from './wellbeing-logic.js';
import { normaliseList as listNormalise } from './shoplists-logic.js';
import { normalise as routineNormalise } from './routines-logic.js';
import { normalise as mealNormalise } from './meals-logic.js';
import { normalise as helperNormalise } from './helpers-logic.js';
const iso = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : d.toISOString(); };

/** Household kinds that are shared with a partner automatically. Pay (income) and bill amounts are shared one item at a time, never automatically; budgets and spending are never shared. */
export const SHARED_KINDS = ['note', 'date', 'chore'];
export const SYNC_COLLECTIONS = ['tasks', 'reminders', 'shopping', 'shoplists', 'routines', 'household', 'meals', 'helpers', 'wellbeing', 'memories', 'notifications'];

export function tableFor(col, item) {
  switch (col) {
    case 'tasks': return 'tasks';
    case 'reminders': return item && item.kind === 'event' ? 'appointments' : 'reminders';
    case 'shopping': return 'shopping_items';
    case 'shoplists': return 'shopping_lists';
    case 'routines': return 'routines';
    case 'household': return 'household_info';
    case 'meals': return 'meals';
    case 'helpers': return 'helpers';
    case 'wellbeing': return 'wellbeing_entries';
    case 'memories': return 'memories';
    case 'notifications': return 'notifications';
    default: throw new Error(`Unknown collection ${col}`);
  }
}

export function colFor(tbl) {
  const c = { tasks: 'tasks', appointments: 'reminders', reminders: 'reminders', shopping_items: 'shopping', shopping_lists: 'shoplists', routines: 'routines', household_info: 'household', meals: 'meals', helpers: 'helpers', wellbeing_entries: 'wellbeing', memories: 'memories', notifications: 'notifications' }[tbl];
  if (!c) throw new Error(`Unknown table ${tbl}`);
  return c;
}

/** Events and bills are shared one at a time. Only said to the database once it supports it (ctx.eventsBills), and an item that
 *  says it is shared is never silently un-shared just because this device has not heard about the circle yet. */
const shareOne = (item, supported, ctx) => !supported ? {} : item.circleId ? (item.circleId === ctx.circleId ? { circle_id: ctx.circleId } : {}) : { circle_id: null };
const shareCol = (item, ctx) => !ctx.eventsBills ? {} : item.circleId ? (item.circleId === ctx.circleId ? { circle_id: ctx.circleId } : {}) : { circle_id: null };

export function toRow(col, item, userId, ctx = {}) {
  const base = { user_id: userId, id: item.id };
  const stamps = { created_at: item.createdAt, updated_at: item.updatedAt, deleted_at: null };
  switch (col) {
    case 'tasks':
      return { ...base, title: item.title, priority: item.priority, category: item.category || 'personal', repeat_rule: item.repeat || '', due_date: item.date, due_time: orNull(item.time),
        completed: !!item.completed, completed_on: orNull(item.completedOn), completed_at: orNull(item.completedAt), ...stamps };
    case 'reminders':
      if (item.kind === 'event') {
        return { ...base, title: item.title, appt_date: item.date, appt_time: orNull(item.time), note: item.note || '', location: orNull(item.location), organisation: orNull(item.organisation), building: orNull(item.building), phone: orNull(item.phone), parking: orNull(item.parking), done: !!item.done,
          category: item.category || 'personal', repeat_rule: item.repeat || '', important: !!item.important, ...shareCol(item, ctx), ...stamps };
      }
      return { ...base, title: item.title, category: item.kind === 'bill' ? 'bill' : 'general',
        remind_date: item.date, remind_time: orNull(item.time), note: item.note || '', location: orNull(item.location), done: !!item.done,
        category_tag: item.category || 'personal', repeat_rule: item.repeat || '', important: !!item.important, ...shareCol(item, ctx), ...stamps };
    case 'shopping':
      return { ...base, name: item.name, category: item.category || 'other', quantity: item.quantity || '', checked: !!item.checked, ...(ctx.circleId ? { circle_id: ctx.circleId } : {}), ...stamps };
    case 'shoplists':
      return { ...base, name: item.name, items: item.items, ...stamps };
    case 'routines':
      return { ...base, name: item.name, repeat: item.repeat, days: item.days, remind_time: item.time || null, steps: item.steps, log: item.log || {}, paused: !!item.paused, ...stamps };
    case 'household':
      return { ...base, label: item.title, category: item.kind, value: encode(item), ...(ctx.circleId && SHARED_KINDS.includes(item.kind) ? { circle_id: ctx.circleId } : {}), ...(item.kind === 'income' ? shareOne(item, ctx.incomeShare, ctx) : {}), ...stamps };
    case 'meals':   // shared with my partner like the shopping list
      return { ...base, kind: item.kind, title: item.title, note: item.note || '', day: item.kind === 'plan' ? item.date : null, slot: item.kind === 'plan' ? item.slot : null,
        ingredients: item.kind === 'recipe' ? (item.ingredients || []) : [], recipe_id: isUuid(item.recipeId) ? item.recipeId : null, ...(ctx.circleId ? { circle_id: ctx.circleId } : {}), ...stamps };
    case 'helpers':   // Little Helpers, shared with my partner like the meal planner
      return { ...base, kind: item.kind, name: item.name || '', emoji: item.kind === 'child' ? item.emoji : '', colour: item.kind === 'child' ? item.colour : '',
        child_id: item.kind === 'child' ? null : (isUuid(item.childId) ? item.childId : null), day: item.kind === 'child' ? null : item.date, source: item.kind === 'star' ? (item.source || '') : '',
        goal: item.kind === 'child' ? item.goal : null, prize: item.kind === 'child' ? (item.prize || '') : '', money_pence: item.kind === 'child' ? item.moneyPence : null,
        star_pence: item.kind === 'child' ? item.starPence : null, jobs: item.kind === 'child' ? (item.jobs || []) : [], pence: item.kind === 'payout' ? item.pence : null,
        ...(ctx.circleId ? { circle_id: ctx.circleId } : {}), ...stamps };
    case 'wellbeing':
      return { ...base, day: item.day, kind: item.kind, ref: item.ref || '', value: item.value | 0, text: item.text || '', ...stamps };
    case 'memories':
      return { ...base, category: item.category, title: item.title || '', content: item.content,
        source: item.source === 'ai' ? 'ai' : 'manual', sensitive: !!item.sensitive, ...stamps };
    case 'notifications':
      return { ...base, type: item.type, title: item.title, body: item.body || '',
        source_type: orNull(item.sourceType), source_id: isUuid(item.sourceId) ? item.sourceId : null,
        dedupe_key: item.dedupeKey, created_at: item.createdAt, read_at: orNull(item.readAt), dismissed_at: orNull(item.dismissedAt) };
    default: throw new Error(`Unknown collection ${col}`);
  }
}

export function fromRow(tbl, row) {
  const common = { id: row.id, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
  switch (tbl) {
    case 'tasks':
      return { ...common, title: row.title, priority: row.priority, category: row.category || 'personal', repeat: row.repeat_rule || '', date: row.due_date, time: hm(row.due_time),
        completed: !!row.completed, completedOn: row.completed_on || '', completedAt: row.completed_at ? iso(row.completed_at) : '' };
    case 'appointments':
      return { ...common, title: row.title, kind: 'event', date: row.appt_date, time: hm(row.appt_time), note: row.note || '', location: row.location || '', organisation: row.organisation || '', building: row.building || '', phone: row.phone || '', parking: row.parking || '', done: !!row.done, tbl: 'appointments',
        category: row.category || 'personal', repeat: row.repeat_rule || '', important: !!row.important, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}) };
    case 'reminders':
      return { ...common, title: row.title, kind: row.category === 'bill' ? 'bill' : 'reminder', date: row.remind_date, time: hm(row.remind_time),
        note: row.note || '', location: row.location || '', done: !!row.done, tbl: 'reminders',
        category: row.category_tag || (row.category === 'bill' ? 'bills' : 'personal'), repeat: row.repeat_rule || '', important: !!row.important, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}) };
    case 'shopping_items':
      return { ...common, name: row.name, category: row.category || 'other', quantity: row.quantity || '', checked: !!row.checked, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}) };
    case 'shopping_lists': {
      const rec = listNormalise({ name: row.name, items: row.items }) || { name: String(row.name || '').slice(0, 60) || 'Saved list', items: [] };
      return { ...common, ...rec };
    }
    case 'routines': {
      const rec = routineNormalise({ name: row.name, repeat: row.repeat, days: row.days, time: row.remind_time, steps: row.steps, log: row.log, paused: row.paused })
        || { name: String(row.name || '').slice(0, 40) || 'Routine', repeat: 'daily', days: [], time: '', steps: [], log: {}, paused: true };
      return { ...common, ...rec };
    }
    case 'household_info': {
      const kind = KINDS.includes(row.category) ? row.category : 'note';
      const rec = normalise({ kind, title: row.label, ...decode(kind, row.value || '') }) || { kind: 'note', title: String(row.label || '').slice(0, 80) || 'Note', text: String(row.value || '').slice(0, 500) };
      return { ...common, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}), ...rec };
    }
    case 'meals': {
      const rec = mealNormalise({ kind: row.kind, title: row.title, note: row.note, date: typeof row.day === 'string' ? row.day.slice(0, 10) : '', slot: row.slot, ingredients: row.ingredients, recipeId: row.recipe_id || '' })
        || { kind: 'recipe', title: String(row.title || 'Meal').slice(0, 80) || 'Meal', note: '', ingredients: [], invalid: true };
      return { ...common, ...rec, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}) };
    }
    case 'helpers': {
      const rec = helperNormalise({ kind: row.kind, name: row.name, emoji: row.emoji, colour: row.colour, childId: row.child_id || '', date: typeof row.day === 'string' ? row.day.slice(0, 10) : '',
        source: row.source, goal: row.goal, prize: row.prize, moneyPence: row.money_pence, starPence: row.star_pence, jobs: row.jobs, pence: row.pence })
        || { kind: 'star', childId: String(row.child_id || '-'), date: '1970-01-01', name: '', source: '', invalid: true };
      return { ...common, ...rec, ...(row.circle_id ? { circleId: row.circle_id, ownerId: row.user_id } : {}) };
    }
    case 'wellbeing_entries': {
      const day = typeof row.day === 'string' ? row.day.slice(0, 10) : '';
      const rec = wbNormalise({ kind: row.kind, day, ref: row.ref, value: row.value, text: row.text });
      return { ...common, ...(rec || { kind: 'note', day: day || '1970-01-01', ref: '', value: 0, text: '', invalid: true }) };
    }
    case 'memories':
      return { ...common, category: row.category, title: row.title || '', content: row.content, source: row.source === 'ai' ? 'ai' : 'manual', sensitive: !!row.sensitive };
    case 'notifications':
      return { id: row.id, type: row.type, title: row.title, body: row.body || '', sourceType: row.source_type || '', sourceId: row.source_id || '',
        dedupeKey: row.dedupe_key, createdAt: iso(row.created_at), readAt: row.read_at ? iso(row.read_at) : '', dismissedAt: row.dismissed_at ? iso(row.dismissed_at) : '' };
    default: throw new Error(`Unknown table ${tbl}`);
  }
}

/** A shopping or household item that belongs to the other person in my circle (I may tick, edit and remove it, but it is not mine). */
export const isForeign = (item, userId) => !!(item && item.ownerId && userId && item.ownerId !== userId);

/** Timestamp used to decide "which copy is newer". Notifications have no updatedAt. */
export function stampOf(item) {
  if (item.updatedAt) return Date.parse(item.updatedAt) || 0;
  return Math.max(Date.parse(item.createdAt) || 0, Date.parse(item.readAt) || 0, Date.parse(item.dismissedAt) || 0);
}

/** Content identity, used to avoid duplicates when the same thing exists under two different ids. */
export function fingerprint(col, item) {
  const n = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  switch (col) {
    case 'tasks': return `t|${n(item.title)}|${item.date}|${item.time || ''}`;
    case 'reminders': return `r|${item.kind}|${n(item.title)}|${item.date}|${item.time || ''}`;
    case 'shopping': return `s|${n(item.name)}`;
    case 'shoplists': return `l|${n(item.name)}`;
    case 'routines': return `ro|${n(item.name)}|${item.repeat}|${(item.days || []).join('')}`;
    case 'wellbeing': return `w|${item.kind}|${item.day}|${item.ref || ''}|${item.kind === 'note' ? String(item.text).trim().toLowerCase() : ''}`;
    case 'household': return `h|${item.kind}|${n(item.title)}|${item.date || ''}`;
    case 'memories': return `m|${item.category}|${n(item.content)}`;
    case 'notifications': return `n|${item.dedupeKey}`;
    default: return `${col}|${item.id}`;
  }
}

/* ---- settings ⇄ cloud rows ---- */
export function settingsToRows(settings, timezone) {
  const n = settings.notify;
  const stamp = settings.updatedAt || new Date().toISOString();
  return {
    profile: { display_name: settings.name || '', timezone, updated_at: stamp },
    prefs: { onboarded: !!settings.onboarded, premium_interest: !!settings.premiumInterest, memory_collection_paused: settings.memoryPaused !== false, personalisation: settings.personalisation && Object.keys(settings.personalisation).length ? settings.personalisation : null, updated_at: stamp },
    notify: {
      push_enabled: !!n.push, tasks_enabled: !!n.tasks, appointments_enabled: !!n.appointments, reminders_enabled: !!n.reminders, bills_enabled: !!n.bills,
      lead_minutes: n.leadMinutes, default_time: n.defaultTime, morning_summary_enabled: !!n.morningSummary, morning_summary_time: n.morningTime,
      evening_summary_enabled: !!n.eveningSummary, evening_summary_time: n.eveningTime || '19:00', dates_enabled: n.dates !== false, chores_enabled: n.chores !== false,
    },
  };
}

export function rowsToSettings({ profile, prefs, notify }, current) {
  const out = {};
  if (profile) out.name = profile.display_name || '';
  if (prefs) {
    out.onboarded = !!prefs.onboarded || !!(profile && profile.display_name);
    out.premiumInterest = !!prefs.premium_interest;
    out.memoryPaused = prefs.memory_collection_paused !== false;
    if (prefs.personalisation && typeof prefs.personalisation === 'object' && !Array.isArray(prefs.personalisation)) out.personalisation = prefs.personalisation;   // null = never customised: keep what this device has
  }
  if (notify) {
    out.notify = {
      ...current.notify,
      push: !!notify.push_enabled, tasks: !!notify.tasks_enabled, appointments: !!notify.appointments_enabled,
      reminders: !!notify.reminders_enabled, bills: !!notify.bills_enabled,
      leadMinutes: Array.isArray(notify.lead_minutes) && notify.lead_minutes.length ? notify.lead_minutes.map(Number) : [0],
      defaultTime: hm(notify.default_time) || '09:00', morningSummary: !!notify.morning_summary_enabled, morningTime: hm(notify.morning_summary_time) || '08:00',
      eveningSummary: !!notify.evening_summary_enabled, eveningTime: hm(notify.evening_summary_time) || '19:00', dates: notify.dates_enabled !== false, chores: notify.chores_enabled !== false,
    };
  }
  return out;
}
