// Preloaded by tests/run-all.mjs (node --require). Freezes the clock for the test process AND for every browser
// context a test creates through Playwright, without editing each test file.
// Opt out for one run with HIVORA_REAL_CLOCK=1 (ORVANE_REAL_CLOCK=1 still works).
'use strict';
if (!process.env.HIVORA_REAL_CLOCK && !process.env.ORVANE_REAL_CLOCK) {
  const { freezeNode, freezeBrowser } = require('./clock.js');
  freezeNode();
  try {
    const pw = require('playwright');
    const wrapBrowser = (browser) => {
      if (!browser || browser.__orvaneClock) return browser;
      browser.__orvaneClock = true;
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...a) => { const ctx = await newContext(...a); await freezeBrowser(ctx); return ctx; };
      return browser;
    };
    for (const type of [pw.chromium, pw.firefox, pw.webkit]) {
      if (!type) continue;
      const launch = type.launch.bind(type);
      type.launch = async (...a) => wrapBrowser(await launch(...a));
    }
  } catch (_) { /* tests that never use Playwright simply get the Node clock */ }
}
