/* Orvane — Part 2 entry point. Waits for the core app, then starts each feature module. */
import { initAuth } from './auth.js';
import { initMemory } from './memory.js';
import { initNotifications } from './notifications.js';
import { initConsent } from './consent.js';
import { initPlanner } from './planner.js';
import { initAssistant } from './assistant.js';
import { initBilling } from './billing.js';
import { initAds } from './ads.js';
import { initTheme } from './theme.js';
import { initLook } from './look.js';
import { initHomeWidgets } from './homewidgets.js';
import { initPageWidgets } from './pagewidgets.js';
import { initDashboard } from './dashboard.js';
import { initGlance } from './glance.js';
import { initWeather } from './weather.js';
import { initAppt } from './appt.js';
import { initSettingsHub } from './settings.js';
import { initDiag } from './diag.js';
import { initStart } from './start.js';
import { initWhatsNew } from './whatsnew.js';
import { initAvatar } from './avatar.js';
import { initQuickAdd } from './quickadd.js';
import { initShoplists } from './shoplists.js';
import { initShopping } from './shopping.js';
import { initSharing } from './sharing.js';
import { initIcsImport } from './ics-import.js';
import { initHousehold } from './household.js';
import { initMoney } from './money.js';
import { initOrb } from './orb.js';
import { initWellbeing } from './wellbeing.js';

const ready = () => (window.DAYMATE ? Promise.resolve(window.DAYMATE)
  : new Promise((resolve) => window.addEventListener('daymate:ready', () => resolve(window.DAYMATE), { once: true })));

ready().then((DM) => {
  try { initDiag(DM); } catch (err) { console.error('[DAYMATE] Diagnostics failed to start:', err); }
  try { initTheme(DM); } catch (err) { console.error('[DAYMATE] Appearance failed to start:', err); }
  try { initLook(DM); } catch (err) { console.error('[DAYMATE] Personalisation failed to start:', err); }
  try { initDashboard(DM); } catch (err) { console.error('[DAYMATE] Dashboard failed to start:', err); }
  try { initStart(DM); } catch (err) { console.error('[DAYMATE] First-run Home failed to start:', err); }
  try { initGlance(DM); } catch (err) { console.error('[DAYMATE] At a glance failed to start:', err); }
  try { initAppt(DM); } catch (err) { console.error('[DAYMATE] Appointment details failed to start:', err); }
  try { initWeather(DM); } catch (err) { console.error('[DAYMATE] Weather failed to start:', err); }
  try { initPlanner(DM); } catch (err) { console.error('[DAYMATE] Planner failed to start:', err); }
  try { initAssistant(DM); } catch (err) { console.error('[DAYMATE] Assistant failed to start:', err); }
  try { initBilling(DM); } catch (err) { console.error('[DAYMATE] Premium screen failed to start:', err); }
  try { initAds(DM); } catch (err) { console.error('[DAYMATE] Ads failed to start:', err); }
  try { initMemory(DM); } catch (err) { console.error('[DAYMATE] Memory failed to start:', err); }
  try { initNotifications(DM); } catch (err) { console.error('[DAYMATE] Notifications failed to start:', err); }
  try { initConsent(DM); } catch (err) { console.error('[DAYMATE] Privacy choices failed to start:', err); }
  try { initAvatar(DM); } catch (err) { console.error('[DAYMATE] Profile photo failed to start:', err); }
  try { initSettingsHub(DM); } catch (err) { console.error('[DAYMATE] Settings hub failed to start:', err); }
  try { initWellbeing(DM); } catch (err) { console.error('[DAYMATE] Wellbeing failed to start:', err); }
  try { initHousehold(DM); } catch (err) { console.error('[DAYMATE] Household failed to start:', err); }
  try { initOrb(DM); } catch (err) { console.error('[DAYMATE] Orb failed to start:', err); }
  try { initMoney(DM); } catch (err) { console.error('[DAYMATE] Money failed to start:', err); }
  try { initShopping(DM); } catch (err) { console.error('[DAYMATE] Shopping upgrade failed to start:', err); }
  try { initShoplists(DM); } catch (err) { console.error('[DAYMATE] Saved lists failed to start:', err); }
  try { initQuickAdd(DM); } catch (err) { console.error('[DAYMATE] Quick Add failed to start:', err); }
  try { initHomeWidgets(DM); } catch (err) { console.error('[DAYMATE] Home dashboard layout failed to start:', err); }
  try { initPageWidgets(DM); } catch (err) { console.error('[DAYMATE] Page layouts failed to start:', err); }
  try { initWhatsNew(DM); } catch (err) { console.error('[DAYMATE] What\u2019s new failed to start:', err); }
  try { initIcsImport(DM); } catch (err) { console.error('[DAYMATE] Calendar import failed to start:', err); }
  try { initSharing(DM); } catch (err) { console.error('[DAYMATE] Sharing failed to start:', err); }
  try { initAuth(DM); } catch (err) { console.error('[DAYMATE] Accounts failed to start:', err); }
}).catch((err) => console.error('[DAYMATE] Part 2 failed to start:', err));
