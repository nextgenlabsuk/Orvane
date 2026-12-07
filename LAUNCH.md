# Orvane launch checklist

Tick these off before promoting the app beyond a small beta.

## Must do
- [ ] Pick the name/URL and rename the repo to `orvane` (then update Supabase redirect URLs, RevenueCat, canonical/og links, legal links; add a redirect stub at the old `daymate-` address)
- [ ] Buy a domain (also needed for Resend and for AdSense)
- [ ] Set up Resend (verify the domain, add SMTP in Supabase Auth, Orvane email templates for confirm / reset / magic link)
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
