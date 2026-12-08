# Hivora launch checklist

Tick these off before promoting the app beyond a small beta.

## Must do
- [x] Pick the name: Hivora, made by Haycock Labs (was Orvane, and DayMate before that)
- [ ] Paste the Hivora wording into the Supabase Auth email templates (confirm sign-up, reset password, magic link, change email): Supabase dashboard → Authentication → Emails. The templates live there, not in this repo
- [ ] Redeploy the edge functions (`assistant`, `send-test-notification`) so the AI and the test push say Hivora
- [ ] Buy a domain (also needed for Resend and for AdSense), then follow **Moving to a custom domain** below
- [ ] Set up Resend (verify the domain, add SMTP in Supabase Auth, Hivora email templates for confirm / reset / magic link)
- [ ] Switch the Gemini key to paid billing in AI Studio, add a ~£5/month budget alert (privacy page already says paid terms apply once this happens, then update the "Important" paragraph in `privacy.html`)
- [ ] Test the whole money path on a fresh account: sign up, buy Premium with a real card, check it unlocks (and covers a connected partner), cancel, check it ends
- [ ] Confirm the contact address in the legal pages is one you read

## Soon after
- [ ] Soft launch to 10 to 20 trusted people for a week or two
- [ ] Short videos of the app in use
- [ ] Ads: apply to AdSense once there is a real domain (ads sit behind login, so approval is uncertain; AdMob in a native app is the other route)
- [ ] Instant push alerts for shared items (needs a new edge function)

## Decisions made
- Free: planner, tasks, reminders, shopping, household, wellbeing, Money overview/bills/income, partner sharing
- Premium (£2.99): no ads, Budget, Plan my week, more AI messages and lookahead, more reminders, covers a connected partner

## Moving to a custom domain
A new domain is a new *origin* to the browser (today the app lives at `https://nextgenlabsuk.github.io/orvane/app/`). Nothing stored per origin comes across on its own:

1. **Device storage.** Everything in localStorage stays behind: the `daymate:*` and `orvane:*` keys, including all data of people who use the app without an account, their theme, consent choices, background photo and the Supabase sign-in. Signed-in people only need to sign in again (their data syncs back); signed-out people would see an empty app.
   - Setting the custom domain on this same repo makes GitHub redirect the old address straight away, which leaves no chance to move anyone's data. Serve the new domain from a new site first, keep the old address running for a transition period with a "move your data" handoff (export from the old address, import on the new one, or a one-time page that sends it across with `postMessage`), and only then redirect.
   - Keep the storage key names as they are: the new site reads the same keys, so a handoff can copy them unchanged.
2. **Service worker.** Installed copies keep serving the cached app from the old address, offline too. Publish one last version at the old address whose service worker and page send people to the new domain.
3. **Installed app (manifest `id`).** `id` and `start_url` are relative, so on the new domain they resolve to a different URL, which makes it a different app. People must install it again, and the old home-screen icon keeps opening the old address. Keep the same folder layout (`/app/`) on the new domain so links and the Supabase redirect paths stay predictable.
4. **Push notifications.** Subscriptions belong to the old origin. Everyone has to turn notifications on again on the new domain, and the old rows in `push_subscriptions` keep sending to the old service worker (duplicate alerts) until they are removed. Clear them as part of the move, or have the old site unsubscribe.
5. **Supabase Auth.** Add the new domain to Site URL and Redirect URLs (keep the old ones during the transition) or email links and sign-in returns fail.
6. **RevenueCat / Stripe web purchases.** Update any success, cancel and manage-subscription return URLs.
7. **Hard-coded links.** `index.html` has the canonical, `og:url`, `og:image` and `twitter:image` links pointing at `nextgenlabsuk.github.io/orvane/` (and `tests/landing_test.js` checks them). Update both.
8. **Already fine.** Every file path is relative, the edge functions accept any origin, and `supabase.js` builds the sign-in redirect from the current address.
9. **Bonus.** Every GitHub Pages project under `nextgenlabsuk.github.io` shares one origin, and so one localStorage. Its own domain gives Hivora its own storage.
