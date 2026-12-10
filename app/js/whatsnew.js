// "What's new": after an update, show a short summary once. Also the single list shown in Settings > Help & About.
// To add a release: put a new entry FIRST in NOTES (version must equal APP.version) with 1-3 short plain lines.
export const NOTES = [
  { v: '0.65.0', title: 'Medium or Large, your choice', lines: ['Every Home widget can now be Medium or Large. Medium is the same widget, shorter, with the first 3 items and “+ more”.', 'Half-width widgets fit properly now. The schedule no longer overlaps or spills its map buttons.'] },
  { v: '0.64.1', title: 'Rounded widgets are back', lines: ['Home widgets are back to their rounded shape. The hexagons stay on the tiles, icons, date and progress ring.'] },
  { v: '0.64.0', title: 'Home goes hexagonal', lines: ['Home widgets now have hexagon ends, and the glance tiles at the top are hexagons that sit together like a honeycomb.', 'Hexagons also shape the date badge, the progress ring and the icons, to match the Hivora logo.'] },
  { v: '0.63.0', title: 'The Hive collection', lines: ['Four new free themes in Settings › Personalisation: Classic Golden Hive, Forest & Sage, Amethyst Dusk and Nordic Sand & Ochre.', 'Each has light and dark versions, honey-gold highlights and a soft honeycomb pattern on the Today cards.'] },
  { v: '0.62.0', title: 'Kids’ jobs on the kitchen display', lines: ['Little Helpers on the kitchen display is bigger and shows each child’s jobs for today.', 'Tap a job to tick it off with the parent PIN. It earns a star. Chores takes a little less room.'] },
  { v: '0.61.0', title: 'Your day at a glance', lines: ['New Today card on Home: your day at a glance.', 'Bills due, what’s on, tasks, tea tonight, the shopping list and the kids’ stars. Tap a line to go straight there.'] },
  { v: '0.60.0', title: 'Star charts on the kitchen display', lines: ['Little Helpers now shows on your kitchen display: each child’s stars this week, their goal and prize.', 'Tap Star to give one for a reason or a job. A grown-up types the parent PIN, the same one as the Money button.'] },
  { v: '0.59.0', title: 'Spare first', lines: ['With a budget set, Money and the kitchen display lead with Spare after budget, and say how far above or below your plan you are.', 'Nothing logged yet? Hivora says so, so a low Spare isn’t a surprise.'] },
  { v: '0.58.0', title: 'Little Helpers star chart', lines: ['New Helpers tab in Household: a weekly star chart for your kids, with daily jobs, a goal and a prize.', 'Premium adds a pocket money jar and past weeks. Stars are never taken away.'] },
  { v: '0.57.0', title: 'Direct debit on every bill', lines: ['Edit any bill to add its amount and tick Paid by direct debit. It then ticks itself off as paid on the due date.'] },
  { v: '0.56.0', title: 'Money on the kitchen display, behind a PIN', lines: ['Turn it on in Settings › Paired displays with a 4-number PIN.', 'Your display gets a locked Money button: Money in, Bills, Spending, Left and Spare for this month. It locks itself again after a minute.'] },
  { v: '0.55.0', title: 'Spare after budget', lines: ['Money › Overview now shows what’s really spare once every budget is used, not just what’s left after bills.'] },
  { v: '0.54.0', title: 'Budget you can trust', lines: ['Each budget now shows bills still due, so Left is what you can really spend.', 'Tap What’s in it under a category to see every bill and spend that makes it up.', 'See roughly how much a day you have left for food, fun and more.'] },
  { v: '0.53.0', title: 'Bills in the right budget', lines: ['Give each bill a budget category, like Transport for car insurance or Fun for Netflix.', 'When you mark it paid, it counts towards that budget instead of always going under Bills.'] },
  { v: '0.52.0', title: 'Bills between paydays', lines: ['Bills now shows one pay month at a time, with arrows. Nothing before payday or after the next one.', 'Unpaid bills from last month sit in one line you can tap, and aren’t counted.', 'Set the day your month ends, or change the dates for a month when payday moves.'] },
  { v: '0.51.0', title: 'Ingredients under each meal', lines: ['Household › Meals now lists what you need under breakfast, lunch and dinner, and ticks the ones already on the list.'] },
  { v: '0.50.0', title: 'Money adds up', lines: ['Regular bills you added with their next date now count the payment you made earlier in the month, so Left and Safe to spend take them off.'] },
  { v: '0.49.0', title: 'Kitchen display fits your screen', lines: ['The kitchen display now shrinks itself to fit laptops and smaller screens, so nothing gets cut off.', 'New Compact text size, and a smaller clock on short screens.', 'New Clock button on the display: just a dim clock to save power. Tap it to wake.'] },
  { v: '0.48.0', title: 'Money: quicker and self-ticking', lines: ['Add a bill and its amount in one go, with quick picks like Council tax, Energy and Phone.', 'Tick Paid by direct debit and a bill marks itself paid on its due date.', 'New to Money? A 3-step setup and a How Money works guide show you what to add.'] },
  { v: '0.47.0', title: 'Money: safe to spend', lines: ['Money now shows what’s safe to spend until payday, and how much that is per day.', 'New Timeline: your pay and bills in date order, with what’s left after each one.'] },
  { v: '0.46.3', title: 'Password reset fix', lines: ['Fixed Save new password failing after opening a reset link while an older Hivora tab was open.'] },
  { v: '0.46.2', title: 'Reset links that just work', lines: ['Password reset and sign-up links now work wherever you open them, even inside the Gmail app.'] },
  { v: '0.46.1', title: 'Clearer password reset', lines: ['Asked for a reset link twice in a row? Hivora now tells you how long to wait instead of saying something went wrong.', 'The free plan now includes 3 AI messages a day. Premium still gets 15.'] },
  { v: '0.46.0', title: 'Household, tidied into tabs', lines: ['Household now has tabs: Overview, Meals, Shopping, Chores and Notes. It remembers the one you used last.', 'The shopping list has its own tab, and Overview shows tonight’s meal at a glance.'] },
  { v: '0.45.0', title: 'Bigger, roomier display', lines: ['Kitchen display: choose Smaller, Normal or Bigger text (Theme button). Smaller fits more on.', 'Tomorrow’s dinner is easier to read, and ingredients get one box each with a + to add the next.'] },
  { v: '0.44.0', title: 'Meal planner', lines: ['Plan breakfast, lunch and dinner for the week on Household › Meals, shared with your partner.', 'Premium: save ingredients with a meal and add what you need to the shopping list in one tap.', 'The kitchen display now shows today’s meals and tomorrow’s dinner.'] },
  { v: '0.43.0', title: 'Kitchen display: tidy list, rich themes', lines: ['Remove shopping items from the kitchen display with the ×, or clear everything you’ve already got in one go.', 'Six rich themes for the kitchen display: Graphite & Gold, Velvet, Emerald, Deep Ocean, Champagne and Sage.'] },
  { v: '0.42.0', title: 'Kitchen display: calmer and smarter', lines: ['The whole shopping list on the display: tap an item when you’ve got it, tap again if you need it.', 'A calmer look, changes from your phone within seconds, a night clock, and it keeps working offline.', 'The kitchen display is now part of Premium (a Premium partner covers you too).'] },
  { v: '0.41.0', title: 'Kitchen display: pair it, add to it', lines: ['Pair a kitchen display with a code from your phone. No password on the display.', 'Add shopping and calendar items right from the display.'] },
  { v: '0.40.0', title: 'Kitchen display: your real day', lines: ['The kitchen display now shows your real chores, shopping list and plans, and ticking a chore there saves it.'] },
  { v: '0.39.1', title: 'Small fixes', lines: ['New pages now open properly even on devices that still have an older copy of Hivora saved.'] },
  { v: '0.39.0', title: 'Coming soon: Kitchen display', lines: ['Behind the scenes: the first look at a full-screen kitchen display for the whole household. More soon.'] },
  { v: '0.38.3', title: 'Typo-proof sign-up', lines: ['Mistype gmail.com or hotmail.co.uk when signing up and Hivora asks “Did you mean…?” so your email arrives.'] },
  { v: '0.38.2', title: 'Tidier sharing', lines: ['Share with a partner is now one small card with a switch. Turning it off asks first, and you can cancel.', 'Fixed the Subscription row in Settings, where the title covered your plan.'] },
  { v: '0.38.1', title: 'Neater Settings', lines: ['Settings rows are smaller and closer together, so more fits on one screen.'] },
  { v: '0.38.0', title: 'Your way around', lines: ['New: pick how you get around. Keep the Orb, or switch to a ☰ Menu in Settings › Navigation.', 'Settings is tidier: grouped like your iPhone’s, one line per setting.'] },
  { v: '0.37.3', title: 'Feedback, your way', lines: ['Send feedback and Report a problem now let you pick Gmail, another email app, or just copy our address.', 'Each email starts with a few quick questions, so you know what to write.'] },
  { v: '0.37.2', title: 'Tell us what you think', lines: ['Every page now ends with Send feedback and Report a problem buttons, so ideas and bugs are one tap away.'] },
  { v: '0.37.1', title: 'See what you type', lines: ['On iPhone the keyboard no longer covers the box you’re typing in, like your email when signing in.'] },
  { v: '0.37.0', title: 'A brighter Hivora', lines: ['Deep navy and electric blue, and every theme is more colourful. Miss the old look? Pick Jade.', 'Themes come in groups with a live preview. Warm and Bold themes are part of Premium.', 'A new honeycomb icon, plus new backgrounds (Honeycomb, Night sky, Winter) and starter layouts for Home.'] },
  { v: '0.36.0', title: 'Orvane is now Hivora', lines: ['Same app, new name: Hivora, made by Haycock Labs.', 'Your data, settings and themes are just as you left them.'] },
  { v: '0.35.1', title: 'Clearer widget sizes', lines: ['Resizing a widget now only offers sizes that look different on your screen.', 'If a widget has just one size on your phone, there’s no Resize option for it.'] },
  { v: '0.35.0', title: 'Arrange every page your way', lines: ['Press and hold any widget on Home to resize, move or hide it.', 'Put small widgets side by side, make list widgets tall, and drag widgets where you want them.', 'Planner, Money, Wellbeing and Household can be rearranged the same way.'] },
  { v: '0.34.3', title: 'Behind the scenes', lines: ['Small improvements to help Hivora run smoothly. Nothing changes for you.'] },
  { v: '0.34.2', title: 'Mark paid', lines: ['Each bill now has a clear Mark paid button under its amount. Paid bills show a tick and an Undo.'] },
  { v: '0.34.1', title: 'This month’s pay counts', lines: ['Added your pay with your next pay date? The payment just before it now counts too, so the money month you’re in shows what’s left.'] },
  { v: '0.34.0', title: 'Paid bills and payday months', lines: ['Bills now have a clear Paid button, and you can mark every overdue bill as paid in one tap.', 'Paid monthly? Set your payday in Money and each month runs payday to payday, like 14 Dec to 13 Jan.'] },
  { v: '0.33.0', title: 'A yearly Premium plan', lines: ['Premium is now £2.99 a month or £24.99 a year, and the yearly plan starts with 7 days free.', 'Bought on the web? Manage subscription now opens a page where you can cancel straight away.', 'Clearer privacy policy and terms.'] },
  { v: '0.32.1', title: 'Back up your data', lines: ['Without an account, Home now reminds you your data is only on this phone, with a one-tap way to sign up.'] },
  { v: '0.32.0', title: 'One Premium for you both', lines: ['If either of you has Premium, you both get it while you are connected.', 'Orvane is now the name everywhere, including the website and legal pages.'] },
  { v: '0.31.0', title: 'Share your pay', lines: ['Share a pay item, like wages or benefits, with your partner. Switch on Share when you add or edit it.', 'Spending and budgets stay private.'] },
  { v: '0.30.1', title: 'Told when something is shared', lines: ['When your partner shares an event or bill with you, you now get an alert in your inbox.'] },
  { v: '0.30.0', title: 'Share events and bills', lines: ['Share a calendar event or a bill with your partner. Switch on Share when you add or edit it.', 'They can tick it off, and the amount you give a shared bill is shared too.'] },
  { v: '0.29.2', title: 'Shared things stay shared', lines: ['After closing and reopening the app, shared items still show whose they are.'] },
  { v: '0.29.1', title: 'A dot for shared things, and ticking appointments', lines: ['A small dot now marks shopping items, chores, dates and notes you share with your partner.', 'Green is something you added. Blue is something they added.', 'Appointments now have a tick, so past ones no longer sit there overdue.'] },
  { v: '0.29.0', title: 'Import a calendar', lines: ['Bring events in from Google, Apple or Outlook calendar with an .ics file.', 'Find it in Settings under Privacy & Data. You see a preview before anything is added.'] },
  { v: '0.28.0', title: 'Share your household too', lines: ['Household chores, key dates and notes are now shared with your partner, like the shopping list.', 'Money, your planner and everything else stay private.'] },
  { v: '0.27.1', title: 'Sharing is on the Settings screen', lines: ['Share with a partner now sits near the top of Settings instead of inside the profile sheet.'] },
  { v: '0.27.0', title: 'Share your shopping list', lines: ['Invite a partner with a one-time code and share one shopping list. You both add, tick off and remove items.', 'Find it in Settings under Share with a partner. Your other lists and notes stay private.'] },
  { v: '0.26.14', title: 'Repeating bills keep their amount', lines: ['When a bill repeats, the next payment now copies the amount from the last one, so you only enter it once.', 'Fixed a repeating bill being counted twice in the month.'] },
  { v: '0.26.13', title: 'Money now syncs to every device', lines: ['Pay, bill amounts and budgets you added on one device now appear on your other devices too.'] },
  { v: '0.26.12', title: 'Repeating bills add up', lines: ['Bills that repeat weekly, monthly or yearly now count in every month on the Money Overview and Bills tab.'] },
  { v: '0.26.11', title: 'A new way to get around', lines: ['The bottom bar is now one glowing orb. Tap it and every page, plus Add, fans out around it.', 'Money now has its own spot in the menu.'] },
  { v: '0.26.10', title: 'Money: pay and the month at a glance', lines: ['New Income tab: add wages, benefits or any money coming in, and Hivora works out when it lands each month.', 'New Overview tab: money in, bills and spending, and what is left at the end of the month.'] },
  { v: '0.26.9', title: 'Money: budget (Premium)', lines: ['Set a monthly budget per category, log spending in two taps and see what is left.', 'Paid bills with an amount count towards your Bills budget.'] },
  { v: '0.26.8', title: 'Money: your bills', lines: ['The Money page now shows your bills in one place: overdue, due soon, later and paid.', 'Add an optional amount to any bill to see what is left to pay this month.'] },
  { v: '0.26.7', title: 'Plan my week', lines: ['Premium: ask Hivora AI to look over your week, spot clashes and suggest where tasks could go.'] },
  { v: '0.26.6', title: 'More control of your data', lines: ['New "Where your data lives" summary in Privacy & Data.', 'You can now delete all your AI chats in one go.'] },
  { v: '0.26.5', title: 'Roomier and softer', lines: ['More breathing room between cards and lists, and refreshed icons.'] },
  { v: '0.26.4', title: 'Friendlier empty screens', lines: ['Empty lists now show a small picture and a clear next step instead of a blank box.'] },
  { v: '0.26.3', title: 'A proper opening screen', lines: ['Hivora now shows its logo while it opens, then fades into your day.'] },
  { v: '0.26.2', title: 'Brighter themes and your own photo', lines: ['Five bold new themes: Electric Blue, Berry Pop, Tropical, Ember and Citrus.', 'Use your own photo as the background (Settings › Personalisation). It stays on your phone only.'] },
  { v: '0.26.1', title: 'Simpler Settings', lines: ['Settings has fewer pages: AI & Weather and Privacy & Data now sit together.', 'Everything is still there, and search finds it.'] },
  { v: '0.26.0', title: 'Feedback and update notes', lines: ['A short "What’s new" note now appears after each update.', 'Send feedback and Report a problem go straight to the Hivora team.'] },
  { v: '0.25.3', title: 'An AI you can trust', lines: ['Hivora AI now tells you when it couldn’t do part of a request.', 'Moving several things at once is shown as one card and always waits for your tap.', 'If the AI can only see part of your planner, it says so.'] },
  { v: '0.25', title: 'A calmer, premium look', lines: ['Cleaner Home, new themes and a steadier first-run experience.'] },
  { v: '0.22', title: 'Appointment letters', lines: ['Paste an appointment letter or text and Hivora AI fills in the details for you to check.'] },
  { v: '0.9', title: 'Settings and weather', lines: ['Settings hub, weather on Home, Google and Apple Maps buttons for appointments.'] },
  { v: '0.8', title: 'Location and weather', lines: ['Location & weather settings (postcode or town). Hivora AI can answer weather questions.'] },
  { v: '0.7', title: 'AI memory (Premium)', lines: ['Memory suggestions you approve before anything is saved.'] },
  { v: '0.6', title: 'AI that can act', lines: ['Hivora AI can add, move, tick off and delete things, with confirmation and Undo.'] },
  { v: '0.5', title: 'Premium', lines: ['Premium subscriptions, daily limits and morning briefing notifications.'] },
];
export const SEEN_KEY = 'orvane:seenVersion';
const store = {
  get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* ignore */ } },
};

/** What to do on this open: 'first' (brand new: record silently), 'same', or 'updated' (show the note for `current`). */
export function decide(seen, current) {
  if (!seen) return 'first';
  return seen === current ? 'same' : 'updated';
}
export const noteFor = (v) => NOTES.find((n) => n.v === v) || null;

export function initWhatsNew(DM) {
  const { esc } = DM.helpers;
  const current = DM.APP.version;
  const mode = decide(store.get(SEEN_KEY), current);
  if (mode === 'same') return;
  if (mode === 'first') { store.set(SEEN_KEY, current); return; }
  const note = noteFor(current);
  if (!note) { store.set(SEEN_KEY, current); return; }          // no note written for this build: say nothing
  const t0 = Date.now();
  const wait = setInterval(() => {
    // Never fight the welcome sheet, another open sheet or the privacy banner: wait (give up after 20 s; try again next open).
    if (Date.now() - t0 > 20000) { clearInterval(wait); return; }
    if (Date.now() - t0 < 2500 || document.querySelector('.modal.is-open') || document.querySelector('#consentBanner')) return;
    clearInterval(wait);
    store.set(SEEN_KEY, current);
    const el = document.createElement('section');
    el.id = 'whatsNew'; el.className = 'consent whatsnew'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'What’s new');
    el.innerHTML = `<h2>Updated to ${esc(current)}: ${esc(note.title)}</h2>
      <ul class="whatsnew__list">${note.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="consent__btns"><button type="button" class="btn btn--primary" data-whatsnew="close">Got it</button></div>`;
    el.addEventListener('click', (e) => { if (e.target.closest('[data-whatsnew]')) el.remove(); });
    document.body.appendChild(el);
  }, 500);
}
