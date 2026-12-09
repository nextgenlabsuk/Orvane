/* ==========================================================================
   Hivora — cloud sync (local-first)

   The app always reads and writes its local cache; this module mirrors changes
   to Supabase while signed in.
     push  : records the Store marked dirty (by id) + tombstones for deletions
     pull  : rows changed since a per-table cursor (synced_at, 2 min overlap)
   Conflict rule: the newer updatedAt wins, per record. The database enforces
   the same rule, so an old device can never overwrite newer data.
   Nothing here can change Premium status: that table is read-only to browsers.
   ========================================================================== */
import { SYNC_COLLECTIONS, tableFor, colFor, toRow, fromRow, stampOf, settingsToRows, rowsToSettings, isForeign } from './mapping.js';

const OVERLAP_MS = 2 * 60 * 1000;
const PAGE = 500;
const PULL_TABLES = ['tasks', 'appointments', 'reminders', 'shopping_items', 'shopping_lists', 'routines', 'household_info', 'meals', 'helpers', 'wellbeing_entries', 'memories'];
/** Tables a database may not have yet (added by a later migration). Until it does, their changes wait on this device. */
const NEWER_TABLES = new Set(['meals', 'helpers']);
const isMissingTable = (err) => /PGRST205|42P01|could not find the table|does not exist/i.test(`${err && err.code} ${err && err.message}`);
const PRIVATE_TEXT_COLS = new Set(['memories']);   // wipe content when deleting

const isNetworkError = (err) => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(String(err && err.message));
/** Validation / integrity failures (Postgres classes 22 and 23) will never succeed on retry; everything else might. */
const isPermanentError = (err) => /^(22|23)\d{3}$/.test(String((err && err.code) || ''));
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const deviceTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London'; } catch (_) { return 'Europe/London'; } };

export function createSync({ client, user, DM }) {
  const { Store, Account } = DM;
  const LS = DM.storage.safeLS;
  const cursorKey = `daymate:cursor:${user.id}`;
  let stopped = false, running = null, rerun = false, pushTimer = null, pollTimer = null, retryTimer = null, retryMs = 0;
  let unsub = null;
  const quarantined = [];
  const SHARED_COLS = ['shopping', 'household', 'reminders', 'meals', 'helpers'];   // collections whose rows can be shared with my partner
  const missing = new Set();            // tables this database doesn't have yet (see NEWER_TABLES)
  /** What I may change on a row my partner owns (never who owns it, which circle it is in, or when it was created). */
  const foreignPatch = (col, it) => {
    const r = toRow(col, it, user.id, {});
    delete r.user_id; delete r.id; delete r.circle_id; delete r.created_at; delete r.deleted_at;
    return r;
  };
  let circleId = null;                  // the sharing circle this person is in (null = not sharing)
  let incomeShare = false;              // the database can share single pay items (migration 023)
  let eventsBills = false;              // the database can share single events and bills (migration 022)

  const cursors = () => { try { return JSON.parse(LS.get(cursorKey) || '{}'); } catch (_) { return {}; } };
  const saveCursors = (c) => LS.set(cursorKey, JSON.stringify(c));
  const setState = (syncState, syncDetail = '') => Account.set({ syncState, syncDetail });

  /* ------------------------------ sharing (circles) ------------------------------ */
  /** Who am I sharing with? A database without circles means "not sharing". A network or server problem changes nothing
   *  (never treat a failed call as "not sharing": that would remove my partner's items from this device). */
  async function refreshCircle() {
    const r = await client.rpc('circle_status');
    if (r && r.error) {
      if (isNetworkError(r.error)) throw r.error;                                                   // offline: let the sync retry later
      if (!/PGRST202|42883|could not find the function|does not exist/i.test(`${r.error.code} ${r.error.message}`)) return circleId;   // unknown trouble: keep what we know
    }
    const data = r && !r.error ? r.data : null;
    const id = data && data.circle_id ? data.circle_id : null;
    circleId = id;
    eventsBills = !!(data && data.events_bills);
    incomeShare = !!(data && data.income_share);
    const members = id && Array.isArray(data.members) ? data.members.map((m) => ({ id: m.user_id, name: String(m.name || ''), me: !!m.me })) : [];
    const prev = Account.circle;
    const next = id ? { id, members, inviteExpiresAt: data.invite_expires_at || '', eventsBills, incomeShare, partnerPremium: !!data.partner_premium } : null;
    const same = (a, b) => JSON.stringify(a ? { id: a.id, members: a.members, e: !!a.eventsBills, i: !!a.incomeShare, p: !!a.partnerPremium } : null) === JSON.stringify(b ? { id: b.id, members: b.members, e: !!b.eventsBills, i: !!b.incomeShare, p: !!b.partnerPremium } : null);
    if (!same(prev, next)) Account.set({ circle: next });      // (only who is in the circle counts as a change, so a redraw can never feed itself)
    // The other person's items are only kept on this device while we are in the same circle.
    for (const col of SHARED_COLS) {
      const stale = (Store.state[col] || []).filter((i) => isForeign(i, user.id) && (!id || i.circleId !== id));
      if (stale.length) Store.applyRemote(stale.map((i) => ({ col, id: i.id, remove: true })));
    }
    // Meals are shared like the shopping list: once in a circle, my meals that aren't in it yet are sent again with it.
    if (id) {
      for (const col of ['meals', 'helpers']) {      // Little Helpers (0.56.0) are shared the same way
        const dirty = Store.state.sync.dirty[col];
        (Store.state[col] || []).filter((m) => !isForeign(m, user.id) && m.circleId !== id).forEach((m) => { Store.patchQuiet(col, m.id, { circleId: id }); if (!dirty.includes(m.id)) dirty.push(m.id); });
      }
    }
    return id;
  }

  /** A partner can stop sharing one event or bill. It then simply disappears from what I am allowed to see, so no change ever
   *  arrives for it: ask which shared rows are still visible and drop the copies that are not. (Only when a lookup succeeds.) */
  async function dropUnsharedForeign() {
    if (!circleId) return;
    const lookups = [
      ['reminders', ['appointments', 'reminders'], () => true, null],
      ['household', ['household_info'], (i) => i.kind === 'amount' || i.kind === 'income', ['amount', 'income']],
    ];
    for (const [col, tables, pick, category] of lookups) {
      const mine = (Store.state[col] || []).filter((i) => isForeign(i, user.id) && i.circleId === circleId && pick(i));
      if (!mine.length) continue;
      const visible = new Set();
      for (const tbl of tables) {
        for (let from = 0; ; from += 1000) {
          let q = client.from(tbl).select('id').eq('circle_id', circleId).neq('user_id', user.id).is('deleted_at', null).range(from, from + 999);
          if (category) q = q.in('category', category);
          const { data, error } = await q;
          if (error) { if (isNetworkError(error)) throw error; return; }
          data.forEach((r) => visible.add(r.id));
          if (data.length < 1000) break;
        }
      }
      const gone = mine.filter((i) => !visible.has(i.id));
      if (gone.length) Store.applyRemote(gone.map((i) => ({ col, id: i.id, remove: true })));
    }
  }

  /* ------------------------------ pull ------------------------------ */
  async function fetchTable(tbl, since) {
    const rows = [];
    let cursor = since ? new Date(Date.parse(since) - OVERLAP_MS).toISOString() : null;
    for (;;) {
      let q = client.from(tbl).select('*').order('synced_at', { ascending: true }).limit(PAGE);
      if (cursor) q = q.gt('synced_at', cursor);
      const { data, error } = await q;
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE) break;
      cursor = data[data.length - 1].synced_at;
    }
    return rows;
  }

  async function fetchNotifications() {
    const { data, error } = await client.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return data;
  }

  /** "Ben shared … with you": one in-app alert per newly shared event or bill (never twice for the same one). */
  function announceShared(items) {
    if (!items.length) return;
    const members = (Account.circle && Account.circle.members) || [];
    const name = ((members.find((m) => !m.me) || {}).name) || 'Your partner';
    const noun = { event: 'an appointment', bill: 'a bill', income: 'some pay' };
    for (const it of items) {
      const dedupeKey = `shared:${it.id}`;
      if (Store.state.notifications.some((n) => n.dedupeKey === dedupeKey)) continue;
      Store.add('notifications', {
        type: it.kind === 'event' ? 'appointment' : it.kind === 'bill' ? 'bill' : it.kind === 'income' ? 'system' : 'reminder',
        title: `${name} shared ${noun[it.kind] || 'a reminder'} with you`.slice(0, 160),
        body: it.kind === 'income' ? it.title.slice(0, 300) : `${it.title} · ${it.date}${it.time ? ` ${it.time}` : ''}`.slice(0, 300),
        sourceType: 'shared', sourceId: it.id, dedupeKey, readAt: '', dismissedAt: '',
      });
    }
    try { DM.UI.toast(items.length === 1 ? `${name} shared “${items[0].title}” with you` : `${name} shared ${items.length} things with you`); } catch (_) { /* no screen (tests) */ }
  }

  /** Merge fetched rows into the Store. Pure bookkeeping; no network. Exposed for tests. */
  function applyBatch(batch) {
    const st = Store.state;
    const best = new Map();
    for (const [tbl, rows] of Object.entries(batch)) {
      for (const row of rows) {
        const item = fromRow(tbl, row);
        const col = colFor(tbl);
        const cand = { col, tbl, item, deleted: !!row.deleted_at, t: stampOf(item) };
        const k = `${col}:${item.id}`;
        const prev = best.get(k);
        // newest wins; on a tie a live row beats a deleted one (a reminder moved between tables leaves a deleted twin)
        if (!prev || cand.t > prev.t || (cand.t === prev.t && prev.deleted && !cand.deleted)) best.set(k, cand);
      }
    }
    const ops = [], clearDirty = {}, clearTombs = [], markNew = [], arrivals = [];
    const clear = (col, id) => { (clearDirty[col] = clearDirty[col] || []).push(id); };

    for (const { col, item, deleted, t } of best.values()) {
      const local = st[col].find((x) => x.id === item.id);
      const dirty = st.sync.dirty[col].includes(item.id);
      const tomb = st.sync.tombstones.find((x) => x.col === col && x.id === item.id);

      if (col === 'notifications') {
        const dup = st.notifications.find((x) => x.dedupeKey === item.dedupeKey && x.id !== item.id);
        const mine = local || dup;
        if (dup) { ops.push({ col, id: dup.id, remove: true }); clear(col, dup.id); }
        if (mine) {                                // read / dismissed move forward, unless a newer local change is waiting to sync
          const localPending = st.sync.dirty.notifications.includes(mine.id);
          const readAt = localPending ? mine.readAt : (item.readAt || mine.readAt);
          const dismissedAt = localPending ? mine.dismissedAt : (item.dismissedAt || mine.dismissedAt);
          if (readAt !== item.readAt || dismissedAt !== item.dismissedAt) { item.readAt = readAt; item.dismissedAt = dismissedAt; markNew.push({ col, id: item.id }); }
        }
        if (tomb) continue;
        ops.push({ col, id: item.id, item });
        continue;
      }

      if (tomb) { if (Date.parse(tomb.deletedAt) >= t) continue; clearTombs.push(tomb); }   // local delete is newer: keep it
      if (local && dirty && stampOf(local) >= t) continue;                                   // local edit is newer: keep it
      if (deleted) { if (local) ops.push({ col, id: item.id, remove: true }); }
      else {
        ops.push({ col, id: item.id, item });
        if ((col === 'reminders' || (col === 'household' && item.kind === 'income')) && !local && isForeign(item, user.id) && Date.now() - t < 3 * 864e5) arrivals.push(item);   // my partner has just shared something with me
      }
      if (dirty) clear(col, item.id);
    }
    Store.applyRemote(ops);
    announceShared(arrivals);
    Store.clearSynced({ dirty: clearDirty, tombstones: clearTombs });
    markNew.forEach((m) => Store.state.sync.dirty[m.col].includes(m.id) || Store.state.sync.dirty[m.col].push(m.id));
    return ops.length;
  }

  async function pullSettings() {
    const [p, u, n] = await Promise.all([
      client.from('profiles').select('display_name,timezone,updated_at').eq('id', user.id).maybeSingle(),
      client.from('user_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      client.from('notification_preferences').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    for (const r of [p, u, n]) if (r.error) throw r.error;
    if (!Store.state.sync.settingsDirty && (p.data || u.data || n.data)) {
      Store.applySettingsRemote(rowsToSettings({ profile: p.data, prefs: u.data, notify: n.data }, Store.state.settings));
    }
    // The device's time zone is the source of truth for scheduling push notifications.
    if (p.data && p.data.timezone !== deviceTz()) {
      await client.from('profiles').update({ timezone: deviceTz() }).eq('id', user.id);
    }
  }

  async function pullEntitlement() {
    const { data, error } = await client.from('entitlements').select('plan,status,current_period_end,source,will_renew,store').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    Account.set({ entitlement: data ? { plan: data.plan, status: data.status, currentPeriodEnd: data.current_period_end, source: data.source, willRenew: data.will_renew, store: data.store } : { plan: 'free', status: 'active', currentPeriodEnd: null, source: 'default', willRenew: null, store: null } });
  }

  async function pull() {
    const c = cursors();
    // Older versions skipped record types they did not know (amounts, income, budget...) but still moved the bookmark past them.
    // Once per device, read the household table from the start so those records are picked up.
    const HOUSEHOLD_SCHEMA = 2;
    if (c._householdSchema !== HOUSEHOLD_SCHEMA) delete c.household_info;
    const batch = {};
    const next = { ...c, _householdSchema: HOUSEHOLD_SCHEMA };
    for (const tbl of PULL_TABLES) {
      let rows;
      try { rows = await fetchTable(tbl, c[tbl]); missing.delete(tbl); }
      catch (err) { if (NEWER_TABLES.has(tbl) && isMissingTable(err)) { missing.add(tbl); continue; } throw err; }
      batch[tbl] = rows;
      if (rows.length) next[tbl] = rows[rows.length - 1].synced_at;
    }
    batch.notifications = await fetchNotifications();
    applyBatch(batch);
    saveCursors(next);
    await pullSettings();
    await pullEntitlement();
  }

  /* ------------------------------ push ------------------------------ */
  async function upsertSafely(tbl, rows, onConflict, extra = {}) {
    if (!rows.length) return { ok: [], failed: [] };
    const run = async (batch) => client.from(tbl).upsert(batch, { onConflict, ...extra });
    const first = await run(rows);
    if (!first.error) return { ok: rows.map((r) => r.id), failed: [] };
    if (!isPermanentError(first.error)) throw first.error;       // network / server trouble: keep everything queued and retry later
    // A genuinely invalid record must not block everything behind it: retry one by one, set aside the ones the server rejects.
    const ok = [], failed = [];
    for (const r of rows) {
      const one = await run([r]);
      if (!one.error) ok.push(r.id);
      else if (!isPermanentError(one.error)) throw one.error;
      else { failed.push({ id: r.id, message: one.error.message }); console.warn('[Hivora] Record rejected by server:', tbl, r.id, one.error.message); }
    }
    return { ok, failed };
  }

  async function push() {
    const st = Store.state;
    const done = { dirty: {}, tombstones: [], settings: false };
    const mark = (col, ids) => { (done.dirty[col] = done.dirty[col] || []).push(...ids); };

    // 1. upserts, grouped by cloud table
    const groups = new Map();           // `${col}|${tbl}` -> { col, tbl, items }
    const moves = [];                    // reminder moved between reminders <-> appointments
    for (const col of SYNC_COLLECTIONS) {
      for (const id of st.sync.dirty[col]) {
        const item = st[col].find((x) => x.id === id);
        if (!item) { mark(col, [id]); continue; }       // deleted meanwhile; tombstone covers it
        const tbl = tableFor(col, item);
        if (missing.has(tbl)) continue;                  // the database can't take these yet: they wait here
        if (col === 'reminders' && item.tbl && item.tbl !== tbl && !isForeign(item, user.id)) moves.push({ id, from: item.tbl, updatedAt: item.updatedAt });
        const key = `${col}|${tbl}`;
        if (!groups.has(key)) groups.set(key, { col, tbl, items: [] });
        groups.get(key).items.push(item);
      }
    }
    for (const m of moves) {
      const { error } = await client.from(m.from).update({ deleted_at: new Date().toISOString(), updated_at: m.updatedAt }).eq('id', m.id);
      if (error && isNetworkError(error)) throw error;
    }
    for (const { col, tbl, items: all } of groups.values()) {
      // Items that belong to my partner are changed in place (never "upserted", which would copy them into my own list).
      const shared = SHARED_COLS.includes(col);
      const items = shared ? all.filter((it) => !isForeign(it, user.id)) : all;
      if (shared) {
        for (const it of all.filter((x) => isForeign(x, user.id))) {
          const { error } = await client.from(tbl).update(foreignPatch(col, it)).eq('user_id', it.ownerId).eq('id', it.id);
          if (error && isNetworkError(error)) throw error;
          if (error) console.warn('[Hivora] Shared item not updated:', error.message);
          mark(col, [it.id]);
        }
      }
      for (const part of chunk(items, 100)) {
        if (missing.has(tbl)) break;
        const rows = part.map((it) => toRow(col, it, user.id, { circleId, eventsBills, incomeShare }));
        let res;
        try {
          res = col === 'notifications'
            ? await upsertSafely(tbl, rows, 'user_id,dedupe_key', { ignoreDuplicates: true })
            : await upsertSafely(tbl, rows, 'user_id,id');
        } catch (err) { if (NEWER_TABLES.has(tbl) && isMissingTable(err)) { missing.add(tbl); break; } throw err; }
        if (col === 'notifications') {   // read / dismissed state on rows that may already exist
          for (const it of part.filter((n) => n.readAt || n.dismissedAt)) {
            const { error } = await client.from('notifications').update({ read_at: it.readAt || null, dismissed_at: it.dismissedAt || null }).eq('id', it.id);
            if (error && isNetworkError(error)) throw error;
          }
        }
        mark(col, [...res.ok, ...res.failed.map((f) => f.id)]);   // rejected ones are set aside, not retried forever
        res.failed.forEach((f) => quarantined.push({ col, ...f }));
        if (col === 'reminders') res.ok.forEach((id) => Store.patchQuiet('reminders', id, { tbl }));
      }
    }

    // 2. deletions
    const byTable = new Map();
    const waiting = [];
    for (const t of st.sync.tombstones) {
      if (missing.has(tableFor(t.col, {}))) { waiting.push(t); continue; }
      const tables = t.tbl ? [t.tbl] : t.col === 'reminders' ? ['reminders', 'appointments'] : [tableFor(t.col, {})];
      tables.forEach((tbl) => { if (!byTable.has(tbl)) byTable.set(tbl, []); byTable.get(tbl).push(t); });
    }
    for (const [tbl, list] of byTable) {
      for (const part of chunk(list, 100)) {
        const ids = part.map((t) => t.id);
        let error;
        if (tbl === 'notifications') ({ error } = await client.from(tbl).delete().in('id', ids));
        else {
          const when = part.reduce((m, t) => (t.deletedAt > m ? t.deletedAt : m), part[0].deletedAt);
          const patch = { deleted_at: when, updated_at: when };
          if (PRIVATE_TEXT_COLS.has(tbl)) { patch.content = '·'; patch.title = ''; }   // don't leave deleted memories readable
          ({ error } = await client.from(tbl).update(patch).in('id', ids));
        }
        if (error && NEWER_TABLES.has(tbl) && isMissingTable(error)) { missing.add(tbl); waiting.push(...part); continue; }
        if (error) { if (isNetworkError(error)) throw error; console.warn('[Hivora] Delete not applied:', tbl, error.message); }
      }
    }
    done.tombstones = st.sync.tombstones.filter((t) => !waiting.includes(t));

    // 3. settings
    if (st.sync.settingsDirty) {
      const rows = settingsToRows(st.settings, deviceTz());
      const results = await Promise.all([
        client.from('profiles').update(rows.profile).eq('id', user.id),
        client.from('user_preferences').update(rows.prefs).eq('user_id', user.id),
        client.from('notification_preferences').update(rows.notify).eq('user_id', user.id),
      ]);
      const bad = results.find((r) => r.error);
      if (bad) throw bad.error;
      done.settings = true;
    }
    Store.clearSynced(done);
  }

  /* --------------------------- orchestration --------------------------- */
  function hasPending() {
    const s = Store.state.sync;
    return s.tombstones.length > 0 || s.settingsDirty || SYNC_COLLECTIONS.some((c) => s.dirty[c].length > 0);
  }

  async function runOnce() {
    setState('syncing');
    try {
      await refreshCircle();
      await push();
      await pull();
      await dropUnsharedForeign();
      await push();                       // anything the pull marked (e.g. merged read state)
      retryMs = 0;
      setState(quarantined.length ? 'error' : 'synced', quarantined.length ? `${quarantined.length} item(s) couldn't be saved to your account.` : '');
      return true;
    } catch (err) {
      const offline = isNetworkError(err);
      console.warn('[Hivora] Sync failed:', err && err.message);
      setState(offline ? 'offline' : 'error', offline ? '' : String(err && err.message || err));
      if (!stopped) {                    // retry with backoff: 15 s → 5 min
        retryMs = Math.min(retryMs ? retryMs * 2 : 15000, 300000);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => sync(), retryMs);
      }
      return false;
    }
  }

  function sync() {
    if (stopped) return Promise.resolve(false);
    if (running) { rerun = true; return running; }
    running = (async () => {
      let ok = await runOnce();
      while (rerun && !stopped) { rerun = false; ok = await runOnce(); }
      return ok;
    })().finally(() => { running = null; });
    return running;
  }

  function schedulePush() {
    if (stopped) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { if (hasPending()) sync(); }, 1500);
  }

  const onVisible = () => { if (!document.hidden) sync(); };
  const onOnline = () => sync();

  return {
    hasPending,
    sync,
    applyBatch,
    quarantined,
    async start() {
      stopped = false;
      unsub = Store.subscribe((source) => { if (source === 'local') schedulePush(); });
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
      pollTimer = setInterval(() => { if (!document.hidden) sync(); }, 60000);
      return sync();
    },
    stop() {
      stopped = true;
      clearTimeout(pushTimer); clearTimeout(retryTimer); clearInterval(pollTimer);
      if (unsub) unsub();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    },
    refreshCircle,
    forgetCursor() { LS.del(cursorKey); },
  };
}
