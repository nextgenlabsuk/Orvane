/* Hivora — Part 2 entry point. Waits for the core app, then starts each feature module. */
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
import { initDisplays } from './displays.js';
import { initDisplayMoney } from './display-money.js';
import { initMeals } from './meals.js';
import { initHelpers } from './helpers.js';
import { initIcsImport } from './ics-import.js';
import { initHousehold } from './household.js';
import { initMoney } from './money.js';
import { initOrb } from './orb.js';
import { initNavMenu } from './navmenu.js';
import { initWellbeing } from './wellbeing.js';
import { initFeedbackFoot } from './feedbackfoot.js';

const ready = () => (window.DAYMATE ? Promise.resolve(window.DAYMATE)
  : new Promise((resolve) => window.addEventListener('daymate:ready', () => resolve(window.DAYMATE), { once: true })));

ready().then((DM) => {
  try { initDiag(DM); } catch (err) { console.error('[Hivora] Diagnostics failed to start:', err); }
  try { initTheme(DM); } catch (err) { console.error('[Hivora] Appearance failed to start:', err); }
  try { initLook(DM); } catch (err) { console.error('[Hivora] Personalisation failed to start:', err); }
  try { initDashboard(DM); } catch (err) { console.error('[Hivora] Dashboard failed to start:', err); }
  try { initStart(DM); } catch (err) { console.error('[Hivora] First-run Home failed to start:', err); }
  try { initGlance(DM); } catch (err) { console.error('[Hivora] At a glance failed to start:', err); }
  try { initAppt(DM); } catch (err) { console.error('[Hivora] Appointment details failed to start:', err); }
  try { initWeather(DM); } catch (err) { console.error('[Hivora] Weather failed to start:', err); }
  try { initPlanner(DM); } catch (err) { console.error('[Hivora] Planner failed to start:', err); }
  try { initAssistant(DM); } catch (err) { console.error('[Hivora] Assistant failed to start:', err); }
  try { initBilling(DM); } catch (err) { console.error('[Hivora] Premium screen failed to start:', err); }
  try { initAds(DM); } catch (err) { console.error('[Hivora] Ads failed to start:', err); }
  try { initMemory(DM); } catch (err) { console.error('[Hivora] Memory failed to start:', err); }
  try { initNotifications(DM); } catch (err) { console.error('[Hivora] Notifications failed to start:', err); }
  try { initConsent(DM); } catch (err) { console.error('[Hivora] Privacy choices failed to start:', err); }
  try { initAvatar(DM); } catch (err) { console.error('[Hivora] Profile photo failed to start:', err); }
  try { initSettingsHub(DM); } catch (err) { console.error('[Hivora] Settings hub failed to start:', err); }
  try { initWellbeing(DM); } catch (err) { console.error('[Hivora] Wellbeing failed to start:', err); }
  try { initFeedbackFoot(DM); } catch (err) { console.error('[Hivora] Feedback strip failed to start:', err); }
  try { initHousehold(DM); } catch (err) { console.error('[Hivora] Household failed to start:', err); }
  try { initOrb(DM); } catch (err) { console.error('[Hivora] Orb failed to start:', err); }
  try { initNavMenu(DM); } catch (err) { console.error('[Hivora] Menu failed to start:', err); }
  try { initMoney(DM); } catch (err) { console.error('[Hivora] Money failed to start:', err); }
  try { initShopping(DM); } catch (err) { console.error('[Hivora] Shopping upgrade failed to start:', err); }
  try { initShoplists(DM); } catch (err) { console.error('[Hivora] Saved lists failed to start:', err); }
  try { initQuickAdd(DM); } catch (err) { console.error('[Hivora] Quick Add failed to start:', err); }
  try { initHomeWidgets(DM); } catch (err) { console.error('[Hivora] Home dashboard layout failed to start:', err); }
  try { initPageWidgets(DM); } catch (err) { console.error('[Hivora] Page layouts failed to start:', err); }
  try { initWhatsNew(DM); } catch (err) { console.error('[Hivora] What\u2019s new failed to start:', err); }
  try { initIcsImport(DM); } catch (err) { console.error('[Hivora] Calendar import failed to start:', err); }
  try { initSharing(DM); } catch (err) { console.error('[Hivora] Sharing failed to start:', err); }
  try { initDisplays(DM); } catch (err) { console.error('[Hivora] Kitchen displays failed to start:', err); }
  try { initDisplayMoney(DM); } catch (err) { console.error('[Hivora] Money on the display failed to start:', err); }
  try { initMeals(DM); } catch (err) { console.error('[Hivora] Meal planner failed to start:', err); }
  try { initHelpers(DM); } catch (err) { console.error('[Hivora] Little Helpers failed to start:', err); }
  try { initAuth(DM); } catch (err) { console.error('[Hivora] Accounts failed to start:', err); }
}).catch((err) => console.error('[Hivora] Part 2 failed to start:', err));
