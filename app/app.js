/* ==========================================================================
   Hivora — app.js (Part 2)
   --------------------------------------------------------------------------
   One file, organised into clearly separated modules so it can be split into
   ES modules later (js/store.js, js/entitlements.js …) with no logic changes.

   MODULE MAP
     1.  Config            App constants, feature catalogue, preview content
     2.  Utils             Dates, escaping, ids, DOM helpers
     3.  Storage adapters  Local cache (per signed-in user, or anonymous)
     4.  Store             In-memory state, validation, persistence, undo,
                           plus sync bookkeeping (dirty ids + tombstones)
     5.  Account & Entitlements   Free/Premium gate fed by server entitlements
     6.  UI primitives     Icons, modals, toasts
     7.  Selectors         Derived data (today's tasks, upcoming, stats)
     8.  Renderers         Home, preview screens, More, Premium
     9.  Flows             Task / reminder / shopping / settings forms
     10. Router & events   Hash routing, delegated clicks, init

   PART 2 ADDITIONS (accounts, cloud sync, memory, notifications)
     The new features live in js/*.js (ES modules). They plug into this file
     through the small bridge exposed as window.DAYMATE at the end of boot():
     registerRoute / registerActions / onRender / onSettingsOpen + Store/UI/etc.
     Premium is decided by the server-side `entitlements` table; the browser only
     ever displays it (see Account.getPlan).
   ========================================================================== */
(() => {
  'use strict';

  // Links from the public website carry a short intent (?mode=signup, ?upgrade=1, ?install=1). Remember it, then tidy the address bar.
  // It is consumed later: the log-in page reads `mode`, the upgrade and install hints are acted on once the app is ready.
  try {
    const q = new URLSearchParams(location.search); const mode = q.get('mode'); const upgrade = q.get('upgrade') === '1'; const install = q.get('install') === '1';
    if (mode === 'signin' || mode === 'signup' || upgrade || install) {
      const intent = { ts: Date.now() }; if (mode === 'signin' || mode === 'signup') intent.mode = mode; if (upgrade) intent.upgrade = true; if (install) intent.install = true;
      localStorage.setItem('daymate:intent', JSON.stringify(intent));
    }
    if (['mode', 'upgrade', 'install'].some((k) => q.has(k))) { ['mode', 'upgrade', 'install'].forEach((k) => q.delete(k)); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
  } catch (_) { /* no storage: the links still open the app */ }

  /* ======================================================================
     1. CONFIG
     ====================================================================== */
  const APP = {
    name: 'Hivora',
    tagline: 'Your Life, Better Organised.',
    version: '0.64.0',
    stage: 3,
    storageKey: 'daymate:v1',          // anonymous / signed-out data (unchanged from Part 1)
    userKeyPrefix: 'daymate:u:',       // per-user cache once signed in
    lastUserKey: 'daymate:lastUser',   // pointer only; never trusted for cloud access
    schemaVersion: 2,
  };

  const ROUTES = {
    home:      { title: null,        sub: null },
    planner:   { title: 'Planner',   sub: 'Plan your days with ease' },
    money:     { title: 'Money',     sub: 'Calm control of your finances' },
    wellbeing: { title: 'Wellbeing', sub: 'Looking after you, too' },
    household: { title: 'Household', sub: 'Keep your home running smoothly' },
    more:      { title: 'Settings',  sub: 'Account, preferences and what’s next' },
    notifications: { title: 'Notifications', sub: 'Reminders, alerts and history' },
    memory:        { title: 'Memory',        sub: 'Things Hivora should remember' },
    assistant:     { title: 'Assistant',     sub: 'Ask, plan and organise in your own words' },
  };

  /**
   * Feature catalogue — the single source of truth for what is Free and what
   * is Premium. Premium rows drive the Premium screen and every locked door.
   */
  const FEATURES = {
    tasks:     { tier: 'free' },
    reminders: { tier: 'free' },
    shopping:  { tier: 'free' },
    accounts:  { tier: 'free' },
    'memory-manual':        { tier: 'free' },
    'notifications-basic':  { tier: 'free' },

    'ai-assistant':       { tier: 'premium', icon: 'sparkles',       title: 'AI life assistant',            text: 'Ask, plan and organise your day in plain English.' },
    'gmail':              { tier: 'premium', icon: 'mail',           title: 'Gmail integration',            text: 'Turn emails into tasks, bills and appointments.' },
    'google-calendar':    { tier: 'premium', icon: 'calendar',       title: 'Google Calendar integration',  text: 'Two-way sync with the calendar you already use.' },
    'outlook':            { tier: 'premium', icon: 'calendar-check', title: 'Microsoft Outlook integration', text: 'Bring your Outlook mail and calendar into one place.' },
    'smart-reminders':    { tier: 'premium', icon: 'bolt',           title: 'Advanced smart reminders',     text: 'Repeating, location-aware reminders that nudge until done.' },
    'budgeting':          { tier: 'premium', icon: 'chart',          title: 'Budgeting & bill management',  text: 'Set budgets, track spending and never miss a bill.' },
    'meal-planning':      { tier: 'premium', icon: 'utensils',       title: 'Meals that fill your shopping list', text: 'Save ingredients with your meals and add what you need to the shopping list in one tap.' },
    'helpers-plus':       { tier: 'premium', icon: 'star',           title: 'Pocket money and past weeks', text: 'Little Helpers: a pocket money jar for each child and how every week went.' },
    'household-advanced': { tier: 'premium', icon: 'sofa',           title: 'Advanced household management', text: 'Shared homes, chore rotas and maintenance schedules.' },
    'smart-scheduling':   { tier: 'premium', icon: 'clock',          title: 'Intelligent daily scheduling', text: 'A suggested plan for your day, built around your commitments.' },
    'morning-briefing':   { tier: 'premium', icon: 'bell',           title: 'Personalised morning briefings', text: 'A daily push summary of your tasks, appointments and bills.' },
    'memory-advanced':    { tier: 'premium', icon: 'sparkles',       title: 'Advanced memory features',     text: 'Smarter organisation and review of everything Hivora remembers.' },
    'ai-memory':          { tier: 'premium', icon: 'sparkles',       title: 'AI-powered memory retrieval',  text: 'Ask Hivora what it knows and get the right memory back. Not available yet.' },
    'ad-free':            { tier: 'premium', icon: 'shield',         title: 'Ad-free experience',           text: 'Enjoy Hivora without any adverts.' },
    'themes-all':         { tier: 'premium', icon: 'image',          title: 'Every theme',                  text: 'The Warm and Bold themes, and your own photo behind Home.' },
    'kitchen-display':    { tier: 'premium', icon: 'device',         title: 'Kitchen display',              text: 'Your day on a kitchen tablet, laptop or TV: chores, shopping and what’s coming up.' },
  };

  /** Content for the preview screens (Planner / Money / Household). */
  const PREVIEWS = {
    planner: {
      icon: 'calendar',
      heroTitle: 'Your whole week, at a glance.',
      heroText: 'A full planner is on its way. Until then, tasks and reminders from Home are counted below.',
      extra: 'week',
      groups: [
        { title: 'Coming to everyone', items: [
          { status: 'soon', icon: 'calendar', title: 'Week & month views', text: 'See everything on one clear, scrollable calendar.' },
          { status: 'soon', icon: 'repeat',   title: 'Repeating tasks',    text: 'Set it once — repeat daily, weekly or monthly.' },
          { status: 'soon', icon: 'clock',    title: 'Appointment timeline', text: 'Your day laid out hour by hour.' },
        ]},
        { title: 'With Premium', items: [
          { status: 'premium', feature: 'google-calendar' },
          { status: 'premium', feature: 'outlook' },
          { status: 'premium', feature: 'smart-scheduling' },
        ]},
      ],
    },
    wellbeing: {
      icon: 'heart',
      heroTitle: 'Space for you, too.',
      heroText: 'Wellbeing is on the way: gentle check-ins and healthy routines that fit around the rest of your day. Nothing to set up yet.',
      extra: null,
      groups: [],
    },
    money: {
      icon: 'wallet',
      heroTitle: 'Calm control of your money.',
      heroText: 'Budgets, bills and goals — all in the same place as the rest of your life. Coming in a future update.',
      extra: 'budget',
      groups: [
        { title: 'Coming to everyone', items: [
          { status: 'soon', icon: 'target',  title: 'Savings goals',  text: 'Set a goal and watch your progress grow.' },
          { status: 'soon', icon: 'receipt', title: 'Spending notes', text: 'Jot down what you spend in a couple of taps.' },
        ]},
        { title: 'With Premium', items: [
          { status: 'premium', feature: 'budgeting' },
          { status: 'premium', feature: 'gmail' },
        ]},
      ],
    },
    household: {
      icon: 'sofa',
      heroTitle: 'A home that runs itself (almost).',
      heroText: 'Your shopping list is ready now. Chores, routines and meal planning are on the way.',
      extra: null,
      groups: [
        { title: 'Available now', items: [
          { status: 'live', icon: 'basket', title: 'Shopping list', action: 'open-shopping', dynamic: 'shopping' },
        ]},
        { title: 'Coming to everyone', items: [
          { status: 'soon', icon: 'repeat', title: 'Chores & routines', text: 'Recurring jobs that never slip through the cracks.' },
          { status: 'soon', icon: 'bell',   title: 'Home notes & key dates', text: 'Bin days, renewals, birthdays — all in one spot.' },
        ]},
        { title: 'With Premium', items: [
          { status: 'premium', feature: 'meal-planning' },
          { status: 'premium', feature: 'household-advanced' },
        ]},
      ],
    },
  };

  const ROADMAP = [
    { status: 'soon', icon: 'calendar', title: 'Calendar & email connections', text: 'Connect Google and Microsoft accounts.' },
  ];

  const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
  const PRIORITY_LABEL = { low: 'Low', medium: 'Normal', high: 'High', urgent: 'Urgent' };
  const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
  const CATEGORIES = [
    { key: 'personal', label: 'Personal', icon: 'user' },
    { key: 'family',   label: 'Family',   icon: 'sofa' },
    { key: 'work',     label: 'Work',     icon: 'flag' },
    { key: 'shopping', label: 'Shopping', icon: 'basket' },
    { key: 'bills',    label: 'Bills',    icon: 'receipt' },
  ];
  const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);
  const REPEATS = ['', 'daily', 'weekly', 'monthly', 'yearly'];

  /** Hivora Memory categories (keys match the database check constraint). */
  const MEMORY_CATEGORIES = [
    { key: 'personal_preferences', label: 'Personal preferences',  icon: 'user',     hint: 'How you like things done.' },
    { key: 'daily_routines',       label: 'Daily routines',        icon: 'clock',    hint: 'Habits and regular times.' },
    { key: 'household',            label: 'Household information', icon: 'sofa',     hint: 'Bin days, wifi, who lives where.' },
    { key: 'important_dates',      label: 'Important dates',       icon: 'calendar', hint: 'Birthdays, renewals, anniversaries.' },
    { key: 'goals',                label: 'Goals and ambitions',   icon: 'target',   hint: 'What you’re working towards.' },
    { key: 'shopping_preferences', label: 'Shopping preferences',  icon: 'basket',   hint: 'Brands, sizes, favourite shops.' },
    { key: 'meal_preferences',     label: 'Meal preferences',      icon: 'utensils', hint: 'Likes, dislikes and go-to meals.' },
    { key: 'ongoing_projects',     label: 'Ongoing projects',      icon: 'flag',     hint: 'Things you’re in the middle of.' },
    { key: 'conversation_info',    label: 'Useful information',    icon: 'info',     hint: 'Handy facts worth keeping.' },
  ];
  const MEMORY_KEYS = MEMORY_CATEGORIES.map((c) => c.key);
  const NOTIF_TYPES = ['task', 'appointment', 'reminder', 'bill', 'missed', 'summary', 'system', 'evening', 'date', 'chore'];
  const COLLECTIONS = ['tasks', 'reminders', 'shopping', 'shoplists', 'routines', 'household', 'meals', 'helpers', 'wellbeing', 'memories', 'notifications'];
  const REMINDER_KINDS = ['reminder', 'event', 'bill'];

  /* ======================================================================
     2. UTILS
     ====================================================================== */
  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const pad = (n) => String(n).padStart(2, '0');
  const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = () => toDateStr(new Date());
  const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); };
  const isValidDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDateStr(parseDate(s)) === s;
  const isValidTime = (s) => s === '' || (typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s));

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const shortName = (s) => s.slice(0, 3);

  const longDate = (d = new Date()) => `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  function dayLabel(dateStr, today = todayStr()) {
    if (dateStr === today) return 'Today';
    if (dateStr === addDays(today, 1)) return 'Tomorrow';
    if (dateStr === addDays(today, -1)) return 'Yesterday';
    const d = parseDate(dateStr);
    const year = d.getFullYear() !== parseDate(today).getFullYear() ? ` ${d.getFullYear()}` : '';
    return `${shortName(WEEKDAYS[d.getDay()])} ${d.getDate()} ${shortName(MONTHS[d.getMonth()])}${year}`;
  }

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const uid = () => {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  const nowISO = () => new Date().toISOString();
  const SHOP_CAT_KEYS = ['produce', 'dairy', 'bakery', 'meat', 'frozen', 'pantry', 'drinks', 'household', 'health', 'other'];
  /** Saved shopping list (template) sanitiser. Mirrors js/shoplists-logic.js, which can't be imported here. */
  function shopListNormalise(l) {
    if (!l || typeof l !== 'object') return null;
    const name = cleanText(l.name, 60);
    if (!name) return null;
    const items = []; const seen = new Set();
    (Array.isArray(l.items) ? l.items : []).forEach((it) => {
      if (!it || typeof it !== 'object' || items.length >= 100) return;
      const n = cleanText(it.name, 80); if (!n) return;
      const k = n.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim().replace(/(?<=.{3})s$/, '');
      if (seen.has(k)) return; seen.add(k);
      items.push({ id: typeof it.id === 'string' && it.id ? it.id : uid(), name: n, quantity: cleanText(it.quantity, 30), category: SHOP_CAT_KEYS.includes(it.category) ? it.category : 'other' });
    });
    return { name, items };
  }
  /** Little Helpers sanitiser (0.58.0). Mirrors normalise() in js/helpers-logic.js, which can't be imported here. */
  function helperNormalise(h) {
    if (!h || typeof h !== 'object') return null;
    const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
    const EMO = ['🦊', '🐻', '🐼', '🦄', '🚀', '⚽', '🦖', '🌟', '🐱', '🐶', '🦁', '🐸'], COL = ['blue', 'green', 'pink', 'purple', 'orange', 'teal'];
    if (h.kind === 'child') {
      const name = cleanText(h.name, 40); if (!name) return null;
      const jobs = []; const seen = new Set();
      (Array.isArray(h.jobs) ? h.jobs : []).forEach((j) => { const t = cleanText(j, 40); const k = t.toLowerCase(); if (t && !seen.has(k) && jobs.length < 12) { seen.add(k); jobs.push(t); } });
      return { kind: 'child', name, emoji: EMO.includes(h.emoji) ? h.emoji : EMO[0], colour: COL.includes(h.colour) ? h.colour : COL[0], goal: intIn(h.goal, 1, 100) || 10,
        prize: cleanText(h.prize, 60), moneyPence: intIn(h.moneyPence, 0, 100000), starPence: intIn(h.starPence, 0, 10000), jobs };
    }
    const childId = typeof h.childId === 'string' ? h.childId.slice(0, 64) : '';
    if (!childId || !/^\d{4}-\d{2}-\d{2}$/.test(String(h.date || ''))) return null;
    if (h.kind === 'star') return { kind: 'star', childId, date: h.date, name: cleanText(h.name, 60), source: h.source === 'job' ? 'job' : '' };
    if (h.kind === 'payout') { const pence = intIn(h.pence, 0, 1000000); return pence === null ? null : { kind: 'payout', childId, date: h.date, pence }; }
    return null;
  }
  /** Meal planner sanitiser. Mirrors normalise() in js/meals-logic.js, which can't be imported here. */
  function mealNormalise(m) {
    if (!m || typeof m !== 'object') return null;
    const title = cleanText(m.title, 80); if (!title) return null;
    const note = cleanText(m.note, 200);
    if (m.kind === 'recipe') {
      const ingredients = []; const seen = new Set();
      (Array.isArray(m.ingredients) ? m.ingredients : []).forEach((x) => { const t = cleanText(x, 60); const k = t.toLowerCase(); if (t && !seen.has(k) && ingredients.length < 30) { seen.add(k); ingredients.push(t); } });
      return { kind: 'recipe', title, note, ingredients };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.date || '')) || !['breakfast', 'lunch', 'dinner'].includes(m.slot)) return null;
    return { kind: 'plan', title, note, date: m.date, slot: m.slot, recipeId: typeof m.recipeId === 'string' ? m.recipeId.slice(0, 64) : '' };
  }
  /** Wellbeing routine sanitiser. Mirrors js/routines-logic.js, which can't be imported here. */
  function routineNormalise(r) {
    if (!r || typeof r !== 'object') return null;
    const name = cleanText(r.name, 40); if (!name) return null;
    const steps = []; const ids = new Set();
    (Array.isArray(r.steps) ? r.steps : []).forEach((s) => {
      if (steps.length >= 12) return;
      const text = cleanText(s && typeof s === 'object' ? s.text : s, 60); if (!text) return;
      let sid = s && typeof s === 'object' && typeof s.id === 'string' && /^[\w-]{1,12}$/.test(s.id) ? s.id : '';
      if (!sid || ids.has(sid)) { do { sid = 's' + Math.random().toString(36).slice(2, 8); } while (ids.has(sid)); }
      ids.add(sid); steps.push({ id: sid, text });
    });
    const repeat = r.repeat === 'weekly' ? 'weekly' : 'daily';
    let days = [...new Set((Array.isArray(r.days) ? r.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    if (repeat === 'weekly' && !days.length) return null;
    if (repeat === 'daily') days = [];
    const log = {};
    if (r.log && typeof r.log === 'object') Object.keys(r.log).sort().slice(-120).forEach((d) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const done = [...new Set((Array.isArray(r.log[d]) ? r.log[d] : []).filter((x) => ids.has(x)))];
      if (done.length) log[d] = done;
    });
    return { name, repeat, days, time: typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : '', steps, paused: r.paused === true, log };
  }
  /** Theme / background / Home layout preferences. Structural clean-up only (the full validation lives in js/look-logic.js and js/widgets-logic.js,
      which app.js can't import): a plain JSON object with known keys and small values, capped well under the database's 4KB limit. */
  function personalisationNormalise(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
    const out = {};
    ['mode', 'palette', 'bg', 'nav'].forEach((k) => { if (typeof p[k] === 'string' && /^[a-z]{1,20}$/.test(p[k])) out[k] = p[k]; });   // nav: phone navigation style (js/navmenu.js)
    if (typeof p.accent === 'string' && (p.accent === '' || /^#[0-9a-fA-F]{6}$/.test(p.accent))) out.accent = p.accent.toLowerCase();
    const l = p.layout;
    if (l && typeof l === 'object' && !Array.isArray(l)) {
      const ids = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && /^[a-z]{1,20}$/.test(x)).slice(0, 40) : []);
      const sizes = {}; if (l.sizes && typeof l.sizes === 'object') Object.keys(l.sizes).slice(0, 40).forEach((k) => { if (/^[a-z]{1,20}$/.test(k) && ['s', 'm', 'l'].includes(l.sizes[k])) sizes[k] = l.sizes[k]; });
      out.layout = { order: ids(l.order), hidden: ids(l.hidden), sizes };
      if (Array.isArray(l.tall) && l.tall.length) out.layout.tall = ids(l.tall);                    // widgets two rows high (Home grid)
    }
    const pg = p.pages;                                                                             // the other pages' layouts (Planner, Money tabs, Wellbeing, Household)
    if (pg && typeof pg === 'object' && !Array.isArray(pg)) {
      const pages = {};
      Object.keys(pg).slice(0, 12).forEach((k) => { const x = pg[k]; if (!/^[a-z-]{1,20}$/.test(k) || !x || typeof x !== 'object' || Array.isArray(x)) return;
        const ids = (a) => (Array.isArray(a) ? a.filter((y) => typeof y === 'string' && /^[a-z]{1,20}$/.test(y)).slice(0, 20) : []);
        const sizes = {}; if (x.sizes && typeof x.sizes === 'object') Object.keys(x.sizes).slice(0, 20).forEach((id) => { if (/^[a-z]{1,20}$/.test(id) && ['s', 'm', 'l'].includes(x.sizes[id])) sizes[id] = x.sizes[id]; });
        pages[k] = { order: ids(x.order), hidden: ids(x.hidden), sizes }; if (Array.isArray(x.tall) && x.tall.length) pages[k].tall = ids(x.tall); });
      if (Object.keys(pages).length) out.pages = pages;
    }
    if (Number.isInteger(p.payDay) && p.payDay >= 1 && p.payDay <= 31) out.payDay = p.payDay;   // Money: the day the money month starts (1 = calendar month)
    if (Number.isInteger(p.payEnd) && p.payEnd >= 0 && p.payEnd <= 31) out.payEnd = p.payEnd;   // Money (0.52.0): the day it ends (0 = the day before the next payday)
    if (p.payDates && typeof p.payDates === 'object' && !Array.isArray(p.payDates)) {              // Money (0.52.0): months whose payday moved, { 'YYYY-MM': { from, to } }
      const d = {}, ok = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
      Object.keys(p.payDates).filter((k) => /^\d{4}-\d{2}$/.test(k)).sort().slice(-12).forEach((k) => { const v = p.payDates[k]; if (v && ok(v.from) && ok(v.to) && v.from <= v.to) d[k] = { from: v.from, to: v.to }; });
      if (Object.keys(d).length) out.payDates = d;
    }
    if (JSON.stringify(out).length > 3000) delete out.pages;                                       // too big: drop the page layouts, never the theme or Home
    return JSON.stringify(out).length <= 3000 ? out : {};
  }
  const cleanText = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const cleanMultiline = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  /* ======================================================================
     3. STORAGE ADAPTERS
     Contract:  load() → Promise<object|null>
                save(state) → Promise<void>   (may throw)
                onExternalChange(cb) (optional) → fires when another tab/device changed data
     ====================================================================== */
  const localAdapter = (key) => ({
    name: 'local',
    key,
    async load() {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        console.warn('[Hivora] Could not read saved data:', err);
        return null;
      }
    },
    async save(state) {
      window.localStorage.setItem(key, JSON.stringify(state));
    },
    onExternalChange(cb) {
      window.addEventListener('storage', (e) => { if (e.key === key) cb(); });
    },
  });
  const userCacheKey = (userId) => `${APP.userKeyPrefix}${userId}`;
  const safeLS = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* ignore */ } },
    del(k) { try { window.localStorage.removeItem(k); } catch (_) { /* ignore */ } },
  };

  /* ======================================================================
     4. STORE
     In-memory state, validated on load, persisted through the adapter.
     Every record carries id + createdAt + updatedAt so it can sync later.
     ====================================================================== */
  const NOTIFY_DEFAULTS = Object.freeze({
    push: false, tasks: true, appointments: true, reminders: true, bills: true,
    leadMinutes: [0], defaultTime: '09:00', morningSummary: false, morningTime: '08:00',
    eveningSummary: false, eveningTime: '19:00', dates: true, chores: true,
  });

  const Store = (() => {
    let state = blank();
    let adapter = null;
    let saveTimer = null;
    let saveFailedNotified = false;
    let tracking = false;               // true while signed in: record dirty ids + tombstones for sync
    const subs = new Set();

    function emptySync() { return { dirty: { tasks: [], reminders: [], shopping: [], shoplists: [], routines: [], household: [], meals: [], helpers: [], wellbeing: [], memories: [], notifications: [] }, tombstones: [], settingsDirty: false }; }

    function blank() {
      return {
        schemaVersion: APP.schemaVersion,
        settings: { name: '', onboarded: false, premiumInterest: false, memoryPaused: true, personalisation: {}, notify: { ...NOTIFY_DEFAULTS, leadMinutes: [0] }, updatedAt: '' },
        tasks: [],
        reminders: [],
        shopping: [],
        shoplists: [],
        routines: [],
        household: [],
        meals: [],
        helpers: [],
        wellbeing: [],
        memories: [],
        notifications: [],
        sync: emptySync(),
      };
    }

    function sanitizeNotify(n) {
      const d = { ...NOTIFY_DEFAULTS, leadMinutes: [0] };
      if (!n || typeof n !== 'object') return d;
      const out = { ...d };
      ['push', 'tasks', 'appointments', 'reminders', 'bills', 'morningSummary', 'eveningSummary', 'dates', 'chores'].forEach((k) => { if (typeof n[k] === 'boolean') out[k] = n[k]; });
      if (Array.isArray(n.leadMinutes)) {
        const lead = n.leadMinutes.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 10080);
        if (lead.length) out.leadMinutes = Array.from(new Set(lead)).slice(0, 4);
      }
      if (isValidTime(n.defaultTime) && n.defaultTime) out.defaultTime = n.defaultTime;
      if (isValidTime(n.morningTime) && n.morningTime) out.morningTime = n.morningTime;
      if (isValidTime(n.eveningTime) && n.eveningTime) out.eveningTime = n.eveningTime;
      return out;
    }

    function sanitize(raw) {
      const s = blank();
      if (!raw || typeof raw !== 'object') return s;
      const today = todayStr();
      const stamp = (v) => (typeof v === 'string' && v ? v : nowISO());
      const id = (v) => (typeof v === 'string' && v ? v : uid());
      const optStamp = (v) => (typeof v === 'string' && v ? v : '');

      const set = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
      s.settings.name = cleanText(set.name, 30);
      s.settings.onboarded = set.onboarded === true;
      s.settings.premiumInterest = set.premiumInterest === true;
      s.settings.memoryPaused = set.memoryPaused !== false;       // paused unless explicitly switched on
      s.settings.notify = sanitizeNotify(set.notify);
      s.settings.personalisation = personalisationNormalise(set.personalisation);
      s.settings.updatedAt = optStamp(set.updatedAt);

      if (Array.isArray(raw.tasks)) {
        raw.tasks.forEach((t) => {
          if (!t || typeof t !== 'object') return;
          const title = cleanText(t.title, 120);
          if (!title) return;
          const completed = t.completed === true;
          s.tasks.push({
            id: id(t.id), title,
            priority: PRIORITIES.includes(t.priority) ? t.priority : 'medium',
            category: CATEGORY_KEYS.includes(t.category) ? t.category : 'personal',
            repeat: REPEATS.includes(t.repeat) ? t.repeat : '',
            date: isValidDate(t.date) ? t.date : today,
            time: isValidTime(t.time) ? t.time : '',
            completed,
            completedOn: completed && isValidDate(t.completedOn) ? t.completedOn : '',
            completedAt: completed && typeof t.completedAt === 'string' ? t.completedAt : '',
            createdAt: stamp(t.createdAt), updatedAt: stamp(t.updatedAt),
          });
        });
      }
      /* A shared item keeps its circle and its owner across a reload (otherwise a partner's item would look like mine). */
      const shareBits = (x) => (x && typeof x.circleId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.circleId) ? { circleId: x.circleId, ...(typeof x.ownerId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.ownerId) ? { ownerId: x.ownerId } : {}) } : {});
      if (Array.isArray(raw.reminders)) {
        raw.reminders.forEach((r) => {
          if (!r || typeof r !== 'object') return;
          const title = cleanText(r.title, 120);
          if (!title) return;
          s.reminders.push({
            id: id(r.id), title,
            kind: REMINDER_KINDS.includes(r.kind) ? r.kind : 'reminder',
            date: isValidDate(r.date) ? r.date : today,
            time: isValidTime(r.time) ? r.time : '',
            note: cleanMultiline(r.note, 200),
            location: cleanText(r.location, 200),
            organisation: cleanText(r.organisation, 80), building: cleanText(r.building, 80), phone: cleanText(r.phone, 30), parking: cleanText(r.parking, 300),
            category: CATEGORY_KEYS.includes(r.category) ? r.category : (r.kind === 'bill' ? 'bills' : 'personal'),
            repeat: REPEATS.includes(r.repeat) ? r.repeat : '',
            important: r.important === true,
            done: r.done === true,
            tbl: r.tbl === 'appointments' || r.tbl === 'reminders' ? r.tbl : '',   // which cloud table currently holds it
            createdAt: stamp(r.createdAt), updatedAt: stamp(r.updatedAt),
            ...shareBits(r),
          });
        });
      }
      if (Array.isArray(raw.wellbeing)) {
        const kinds = ['mood', 'water', 'sleep', 'habit', 'habit_def', 'note'];
        raw.wellbeing.forEach((w) => {
          if (!w || typeof w !== 'object' || !kinds.includes(w.kind) || !isValidDate(w.day)) return;
          const v = Math.round(Number(w.value));
          const rec = { id: id(w.id), kind: w.kind, day: w.day, ref: cleanText(w.ref, 40), value: 0, text: '', createdAt: stamp(w.createdAt), updatedAt: stamp(w.updatedAt) };
          if (w.kind === 'mood') { if (!(v >= 1 && v <= 5)) return; rec.value = v; }
          else if (w.kind === 'water') { if (!(v >= 0 && v <= 30)) return; rec.value = v; }
          else if (w.kind === 'sleep') { if (!(v >= 0 && v <= 1440)) return; rec.value = v; }
          else if (w.kind === 'habit') { if (!rec.ref) return; rec.value = 1; }
          else if (w.kind === 'habit_def') { rec.text = cleanText(w.text, 40); if (!rec.text) return; rec.value = 1; }
          else { rec.text = cleanMultiline(w.text, 500); if (!rec.text) return; }
          s.wellbeing.push(rec);
        });
      }
            if (Array.isArray(raw.household)) {
        const every = ['', 'daily', 'weekly', 'fortnightly', 'monthly'];
        raw.household.forEach((h) => {
          if (!h || typeof h !== 'object' || !['note', 'date', 'chore', 'amount', 'budget', 'spend', 'income'].includes(h.kind)) return;
          const title = cleanText(h.title, 80);
          if (!title) return;
          const rec = { id: id(h.id), kind: h.kind, title, text: cleanMultiline(h.text, h.kind === 'note' ? 500 : 300), createdAt: stamp(h.createdAt), updatedAt: stamp(h.updatedAt) };
          if (h.kind === 'income') { if (!Number.isInteger(h.pence) || h.pence < 1 || h.pence > 99999999 || !isValidDate(h.date)) return; rec.pence = h.pence; rec.text = ''; rec.date = h.date; rec.freq = ['monthly', 'fourweekly', 'fortnightly', 'weekly', 'once'].includes(h.freq) ? h.freq : 'monthly'; }
          if (h.kind === 'amount' || h.kind === 'budget' || h.kind === 'spend') {
            if (!Number.isInteger(h.pence) || h.pence < 0 || h.pence > 99999999) return; rec.pence = h.pence; rec.text = '';
            if (h.kind === 'amount' && h.dd === true) rec.dd = true;                       // 0.48.0: paid by direct debit
            if (h.kind === 'amount' && h.bc !== 'bills' && ['food', 'transport', 'home', 'kids', 'fun', 'health', 'other'].includes(h.bc)) rec.bc = h.bc;   // 0.53.0: budget category
            if (h.kind === 'budget' && !['food', 'bills', 'transport', 'home', 'kids', 'fun', 'health', 'other'].includes(rec.title)) return;
            if (h.kind === 'spend') { if (!isValidDate(h.date) || h.pence < 1) return; rec.date = h.date; rec.cat = ['food', 'bills', 'transport', 'home', 'kids', 'fun', 'health', 'other'].includes(h.cat) ? h.cat : 'other'; }
          }
          if (h.kind === 'date') { if (!isValidDate(h.date)) return; rec.date = h.date; rec.repeat = ['yearly', 'monthly'].includes(h.repeat) ? h.repeat : ''; }
          if (h.kind === 'chore') {
            rec.every = every.includes(h.every) ? h.every : '';
            rec.due = isValidDate(h.due) ? h.due : ''; rec.lastDone = isValidDate(h.lastDone) ? h.lastDone : ''; rec.done = h.done === true && !rec.every;
          }
          Object.assign(rec, shareBits(h));
          s.household.push(rec);
        });
      }
      if (Array.isArray(raw.shopping)) {
        raw.shopping.forEach((i) => {
          if (!i || typeof i !== 'object') return;
          const name = cleanText(i.name, 80);
          if (!name) return;
          const category = SHOP_CAT_KEYS.includes(i.category) ? i.category : 'other';
          s.shopping.push({ id: id(i.id), name, quantity: cleanText(i.quantity, 30), category, checked: i.checked === true, createdAt: stamp(i.createdAt), updatedAt: stamp(i.updatedAt), ...shareBits(i) });
        });
      }
      if (Array.isArray(raw.shoplists)) {
        raw.shoplists.forEach((l) => {
          const rec = shopListNormalise(l);
          if (rec) s.shoplists.push({ id: id(l.id), ...rec, createdAt: stamp(l.createdAt), updatedAt: stamp(l.updatedAt) });
        });
      }
      if (Array.isArray(raw.routines)) {
        raw.routines.forEach((r) => {
          const rec = routineNormalise(r);
          if (rec) s.routines.push({ id: id(r.id), ...rec, createdAt: stamp(r.createdAt), updatedAt: stamp(r.updatedAt) });
        });
      }
      if (Array.isArray(raw.meals)) {
        raw.meals.forEach((m) => {
          const rec = mealNormalise(m);
          if (rec) s.meals.push({ id: id(m.id), ...rec, createdAt: stamp(m.createdAt), updatedAt: stamp(m.updatedAt), ...shareBits(m) });
        });
      }
      if (Array.isArray(raw.helpers)) {
        raw.helpers.forEach((h) => {
          const rec = helperNormalise(h);
          if (rec) s.helpers.push({ id: id(h.id), ...rec, createdAt: stamp(h.createdAt), updatedAt: stamp(h.updatedAt), ...shareBits(h) });
        });
      }
      if (Array.isArray(raw.memories)) {
        raw.memories.forEach((m) => {
          if (!m || typeof m !== 'object') return;
          const content = cleanMultiline(m.content, 1000);
          if (!content) return;
          s.memories.push({
            id: id(m.id),
            category: MEMORY_KEYS.includes(m.category) ? m.category : 'conversation_info',
            title: cleanText(m.title, 80),
            content,
            source: m.source === 'ai' ? 'ai' : 'manual',
            sensitive: m.sensitive === true,
            createdAt: stamp(m.createdAt), updatedAt: stamp(m.updatedAt),
          });
        });
      }
      if (Array.isArray(raw.notifications)) {
        raw.notifications.forEach((n) => {
          if (!n || typeof n !== 'object') return;
          const title = cleanText(n.title, 160);
          const dedupeKey = cleanText(n.dedupeKey, 200);
          if (!title || !dedupeKey) return;
          s.notifications.push({
            id: id(n.id),
            type: NOTIF_TYPES.includes(n.type) ? n.type : 'system',
            title, body: cleanText(n.body, 300),
            sourceType: cleanText(n.sourceType, 20), sourceId: cleanText(n.sourceId, 64),
            dedupeKey,
            createdAt: stamp(n.createdAt), readAt: optStamp(n.readAt), dismissedAt: optStamp(n.dismissedAt),
          });
        });
      }

      const sy = raw.sync && typeof raw.sync === 'object' ? raw.sync : {};
      COLLECTIONS.forEach((c) => {
        const list = sy.dirty && Array.isArray(sy.dirty[c]) ? sy.dirty[c] : [];
        s.sync.dirty[c] = Array.from(new Set(list.filter((x) => typeof x === 'string' && x)));
      });
      if (Array.isArray(sy.tombstones)) {
        sy.tombstones.forEach((t) => {
          if (!t || !COLLECTIONS.includes(t.col) || typeof t.id !== 'string' || !t.id) return;
          s.sync.tombstones.push({ col: t.col, id: t.id, tbl: t.tbl === 'appointments' || t.tbl === 'reminders' ? t.tbl : '', deletedAt: stamp(t.deletedAt) });
        });
      }
      s.sync.settingsDirty = sy.settingsDirty === true;
      return s;
    }

    const emit = (source) => subs.forEach((fn) => fn(source));

    function queueSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 150);
    }
    async function flush() {
      clearTimeout(saveTimer);
      if (!adapter) return;
      try { await adapter.save(state); saveFailedNotified = false; }
      catch (err) {
        console.warn('[Hivora] Save failed:', err);
        if (!saveFailedNotified) {
          saveFailedNotified = true;
          UI.toast('Couldn’t save to this browser. Changes may be lost when you close the app.', { duration: 6000 });
        }
      }
    }
    function commit(source = 'local') { queueSave(); emit(source); }

    /* ---- sync bookkeeping (only while signed in) ---- */
    function markDirty(col, id) {
      if (!tracking) return;
      const list = state.sync.dirty[col];
      if (!list.includes(id)) list.push(id);
      state.sync.tombstones = state.sync.tombstones.filter((t) => !(t.col === col && t.id === id));
    }
    function addTombstone(col, item) {
      if (!tracking) return;
      state.sync.dirty[col] = state.sync.dirty[col].filter((x) => x !== item.id);
      state.sync.tombstones = state.sync.tombstones.filter((t) => !(t.col === col && t.id === item.id));
      state.sync.tombstones.push({ col, id: item.id, tbl: item.tbl || '', deletedAt: nowISO() });
    }
    const hasTombstone = (col, id) => state.sync.tombstones.some((t) => t.col === col && t.id === id);

    return {
      async init(a) { await this.useAdapter(a); },
      /** Load state from a different adapter (e.g. switching to a signed-in user's cache). */
      async useAdapter(a) {
        await flush();
        adapter = a;
        state = sanitize(await a.load());
        if (a.onExternalChange) {
          a.onExternalChange(async () => { if (a !== adapter) return; state = sanitize(await a.load()); emit('external'); });
        }
        emit('adapter');
      },
      get adapterKey() { return adapter ? adapter.key : ''; },
      get state() { return state; },
      subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
      flush,
      setTracking(on) { tracking = !!on; },
      get tracking() { return tracking; },

      get(col, id) { return state[col].find((x) => x.id === id) || null; },
      add(col, fields) {
        const stamp = nowISO();
        const item = { id: uid(), ...fields, createdAt: stamp, updatedAt: stamp };
        state[col].push(item);
        markDirty(col, item.id);
        commit();
        return item;
      },
      update(col, id, patch) {
        const item = this.get(col, id);
        if (!item) return null;
        Object.assign(item, patch, { updatedAt: nowISO() });
        markDirty(col, id);
        commit();
        return item;
      },
      remove(col, id) {
        const index = state[col].findIndex((x) => x.id === id);
        if (index < 0) return null;
        const [item] = state[col].splice(index, 1);
        addTombstone(col, item);
        commit();
        return { item, index };
      },
      restore(col, item, index) {
        item.updatedAt = nowISO();          // newer than the delete, so it wins when synced
        state[col].splice(Math.min(index, state[col].length), 0, item);
        markDirty(col, item.id);
        commit();
      },
      /** Bring in items from elsewhere (device data → account), keeping ids and timestamps. */
      importItems(col, items) {
        items.forEach((it) => { state[col].push(it); markDirty(col, it.id); });
        if (items.length) commit();
      },
      replace(col, items) {
        const keep = new Set(items.map((x) => x.id));
        state[col].forEach((old) => { if (!keep.has(old.id)) addTombstone(col, old); });
        items.forEach((it) => {
          if (hasTombstone(col, it.id)) { it.updatedAt = nowISO(); markDirty(col, it.id); }   // undo of a delete
        });
        state[col] = items;
        commit();
      },
      setSettings(patch) {
        Object.assign(state.settings, patch);
        if (tracking) { state.settings.updatedAt = nowISO(); state.sync.settingsDirty = true; }
        commit();
      },
      reset() {
        const old = state;
        state = blank();
        if (tracking) {
          COLLECTIONS.forEach((c) => old[c].forEach((item) => {
            state.sync.tombstones.push({ col: c, id: item.id, tbl: item.tbl || '', deletedAt: nowISO() });
          }));
          state.sync.settingsDirty = true;
          state.settings.updatedAt = nowISO();
        }
        commit();
      },

      /* ---- used by the sync / migration modules ---- */
      /** Apply records that arrived from the cloud. Does NOT mark anything dirty. */
      applyRemote(ops) {
        ops.forEach((op) => {
          const list = state[op.col];
          const i = list.findIndex((x) => x.id === op.id);
          if (op.remove) { if (i >= 0) list.splice(i, 1); }
          else if (i >= 0) list[i] = op.item;
          else list.push(op.item);
        });
        if (ops.length) commit('remote');
      },
      applySettingsRemote(patch) { Object.assign(state.settings, patch); commit('remote'); },
      /** After a successful push: forget those ids / tombstones. */
      clearSynced({ dirty = {}, tombstones = [], settings = false }) {
        Object.keys(dirty).forEach((c) => { const done = new Set(dirty[c]); state.sync.dirty[c] = state.sync.dirty[c].filter((x) => !done.has(x)); });
        if (tombstones.length) { const done = new Set(tombstones.map((t) => `${t.col}:${t.id}`)); state.sync.tombstones = state.sync.tombstones.filter((t) => !done.has(`${t.col}:${t.id}`)); }
        if (settings) state.sync.settingsDirty = false;
        queueSave();
      },
      /** Set a record's bookkeeping field (e.g. tbl) without bumping updatedAt. */
      patchQuiet(col, id, patch) { const it = this.get(col, id); if (it) { Object.assign(it, patch); queueSave(); } },
      markAllDirty() {
        COLLECTIONS.forEach((c) => { state.sync.dirty[c] = state[c].map((x) => x.id); });
        state.sync.tombstones = [];
        state.sync.settingsDirty = true;
        queueSave();
      },
      /** A deep copy of user data without internal sync bookkeeping (for backups / migration). */
      snapshot() {
        const copy = JSON.parse(JSON.stringify(state));
        delete copy.sync;
        return copy;
      },
      sanitizeExternal: sanitize,
    };
  })();

  /* ======================================================================
     5. ACCOUNT & ENTITLEMENTS
     The plan is NEVER read from localStorage, so it can't be switched on by
     editing local data. It is fetched from the server's `entitlements` table
     (read-only for the signed-in user) and held in memory only. Everything
     here is for DISPLAY: the database and Edge Functions enforce Premium
     rules themselves (see supabase/migrations). Stripe will later write that
     table from a webhook; nothing in the browser can.
     ====================================================================== */
  const Account = {
    user: null,                  // { id, email } when signed in
    entitlement: null,           // { plan, status, currentPeriodEnd } from the server
    configured: false,           // Supabase settings present in config.js
    syncState: 'local',          // local | syncing | synced | offline | error
    syncDetail: '',
    authResolved: false,         // true once the first auth check has finished (signed in or out)
    circle: null,                // { id, members:[{id,name,me}], inviteExpiresAt } when sharing with a partner
    avatarUrl: '',               // short-lived signed URL of the profile photo ('' = default avatar)
    /** True once the server has told us the plan (or there is nothing to wait for). */
    planKnown() {
      if (!this.configured) return true;
      if (this.user) return !!this.entitlement;
      return !!this.authResolved;
    },
    /** Upgrade adverts show ONLY for a confirmed free plan, never while loading and never for Premium. */
    showUpsell() { return this.planKnown() && this.getPlan() === 'free'; },
    /** The plan from this person's OWN entitlement only. */
    ownPlan() {
      const e = this.entitlement;
      if (!this.user || !e) return 'free';
      const live = e.plan === 'premium' && (e.source === 'lifetime'
        || (['active', 'trialing'].includes(e.status) && (!e.currentPeriodEnd || new Date(e.currentPeriodEnd) > new Date())));
      return live ? 'premium' : 'free';
    },
    /** Premium that comes from my sharing partner's own Premium (the server decides the same way). */
    sharedPremium() { return !!(this.user && this.circle && this.circle.partnerPremium && this.ownPlan() !== 'premium'); },
    getPlan() { return this.ownPlan() === 'premium' || this.sharedPremium() ? 'premium' : 'free'; },
    planLabel() { return this.getPlan() === 'premium' ? 'Premium' : 'Free plan'; },
    /** Modules call this when account/sync info changes; it refreshes the UI. */
    set(patch) { Object.assign(this, patch); if (typeof renderAll === 'function' && ui.ready) renderAll(); },
  };

  const Entitlements = {
    plan() { return Account.getPlan(); },
    has(featureId) {
      const f = FEATURES[featureId];
      if (!f) return false;
      return f.tier === 'free' || this.plan() === 'premium';
    },
    /** Run `fn` if allowed, otherwise show the Premium screen focused on that feature. */
    guard(featureId, fn) {
      if (this.has(featureId)) return fn();
      openPremium(featureId);
      return undefined;
    },
    premiumFeatures() {
      return Object.entries(FEATURES).filter(([, f]) => f.tier === 'premium').map(([id, f]) => ({ id, ...f }));
    },
  };

  /* ======================================================================
     6. UI PRIMITIVES
     ====================================================================== */
  const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

  const Modal = (() => {
    let z = 100;
    const stack = [];
    const lastFocus = new Map();
    const timers = new Map();

    /* ---- Back button / back gesture closes the top sheet first ----
       Every open sheet owns exactly one history entry (same address, so the router never notices). The system
       Back action then closes the top sheet instead of leaving the screen. Closing a sheet by any other route
       (X, Escape, Save) removes its entry again, so the history never fills up with leftovers. */
    const entries = [];                 // open sheets, oldest first: { key, close }
    let pendingPops = 0; let queuedPushes = 0; let popTimer = null;
    const canPush = () => { try { return typeof history.pushState === 'function'; } catch (_) { return false; } };
    const pushEntry = () => { try { history.pushState({ orvaneSheet: true }, '', location.href); } catch (_) { /* ignore */ } };
    function settlePops() { pendingPops = 0; clearTimeout(popTimer); while (queuedPushes > 0) { queuedPushes--; pushEntry(); } }
    function track(key, closeFn) {
      if (entries.some((e) => e.key === key) || !canPush()) return;
      entries.push({ key, close: closeFn });
      if (pendingPops > 0) queuedPushes++; else pushEntry();   // a Back is still on its way: add ours once it has landed
    }
    function untrack(key) {
      const at = entries.findIndex((e) => e.key === key);
      if (at < 0) return;
      entries.splice(at, 1);
      if (queuedPushes > 0) { queuedPushes--; return; }            // its entry was never added
      pendingPops++; clearTimeout(popTimer); popTimer = setTimeout(settlePops, 600);
      try { history.back(); } catch (_) { settlePops(); }
    }
    window.addEventListener('popstate', () => {
      if (pendingPops > 0) { pendingPops--; if (pendingPops === 0) settlePops(); return; }   // the Back we asked for
      const top = entries.pop();                                    // the person pressed Back: close the top sheet
      if (top) top.close();
    });
    window.addEventListener('hashchange', () => {                   // moving to another screen: sheets close, entries stay behind harmlessly
      if (!entries.length) return;
      const open = entries.splice(0); queuedPushes = 0;
      open.forEach((e) => e.close());
    });

    function open(id, opts = {}) {
      const el = document.getElementById(id);
      if (!el) return null;
      clearTimeout(timers.get(id));
      if (!stack.includes(id)) stack.push(id);
      track(id, () => close(id, { fromHistory: true }));
      lastFocus.set(id, document.activeElement);
      el.style.zIndex = String(++z);
      el.hidden = false;
      el.classList.remove('is-closing');
      document.body.classList.add('is-locked');
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
      if (opts.focus) setTimeout(() => { const f = $(opts.focus, el); if (f) f.focus({ preventScroll: true }); }, 80);
      return el;
    }

    function close(id, opts = {}) {
      const el = document.getElementById(id);
      if (!el || el.hidden) return;
      const at = stack.lastIndexOf(id); if (at >= 0) stack.splice(at, 1);       // even if it somehow isn't tracked, it still closes
      if (!opts.fromHistory) untrack(id);
      else { const i = entries.findIndex((e) => e.key === id); if (i >= 0) entries.splice(i, 1); }
      el.dispatchEvent(new CustomEvent('modal:close'));
      el.classList.remove('is-open');
      el.classList.add('is-closing');
      if (!stack.length) document.body.classList.remove('is-locked');
      timers.set(id, setTimeout(() => {
        el.hidden = true;
        el.classList.remove('is-closing');
        const sheet = $('.sheet', el);
        if (sheet) sheet.style.transform = '';
      }, 320));
      const prev = lastFocus.get(id);
      lastFocus.delete(id);
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) prev.focus({ preventScroll: true });
    }

    return { open, close, top: () => stack[stack.length - 1], isOpen: (id) => stack.includes(id), track, untrack };
  })();

  /* ---- On-screen keyboard: keep sheets inside the part of the screen you can see ----
     iPhone doesn't shrink the page when the keyboard opens, it just covers the bottom of it, and sheets sit at the
     bottom. While a field in a sheet has the keyboard up, size the open sheets to the visible area (visualViewport)
     and scroll the field into view, so you can always see what you're typing. */
  (() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const typing = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !!el.closest('.modal');
    let raf = 0;
    function reveal() {
      const el = document.activeElement;
      if (!typing(el)) return;
      const box = el.closest('.sheet__scroll');
      if (!box) return;
      const b = box.getBoundingClientRect(); const r = (el.closest('.field') || el).getBoundingClientRect();
      const pad = 12;
      if (r.top < b.top + pad) box.scrollTop -= (b.top + pad) - r.top;
      else if (r.bottom > b.bottom - pad) box.scrollTop += r.bottom - (b.bottom - pad);
    }
    function fit() {
      raf = 0;
      const covered = window.innerHeight - vv.height;
      const open = covered > 120 && typing(document.activeElement);
      root.classList.toggle('kb-open', open);
      if (open) {
        root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
        root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
        requestAnimationFrame(reveal);
      } else {
        root.style.removeProperty('--vvh'); root.style.removeProperty('--vvt');
      }
    }
    const later = () => { if (!raf) raf = requestAnimationFrame(fit); };
    vv.addEventListener('resize', later);
    vv.addEventListener('scroll', later);
    document.addEventListener('focusin', () => { later(); setTimeout(later, 350); });   // the keyboard animates in; check again once it's up
    document.addEventListener('focusout', () => setTimeout(later, 60));                  // moving between fields keeps it open
  })();

  const UI = {
    toast(message, opts = {}) {
      const root = $('#toasts');
      if (!root) return;
      while (root.children.length >= 2) root.firstElementChild.remove();
      const el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      const msg = document.createElement('span');
      msg.textContent = message;
      el.appendChild(msg);
      let timer;
      const dismiss = () => {
        clearTimeout(timer);
        if (!el.parentNode) return;
        el.classList.add('is-leaving');
        setTimeout(() => el.remove(), 260);
      };
      if (opts.action) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toast__btn';
        btn.textContent = opts.action.label;
        btn.addEventListener('click', () => { dismiss(); opts.action.fn(); });
        el.appendChild(btn);
      }
      root.appendChild(el);
      timer = setTimeout(dismiss, opts.duration || 4500);
    },
  };

  function confirmDialog({ title, message, okLabel = 'Confirm' }) {
    return new Promise((resolve) => {
      $('#confirmTitle').textContent = title;
      $('#confirmText').textContent = message;
      const ok = $('#confirmOk');
      const cancel = $('#confirmCancel');
      const el = $('#m-confirm');
      ok.textContent = okLabel;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        ok.removeEventListener('click', onOk);
        cancel.removeEventListener('click', onCancel);
        el.removeEventListener('modal:close', onClose);
        resolve(value);
      };
      const onOk = () => { finish(true); Modal.close('m-confirm'); };
      const onCancel = () => Modal.close('m-confirm');
      const onClose = () => finish(false);
      ok.addEventListener('click', onOk);
      cancel.addEventListener('click', onCancel);
      el.addEventListener('modal:close', onClose);
      Modal.open('m-confirm', { focus: '#confirmCancel' });
    });
  }

  /* ======================================================================
     7. SELECTORS (derived data)
     ====================================================================== */
  const ui = {
    route: 'home',
    filter: 'all',
    upExpanded: false,
    showDone: false,
    hold: false,           // pauses task-list re-render so the tick animation can play
    holdTimer: null,
    seen: new Set(),       // ids already rendered (so only new rows animate in)
    barsShown: false,
    sig: '',
    welcomed: false,
    ready: false,
  };

  /** Extension points used by js/*.js modules (see window.DAYMATE at the end of boot). */
  const extraRoutes = {};
  const hooks = { render: [], settingsOpen: [], complete: [] };
  const fireComplete = (col, item) => hooks.complete.forEach((fn) => { try { fn(col, item); } catch (err) { console.warn('[Hivora] hook failed:', err); } });
  const runHooks = (list) => list.forEach((fn) => { try { fn(); } catch (err) { console.warn('[Hivora] hook failed:', err); } });

  function compareTasks(a, b, today) {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (a.completed) return (b.completedAt || '').localeCompare(a.completedAt || '');
    const ao = a.date < today, bo = b.date < today;
    if (ao !== bo) return ao ? -1 : 1;
    if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    const at = a.time || '99:99', bt = b.time || '99:99';
    if (at !== bt) return at < bt ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  }

  /** Everything that belongs on "My day": due today, overdue & unfinished, or finished today. */
  function dayData() {
    const today = todayStr();
    const list = Store.state.tasks
      .filter((t) => t.date === today || (!t.completed && t.date < today) || (t.completed && t.completedOn === today))
      .sort((a, b) => compareTasks(a, b, today));
    const done = list.filter((t) => t.completed);
    const remaining = list.filter((t) => !t.completed);
    return { today, list, done, remaining };
  }

  const isReminderOverdue = (r, today = todayStr(), hm = nowHM()) =>
    !r.done && (r.date < today || (r.date === today && r.time !== '' && r.time < hm));

  function upcomingItems() {
    const today = todayStr();
    const hm = nowHM();
    const items = [];
    Store.state.reminders.forEach((r) => {
      if (r.done) return;
      items.push({ type: r.kind, id: r.id, title: r.title, date: r.date, time: r.time, note: r.note, location: r.kind === 'event' ? r.location : '', organisation: r.organisation, building: r.building, phone: r.phone, parking: r.parking, overdue: isReminderOverdue(r, today, hm) });
    });
    Store.state.tasks.forEach((t) => {
      if (t.completed || t.date <= today) return;
      items.push({ type: 'task', id: t.id, title: t.title, date: t.date, time: t.time, note: '', overdue: false });
    });
    items.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      const at = a.time || '00:00', bt = b.time || '00:00';
      return at < bt ? -1 : at > bt ? 1 : 0;
    });
    return items;
  }

  const shoppingLeft = () => Store.state.shopping.filter((i) => !i.checked).length;
  const remindersToday = () => { const t = todayStr(); return Store.state.reminders.filter((r) => !r.done && r.date === t).length; };
  /* ---- Maps: directions straight from an appointment's address ---- */
  function mapUrls(address) {
    const q = encodeURIComponent(cleanText(address, 200));
    return { google: `https://www.google.com/maps/dir/?api=1&destination=${q}`, apple: `https://maps.apple.com/?daddr=${q}&dirflg=d` };
  }
  /** The address line with compact Google / Apple Maps buttons. Empty when there is no address. */
  function locHtml(address) {
    const a = cleanText(address, 200);
    if (!a) return '';
    const u = mapUrls(a);
    return `<div class="loc"><span class="loc__addr">${icon('pin')}<span>${esc(a)}</span></span>
      <span class="loc__btns"><a class="mapbtn" href="${esc(u.google)}" target="_blank" rel="noopener noreferrer" aria-label="Directions in Google Maps to ${esc(a)}" title="Google Maps">Google</a><a class="mapbtn mapbtn--apple" href="${esc(u.apple)}" target="_blank" rel="noopener noreferrer" aria-label="Directions in Apple Maps to ${esc(a)}" title="Apple Maps">Apple</a></span></div>`;
  }
  /** The phone number as a tel: link target (digits and a leading +). */
  const telHref = (ph) => { const t = String(ph || '').trim(); const d = t.replace(/[^\d]/g, ''); return d.length >= 7 ? `tel:${t.startsWith('+') ? '+' : ''}${d}` : ''; };
  /** Call and Details buttons for an appointment that has structured details. Empty when it has none. */
  function apptHtml(it) {
    if (!it || (!it.phone && !it.parking && !it.organisation && !it.building)) return '';
    const tel = telHref(it.phone);
    return `<div class="appt-actions">${tel ? `<a class="mapbtn" href="${esc(tel)}" aria-label="Call ${esc(it.phone)}">${icon('phone')} Call</a>` : ''}<button type="button" class="mapbtn mapbtn--apple" data-action="appt-open" data-id="${esc(it.id)}" aria-label="Appointment details: ${esc(it.title)}">Details</button></div>`;
  }
  /** The "Share with …" switch in the reminder sheet: only when sharing is on and the database supports it (see migration 022). */
  function circleBits(r) {
    const c = Account.circle, members = (c && c.members) || [];
    const me = members.find((m) => m.me), other = members.find((m) => !m.me);
    return { c, can: !!(c && c.eventsBills), name: (other && other.name) || 'your partner',
      foreign: !!(r && r.ownerId && me && r.ownerId !== me.id) };
  }
  function syncShareField() {
    const form = $('#reminderForm'), r = form.dataset.id ? Store.get('reminders', form.dataset.id) : null;
    const { c, can, name, foreign } = circleBits(r);
    const row = $('#reminderShareRow'), hint = $('#reminderShareHint'), box = $('#reminderShare');
    row.hidden = !can; hint.hidden = !can;
    if (!can) return;
    box.disabled = foreign;
    $('#reminderShareText').textContent = foreign ? `Shared by ${name}` : `Share with ${name}`;
    const bill = getRadio(form, 'kind') === 'bill';
    hint.textContent = foreign ? `${name} added this. You can tick it off and change it.`
      : `${name} will see it, tick it off and change it.${bill ? ' The amount you give a shared bill is shared too.' : ''}`;
    form.querySelectorAll('input[name="kind"]').forEach((i) => { i.disabled = foreign; });
  }
  function syncLocationField() {
    const f = $('#locationField'); if (!f) return;
    const kind = getRadio($('#reminderForm'), 'kind');
    f.hidden = kind !== 'event';
    const d = $('#apptDetailsField'); if (d) d.hidden = f.hidden;
    // 0.53.0: a bill picks a budget category (Food & drink, Transport…) instead of Personal / Family / Work.
    const bill = kind === 'bill', col = $('#reminderCategoryCol'), bf = $('#reminderBudgetField');
    if (col) col.hidden = bill;
    if (bf) bf.hidden = !bill || !billBudget;
  }
  /** Direct debit and budget need an amount: grey them out until one is typed. */
  function syncBillMoney() {
    const has = !!$('#reminderAmount').value.trim();
    $('#reminderDd').disabled = !has; $('#reminderBudgetCat').disabled = !has;
    $('#reminderDdRow').classList.toggle('is-disabled', !has);
    $('#reminderBudgetHint').textContent = has ? 'When you mark it paid, it counts towards this budget.' : 'Add the amount to use direct debit and a budget category.';
  }
  document.addEventListener('input', (e) => { if (e.target && e.target.id === 'reminderAmount') syncBillMoney(); });
  /** Set by js/money.js: get(billId) -> { cat, hasAmount, pence, dd, theirs }, set(billId, cat),
   *  parse(text) -> pence | null | '' (blank), save(billId, { pence, dd, cat }) (0.57.0: amount + direct debit in Edit bill). */
  let billBudget = null;

  const kindLabel = (k) => (k === 'event' ? 'Appointment' : k === 'bill' ? 'Bill' : 'Reminder');
  const kindIcon = (k) => (k === 'event' ? 'calendar' : k === 'bill' ? 'receipt' : 'bell');
  const timeSignature = () => {
    const today = todayStr(), hm = nowHM();
    return `${today}|${Store.state.reminders.filter((r) => isReminderOverdue(r, today, hm)).map((r) => r.id).join(',')}`;
  };

  /* ======================================================================
     8. RENDERERS
     ====================================================================== */
  const greeting = () => {
    const h = new Date().getHours();
    return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening';
  };

  function renderChrome() {
    const name = Store.state.settings.name;
    const route = ROUTES[ui.route] || ROUTES.home;
    // Home greeting: the name carries the accent colour, like the headline in the reference design.
    $('#hdTitle').innerHTML = ui.route === 'home' ? `${esc(greeting())}${name ? `, <br><span class="hl-accent">${esc(name)}</span>` : ''}` : esc(route.title);
    $('#hdSub').textContent = ui.route === 'home' ? longDate() : route.sub;
    const initial = $('#avatarInitial');
    initial.textContent = name ? name.charAt(0).toUpperCase() : '';
    $('#avatarIcon').style.display = name ? 'none' : '';
    renderPlanChrome();
  }

  /** Signed out with data on this phone: keep telling them it is not backed up. "Remind me later" hides it for two days. */
  const SAVE_SNOOZE_KEY = 'daymate:saveNudgeSnooze';
  const SAVE_SNOOZE_MS = 2 * 24 * 3600 * 1000;
  function localItemCount() {
    let n = 0;
    for (const col of ['tasks', 'reminders', 'shopping', 'shoplists', 'routines', 'household', 'meals', 'helpers', 'wellbeing', 'memories']) {
      const list = Store.state[col]; if (Array.isArray(list)) n += list.filter((x) => x && !x.deletedAt).length;
    }
    return n;
  }
  function renderSaveNudge() {
    const card = $('#homeSaveNudge'), later = $('#homeSaveNudgeLater');
    if (!card || !later) return;
    let snoozed = false;
    try { snoozed = Date.now() - Number(localStorage.getItem(SAVE_SNOOZE_KEY) || 0) < SAVE_SNOOZE_MS; } catch (_) { /* ignore */ }
    const show = Account.authResolved && !Account.user && localItemCount() > 0;
    card.hidden = !(show && !snoozed);
    later.hidden = card.hidden;
  }

  /** Plan chip + Home promo. Adverts only for a CONFIRMED free plan; Premium gets a status line and no upgrade prompt. */
  function renderPlanChrome() {
    const known = Account.planKnown();
    const premium = known && Account.getPlan() === 'premium';
    const upsell = Account.showUpsell();
    const chip = $('.plan-chip');
    if (chip) {
      chip.hidden = !known;
      chip.dataset.action = premium ? 'open-settings-account' : 'open-premium';
    }
    const navPlan = $('#navPlan');
    if (navPlan) navPlan.textContent = known ? Account.planLabel() : '';
    const navPlanSub = $('#navPlanSub');
    if (navPlanSub) navPlanSub.textContent = premium ? 'Thank you for supporting Hivora' : 'No ads · smarter AI · £2.99/month';
    const planField = $('#settingsPlanField');
    if (planField) planField.hidden = !upsell;
    const promo = $('#homePromo');
    if (promo) promo.hidden = !upsell;
  }

  /* ---- Home: overview ---- */
  function renderOverview() {
    const { list, done, remaining } = dayData();
    const now = new Date();
    const total = list.length;
    const pct = total ? Math.round((done.length / total) * 100) : 0;

    $('#ovDay').textContent = String(now.getDate());
    $('#ovMonth').textContent = shortName(MONTHS[now.getMonth()]).toUpperCase();
    $('#ovWeekday').textContent = WEEKDAYS[now.getDay()];
    $('#ovHeadline').textContent = total === 0 ? 'A fresh, clear day'
      : remaining.length === 0 ? 'All done for today'
      : `${plural(remaining.length, 'task', 'tasks')} to go`;

    let msg;
    if (total === 0) msg = 'Nothing planned yet. Add a task and start your day with a clear plan.';
    else if (remaining.length === 0) msg = 'Brilliant work — you’ve cleared your list. Enjoy the rest of your day.';
    else if (done.length === 0) msg = 'A new day and a fresh start. Pick one thing and begin.';
    else if (pct >= 50) msg = 'More than halfway there. Keep the momentum going.';
    else msg = 'Good start. One task at a time — you’ve got this.';
    $('#ovMessage').textContent = msg;

    $('#ovRemaining').textContent = String(remaining.length);
    $('#ovDone').textContent = String(done.length);
    $('#ovReminders').textContent = String(remindersToday());
    $('#ovPct').textContent = `${pct}%`;
    $('#ovRing').setAttribute('aria-label', `Daily progress ${pct}%`);
    $('#ovRingBar').style.strokeDashoffset = String(213.63 * (1 - pct / 100));
    const fill = $('#ovBar'); if (fill) fill.style.width = `${pct}%`;

    const left = shoppingLeft();
    const badge = $('#qaShopBadge');
    badge.hidden = left === 0;
    badge.textContent = String(left);
  }

  /* ---- Home: tasks ---- */
  function taskRow(t, today) {
    const overdue = !t.completed && t.date < today;
    const isNew = !ui.seen.has(t.id);
    return `
      <li class="task pri-${t.priority}${t.completed ? ' is-done' : ''}${isNew ? ' is-new' : ''}" data-id="${esc(t.id)}">
        <button type="button" class="check" role="checkbox" aria-checked="${t.completed}" data-action="toggle-task"
                aria-label="${t.completed ? 'Mark as not done' : 'Mark as done'}: ${esc(t.title)}">${icon('check')}</button>
        <button type="button" class="task__body" data-action="edit-task" aria-label="Edit task: ${esc(t.title)}">
          <span class="task__title">${esc(t.title)}</span>
          <span class="task__meta">
            ${t.time ? `<span class="meta">${icon('clock')}${esc(t.time)}</span>` : ''}
            <span class="meta meta--${t.priority}"><i class="dot"></i>${PRIORITY_LABEL[t.priority]}</span>
            ${overdue ? `<span class="meta meta--overdue">Overdue · ${esc(dayLabel(t.date, today))}</span>` : ''}
          </span>
        </button>
        <button type="button" class="icon-btn icon-btn--danger" data-action="delete-task" aria-label="Delete task: ${esc(t.title)}">${icon('trash')}</button>
      </li>`;
  }

  /** Original empty-state pictures (drawn here, themed by CSS). Falls back to the plain icon for any name without one. */
  const ART = {
    list: '<rect class="f" x="36" y="14" width="48" height="64" rx="9"/><rect class="a" x="36" y="14" width="48" height="64" rx="9"/><path class="a" d="M48 12h24v8H48z"/><path class="m" d="M47 36h26M47 47h26M47 58h16"/><circle class="s" cx="92" cy="26" r="3"/><circle class="s" cx="28" cy="70" r="2.5"/>',
    sparkles: '<circle class="f" cx="60" cy="48" r="26"/><circle class="a" cx="60" cy="48" r="26"/><path class="a" d="m48 49 8.5 8.5L73 40"/><path class="m" d="M60 8v8M60 80v8M22 48h-8M106 48h-8M33 21l5 5M87 75l-5-5M87 21l-5 5M33 75l5-5"/>',
    check: '<circle class="f" cx="60" cy="48" r="26"/><circle class="m" cx="60" cy="48" r="34" stroke-dasharray="2 7"/><path class="a" d="m49 49 8 8 15-16"/>',
    bell: '<path class="f" d="M38 64V46a22 22 0 0 1 44 0v18l6 8H32z"/><path class="a" d="M38 64V46a22 22 0 0 1 44 0v18l6 8H32z"/><path class="a" d="M53 78a7 7 0 0 0 14 0"/><path class="m" d="M60 16v6M94 30l4-3M26 30l-4-3"/>',
    calendar: '<rect class="f" x="22" y="22" width="76" height="60" rx="11"/><rect class="a" x="22" y="22" width="76" height="60" rx="11"/><path class="a" d="M40 14v14M80 14v14M22 40h76"/><path class="m" d="M38 56h10M55 56h10M72 56h10M38 68h10M55 68h10"/><circle class="s" cx="88" cy="68" r="3"/>',
    sliders: '<circle class="f" cx="54" cy="44" r="22"/><circle class="a" cx="54" cy="44" r="22"/><path class="a" d="m71 61 18 18"/><path class="m" d="M45 44h18"/>',
    basket: '<path class="f" d="M26 44h68l-8 34H34z"/><path class="a" d="M26 44h68l-8 34H34z"/><path class="a" d="M42 44l12-22M78 44 66 22"/><path class="m" d="M50 54v16M60 54v16M70 54v16"/>',
  };
  function art(name) {
    const d = ART[name];
    return d ? `<svg class="art" viewBox="0 0 120 96" role="img" aria-hidden="true" focusable="false">${d}</svg>` : icon(name);
  }

  function emptyState({ iconName, title, text, button }) {
    return `
      <div class="empty">
        <div class="empty__art${ART[iconName] ? ' empty__art--pic' : ''}">${art(iconName)}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(text)}</p>
        ${button ? `<button type="button" class="btn btn--primary" data-action="${button.action}">${esc(button.label)}</button>` : ''}
      </div>`;
  }

  function renderTasks() {
    if (ui.hold) return;
    const { today, list, done, remaining } = dayData();
    $('#fAll').textContent = String(list.length);
    $('#fTodo').textContent = String(remaining.length);
    $('#fDone').textContent = String(done.length);
    $$('#taskFilter .filter__btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.filter === ui.filter)));

    const shown = ui.filter === 'todo' ? remaining : ui.filter === 'done' ? done : list;
    const host = $('#taskList');
    if (shown.length) {
      host.innerHTML = shown.map((t) => taskRow(t, today)).join('');
    } else if (!list.length) {
      host.innerHTML = `<li>${emptyState({ iconName: 'list', title: 'Nothing planned yet', text: 'Add your first task and make today count.', button: { action: 'add-task', label: 'Add a task' } })}</li>`;
    } else if (ui.filter === 'todo') {
      host.innerHTML = `<li>${emptyState({ iconName: 'sparkles', title: 'Everything’s done', text: 'You’ve completed every task for today. Time to enjoy it.' })}</li>`;
    } else {
      host.innerHTML = `<li>${emptyState({ iconName: 'check', title: 'Nothing completed yet', text: 'Tick off a task and it will show up here.' })}</li>`;
    }
    shown.forEach((t) => ui.seen.add(t.id));
    $('#taskFoot').hidden = !(ui.filter === 'done' && done.length > 0);
  }

  /* ---- Home: upcoming ---- */
  function upcomingRow(it, today) {
    const isNew = !ui.seen.has(`u-${it.id}`);
    const chipCls = it.type === 'event' ? ' up__chip--event' : it.type === 'task' ? ' up__chip--task' : '';
    const chipIcon = it.type === 'task' ? 'list' : kindIcon(it.type);
    const typeLabel = it.type === 'task' ? 'Task' : kindLabel(it.type);
    const when = [it.overdue ? `<span class="meta--overdue">Overdue</span>` : '', esc(`${typeLabel}${it.time ? ` · ${it.time}` : ''}${it.overdue ? ` · ${dayLabel(it.date, today)}` : ''}`)].join('');
    const editAction = it.type === 'task' ? 'edit-task' : 'edit-reminder';
    const delAction = it.type === 'task' ? 'delete-task' : 'delete-reminder';
    return `
      <li class="up${isNew ? ' is-new' : ''}" data-id="${esc(it.id)}">
        <span class="up__chip${chipCls}">${icon(chipIcon)}</span>
        <button type="button" class="up__body" data-action="${editAction}" aria-label="Edit: ${esc(it.title)}">
          <span class="up__title">${esc(it.title)}</span>
          <span class="up__meta">${when}</span>
        </button>
        ${it.type === 'task' ? '' : `<button type="button" class="tick" data-action="toggle-reminder" aria-pressed="false" aria-label="Mark done: ${esc(it.title)}">${icon('check')}</button>`}
        <button type="button" class="icon-btn icon-btn--danger" data-action="${delAction}" aria-label="Delete: ${esc(it.title)}">${icon('trash')}</button>
        ${it.type === 'event' ? locHtml(it.location) + apptHtml(it) : ''}
      </li>`;
  }

  function renderUpcoming() {
    const host = $('#upcomingList');
    const today = todayStr();
    const all = upcomingItems();
    const LIMIT = 5;
    const shown = ui.upExpanded ? all : all.slice(0, LIMIT);
    const doneReminders = Store.state.reminders.filter((r) => r.done).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    let html = '';
    if (!shown.length) {
      html += emptyState({ iconName: 'bell', title: 'Nothing coming up', text: 'Add a reminder or appointment so you never have to remember it yourself.', button: { action: 'add-reminder', label: 'Add a reminder' } });
    } else {
      const groups = [];
      shown.forEach((it) => {
        const key = it.overdue ? 'overdue' : it.date;
        let g = groups[groups.length - 1];
        if (!g || g.key !== key) { g = { key, items: [] }; groups.push(g); }
        g.items.push(it);
      });
      html += groups.map((g) => {
        const label = g.key === 'overdue' ? 'Overdue' : dayLabel(g.key, today);
        const cls = g.key === 'overdue' ? ' is-overdue' : g.key === today ? ' is-today' : '';
        return `<div class="upgroup"><h3 class="upgroup__label${cls}">${esc(label)}</h3><ul class="uplist">${g.items.map((it) => upcomingRow(it, today)).join('')}</ul></div>`;
      }).join('');
      if (all.length > LIMIT) {
        html += `<div class="up-more"><button type="button" class="link-btn" data-action="toggle-upcoming">${ui.upExpanded ? 'Show less' : `Show all ${all.length}`}</button></div>`;
      }
    }

    if (doneReminders.length) {
      html += `<div class="up-more"><button type="button" class="link-btn" data-action="toggle-done-reminders">${ui.showDone ? 'Hide completed' : `Completed reminders (${doneReminders.length})`}</button></div>`;
      if (ui.showDone) {
        html += `<ul class="uplist">${doneReminders.slice(0, 8).map((r) => `
          <li class="up is-done" data-id="${esc(r.id)}">
            <span class="up__chip${r.kind === 'event' ? ' up__chip--event' : ''}">${icon(kindIcon(r.kind))}</span>
            <button type="button" class="up__body" data-action="edit-reminder" aria-label="Edit: ${esc(r.title)}">
              <span class="up__title">${esc(r.title)}</span>
              <span class="up__meta">${esc(dayLabel(r.date, today))}${r.time ? ` · ${esc(r.time)}` : ''}</span>
            </button>
            <button type="button" class="tick" data-action="toggle-reminder" aria-pressed="true" aria-label="Mark not done: ${esc(r.title)}">${icon('check')}</button>
            <button type="button" class="icon-btn icon-btn--danger" data-action="delete-reminder" aria-label="Delete: ${esc(r.title)}">${icon('trash')}</button>
          </li>`).join('')}</ul>`;
      }
    }
    host.innerHTML = html;
    shown.forEach((it) => ui.seen.add(`u-${it.id}`));
  }

  /* ---- Home: daily summary ---- */
  function renderSummary() {
    const { today, list, done, remaining } = dayData();
    const hi = remaining.filter((t) => t.priority === 'high' || t.priority === 'urgent').length;
    const overdue = remaining.filter((t) => t.date < today).length;

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const date = addDays(today, -i);
      days.push({ date, n: Store.state.tasks.filter((t) => t.completed && t.completedOn === date).length });
    }
    const max = Math.max(1, ...days.map((d) => d.n));
    const weekTotal = days.reduce((s, d) => s + d.n, 0);
    const animate = !ui.barsShown;
    ui.barsShown = true;

    const line = list.length === 0
      ? 'No tasks planned for today — a wonderfully clear schedule.'
      : `You’ve completed <span>${done.length} of ${list.length}</span> ${list.length === 1 ? 'task' : 'tasks'} today.`;

    $('#summaryCard').innerHTML = `
      <p class="summary__line">${line}</p>
      <div class="summary__chips">
        <div class="sumchip"><strong>${hi}</strong><small>High priority left</small></div>
        <div class="sumchip"><strong>${overdue}</strong><small>Overdue</small></div>
        <div class="sumchip"><strong>${shoppingLeft()}</strong><small>To buy</small></div>
      </div>
      <div class="bars${animate ? ' bars--anim' : ''}" role="img" aria-label="Tasks completed in the last 7 days: ${days.map((d) => `${dayLabel(d.date, today)} ${d.n}`).join(', ')}">
        <p class="bars__title">Completed · last 7 days (${weekTotal})</p>
        <div class="bars__grid">
          ${days.map((d, i) => `
            <div class="bar${d.n ? ' has-value' : ''}${i === 6 ? ' is-today' : ''}">
              <span class="bar__n">${d.n || ''}</span>
              <span class="bar__fill" style="height:${Math.max(6, Math.round((d.n / max) * 56))}px"></span>
            </div>`).join('')}
        </div>
        <div class="bars__days" aria-hidden="true">
          ${days.map((d, i) => `<span class="${i === 6 ? 'is-today' : ''}">${WEEKDAYS[parseDate(d.date).getDay()].charAt(0)}</span>`).join('')}
        </div>
      </div>`;
  }

  function renderHome() {
    renderOverview();
    renderTasks();
    renderUpcoming();
    renderSummary();
    renderSaveNudge();
  }

  /* ---- Preview screens ---- */
  function featureRow(item) {
    const base = item.feature ? { ...FEATURES[item.feature], ...item } : item;
    let text = base.text;
    if (base.dynamic === 'shopping') {
      const n = shoppingLeft();
      text = n ? `${plural(n, 'item', 'items')} to buy` : 'Keep track of everything you need to buy.';
    }
    const badge = base.status === 'live'
      ? `<span class="badge badge--live">${icon('check')}Available now</span>`
      : base.status === 'premium'
        ? `<span class="badge badge--premium">${icon('lock')}Premium · Soon</span>`
        : `<span class="badge badge--soon">Coming soon</span>`;
    const inner = `
      <span class="feature__icon">${icon(base.icon)}</span>
      <span class="feature__text"><strong>${esc(base.title)}</strong><small>${esc(text)}</small></span>
      <span class="feature__side">${badge}${base.status === 'soon' ? '' : icon('chevron', 'feature__chev')}</span>`;
    if (base.status === 'live') return `<li><button type="button" class="feature feature--live" data-action="${base.action}">${inner}</button></li>`;
    if (base.status === 'premium') {
      if (!Account.showUpsell()) return `<li><div class="feature">${inner.replace(/<span class="badge badge--premium">.*?<\/span>/, '<span class="badge badge--soon">Coming soon</span>').replace(/<svg class="icon feature__chev".*?<\/svg>/, '')}</div></li>`;
      return `<li><button type="button" class="feature feature--premium" data-action="open-premium" data-feature="${esc(item.feature)}">${inner}</button></li>`;
    }
    return `<li><div class="feature">${inner}</div></li>`;
  }

  function weekStrip() {
    const today = todayStr();
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(today, i);
      const d = parseDate(date);
      const n = Store.state.tasks.filter((t) => !t.completed && t.date === date).length
        + Store.state.reminders.filter((r) => !r.done && r.date === date).length;
      const dots = Math.min(n, 3);
      cells.push(`
        <div class="wday${i === 0 ? ' is-today' : ''}" role="group" aria-label="${esc(dayLabel(date, today))}: ${plural(n, 'item', 'items')}">
          <small>${shortName(WEEKDAYS[d.getDay()])}</small>
          <strong>${d.getDate()}</strong>
          <span class="wday__dots" aria-hidden="true">${'<i></i>'.repeat(dots)}</span>
        </div>`);
    }
    return `<div class="card week" aria-label="Your next seven days">${cells.join('')}</div>`;
  }

  function budgetMock() {
    return `
      <div class="card mockcard">
        <span class="mockcard__tag">Sample preview</span>
        <h3>Monthly budget</h3>
        <div class="mockcard__row">
          <div class="mini-ring">
            <svg viewBox="0 0 80 80" aria-hidden="true">
              <circle class="ring__track" cx="40" cy="40" r="34"/>
              <circle class="ring__bar" cx="40" cy="40" r="34" transform="rotate(-90 40 40)"/>
            </svg>
            <span>63%</span>
          </div>
          <div class="cats">
            <div class="cat"><div class="cat__top"><b>Groceries</b><span>£250 / £400</span></div><div class="cat__bar"><i style="width:62%"></i></div></div>
            <div class="cat"><div class="cat__top"><b>Transport</b><span>£90 / £150</span></div><div class="cat__bar"><i style="width:60%"></i></div></div>
            <div class="cat"><div class="cat__top"><b>Bills</b><span>£410 / £520</span></div><div class="cat__bar"><i style="width:79%"></i></div></div>
          </div>
        </div>
        <p class="fine">Example only — not your data. Budgeting arrives with Premium.</p>
      </div>`;
  }

  function renderPreview(route) {
    const cfg = PREVIEWS[route];
    const host = $(`#view-${route}`);
    if (!cfg || !host) return;
    const groups = cfg.groups.map((g) => `
      <h3 class="group-title">${esc(g.title)}</h3>
      <ul class="features">${g.items.map(featureRow).join('')}</ul>`).join('');
    host.innerHTML = `
      <div class="preview-wrap">
        <section class="card hero">
          <div class="hero__icon">${icon(cfg.icon)}</div>
          <span class="badge badge--soon">Coming in a future update</span>
          <h2>${esc(cfg.heroTitle)}</h2>
          <p>${esc(cfg.heroText)}</p>
        </section>
        ${cfg.extra === 'week' ? weekStrip() : ''}
        ${cfg.extra === 'budget' ? budgetMock() : ''}
        ${groups}
        <p class="closing">Hivora is being built in stages — new features appear here as they’re ready.</p>
      </div>`;
  }

  /* ---- More ---- */
  function syncLine() {
    if (!Account.configured) return 'Stored on this device only. Cloud accounts need setting up first.';
    if (!Account.user) return 'Stored on this device only. Sign in to back up and sync.';
    const map = { syncing: 'Syncing…', synced: 'Synced to your account', offline: 'Offline — will sync when you’re back online', error: 'Sync problem — will retry', local: 'Signed in' };
    return map[Account.syncState] || 'Signed in';
  }

  /** The settings hub (js/settings.js) draws More; if it ever fails, the original More screen below is used instead. */
  function tryMoreRenderer() {
    try { return moreRenderer($('#view-more')) !== false; } catch (err) { console.error('[Hivora] Settings hub failed, using the basic More screen:', err); return false; }
  }
  function moreInfo() {
    return { syncLine: syncLine(), unread: Store.state.notifications.filter((n) => !n.readAt && !n.dismissedAt).length, standalone: isStandalone(), updateReady: !!updater.waiting, roadmap: ROADMAP, planLabel: Account.planLabel(), plan: Account.getPlan() };
  }
  function renderMore() {
    const host = $('#view-more');
    const name = Store.state.settings.name;
    const email = Account.user ? Account.user.email : '';
    const unread = Store.state.notifications.filter((n) => !n.readAt && !n.dismissedAt).length;
    host.innerHTML = `
      <div class="preview-wrap">
        <button type="button" class="card account" data-action="open-settings">
          <span class="account__avatar">${name ? esc(name.charAt(0).toUpperCase()) : icon('user')}</span>
          <span class="account__text"><strong>${name ? esc(name) : 'Set up your profile'}</strong><small>${email ? esc(email) : (name ? 'Profile & settings' : 'Add your name for a personal greeting')}</small></span>
          <span class="plan-tag">${esc(Account.planLabel())}</span>
        </button>
        <p class="sync-line" role="status"><i class="sync-dot sync-dot--${esc(Account.user ? Account.syncState : 'local')}"></i>${esc(syncLine())}</p>

        ${Account.user ? '' : `<button type="button" class="row row--solo" data-action="open-auth" data-mode="signin">
          <span class="row__icon">${icon('lock')}</span>
          <span class="row__text"><strong>Sign in or create an account</strong><small>Keep your data safe and use Hivora on every device</small></span>
          ${icon('chevron', 'row__chev')}
        </button>`}

        ${Account.showUpsell() ? `<button type="button" class="promo" data-action="open-premium">
          <span class="promo__icon">${icon('sparkles')}</span>
          <span class="promo__text"><strong>Hivora Premium</strong><small>£2.99/month · No ads, smarter AI</small></span>
          ${icon('chevron', 'promo__chev')}
        </button>` : ''}

        <h3 class="group-title">Your Hivora</h3>
        <div class="rows">
          <a class="row" href="#/money">
            <span class="row__icon">${icon('wallet')}</span>
            <span class="row__text"><strong>Money</strong><small>Budgets, bills and goals</small></span>
            ${icon('chevron', 'row__chev')}
          </a>
          <a class="row" href="#/notifications">
            <span class="row__icon">${icon('bell')}</span>
            <span class="row__text"><strong>Notification centre</strong><small>${unread ? `${plural(unread, 'unread alert', 'unread alerts')}` : 'Reminders, alerts and history'}</small></span>
            ${icon('chevron', 'row__chev')}
          </a>
          <a class="row" href="#/assistant">
            <span class="row__icon">${icon('sparkles')}</span>
            <span class="row__text"><strong>Ask Hivora</strong><small>${Account.user ? 'Your AI planning assistant' : 'Sign in to chat with your assistant'}</small></span>
            ${icon('chevron', 'row__chev')}
          </a>
          <a class="row" href="#/memory">
            <span class="row__icon">${icon('sparkles')}</span>
            <span class="row__text"><strong>Memory</strong><small>${plural(Store.state.memories.length, 'thing', 'things')} remembered</small></span>
            ${icon('chevron', 'row__chev')}
          </a>
          <button type="button" class="row" data-action="open-notify-prefs">
            <span class="row__icon">${icon('sliders')}</span>
            <span class="row__text"><strong>Notification settings</strong><small>Phone alerts, reminder times, morning summary</small></span>
            ${icon('chevron', 'row__chev')}
          </button>
        </div>

        <h3 class="group-title">App</h3>
        <div class="rows">
          ${isStandalone() ? '' : `<button type="button" class="row" data-action="install-app">
            <span class="row__icon">${icon('device')}</span>
            <span class="row__text"><strong>Install Hivora</strong><small>Add it to your Home Screen like an app</small></span>
            ${icon('chevron', 'row__chev')}
          </button>`}
          <button type="button" class="row" data-action="check-updates">
            <span class="row__icon">${icon('repeat')}</span>
            <span class="row__text"><strong>Check for updates</strong><small id="updateStatus">${esc(updater.waiting ? 'An update is ready — tap to install' : `Version ${APP.version} · tap to check`)}</small></span>
          </button>
          <button type="button" class="row" data-action="open-settings">
            <span class="row__icon">${icon('sliders')}</span>
            <span class="row__text"><strong>Account & settings</strong><small>Your name, account, backup and data</small></span>
            ${icon('chevron', 'row__chev')}
          </button>
          <button type="button" class="row" data-action="export-data">
            <span class="row__icon">${icon('download')}</span>
            <span class="row__text"><strong>Download a backup</strong><small>Save your data as a file</small></span>
          </button>
        </div>

        <h3 class="group-title">What’s coming next</h3>
        <ul class="features">${ROADMAP.map(featureRow).join('')}</ul>

        <p class="about"><strong>Hivora</strong><br>${esc(APP.tagline)}<br>Version ${esc(APP.version)} · Part ${APP.stage}<br>${esc(Account.user ? 'Your data is saved to your account and cached on this device.' : 'Your data is stored on this device only.')}</p>
      </div>`;
  }

  /* ---- Premium screen ---- */
  let premiumRenderer = null;
  let moreRenderer = null;
  let shopUI = null;      // { list(items), add(event) } supplied by js/shopping.js; the plain list below is the fallback
  function renderPremium() { if (premiumRenderer) premiumRenderer(); }

  function openPremium(featureId) {
    renderPremium();
    $$('.pfeat.is-focus').forEach((el) => el.classList.remove('is-focus'));
    Modal.open('m-premium');
    $('#premiumScroll').scrollTop = 0;
    if (featureId) {
      const target = $$('.pfeat').find((el) => el.dataset.feature === featureId);
      if (target) {
        target.classList.add('is-focus');
        setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 380);
      }
    }
  }

  /* ---- Orchestration ---- */
  function renderRoute() {
    if (ui.route === 'home') renderHome();
    else if (ui.route === 'more') { if (!(moreRenderer && tryMoreRenderer())) renderMore(); }
    else if (extraRoutes[ui.route]) extraRoutes[ui.route].render($(`#view-${ui.route}`));
    else renderPreview(ui.route);
  }

  function renderAll() {
    renderChrome();
    renderRoute();
    if (ui.route !== 'home') { renderOverview(); }     // keeps the shopping badge etc. correct
    if (Modal.isOpen('m-shopping') || shopOnPage()) renderShopping();
    runHooks(hooks.render);
  }

  /* ======================================================================
     9. FLOWS (forms)
     ====================================================================== */
  const setRadio = (form, name, value) => { const r = $$(`input[name="${name}"]`, form).find((x) => x.value === value); if (r) r.checked = true; };
  const getRadio = (form, name) => { const r = $$(`input[name="${name}"]`, form).find((x) => x.checked); return r ? r.value : ''; };
  const showError = (inputId, errId, msg) => { const i = $(`#${inputId}`); i.classList.add('is-invalid'); $(`#${errId}`).textContent = msg; i.setAttribute('aria-invalid', 'true'); };
  const clearErrors = (form) => { $$('.is-invalid', form).forEach((i) => { i.classList.remove('is-invalid'); i.removeAttribute('aria-invalid'); }); $$('.field__error', form).forEach((e) => { e.textContent = ''; }); };

  /* ---- Tasks ---- */
  function openTaskSheet(id) {
    const t = id ? Store.get('tasks', id) : null;
    const form = $('#taskForm');
    clearErrors(form);
    form.dataset.id = t ? t.id : '';
    $('#taskSheetTitle').textContent = t ? 'Edit task' : 'New task';
    $('#taskSave').textContent = t ? 'Save changes' : 'Add task';
    $('#taskTitle').value = t ? t.title : '';
    setRadio(form, 'priority', t ? t.priority : 'medium');
    $('#taskCategory').value = t ? t.category : 'personal';
    $('#taskRepeat').value = t ? t.repeat : '';
    $('#taskDate').value = t ? t.date : (ui.presetDate || todayStr());
    ui.presetDate = '';
    $('#taskTime').value = t ? t.time : '';
    $('#taskDelete').hidden = !t;
    Modal.open('m-task', { focus: t ? null : '#taskTitle' });
  }

  function submitTask(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const title = cleanText($('#taskTitle').value, 120);
    const date = $('#taskDate').value;
    const time = $('#taskTime').value;
    let ok = true;
    if (!title) { showError('taskTitle', 'taskTitleError', 'Give your task a name.'); ok = false; }
    if (!isValidDate(date)) { showError('taskDate', 'taskDateError', 'Pick a valid date.'); ok = false; }
    else if (!isValidTime(time)) { showError('taskTime', 'taskDateError', 'Enter a valid time, or leave it blank.'); ok = false; }
    if (!ok) { const bad = $('.is-invalid', form); if (bad) bad.focus(); return; }
    const priority = PRIORITIES.includes(getRadio(form, 'priority')) ? getRadio(form, 'priority') : 'medium';
    const category = CATEGORY_KEYS.includes($('#taskCategory').value) ? $('#taskCategory').value : 'personal';
    const repeat = REPEATS.includes($('#taskRepeat').value) ? $('#taskRepeat').value : '';
    if (form.dataset.id) Store.update('tasks', form.dataset.id, { title, priority, category, repeat, date, time });
    else Store.add('tasks', { title, priority, category, repeat, date, time, completed: false, completedOn: '', completedAt: '' });
    Modal.close('m-task');
  }

  function toggleTask(id) {
    const t = Store.get('tasks', id);
    if (!t) return;
    const completed = !t.completed;
    ui.hold = true;
    Store.update('tasks', id, { completed, completedOn: completed ? todayStr() : '', completedAt: completed ? nowISO() : '' });
    if (completed) fireComplete('tasks', Store.get('tasks', id));
    const row = $$('#taskList > li').find((li) => li.dataset.id === id);
    if (row) {
      row.classList.toggle('is-done', completed);
      const cb = $('.check', row);
      cb.setAttribute('aria-checked', String(completed));
      cb.setAttribute('aria-label', `${completed ? 'Mark as not done' : 'Mark as done'}: ${t.title}`);
    }
    clearTimeout(ui.holdTimer);
    ui.holdTimer = setTimeout(() => { ui.hold = false; renderTasks(); }, 650);
  }

  function deleteTask(id) {
    const r = Store.remove('tasks', id);
    if (!r) return;
    UI.toast('Task deleted', { action: { label: 'Undo', fn: () => Store.restore('tasks', r.item, r.index) } });
  }

  function quickAddTask(e) {
    e.preventDefault();
    const input = $('#quickAddInput');
    const title = cleanText(input.value, 120);
    if (!title) {
      input.classList.remove('is-invalid'); void input.offsetWidth; input.classList.add('is-invalid');
      input.focus();
      return;
    }
    input.classList.remove('is-invalid');
    Store.add('tasks', { title, priority: 'medium', category: 'personal', repeat: '', date: todayStr(), time: '', completed: false, completedOn: '', completedAt: '' });
    input.value = '';
    if (ui.filter === 'done') { ui.filter = 'all'; renderTasks(); }
    input.focus();
  }

  /* ---- Reminders ---- */
  function openReminderSheet(id) {
    const r = id ? Store.get('reminders', id) : null;
    const form = $('#reminderForm');
    clearErrors(form);
    form.dataset.id = r ? r.id : '';
    $('#reminderSheetTitle').textContent = r ? `Edit ${kindLabel(r.kind).toLowerCase()}` : 'New reminder';
    $('#reminderSave').textContent = r ? 'Save changes' : 'Add reminder';
    $('#reminderTitle').value = r ? r.title : '';
    setRadio(form, 'kind', r ? r.kind : 'reminder');
    $('#reminderDate').value = r ? r.date : (ui.presetDate || todayStr());
    ui.presetDate = '';
    $('#reminderTime').value = r ? r.time : '';
    $('#reminderNote').value = r ? r.note : '';
    $('#reminderLocation').value = r ? (r.location || '') : '';
    $('#reminderOrg').value = r ? (r.organisation || '') : ''; $('#reminderBuilding').value = r ? (r.building || '') : '';
    $('#reminderPhone').value = r ? (r.phone || '') : ''; $('#reminderParking').value = r ? (r.parking || '') : '';
    if (billBudget) {
      const bb = billBudget.get(r && r.kind === 'bill' ? r.id : '');
      $('#reminderAmount').value = bb.hasAmount ? bb.amountText : '';
      $('#reminderDd').checked = !!bb.dd; $('#reminderBudgetCat').value = bb.cat;
      $('#reminderAmountError').textContent = '';
      $('#reminderDdHint').textContent = bb.theirs
        ? `${bb.theirs} added this bill. With this ticked, your phone ticks it off the day after it’s due if ${bb.theirs}’s hasn’t already.`
        : 'Hivora ticks it off as paid on its due date, so you don’t have to.';
      syncBillMoney();
    }
    syncLocationField();
    $('#reminderCategory').value = r ? r.category : 'personal';
    $('#reminderRepeat').value = r ? r.repeat : '';
    $('#reminderImportant').checked = !!(r && r.important);
    $('#reminderShare').checked = !!(r && r.circleId && Account.circle && r.circleId === Account.circle.id);
    syncShareField();
    $('#reminderDelete').hidden = !r;
    Modal.open('m-reminder', { focus: r ? null : '#reminderTitle' });
  }

  function submitReminder(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const title = cleanText($('#reminderTitle').value, 120);
    const date = $('#reminderDate').value;
    const time = $('#reminderTime').value;
    const note = cleanMultiline($('#reminderNote').value, 200);
    const locationRaw = cleanText($('#reminderLocation').value, 200);
    let ok = true;
    if (!title) { showError('reminderTitle', 'reminderTitleError', 'What should we remind you about?'); ok = false; }
    if (!isValidDate(date)) { showError('reminderDate', 'reminderDateError', 'Pick a valid date.'); ok = false; }
    else if (!isValidTime(time)) { showError('reminderTime', 'reminderDateError', 'Enter a valid time, or leave it blank.'); ok = false; }
    if (!ok) { const bad = $('.is-invalid', form); if (bad) bad.focus(); return; }
    const prior = form.dataset.id ? Store.get('reminders', form.dataset.id) : null;
    const sh = circleBits(prior);
    const kindRaw = sh.foreign ? prior.kind : getRadio(form, 'kind');
    const kind = REMINDER_KINDS.includes(kindRaw) ? kindRaw : 'reminder';
    const category = kind === 'bill' ? 'bills' : CATEGORY_KEYS.includes($('#reminderCategory').value) ? $('#reminderCategory').value : 'personal';
    const repeat = REPEATS.includes($('#reminderRepeat').value) ? $('#reminderRepeat').value : '';
    const important = $('#reminderImportant').checked;
    const location = kind === 'event' ? locationRaw : '';
    const ev = kind === 'event';
    const organisation = ev ? cleanText($('#reminderOrg').value, 80) : '', building = ev ? cleanText($('#reminderBuilding').value, 80) : '';
    const phone = ev ? cleanText($('#reminderPhone').value, 30) : '', parking = ev ? cleanText($('#reminderParking').value, 300) : '';
    const shareNow = sh.can && !sh.foreign && $('#reminderShare').checked;
    let billMoney = null;                                    // 0.57.0: amount + direct debit + budget from the Edit bill form
    if (kind === 'bill' && billBudget) {
      const pence = billBudget.parse($('#reminderAmount').value);
      if (pence === null) { $('#reminderAmountError').textContent = 'Enter an amount like 45 or 45.50, or leave it empty.'; $('#reminderAmount').focus(); return; }
      billMoney = { pence, dd: $('#reminderDd').checked, cat: $('#reminderBudgetCat').value };
    }
    let savedId = form.dataset.id;
    if (form.dataset.id) Store.update('reminders', form.dataset.id, { title, kind, category, repeat, important, date, time, note, location, organisation, building, phone, parking, done: false, ...(sh.foreign || !sh.can ? {} : { circleId: shareNow ? sh.c.id : '' }) });
    else { const made = Store.add('reminders', { title, kind, category, repeat, important, date, time, note, location, organisation, building, phone, parking, done: false, ...(shareNow ? { circleId: sh.c.id } : {}) }); savedId = made && made.id; }
    if (billMoney && savedId) billBudget.save(savedId, billMoney);
    Modal.close('m-reminder');
  }

  function toggleReminder(id) {
    const r = Store.get('reminders', id);
    if (r) { Store.update('reminders', id, { done: !r.done }); if (!r.done) fireComplete('reminders', Store.get('reminders', id)); }
  }

  function deleteReminder(id) {
    const r = Store.remove('reminders', id);
    if (!r) return;
    UI.toast(`${kindLabel(r.item.kind)} deleted`, { action: { label: 'Undo', fn: () => Store.restore('reminders', r.item, r.index) } });
  }

  /* ---- Shopping ---- */
  function renderShopping() {
    const items = [...Store.state.shopping].sort((a, b) => Number(a.checked) - Number(b.checked) || a.createdAt.localeCompare(b.createdAt));
    const left = items.filter((i) => !i.checked).length;
    $('#shoppingCount').textContent = !items.length ? 'Nothing on your list yet' : left === 0 ? 'Everything’s ticked off' : `${left} to buy`;
    $('#shoppingClear').hidden = !items.some((i) => i.checked);
    if (shopUI && items.length) { try { $('#shoppingList').innerHTML = shopUI.list(items); return; } catch (err) { console.error('[Hivora] Shopping list view failed, using the plain list:', err); } }
    $('#shoppingList').innerHTML = items.length ? items.map((i) => {
      const isNew = !ui.seen.has(`s-${i.id}`);
      ui.seen.add(`s-${i.id}`);
      return `
        <li class="shop__item${i.checked ? ' is-checked' : ''}${isNew ? ' is-new' : ''}" data-id="${esc(i.id)}">
          <button type="button" class="check" role="checkbox" aria-checked="${i.checked}" data-action="toggle-shop" aria-label="${i.checked ? 'Untick' : 'Tick off'}: ${esc(i.name)}">${icon('check')}</button>
          <span class="shop__name">${esc(i.name)}</span>
          <button type="button" class="icon-btn icon-btn--danger" data-action="delete-shop" aria-label="Remove ${esc(i.name)}">${icon('trash')}</button>
        </li>`;
    }).join('') : `
      <li class="shop__empty">
        <div class="empty__art empty__art--pic">${art('basket')}</div>
        <p>Add the things you need to pick up — they’ll be here when you’re at the shops.</p>
      </li>`;
  }

  /* The list's controls (#shopPanel) sit in Household › Shopping when that tab is showing, and in the sheet everywhere else. */
  const shopOnPage = () => { const p = $('#shopPanel'); return !!p && ui.route === 'household' && !!p.closest('#view-household'); };
  function shopPanelHome() { const p = $('#shopPanel'), home = $('#m-shopping .sheet__scroll'); if (p && home && p.parentNode !== home) home.appendChild(p); }
  function openShopping() {
    shopPanelHome();
    renderShopping();
    Modal.open('m-shopping', { focus: '#shoppingInput' });
  }

  function addShoppingItem(e) {
    e.preventDefault();
    if (shopUI && shopUI.add) { try { if (shopUI.add(e) !== false) return; } catch (err) { console.error('[Hivora] Shopping add failed, using the plain add:', err); } }
    const input = $('#shoppingInput');
    const name = cleanText(input.value, 80);
    if (!name) { input.classList.remove('is-invalid'); void input.offsetWidth; input.classList.add('is-invalid'); input.focus(); return; }
    input.classList.remove('is-invalid');
    if (Store.state.shopping.some((i) => !i.checked && i.name.toLowerCase() === name.toLowerCase())) {
      UI.toast(`“${name}” is already on your list`);
      input.select();
      return;
    }
    Store.add('shopping', { name, checked: false });
    input.value = '';
    input.focus();
  }

  /* ---- Settings, data, onboarding ---- */
  function openSettings() {
    $('#settingsName').value = Store.state.settings.name;
    $('#settingsAbout').textContent = `${APP.name} ${APP.version} · Part ${APP.stage}. ${Account.user ? 'Your data is saved to your account and cached on this device.' : 'Signed out: your data lives on this device only.'}`;
    runHooks(hooks.settingsOpen);
    Modal.open('m-settings');
  }

  function exportData() {
    try {
      const payload = { app: APP.name, version: APP.version, exportedAt: nowISO(), data: Store.snapshot() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hivora-backup-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      UI.toast('Backup downloaded');
    } catch (err) {
      console.warn('[Hivora] Export failed:', err);
      UI.toast('Couldn’t create the backup on this device.');
    }
  }

  async function resetData() {
    const yes = await confirmDialog({
      title: 'Erase all data?',
      message: Account.user
        ? 'This permanently removes every task, reminder, shopping item, household note, date and chore, wellbeing entry, memory and notification from this device AND from your Hivora account. It can’t be undone.'
        : 'This permanently removes every task, reminder, shopping item, household note, date, chore, wellbeing entry and memory stored on this device. You’re not signed in, so nothing is backed up and it can’t be undone.',
      okLabel: 'Erase everything',
    });
    if (!yes) return;
    ui.seen.clear();
    ui.barsShown = false;
    Store.reset();
    Modal.close('m-settings');
    UI.toast('All data erased');
    ui.welcomed = false;
    setTimeout(() => maybeWelcome(), 600);
  }

  /** The name question has ONE owner: the saved profile (Store.settings.name, synced to profiles.display_name).
   *  It is asked only when there is genuinely no saved name, only after the account's own data has been loaded
   *  (so a Home Screen install, a new device or a refresh can never look like a brand-new person), and at most once. */
  function welcomeDecision() {
    const s = Store.state.settings;
    if (ui.welcomed || s.onboarded) return 'never';
    if (s.name) { Store.setSettings({ onboarded: true }); return 'never'; }     // a name is already saved: nothing to ask
    if (document.querySelector('.modal:not([hidden])')) return 'wait';          // never on top of another sheet
    const gate = document.getElementById('authGate');
    if (gate && !gate.hidden) return 'wait';                                    // the log-in page comes first
    if (Account.configured) {
      if (!Account.authResolved) return 'wait';
      if (Account.user) {
        if (Account.syncState === 'syncing') return 'wait';                     // the saved profile is still on its way
        if (Account.syncState !== 'synced') return 'never';                     // offline / error: we can't tell, so don't ask this time
      }
    }
    return 'ask';
  }
  function maybeWelcome(tries = 0) {
    const d = welcomeDecision();
    if (d === 'wait') { if (tries < 80) setTimeout(() => maybeWelcome(tries + 1), 700); return; }
    if (d !== 'ask') return;
    ui.welcomed = true;
    Store.setSettings({ onboarded: true });             // mark it NOW: whatever happens next (skip, close, failed save, refresh) it never comes back
    $('#welcomeName').value = '';
    Modal.open('m-welcome', { focus: '#welcomeName' });
  }

  function openInstallHelp() {
    const ios = isIOS(); const android = /android/i.test(navigator.userAgent);
    const step = (ic, html) => `<li class="inst"><span class="inst__ic" aria-hidden="true">${ic}</span><span>${html}</span></li>`;
    const dots = '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>';
    const plusBox = '<svg class="icon" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';
    $('#installBody').innerHTML = (ios ? `
      <ol class="steps">
        ${step(icon('globe'), 'Open Hivora in <strong>Safari</strong>. Other iPhone browsers can’t add apps to the Home Screen.')}
        ${step(icon('share'), 'Tap the <strong>Share</strong> button at the bottom of the screen.')}
        ${step(plusBox, 'Scroll down and tap <strong>Add to Home Screen</strong>. If you see <strong>Open as Web App</strong>, leave it switched on.')}
        ${step(icon('check'), 'Tap <strong>Add</strong>, then open Hivora from its new icon. It opens full-screen like an app.')}
      </ol>` : android ? `
      <ol class="steps">
        ${step(icon('globe'), 'Open Hivora in <strong>Chrome</strong>.')}
        ${step(dots, 'Tap the <strong>menu</strong> (three dots), or tap <strong>Install Hivora</strong> if Chrome offers it.')}
        ${step(icon('download'), 'Choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>) and confirm.')}
        ${step(icon('check'), 'Open Hivora from your Home Screen. It launches as a full-screen app.')}
      </ol>` : `
      <ol class="steps">
        ${step(icon('globe'), 'Open Hivora in <strong>Chrome</strong> or <strong>Edge</strong>.')}
        ${step(icon('download'), 'Click the <strong>install icon</strong> at the right-hand end of the address bar, or open the browser menu and choose <strong>Install Hivora</strong>.')}
        ${step(icon('check'), 'Click <strong>Install</strong>. Hivora opens in its own window.')}
      </ol>
      <p class="fine">Safari on Mac: File, then Add to Dock. Firefox doesn’t install web apps, but Hivora works in a tab.</p>`)
      + (deferredInstall ? '<p><button type="button" class="btn btn--primary" data-action="install-app">Install Hivora now</button></p>' : '');
    Modal.open('m-install');
  }

  /* A discreet, one-off nudge to install, shown after someone has looked around (three different screens). Dismissing it, or installing, means it never comes back. */
  const NUDGE_KEY = 'daymate:installNudge';
  const routesSeen = new Set();
  function installNudgeAllowed() {
    try { if (localStorage.getItem(NUDGE_KEY)) return false; } catch (_) { return false; }
    const gate = document.getElementById('authGate'); if (gate && !gate.hidden) return false;
    if (isStandalone()) return false;
    if (!deferredInstall && !isIOS()) return false;             // only where installing is actually possible
    return !document.querySelector('.modal:not([hidden])');
  }
  function hideInstallNudge(remember) {
    const el = document.getElementById('installNudge'); if (el) el.remove();
    if (remember) { try { localStorage.setItem(NUDGE_KEY, String(Date.now())); } catch (_) { /* ignore */ } }
  }
  function showInstallNudge() {
    if (document.getElementById('installNudge') || !installNudgeAllowed()) return;
    const el = document.createElement('div'); el.className = 'install-nudge'; el.id = 'installNudge'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Install Hivora');
    el.innerHTML = `<span class="install-nudge__ic" aria-hidden="true">${icon('download')}</span><span class="install-nudge__txt"><strong>Install Hivora</strong><small>One tap from your Home Screen, full screen.</small></span>`
      + '<button type="button" class="btn btn--primary btn--sm" data-action="install-nudge-go">Install</button>'
      + `<button type="button" class="icon-btn" data-action="install-nudge-close" aria-label="Not now">${icon('x')}</button>`;
    document.body.appendChild(el);
  }
  function noteRouteForNudge() { routesSeen.add(ui.route); if (routesSeen.size >= 3) setTimeout(showInstallNudge, 1500); }

  /* Things the public website asked for (see the top of this file). */
  function runIntents() {
    let intent = null; try { intent = JSON.parse(localStorage.getItem('daymate:intent') || 'null'); } catch (_) { /* ignore */ }
    if (!intent || Date.now() - (intent.ts || 0) > 60 * 60 * 1000) { try { localStorage.removeItem('daymate:intent'); } catch (_) { /* ignore */ } return; }
    const clear = (k) => { try { const cur = JSON.parse(localStorage.getItem('daymate:intent') || '{}'); delete cur[k]; Object.keys(cur).some((x) => x !== 'ts') ? localStorage.setItem('daymate:intent', JSON.stringify(cur)) : localStorage.removeItem('daymate:intent'); } catch (_) { /* ignore */ } };
    if (intent.mode && Account.user) clear('mode');                 // already signed in: a stale "sign up" hint must not linger
    if (intent.install) {
      clear('install');
      // The website's "Add to Home Screen" button asked for the steps. Show them once, never on top of the log-in page or another sheet.
      if (!isStandalone()) {
        let tries = 0;
        const t = setInterval(() => {
          if (++tries > 240) { clearInterval(t); return; }
          const gate = document.getElementById('authGate');
          if ((gate && !gate.hidden) || document.querySelector('.modal:not([hidden])')) return;
          clearInterval(t); openInstallHelp();
        }, 500);
      }
    }
    if (intent.upgrade) {
      let tries = 0;
      const t = setInterval(() => {
        if (++tries > 240) { clearInterval(t); return; }                // about two minutes
        const gate = document.getElementById('authGate');
        if (!Account.user || (gate && !gate.hidden) || document.querySelector('.modal:not([hidden])')) return;
        clearInterval(t); clear('upgrade'); openPremium('website');
      }, 500);
    }
  }

  let deferredInstall = null;

  /* ======================================================================
     10. ROUTER & EVENTS
     ====================================================================== */
  function currentRoute() {
    const m = /^#\/([a-z]+)/.exec(window.location.hash);
    return m && ROUTES[m[1]] ? m[1] : 'home';
  }

  function applyRoute() {
    const next = currentRoute();
    const changed = next !== ui.route;
    ui.route = next;
    if (changed) noteRouteForNudge();
    $$('.view').forEach((v) => {
      const active = v.dataset.view === next;
      if (active && v.hidden) { v.hidden = false; v.style.animation = 'none'; void v.offsetWidth; v.style.animation = ''; }
      else if (!active) v.hidden = true;
    });
    $$('.nav__item').forEach((a) => {
      const here = next;
      if (a.dataset.route === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    renderAll();
    if (changed) { window.scrollTo(0, 0); $('#main').focus({ preventScroll: true }); }
  }

  const actions = {
    'add-task':        () => openTaskSheet(),
    'edit-task':       (el) => { const id = idOf(el); if (id) openTaskSheet(id); },
    'toggle-task':     (el) => { const id = idOf(el); if (id) toggleTask(id); },
    'delete-task':     (el) => { const id = idOf(el); if (id) deleteTask(id); },
    'delete-task-sheet': () => { const id = $('#taskForm').dataset.id; Modal.close('m-task'); if (id) deleteTask(id); },
    'task-date':       (el) => { $('#taskDate').value = addDays(todayStr(), Number(el.dataset.offset) || 0); },

    'add-reminder':    () => openReminderSheet(),
    'edit-reminder':   (el) => { const id = idOf(el); if (id) openReminderSheet(id); },
    'toggle-reminder': (el) => { const id = idOf(el); if (id) toggleReminder(id); },
    'delete-reminder': (el) => { const id = idOf(el); if (id) deleteReminder(id); },
    'delete-reminder-sheet': () => { const id = $('#reminderForm').dataset.id; Modal.close('m-reminder'); if (id) deleteReminder(id); },
    'reminder-date':   (el) => { $('#reminderDate').value = addDays(todayStr(), Number(el.dataset.offset) || 0); },

    'open-shopping':   () => openShopping(),
    'toggle-shop':     (el) => { const id = idOf(el); const i = id && Store.get('shopping', id); if (i) Store.update('shopping', id, { checked: !i.checked }); },
    'delete-shop':     (el) => {
      const id = idOf(el); const r = id && Store.remove('shopping', id);
      if (r) UI.toast(`Removed “${r.item.name}”`, { action: { label: 'Undo', fn: () => Store.restore('shopping', r.item, r.index) } });
    },
    'clear-shopping':  () => {
      const before = Store.state.shopping.slice();
      const kept = before.filter((i) => !i.checked);
      const n = before.length - kept.length;
      if (!n) return;
      Store.replace('shopping', kept);
      UI.toast(`Cleared ${plural(n, 'item', 'items')}`, { action: { label: 'Undo', fn: () => Store.replace('shopping', before) } });
    },

    'set-filter':      (el) => { ui.filter = el.dataset.filter; renderTasks(); },
    'clear-completed': () => {
      const { done } = dayData();
      if (!done.length) return;
      const removedIds = new Set(done.map((t) => t.id));
      const before = Store.state.tasks.slice();
      Store.replace('tasks', before.filter((t) => !removedIds.has(t.id)));
      UI.toast(`Cleared ${plural(done.length, 'completed task', 'completed tasks')}`, { action: { label: 'Undo', fn: () => Store.replace('tasks', before) } });
    },
    'toggle-upcoming':       () => { ui.upExpanded = !ui.upExpanded; renderUpcoming(); },
    'toggle-done-reminders': () => { ui.showDone = !ui.showDone; renderUpcoming(); },

    'open-premium':    (el) => openPremium(el.dataset.feature || ''),
    'open-settings-account': () => { window.location.hash = '#/more/account'; },

    'open-settings':   () => openSettings(),
    'export-data':     () => exportData(),
    'reset-data':      () => resetData(),
    'check-updates':   async () => {
      if (updater.waiting) { applyUpdate(); return; }
      const el = $('#updateStatus'); if (el) el.textContent = 'Checking…';
      const r = await checkForUpdates();
      const msg = r === 'ready' ? 'An update is ready — tap to install' : r === 'latest' ? `You’re up to date · version ${APP.version}`
        : r === 'unsupported' ? 'Updates are handled by your browser here' : 'Couldn’t check — are you online?';
      const el2 = $('#updateStatus'); if (el2) el2.textContent = msg;
      if (r === 'ready') applyUpdate();
      else UI.toast(msg);
    },
    'install-app':     async () => {
      if (deferredInstall) {
        const p = deferredInstall; deferredInstall = null;
        try { p.prompt(); await p.userChoice; } catch (_) { /* user dismissed */ }
      } else openInstallHelp();
    },

    'install-nudge-go':    () => { hideInstallNudge(true); actions['install-app'](); },
    'install-nudge-close': () => hideInstallNudge(true),
    'save-nudge-later': () => { try { localStorage.setItem(SAVE_SNOOZE_KEY, String(Date.now())); } catch (_) { /* ignore */ } renderSaveNudge(); },

    'close-modal':     (el) => { const m = el.closest('.modal'); if (m) Modal.close(m.id); },
  };

  function idOf(el) { const host = el.closest('[data-id]'); return host ? host.dataset.id : ''; }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const fn = actions[el.dataset.action];
      if (fn) fn(el, e);
    });

    document.addEventListener('keydown', (e) => {
      const top = Modal.top();
      if (e.key === 'Escape' && top) { e.preventDefault(); Modal.close(top); return; }
      if (e.key === 'Tab' && top) {
        const root = $(`#${top} .sheet`);
        if (!root) return;
        const focusable = $$('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])', root)
          .filter((x) => !x.hidden && x.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });

    $('#taskForm').addEventListener('submit', submitTask);
    $('#reminderForm').addEventListener('submit', submitReminder);
    $('#reminderForm').addEventListener('change', (e) => { if (e.target && e.target.name === 'kind') { syncLocationField(); syncShareField(); } });
    $('#quickAdd').addEventListener('submit', quickAddTask);
    $('#shoppingForm').addEventListener('submit', addShoppingItem);

    $('#settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      Store.setSettings({ name: cleanText($('#settingsName').value, 30) });
      Modal.close('m-settings');
      UI.toast('Saved');
    });

    $('#welcomeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const typed = cleanText($('#welcomeName').value, 30);
      if (typed) Store.setSettings({ name: typed, onboarded: true });         // never replace a saved name with nothing
      Modal.close('m-welcome');
    });

    ['#quickAddInput', '#shoppingInput', '#taskTitle', '#reminderTitle'].forEach((sel) => {
      $(sel).addEventListener('input', (e) => { e.target.classList.remove('is-invalid'); });
    });

    window.addEventListener('hashchange', applyRoute);
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
    window.addEventListener('appinstalled', () => { deferredInstall = null; hideInstallNudge(true); UI.toast('Hivora installed'); if (ui.route === 'more') renderMore(); });
    window.addEventListener('pagehide', () => { Store.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) Store.flush(); else tickCheck(true); });
  }

  /** Swipe a sheet down by its handle to dismiss (touch layouts only). */
  function bindSheetDrag() {
    const desktop = window.matchMedia('(min-width: 900px)');
    $$('.modal').forEach((modal) => {
      const sheet = $('.sheet', modal);
      const head = $('.sheet__head', modal);
      if (!sheet || !head) return;
      let startY = 0, dy = 0, dragging = false;
      head.addEventListener('pointerdown', (e) => {
        if (desktop.matches || e.target.closest('button')) return;
        dragging = true; startY = e.clientY; dy = 0;
        try { head.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        sheet.classList.add('is-dragging');
      });
      head.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        dy = Math.max(0, e.clientY - startY);
        sheet.style.transform = `translateY(${dy}px)`;
      });
      const end = () => {
        if (!dragging) return;
        dragging = false;
        sheet.classList.remove('is-dragging');
        sheet.style.transform = '';
        if (dy > 110) Modal.close(modal.id);
      };
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
    });
  }

  /** Re-render when the day rolls over or a timed reminder becomes overdue. */
  function tickCheck(force) {
    const sig = timeSignature();
    if (force === true || sig !== ui.sig) { ui.sig = sig; renderAll(); }
  }

  const updater = { supported: false, reg: null, waiting: null };
  function applyUpdate() { if (updater.waiting) updater.waiting.postMessage({ type: 'SKIP_WAITING' }); }
  /** Ask the server for a newer version. Resolves 'ready' | 'latest' | 'unsupported' | 'error'. */
  async function checkForUpdates() {
    if (!updater.supported || !updater.reg) return 'unsupported';
    try {
      await updater.reg.update();
      if (updater.reg.waiting) { updater.waiting = updater.reg.waiting; return 'ready'; }
      if (updater.reg.installing) {
        await new Promise((resolve) => { const w = updater.reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' || w.state === 'redundant') resolve(); }); setTimeout(resolve, 8000); });
        if (updater.reg.waiting) { updater.waiting = updater.reg.waiting; return 'ready'; }
      }
      return 'latest';
    } catch (_) { return 'error'; }
  }
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const secure = window.location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    if (!secure) return;
    const hadController = !!navigator.serviceWorker.controller;
    updater.supported = true;
    const offer = (worker) => {
      updater.waiting = worker;
      const el = $('#updateStatus'); if (el) el.textContent = 'An update is ready — tap to install';
      UI.toast('A new version is ready', { duration: 20000, action: { label: 'Update', fn: applyUpdate } });
    };
    const start = () => {
      navigator.serviceWorker.register('./service-worker.js', { scope: './' }).then((reg) => {
        updater.reg = reg;
        // An update that downloaded last time but was never installed: apply it now, while nothing has been typed yet.
        if (reg.waiting && navigator.serviceWorker.controller) { updater.waiting = reg.waiting; applyUpdate(); return; }
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
          });
        });
        // Check on every open, whenever the app comes back to the front, and every 30 minutes while it stays open.
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
        setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
      }).catch((err) => console.warn('[Hivora] Service worker not registered:', err));
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        window.location.reload();
      });
    };
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  }

  async function boot() {
    // If someone was signed in on this device, start from THEIR cache so the first
    // paint is already correct. This pointer grants no cloud access; the real
    // session is checked by js/auth.js, which switches back to anonymous data if
    // there is no valid session.
    let hintId = '';
    try { const h = JSON.parse(safeLS.get(APP.lastUserKey) || 'null'); hintId = h && typeof h.id === 'string' ? h.id : ''; } catch (_) { /* ignore */ }
    await Store.init(localAdapter(hintId ? userCacheKey(hintId) : APP.storageKey));
    Store.subscribe(() => { renderAll(); });
    bindEvents();
    bindSheetDrag();
    applyRoute();
    ui.ready = true;
    ui.sig = timeSignature();
    setInterval(tickCheck, 30000);
    registerServiceWorker();
    setTimeout(() => maybeWelcome(), 450);
    setTimeout(runIntents, 900);
    exposeBridge();
    hideSplash();
  }

  /** Fade the opening screen away (never sooner than ~0.7s after the page started, so it does not flash). */
  function hideSplash() {
    const el = document.getElementById('splash'); if (!el) return;
    clearTimeout(window.__splashT);
    const wait = Math.max(0, 700 - Math.round(performance.now()));
    setTimeout(() => { el.classList.add('is-gone'); setTimeout(() => el.remove(), 500); }, wait);
  }

  /** The small, deliberate surface that js/*.js modules build on. */
  function exposeBridge() {
    window.DAYMATE = window.Hivora = Object.freeze({   // window.Hivora is the name to use; window.DAYMATE stays as the original internal name
      APP, Store, Account, Entitlements, UI, Modal, confirmDialog,
      MEMORY_CATEGORIES, CATEGORIES, PRIORITY_LABEL, PRIORITY_RANK, REPEATS, NOTIF_TYPES, NOTIFY_DEFAULTS, FEATURES, COLLECTIONS, REMINDER_KINDS,
      helpers: { $, $$, esc, icon, plural, cleanText, cleanMultiline, uid, nowISO, pad, todayStr, nowHM, addDays, parseDate, toDateStr,
                 dayLabel, longDate, isValidDate, isValidTime, isStandalone, isIOS, emptyState, art, kindLabel, kindIcon, safeLS, mapUrls, locHtml, apptHtml, telHref },
      storage: { localAdapter, userCacheKey, safeLS },
      views: { upcomingItems, isReminderOverdue, openPremium, openTaskSheet, openReminderSheet, renderAll },
      setPremiumRenderer(fn) { premiumRenderer = fn; },
      setMoreRenderer(fn) { moreRenderer = fn; },
      setShoppingUI(o) { shopUI = o; },
      setBillBudget(o) { billBudget = o; },
      shopPanelHome, shopOnPage,
      moreInfo,
      registerRoute(name, cfg) { extraRoutes[name] = cfg; if (ui.route === name) renderAll(); },
      registerActions(map) { Object.assign(actions, map); },
      onRender(fn) { hooks.render.push(fn); },
      onSettingsOpen(fn) { hooks.settingsOpen.push(fn); },
      onComplete(fn) { hooks.complete.push(fn); },
      fireComplete,
      setPresetDate(d) { ui.presetDate = d || ''; },
      get route() { return ui.route; },
    });
    window.dispatchEvent(new CustomEvent('daymate:ready'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
