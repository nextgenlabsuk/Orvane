// In-memory stand-in for the Supabase client, used ONLY by tests. It mirrors the server rules the
// real database enforces (per-user filtering, stale-write guard, synced_at stamping, dedupe keys).
window.makeFakeBackend = () => {
  const tables = {};
  ['tasks', 'appointments', 'reminders', 'shopping_items', 'shopping_lists', 'routines', 'household_info', 'meals', 'helpers', 'wellbeing_entries', 'memories', 'notifications'].forEach((t) => { tables[t] = []; });
  const settings = { profiles: [], user_preferences: [], notification_preferences: [], entitlements: [], display_devices: [] };   // display_devices rows carry user_id = owner_id here
  let tick = Date.parse('2030-01-01T00:00:00Z');
  const stamp = () => new Date((tick += 1000)).toISOString();
  const circles = { members: [], invites: {}, tries: {}, seq: 0 };       // members: [{cid, uid}]
  const be = { tables, settings, circles, displayCodes: {}, noDisplays: false, offline: false, rejectTitle: null, failTable: null, calls: [], seedUser(uid, plan = 'free') {
    settings.profiles.push({ id: uid, display_name: '', timezone: 'Europe/London', updated_at: stamp() });
    settings.user_preferences.push({ user_id: uid, onboarded: false, premium_interest: false, memory_collection_paused: true });
    settings.notification_preferences.push({ user_id: uid, push_enabled: false, tasks_enabled: true, appointments_enabled: true, reminders_enabled: true, bills_enabled: true, lead_minutes: [0], default_time: '09:00:00', morning_summary_enabled: false, morning_summary_time: '08:00:00' });
    settings.entitlements.push({ user_id: uid, plan, status: 'active', current_period_end: null });
  } };
  const netErr = () => ({ data: null, error: { message: 'Failed to fetch' } });

  function client(uid) {
    const idCol = (t) => (t === 'profiles' ? 'id' : 'user_id');
    const myCircle = (u = uid) => { const m = circles.members.find((x) => x.uid === u); return m ? m.cid : null; };
    const rowsOf = (t) => (tables[t] ? tables[t] : settings[t]).filter((r) => r[idCol(t) === 'id' && !tables[t] ? 'id' : (tables[t] ? 'user_id' : idCol(t))] === uid);
    class Q {
      constructor(t) { this.t = t; this.op = 'select'; this.filters = []; this.lim = Infinity; this.ord = null; this.patch = null; this.rows = null; this.opts = {}; this.single = false; }
      select() { if (this.op === 'select') this.op = 'select'; return this; }
      order(c, o) { this.ord = [c, o.ascending !== false]; return this; }
      limit(n) { this.lim = n; return this; }
      neq(c, v) { this.filters.push((r) => r[c] !== v); return this; }
      is(c, v) { this.filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
      range(a, b) { this.from = a; this.lim = b - a + 1; return this; }
      gt(c, v) { this.filters.push((r) => r[c] > v); return this; }
      eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
      in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
      update(p) { this.op = 'update'; this.patch = p; return this; }
      delete() { this.op = 'delete'; return this; }
      upsert(rows, opts = {}) { this.op = 'upsert'; this.rows = rows; this.opts = opts; return this; }
      maybeSingle() { this.single = true; return this; }
      then(res, rej) { return Promise.resolve().then(() => this.exec()).then(res, rej); }
      exec() {
        be.calls.push(`${this.op}:${this.t}`);
        if (be.offline) return netErr();
        if (be.failTable === this.t && this.op !== 'select') return { data: null, error: { message: 'simulated server error', code: '500' } };
        if (be.noDisplays && this.t === 'display_devices') return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.display_devices'" } };
        const store = tables[this.t] || settings[this.t];
        if (!store) return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public." + this.t + "'" } };
        const own = (r) => ((this.t === 'shopping_items' || this.t === 'meals' || this.t === 'helpers' || (this.t === 'household_info' && (['note', 'date', 'chore'].includes(r.category) || (be.eventsBills && r.category === 'amount') || (be.incomeShare && r.category === 'income'))) || (be.eventsBills && (this.t === 'appointments' || this.t === 'reminders'))) && r.circle_id && r.circle_id === myCircle()) || r[tables[this.t] ? 'user_id' : (this.t === 'profiles' ? 'id' : 'user_id')] === uid;
        if (this.op === 'select') {
          let rows = store.filter(own).filter((r) => this.filters.every((f) => f(r)));
          if (this.ord) rows = rows.slice().sort((a, b) => (a[this.ord[0]] < b[this.ord[0]] ? -1 : 1) * (this.ord[1] ? 1 : -1));
          rows = rows.slice(this.from || 0, (this.from || 0) + this.lim).map((r) => ({ ...r }));
          return this.single ? { data: rows[0] || null, error: null } : { data: rows, error: null };
        }
        const derive = () => { if (be.eventsBills) tables.household_info.forEach((h) => { if (h.category === 'amount') { const b = tables.reminders.find((r) => r.id === h.label && r.category === 'bill' && !r.deleted_at); const want = b && b.circle_id && circles.members.some((m) => m.cid === b.circle_id && m.uid === uid) ? b.circle_id : (b && b.circle_id && h.user_id !== uid ? b.circle_id : null); if (h.circle_id !== want) { h.circle_id = want; h.synced_at = stamp(); } } }); };
        if (this.op === 'update') {
          store.filter(own).filter((r) => this.filters.every((f) => f(r))).forEach((r) => {
            if (tables[this.t] && this.patch.updated_at && r.updated_at && this.patch.updated_at < r.updated_at) return;       // stale-write trigger
            Object.assign(r, this.patch); if ('synced_at' in r) r.synced_at = stamp();
          });
          derive();
          return { data: null, error: null };
        }
        if (this.op === 'delete') {
          for (let i = store.length - 1; i >= 0; i--) if (own(store[i]) && this.filters.every((f) => f(store[i]))) store.splice(i, 1);
          return { data: null, error: null };
        }
        if (this.op === 'upsert') {
          for (const row of this.rows) {
            if (row.user_id !== uid) return { data: null, error: { message: 'new row violates row-level security policy', code: '42501' } };
            if (be.rejectTitle && row.title === be.rejectTitle) return { data: null, error: { message: 'violates check constraint', code: '23514' } };
            if (this.t === 'notifications') {
              if (store.some((r) => r.user_id === uid && (r.id === row.id || r.dedupe_key === row.dedupe_key))) continue;   // ON CONFLICT DO NOTHING
              store.push({ ...row }); continue;
            }
            if (!be.eventsBills && 'circle_id' in row && (this.t === 'appointments' || this.t === 'reminders')) return { data: null, error: { message: 'column circle_id does not exist', code: '42703' } };
            if (!be.incomeShare && this.t === 'household_info' && row.category === 'income' && row.circle_id) return { data: null, error: { message: 'new row violates row-level security policy', code: '42501' } };
            const ex = store.find((r) => r.user_id === uid && r.id === row.id);
            if (ex) { if (row.updated_at < ex.updated_at) continue; Object.assign(ex, row, { synced_at: stamp() }); }
            else store.push({ ...row, synced_at: stamp() });
          }
          derive();
          return { data: null, error: null };
        }
        return { data: null, error: { message: 'unsupported' } };
      }
    }
    const rpc = async (name, args = {}) => {
      be.calls.push(`rpc:${name}`);
      if (be.offline) return netErr();
      if (name === 'display_pair_approve') {
        if (be.noDisplays) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.display_pair_approve' } };
        const code = String(args.p_code || '').replace(/\D/g, '');
        const own = settings.entitlements.find((e) => e.user_id === uid); const partner = circles.members.find((m) => m.cid === cid && m.uid !== uid);
        const prem = (u) => { const e = settings.entitlements.find((x) => x.user_id === u); return !!(e && e.plan === 'premium'); };
        if (be.displaysPremium !== false && !(prem(uid) || (partner && prem(partner.uid)))) return { data: { ok: false, error: 'premium_required' }, error: null };
        if (!be.displayCodes[code]) return { data: { ok: false, error: 'invalid_code' }, error: null };
        if (settings.display_devices.filter((d) => d.owner_id === uid).length >= 5) return { data: { ok: false, error: 'too_many_displays' }, error: null };
        delete be.displayCodes[code];
        const id = 'dev-' + (++circles.seq);
        settings.display_devices.push({ id, user_id: uid, owner_id: uid, name: String(args.p_name || '').trim().slice(0, 40) || 'Kitchen display', night_start: 1320, night_end: 360, created_at: stamp(), last_seen_at: null });
        return { data: { ok: true, id }, error: null };
      }
      // 0.56.0: Money on the kitchen display (migration 030)
      if (name.startsWith('money_display_')) {
        if (be.noDisplayMoney) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
        be.money = be.money || {};
        const m = be.money[uid];
        if (name === 'money_display_status') return { data: { ok: true, enabled: !!m, updated_at: m ? m.at : null }, error: null };
        if (name === 'money_display_set_pin') { if (!/^[0-9]{4}$/.test(args.p_pin || '')) return { data: { ok: false, error: 'bad_pin' }, error: null }; be.money[uid] = { ...(m || {}), pin: args.p_pin, at: stamp() }; return { data: { ok: true }, error: null }; }
        if (name === 'money_display_put') { if (!m) return { data: { ok: false, error: 'off' }, error: null }; m.figures = args.p_figures; m.at = stamp(); be.moneyPuts = (be.moneyPuts || 0) + 1; return { data: { ok: true }, error: null }; }
        if (name === 'money_display_off') { delete be.money[uid]; return { data: { ok: true }, error: null }; }
      }
      if (be.noCircles) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
      const cid = myCircle();
      const names = (c) => circles.members.filter((m) => m.cid === c).map((m) => ({ user_id: m.uid, name: (settings.profiles.find((p) => p.id === m.uid) || {}).display_name || 'Your partner', me: m.uid === uid }));
      if (name === 'circle_status') return { data: cid ? { events_bills: !!be.eventsBills, income_share: !!be.incomeShare, partner_premium: !!be.partnerPremium, circle_id: cid, members: names(cid), invite_expires_at: Object.values(circles.invites).find((i) => i.cid === cid) ? new Date(Date.now() + 36e5).toISOString() : null } : { circle_id: null, members: [], events_bills: !!be.eventsBills, income_share: !!be.incomeShare }, error: null };
      if (name === 'circle_create_invite') {
        let c = cid; if (!c) { c = 'circle-' + (++circles.seq); circles.members.push({ cid: c, uid }); }
        if (circles.members.filter((m) => m.cid === c).length >= 2) return { data: { ok: false, error: 'circle_full' }, error: null };
        Object.keys(circles.invites).forEach((k) => { if (circles.invites[k].cid === c) delete circles.invites[k]; });
        const code = 'CODE' + String(++circles.seq).padStart(6, '0'); circles.invites[code] = { cid: c };
        return { data: { ok: true, code, expires_at: new Date(Date.now() + 864e5).toISOString() }, error: null };
      }
      if (name === 'circle_join') {
        circles.tries[uid] = circles.tries[uid] || 0;
        if (circles.tries[uid] >= 5) return { data: { ok: false, error: 'too_many_attempts' }, error: null };
        if (cid) return { data: { ok: false, error: 'already_in_circle' }, error: null };
        const key = String(args.p_code || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); const inv = circles.invites[key];
        if (!inv) { circles.tries[uid]++; return { data: { ok: false, error: 'invalid_code' }, error: null }; }
        if (circles.members.filter((m) => m.cid === inv.cid).length >= 2) return { data: { ok: false, error: 'circle_full' }, error: null };
        circles.members.push({ cid: inv.cid, uid }); delete circles.invites[key];
        ['shopping_items', 'household_info'].forEach((t) => tables[t].forEach((r) => { if (!r.deleted_at && (t === 'shopping_items' || ['note', 'date', 'chore'].includes(r.category)) && circles.members.some((m) => m.cid === inv.cid && m.uid === r.user_id)) { r.circle_id = inv.cid; r.synced_at = stamp(); } }));
        return { data: { ok: true }, error: null };
      }
      if (name === 'circle_leave') {
        if (!cid) return { data: { ok: true }, error: null };
        ['shopping_items', 'household_info'].forEach((t) => {
          tables[t].filter((r) => r.circle_id === cid && r.user_id !== uid && !r.deleted_at && (t === 'shopping_items' || ['note', 'date', 'chore'].includes(r.category))).forEach((r) => tables[t].push({ ...r, user_id: uid, id: 'copy-' + r.id, circle_id: null, synced_at: stamp() }));
          tables[t].forEach((r) => { if (r.circle_id === cid) { r.circle_id = null; r.synced_at = stamp(); } });
        });
        ['appointments', 'reminders', 'household_info'].forEach((t) => tables[t].forEach((r) => { if (r.circle_id === cid) { r.circle_id = null; r.synced_at = stamp(); } }));
        circles.members = circles.members.filter((m) => m.cid !== cid); Object.keys(circles.invites).forEach((k) => { if (circles.invites[k].cid === cid) delete circles.invites[k]; });
        return { data: { ok: true }, error: null };
      }
      return { error: null };
    };
    return { from: (t) => new Q(t), rpc, functions: { invoke: async () => ({ data: { sent: 1 }, error: null }) }, auth: {} };
  }
  be.client = client;
  return be;
};
