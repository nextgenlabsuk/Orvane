// Shared frozen clock for tests. CommonJS so both the Node tests and the Playwright tests can load it.
//
// Why: many tests build "today", "tomorrow" or "23:30 tonight" from the real clock, so they passed or failed
// depending on the time of day (and on the date drifting past hard-coded dates). Every test now starts at the same
// moment: FROZEN_ISO. Time still flows from there (timers and debounces behave normally), it just starts in the same place.
//
// Used automatically by tests/run-all.mjs through tests/lib/freeze.cjs (node --require). Test files do not need to
// import anything. To use it by hand: node -r ./tests/lib/freeze.cjs tests/some_test.js
'use strict';

// Wednesday 2 Dec 2026, midday, UK time. Midday keeps every "later today" and "earlier today" case on the same day.
const FROZEN_ISO = '2026-12-02T12:00:00';
const FROZEN_TZ = 'Europe/London';

/** The frozen start as a Date. The ISO string has no zone, so it is read in the process time zone (set to FROZEN_TZ). */
function frozenStart() { return new REAL_DATE(FROZEN_ISO); }

const REAL_DATE = globalThis.Date.__real || globalThis.Date;
const FROZEN_MS = new REAL_DATE(FROZEN_ISO).getTime();
/** How far the real clock is behind the frozen one right now. Both Node and the browser use the same number. */
const offsetNow = () => FROZEN_MS - REAL_DATE.now();

/** Replace Date in this Node process so `new Date()` and `Date.now()` start at FROZEN_ISO and keep moving. */
function freezeNode(globalObj = globalThis) {
  if (globalObj.Date.__hivoraFrozen) return;
  const RealDate = globalObj.Date;
  const offset = offsetNow();
  class FrozenDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args); }
    static now() { return RealDate.now() + offset; }
  }
  FrozenDate.__hivoraFrozen = true; FrozenDate.__real = RealDate;
  globalObj.Date = FrozenDate;
}

/**
 * Give a Playwright context (or page) the same frozen start. Done with an init script rather than Playwright's own
 * clock so timers, debounces and waits keep running normally; only the date and time the page reads are shifted.
 * The offset is fixed when the context is made, so time stays consistent across reloads and new pages.
 */
async function freezeBrowser(target) {
  if (!target || typeof target.addInitScript !== 'function') return;
  await target.addInitScript((offset) => {
    if (window.Date.__hivoraFrozen) return;
    const RealDate = window.Date;
    class FrozenDate extends RealDate {
      constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a); }
      static now() { return RealDate.now() + offset; }
    }
    FrozenDate.__hivoraFrozen = true;
    window.Date = FrozenDate;
  }, offsetNow());
}

module.exports = { FROZEN_ISO, FROZEN_TZ, frozenStart, freezeNode, freezeBrowser };
