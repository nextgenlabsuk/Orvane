/* ==========================================================================
   Hivora — Settings hub (the bottom-nav “Settings” tab; the route is still #/more)
   Replaces the flat More list with a landing page + category pages (#/more/<page>, so the phone's Back button works).
   Every option that existed before is still here and still uses its original action. Only real, working
   settings appear: nothing decorative.
   ========================================================================== */
import { CONFIG } from './config.js';
import { getPref, setPref } from './prefs.js';
import { getThemePref, setThemePref } from './theme.js';
import { settingsHtml as weatherSettings, state as wx } from './weather.js';
import { avatarInner } from './avatar.js';
import { describePlan } from './billing.js';
import { lookSettingsHtml, lookSummary } from './look.js';
import { widgetsSettingsHtml } from './homewidgets.js';
import { pagesSettingsHtml } from './pagewidgets.js';
import { NOTES } from './whatsnew.js';
import { admin, checkAdmin, loadStats, adminHtml } from './admin.js';
import { feedbackLinks } from './feedbackfoot.js';
import { navSettingsHtml, navName } from './navmenu.js';

const FAQ = [
  ['Is my data private?', 'Your planner is saved on your device and, when you sign in, to your private account. Only you can read it. Hivora AI sends your message and your upcoming planner items to Google Gemini to answer; nothing is sent until you press Send.'],
  ['How do I get a phone alert?', 'Open Settings › Notifications › Notification settings and turn on phone alerts. On iPhone, add Hivora to your Home Screen first.'],
  ['Can the AI delete things by mistake?', 'It always asks you to confirm before deleting, and every change it makes has an Undo button.'],
  ['What does Premium add?', 'More Hivora AI messages a day, memory-aware suggestions, a 30-day view for the assistant and a morning briefing.'],
  ['How do I move to a new phone?', 'Sign in with the same account and your data syncs across. You can also download a backup from Data & Backup.'],
];

export function initSettingsHub(DM) {
  const { Store, Account } = DM;
  const { esc, icon, plural } = DM.helpers;
  const mail = CONFIG.contactEmail || '';

  const PAGES = {
    account:       { title: 'Account details', icon: 'user', desc: 'Photo, name, plan and security' },
    notifications: { title: 'Notifications', icon: 'bell', desc: 'Alerts, reminder times, morning summary' },
    ai:            { title: 'AI & Weather', icon: 'sparkles', desc: 'Hivora AI, memory, and your location and weather' },
    appearance:    { title: 'Personalisation', icon: 'image', desc: 'Themes, colours, backgrounds and your Home dashboard' },
    navigation:    { title: 'Navigation', icon: 'device', desc: 'How you move between pages on your phone' },
    privacy:       { title: 'Privacy & Data', icon: 'shield', desc: 'Analytics, permissions, backup, sync and erasing data' },
    help:          { title: 'Help & About', icon: 'info', desc: 'FAQs, contact, version and what’s new' },
    displays:      { title: 'Paired displays', icon: 'device', desc: 'Kitchen displays showing your day: rename, night clock, remove' },
    admin:         { title: 'Admin', icon: 'chart', desc: 'Hivora at a glance. Totals only, never anyone’s data.' },
  };
  /* what search looks through */
  const INDEX = [
    ['account', 'Profile photo', 'profile photo picture avatar image upload change remove'],
    ['account', 'Profile and name', 'name display name profile account sign in sign out email password plan premium subscription'],
    ['account', 'Change password', 'password security reset change'],
    ['account', 'Manage subscription', 'subscription premium plan manage cancel billing'],
    ['account', 'Sign out or delete account', 'sign out log out delete account security'],
    ['notifications', 'Notification settings', 'notification alert push reminder time lead morning summary briefing quiet'],
    ['notifications', 'Notification centre', 'notification centre history unread alerts'],
    ['ai', 'Hivora AI', 'ai assistant chat gemini confirm delete messages limit'],
    ['ai', 'Memory suggestions', 'memory remember suggest pause approve'],
    ['weather', 'Weather location', 'weather location postcode town city current location gps'],
    ['weather', 'Temperature unit', 'celsius fahrenheit temperature unit degrees'],
    ['appearance', 'Light and dark mode', 'theme appearance light dark auto automatic system colour mode'],
    ['appearance', 'Themes', 'theme themes ocean midnight sunset forest lavender rose minimal palette personalise personalisation customise'],
    ['appearance', 'Accent colour', 'accent colour color picker custom highlight'],
    ['appearance', 'Background', 'background wallpaper clouds mountains ocean forest aurora sunset plain'],
    ['appearance', 'Home screen widgets', 'home dashboard widgets weather schedule shopping show hide add remove reorder layout edit customise'],
    ['appearance', 'Page layouts', 'page layout planner money wellbeing household rearrange reorder move resize hide customise reset'],
    ['navigation', 'Navigation style', 'navigation menu orb hamburger bottom bar pages move switch swipe drawer sidebar'],
    ['appearance', 'Reset customisation', 'reset default theme layout restore personalisation'],
    ['privacy', 'Usage analytics', 'analytics privacy tracking consent'],
    ['privacy', 'Permissions', 'permissions location notifications camera privacy policy'],
    ['data', 'Download a backup', 'backup export download data save'],
    ['data', 'Import a calendar', 'import calendar ics ical events google apple outlook file'],
    ['data', 'Erase all data', 'erase delete reset clear data'],
    ['data', 'Sync status', 'sync status cloud account offline'],
    ['displays', 'Paired displays', 'kitchen display tablet tv screen pair paired remove revoke night clock rename fully kiosk'],
    ['help', 'Check for updates', 'update version check latest install'],
    ['help', 'Copy diagnostics', 'diagnostics debug log error report problem support technical details'],
    ['help', 'Contact support', 'help support contact email feedback report problem bug'],
    ['help', 'What’s new', 'release notes changes new version'],
    ['help', 'Terms and privacy policy', 'terms privacy policy legal credits'],
  ];

  /* Pages that were merged: old links, search results and tests still land in the right place. */
  const ALIAS = { weather: 'ai', data: 'privacy' };
  const hub = { q: '' };
  const page = () => { const m = /^#\/more\/([a-z]+)/.exec(window.location.hash); const k = m && (ALIAS[m[1]] || m[1]); return k && PAGES[k] && (k !== 'admin' || admin.is) ? k : ''; };
  const go = (p) => { window.location.hash = p ? `#/more/${p}` : '#/more'; };

  const row = (o) => {
    const inner = `<span class="row__icon${o.tint ? ` row__icon--${o.tint}` : ''}">${icon(o.icon || 'sliders')}</span><span class="row__text"><strong>${esc(o.title)}</strong>${o.sub ? `<small${o.subId ? ` id="${o.subId}"` : ''}>${esc(o.sub)}</small>` : ''}</span>${o.badge ? `<span class="row__badge">${esc(o.badge)}</span>` : ''}${o.value ? `<span class="row__val"${o.valueId ? ` id="${o.valueId}"` : ''}>${esc(o.value)}</span>` : ''}${o.chev === false ? '' : icon('chevron', 'row__chev')}`;
    if (o.href) return `<a class="row${o.danger ? ' row--danger' : ''}" href="${esc(o.href)}"${o.ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`;
    return `<button type="button" class="row${o.danger ? ' row--danger' : ''}${o.cls ? ` ${o.cls}` : ''}" data-action="${esc(o.action)}"${o.attrs || ''}>${inner}</button>`;
  };
  const sw = (o) => `<button type="button" class="row sp-switch" role="switch" aria-checked="${o.on}" data-action="${esc(o.action)}"${o.attrs || ''}><span class="row__icon">${icon(o.icon || 'sliders')}</span><span class="row__text"><strong>${esc(o.title)}</strong>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span><span class="sw${o.on ? ' is-on' : ''}" aria-hidden="true"></span></button>`;

  const notify = () => Store.state.settings.notify || {};
  const notifyPerm = () => (typeof Notification === 'undefined' ? 'Not supported on this device' : Notification.permission === 'granted' ? 'Allowed' : Notification.permission === 'denied' ? 'Blocked in your phone settings' : 'Not asked yet');
  const analyticsOn = () => { try { const v = JSON.parse(localStorage.getItem('daymate:consent') || 'null'); return !!(v && v.analytics); } catch (_) { return false; } };
  let locPerm = '';
  try { if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then((r) => { locPerm = r.state === 'granted' ? 'Allowed' : r.state === 'denied' ? 'Blocked in your phone settings' : 'Asked when you use it'; r.onchange = () => { locPerm = r.state === 'granted' ? 'Allowed' : r.state === 'denied' ? 'Blocked in your phone settings' : 'Asked when you use it'; draw(); }; draw(); }).catch(() => {}); } catch (_) { /* not supported */ }

  /* ---------- the pages ---------- */
  const content = {
    displays() { return '<div id="displaysPage"><p class="fine" role="status">Checking…</p></div>'; },
    account(info) {
      const name = Store.state.settings.name; const email = Account.user ? Account.user.email : '';
      const nameField = `<label class="field"><span class="field__label">Display name</span><input class="input" id="acctName" maxlength="30" autocomplete="nickname" placeholder="What should Hivora call you?" value="${esc(name)}"></label>`;
      if (!Account.user) {
        return `<div class="acct-photo"><span class="account__avatar account__avatar--xl">${avatarInner(DM, name)}</span><div class="acct-photo__btns"><p class="fine">Sign in to add a profile photo that follows you to every device.</p></div></div>
        ${nameField}
        <div class="rows">${row({ action: 'open-auth', attrs: ' data-mode="signin"', icon: 'lock', title: 'Sign in or create an account', sub: 'Back up and use Hivora on every device' })}${row({ action: 'open-settings', icon: 'sliders', title: 'Profile, backup & erase', sub: 'The full profile sheet' })}</div><p class="fine">${esc(info.syncLine)}</p>`;
      }
      const d = describePlan(Account);
      const known = Account.planKnown();
      const limit = !known ? 'Checking…' : info.plan === 'premium' ? '15 a day (Premium)' : '5 a day (Free)';
      const hasPhoto = !!Account.avatarUrl;
      const subRows = !known ? '<p class="fine" role="status">Checking your plan…</p>'
        : d.canManage ? row({ action: 'manage-subscription', icon: 'receipt', title: 'Manage subscription', sub: 'Change or cancel in your store account', chev: false })
          : Account.showUpsell() ? row({ action: 'open-premium', icon: 'sparkles', title: 'Hivora Premium', sub: 'See what Premium includes' }) : '';
      return `<div class="acct-photo"><span class="account__avatar account__avatar--xl">${avatarInner(DM, name)}</span>
        <div class="acct-photo__btns"><button type="button" class="btn btn--primary btn--sm" data-action="avatar-pick">${hasPhoto ? 'Change photo' : 'Add photo'}</button>${hasPhoto ? '<button type="button" class="btn btn--ghost btn--sm" data-action="avatar-remove">Remove</button>' : ''}</div></div>
      ${nameField}
      <h3 class="group-title">Account</h3>
      <ul class="sp-facts"><li><span>Email</span><strong>${esc(email || 'Signed in')}</strong></li><li><span>Sign-in</span><strong>Email and password</strong></li><li><span>Sync</span><strong>${esc(info.syncLine)}</strong></li></ul>
      <h3 class="group-title">Subscription</h3>
      <ul class="sp-facts"><li><span>Plan</span><strong>${known ? esc(info.planLabel) : 'Checking…'}</strong></li>${known ? `<li><span>Status</span><strong>${esc(d.line)}</strong></li>` : ''}</ul>
      ${subRows ? `<div class="rows">${subRows}</div>` : ''}
      <h3 class="group-title">AI usage</h3>
      <ul class="sp-facts"><li><span>Assistant messages</span><strong>${esc(limit)}</strong></li><li><span>Memory suggestions</span><strong>${Store.state.settings.memoryPaused !== false ? 'Off' : 'On'}</strong></li></ul>
      <div class="rows">${row({ href: '#/more/ai', icon: 'sparkles', title: 'AI & Assistant settings', sub: 'Memory, behaviour and limits' })}</div>
      <h3 class="group-title">Security</h3>
      <div class="rows">
        ${row({ action: 'change-password', icon: 'lock', title: 'Change password', sub: 'We email you a secure link to choose a new one', chev: false })}
        ${row({ action: 'sync-now', icon: 'repeat', title: 'Sync now', sub: 'Check for changes from your other devices', chev: false })}
        ${row({ action: 'sign-out', icon: 'lock', title: 'Sign out', sub: 'Removes your data from this device. It stays safe in your account.', chev: false })}
        ${row({ action: 'delete-account', icon: 'trash', title: 'Delete my account', sub: 'Permanently removes your account and all its data', danger: true, chev: false })}
      </div>
      <div class="rows">${row({ action: 'open-settings', icon: 'sliders', title: 'Profile, backup & erase', sub: 'The full profile sheet' })}</div>`;
    },
    notifications(info) {
      const n = notify(); const lead = (n.leadMinutes || [0]).map((m) => (m === 0 ? 'at the time' : m >= 1440 ? `${m / 1440} day${m === 1440 ? '' : 's'} before` : m >= 60 ? `${m / 60} hour${m === 60 ? '' : 's'} before` : `${m} min before`)).join(', ');
      return `<div class="rows">
        ${row({ href: '#/notifications', icon: 'bell', title: 'Notification centre', sub: info.unread ? plural(info.unread, 'unread alert', 'unread alerts') : 'Reminders, alerts and history' })}
        ${row({ action: 'open-notify-prefs', icon: 'sliders', title: 'Notification settings', sub: 'Phone alerts, reminder times, morning summary' })}
      </div>
      <h3 class="group-title">Right now</h3>
      <ul class="sp-facts"><li><span>Phone alerts</span><strong>${n.push ? 'On' : 'Off'}</strong></li><li><span>Phone permission</span><strong>${esc(notifyPerm())}</strong></li><li><span>Reminder times</span><strong>${esc(lead)}</strong></li><li><span>Morning summary</span><strong>${n.morningSummary ? `On, ${esc(n.morningTime || '08:00')}` : 'Off'}</strong></li></ul>`;
    },
    aiOnly(info) {
      const paused = Store.state.settings.memoryPaused !== false;
      return `<div class="rows">
        ${row({ href: '#/assistant', icon: 'sparkles', title: 'Ask Hivora', sub: Account.user ? 'Your AI planning assistant' : 'Sign in to chat with your assistant' })}
        ${row({ href: '#/memory', icon: 'sparkles', title: 'Memory', sub: `${plural(Store.state.memories.length, 'thing', 'things')} remembered` })}
        ${sw({ action: 'hub-memory-suggest', on: !paused, icon: 'bolt', title: 'Memory suggestions', sub: info.plan === 'premium' ? (paused ? 'Off. Hivora AI won’t suggest memories.' : 'On. It asks before saving anything.') : 'Premium: the assistant suggests things to remember, you approve each one' })}
      </div>
      <h3 class="group-title">How the assistant behaves</h3>
      <ul class="sp-facts"><li><span>Deleting</span><strong>Always asks you first</strong></li><li><span>Adding with an address</span><strong>Asks you to confirm</strong></li><li><span>Every change</span><strong>Has an Undo</strong></li><li><span>Messages a day</span><strong>${info.plan === 'premium' ? '100 (Premium)' : '10 (Free)'}</strong></li></ul>`;
    },
    weatherOnly() { return weatherSettings(); },
    navigation() { return navSettingsHtml(DM); },
    appearance() {
      return `${lookSettingsHtml(DM)}${widgetsSettingsHtml(DM)}${pagesSettingsHtml(DM)}
      <h3 class="group-title">Reset customisation</h3>
      <div class="rows">
        <button type="button" class="row" data-action="look-reset-theme"><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Back to the Hivora theme</strong><small>Theme, accent colour and background. Your layout stays.</small></span></button>
        <button type="button" class="row row--danger" data-action="look-reset-all"><span class="row__icon">${icon('trash')}</span><span class="row__text"><strong>Reset everything</strong><small>Theme, accent, background and dashboard layout</small></span></button>
      </div>`;
    },
    privacyOnly() {
      return `<div class="rows">
        ${CONFIG.ga4MeasurementId ? sw({ action: 'toggle-analytics', on: analyticsOn(), icon: 'chart', title: 'Usage analytics', sub: analyticsOn() ? 'On. Anonymous screen counts only.' : 'Off. Nothing is counted.' }) : ''}
        ${row({ href: '../privacy.html', icon: 'lock', title: 'Privacy policy', sub: 'What Hivora stores and why' })}
        ${row({ href: '../terms.html', icon: 'receipt', title: 'Terms of service' })}
      </div>
      <h3 class="group-title">Permissions</h3>
      <ul class="sp-facts"><li><span>Notifications</span><strong>${esc(notifyPerm())}</strong></li><li><span>Location (weather)</span><strong>${esc(locPerm || 'Asked when you use it')}</strong></li><li><span>Calendar</span><strong>Not connected</strong></li></ul>
      <h3 class="group-title">Where your data lives</h3>
      <ul class="sp-facts"><li><span>On this phone</span><strong>Your planner, settings and photo background</strong></li><li><span>In your account</span><strong>${Account.user ? 'Synced copy of your planner, memories and AI chats' : 'Nothing: you are not signed in'}</strong></li><li><span>Sent to the AI</span><strong>Only what you ask it, plus upcoming items</strong></li></ul>
      ${Account.user ? `<div class="rows">${row({ action: 'ai-clear-all', icon: 'trash', title: 'Delete all AI chats', sub: 'Removes every conversation from your account', danger: true, chev: false })}</div>` : ''}
      <h3 class="group-title">AI privacy</h3>
      <p class="fine">When you chat, Hivora sends your message and your upcoming tasks, appointments, reminders and shopping list to Google Gemini to answer. Memories marked Sensitive are never sent. While Hivora uses Google’s free developer tier, Google may use that content to improve its products, so don’t type anything you wouldn’t want read.</p>`;
    },
    dataOnly(info) {
      return `<p class="sync-line" role="status"><i class="sync-dot sync-dot--${esc(Account.user ? Account.syncState : 'local')}"></i>${esc(info.syncLine)}</p>
      <div class="rows">
        ${row({ action: 'export-data', icon: 'download', title: 'Download a backup', sub: 'Saves your tasks, reminders, memories and list as a file', chev: false })}
        ${row({ action: 'ics-import', icon: 'calendar', title: 'Import a calendar', sub: 'Add events from an .ics file (Google, Apple, Outlook)', chev: false })}
        ${row({ action: 'open-settings', icon: 'user', title: 'Account data', sub: 'Account, sign-out and erase options' })}
        ${row({ action: 'reset-data', icon: 'trash', title: 'Erase all data', sub: 'Removes everything on this device and in your account', danger: true, chev: false })}
      </div><p class="fine">Erasing always asks you to confirm first.</p>`;
    },
    admin() { if (!admin.stats && !admin.loading && !admin.error) setTimeout(() => loadStats(redraw), 0); return adminHtml(esc, icon); },
    ai(info) { return `${content.aiOnly(info)}<h3 class="group-title">Weather &amp; location</h3>${content.weatherOnly()}`; },
    privacy(info) { return `${content.privacyOnly()}<h3 class="group-title">Your data</h3>${content.dataOnly(info)}`; },
    help(info) {
      const fb = mail ? feedbackLinks(mail, DM.APP.version, navigator.userAgent) : {};
      return `<div class="rows">
        ${mail ? row({ href: fb.support, ext: true, icon: 'mail', title: 'Contact support', sub: mail }) : ''}
        ${mail ? row({ href: fb.problem, ext: true, icon: 'flag', title: 'Report a problem', sub: 'Opens an email with a few questions to fill in' }) : ''}
        ${row({ action: 'copy-diagnostics', icon: 'copy', title: 'Copy diagnostics', sub: 'Technical details only, to paste into an email. Nothing is sent.', chev: false })}
        ${mail ? row({ href: fb.feedback, ext: true, icon: 'sparkles', title: 'Send feedback', sub: 'Ideas and things you’d change' }) : ''}
        ${row({ action: 'check-updates', icon: 'repeat', title: 'Check for updates', subId: 'updateStatus', sub: info.updateReady ? 'An update is ready, tap to install' : `Version ${DM.APP.version} · tap to check`, chev: false })}
        ${info.standalone ? '' : row({ action: 'install-app', icon: 'device', title: 'Install Hivora', sub: 'Add it to your Home Screen like an app' })}
      </div>
      <h3 class="group-title">FAQs</h3>
      <div class="faq">${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      <h3 class="group-title">What’s new</h3>
      <ul class="sp-notes">${NOTES.map((n) => `<li><strong>${esc(n.v)}</strong><span>${esc(n.lines.join(' '))}</span></li>`).join('')}</ul>
      <h3 class="group-title">About</h3>
      <ul class="sp-facts"><li><span>Version</span><strong>${esc(DM.APP.version)}</strong></li><li><span>Build</span><strong>Part ${esc(DM.APP.stage)}</strong></li></ul>
      <div class="rows">${row({ href: '../privacy.html', icon: 'lock', title: 'Privacy policy' })}${row({ href: '../terms.html', icon: 'receipt', title: 'Terms of service' })}</div>
      ${info.roadmap.length ? `<h3 class="group-title">What’s coming next</h3><div class="rows">${info.roadmap.map((r) => `<div class="row row--static"><span class="row__icon">${icon(r.icon)}</span><span class="row__text"><strong>${esc(r.title)}</strong><small>${esc(r.text)}</small></span><span class="row__val">Soon</span></div>`).join('')}</div>` : ''}
      <p class="fine">Credits: weather by Open-Meteo, UK postcodes by postcodes.io, AI by Google Gemini, accounts and sync by Supabase, subscriptions by RevenueCat. Made by Haycock Labs.</p>`;
    },
  };

  /* ---------- the landing page ---------- */
  function valueFor(key) {
    if (key === 'ai') return wx.loc ? wx.loc.name : '';
    if (key === 'appearance') return lookSummary(DM);
    if (key === 'notifications') return notify().push ? 'On' : 'Off';
    if (key === 'navigation') return navName(DM);
    return '';
  }
  function searchResults() {
    const q = hub.q.trim().toLowerCase(); if (q.length < 2) return '';
    const hits = INDEX.filter(([, label, kw]) => `${label} ${kw}`.toLowerCase().includes(q));
    return `<div class="rows" role="status" aria-label="Search results">${hits.length ? hits.map(([p0, label]) => { const p = ALIAS[p0] || p0; return `<a class="row" href="#/more/${p}"><span class="row__icon">${icon(PAGES[p].icon)}</span><span class="row__text"><strong>${esc(label)}</strong><small>${esc(PAGES[p].title)}</small></span>${icon('chevron', 'row__chev')}</a>`; }).join('') : '<p class="fine">No settings match that.</p>'}</div>`;
  }
  const group = (title, inner) => `<h3 class="group-title sp-sec">${esc(title)}</h3><div class="rows">${inner}</div>`;
  // iOS-style landing: one line per row, a coloured icon square, the current value on the right. Pages keep their details.
  const pageRow = (k, extra = {}) => { const p = PAGES[k]; return row({ href: `#/more/${k}`, icon: extra.icon || p.icon, tint: extra.tint, title: extra.title || p.title, value: extra.value !== undefined ? extra.value : valueFor(k) }); };
  function subscriptionRow(info) {
    if (!Account.user) return '';
    if (!Account.planKnown()) return row({ href: '#/more/account', icon: 'receipt', tint: 'gold', title: 'Subscription', value: 'Checking…' });
    const d = describePlan(Account);
    if (d.canManage) return row({ action: 'manage-subscription', icon: 'receipt', tint: 'gold', title: 'Manage subscription', value: d.line, chev: false });
    if (info.plan === 'premium') return row({ href: '#/more/account', icon: 'receipt', tint: 'gold', title: 'Subscription', value: d.line });
    return '';   // free plan: the Premium card at the top of this screen is the one place to upgrade
  }
  function landing(info) {
    const name = Store.state.settings.name; const email = Account.user ? Account.user.email : '';
    const known = Account.planKnown();
    return `<div class="preview-wrap sp sp-home">
      <div class="rows sp-me">
        <a class="row sp-profile" href="#/more/account" aria-label="Account details">
          <span class="account__avatar">${avatarInner(DM, name)}</span>
          <span class="row__text"><strong>${name ? esc(name) : 'Set up your profile'}</strong><small>${email ? esc(email) : (name ? 'Profile, photo and name' : 'Add your name for a personal greeting')}</small></span>
          ${known && Account.user ? `<span class="plan-tag">${esc(info.planLabel)}</span>` : ''}
          ${icon('chevron', 'row__chev')}
        </a>
        ${Account.user ? '' : row({ action: 'open-auth', attrs: ' data-mode="signin"', icon: 'lock', tint: 'blue', title: 'Sign in or create an account' })}
        ${Account.showUpsell() ? row({ action: 'open-premium', icon: 'sparkles', tint: 'gold', title: 'Hivora Premium', value: 'Try it', cls: 'row--premium' }) : ''}
        ${subscriptionRow(info)}
      </div>
      <p class="sync-line" role="status"><i class="sync-dot sync-dot--${esc(Account.user ? Account.syncState : 'local')}"></i>${esc(info.syncLine)}</p>

      ${Account.user ? '<div id="shareSection" class="sp-share"></div>' : ''}

      <label class="sp-search"><span class="sr-only">Search settings</span>${icon('search')}<input id="hubSearch" type="search" placeholder="Search settings" value="${esc(hub.q)}" autocomplete="off" enterkeyhint="search"></label>
      <div id="hubResults">${searchResults()}</div>

      ${group('Your Hivora', `
        ${row({ href: '#/money', icon: 'wallet', tint: 'green', title: 'Money', value: 'Early preview' })}
        ${row({ href: '#/assistant', icon: 'sparkles', tint: 'violet', title: 'Ask Hivora', value: Account.user ? '' : 'Sign in to chat' })}
        ${row({ href: '#/memory', icon: 'list', tint: 'violet', title: 'Memory', value: String(Store.state.memories.length) })}
        ${row({ href: '#/notifications', icon: 'bell', tint: 'red', title: 'Notification centre', badge: info.unread ? String(info.unread) : '' })}
        ${Account.user ? row({ href: '#/more/displays', icon: 'device', tint: 'blue', title: 'Paired displays', valueId: 'displaysCount', value: ' ' }) : ''}`)}

      ${group('Preferences', `${pageRow('appearance', { tint: 'blue' })}${pageRow('navigation', { tint: 'blue' })}${pageRow('notifications', { tint: 'orange' })}${pageRow('ai', { tint: 'cyan', icon: 'sun' })}`)}

      ${group('App settings', `${pageRow('privacy', { tint: 'grey' })}${pageRow('help', { tint: 'grey' })}
        ${info.standalone ? '' : row({ action: 'install-app', icon: 'device', tint: 'blue', title: 'Install Hivora', chev: false })}
        ${row({ action: 'check-updates', icon: 'repeat', tint: 'green', title: 'Check for updates', valueId: 'updateStatus', value: info.updateReady ? 'Update ready, tap' : `Version ${DM.APP.version}`, chev: false })}
        ${row({ action: 'export-data', icon: 'download', tint: 'green', title: 'Download a backup', chev: false })}`)}

      ${Account.user ? group('Security', `
        ${row({ action: 'change-password', icon: 'lock', tint: 'grey', title: 'Change password', chev: false })}
        ${row({ action: 'sign-out', icon: 'x', tint: 'grey', title: 'Sign out', chev: false })}
        ${row({ action: 'delete-account', icon: 'trash', title: 'Delete my account', danger: true, chev: false })}`) : ''}

      ${Account.user && admin.is ? group('Owner', pageRow('admin', { tint: 'violet' })) : ''}

      <p class="about"><strong>Hivora</strong><br>${esc(DM.APP.tagline)}<br>Version ${esc(DM.APP.version)} · Part ${esc(DM.APP.stage)}</p></div>`;
  }

  function subpage(p, info) {
    const meta = PAGES[p];
    return `<div class="preview-wrap sp"><div class="sp-head"><button type="button" class="icon-btn sp-back" data-action="hub-back" aria-label="Back to Settings">${icon('chevron')}</button><div><h2>${esc(meta.title)}</h2><p>${esc(meta.desc)}</p></div></div>
      <div class="sp-body" data-page="${p}">${content[p](info)}</div></div>`;
  }

  function draw() {
    const host = document.getElementById('view-more');
    if (!host || DM.route !== 'more') return;
    checkAdmin(Account.user ? Account.user.id : null, redraw);
    const info = DM.moreInfo(); const p = page();
    const scroll = window.scrollY;
    host.innerHTML = p ? subpage(p, info) : landing(info);
    if (!p && hub.q) { const i = document.getElementById('hubSearch'); if (i && document.activeElement !== i && hub.focus) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
    if (hub.keep) { window.scrollTo(0, scroll); hub.keep = false; }
    window.dispatchEvent(new CustomEvent('daymate:hub-drawn'));
  }

  function redraw() { if (DM.route === 'more') { hub.keep = true; draw(); } }

  DM.setMoreRenderer((host) => { if (host !== document.getElementById('view-more')) return false; draw(); return true; });
  window.addEventListener('hashchange', () => { if (DM.route === 'more') { hub.q = ''; draw(); window.scrollTo(0, 0); } });
  window.addEventListener('daymate:open-settings-page', (e) => { go(e.detail); });
  window.addEventListener('daymate:prefs', () => { if (DM.route === 'more') { hub.keep = true; draw(); } });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'hubSearch') { hub.q = e.target.value; hub.focus = true; const r = document.getElementById('hubResults'); if (r) r.innerHTML = searchResults(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'acctName') { Store.setSettings({ name: DM.helpers.cleanText(e.target.value, 30) }); DM.UI.toast('Name saved'); hub.keep = true; draw(); }
  });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-action="toggle-analytics"]')) setTimeout(() => { hub.keep = true; draw(); }, 50); });

  DM.registerActions({
    'admin-refresh': () => loadStats(redraw),
    'hub-back': () => { if (window.history.length > 1) window.history.back(); else go(''); },
    'hub-theme': (el) => { setThemePref(el.dataset.v); hub.keep = true; draw(); },
    'hub-pref': (el) => { const k = el.dataset.k; if (k) setPref(k, !getPref(k)); },
    'hub-memory-suggest': () => { const paused = Store.state.settings.memoryPaused !== false; Store.setSettings({ memoryPaused: !paused }); DM.UI.toast(paused ? 'Memory suggestions on. You approve each one.' : 'Memory suggestions off'); hub.keep = true; draw(); },
  });
}
