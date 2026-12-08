# Hivora

**Your Life, Better Organised.** — Less forgetting. Less stress. More time for life.

Part 2: a mobile-first, installable web app built with plain HTML, CSS and JavaScript. Works fully offline and signed-out (data in localStorage). Optionally add accounts, cloud sync, memory and phone notifications with Supabase: see **[SETUP.md](SETUP.md)**. No build step.

## Run locally

Service workers need `http://localhost` (not `file://`), so serve the folder:

```bash
cd orvane   # the repository folder
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy to GitHub Pages

1. Push this folder's contents to a GitHub repository (files at the repo root).
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Visit `https://<your-username>.github.io/<repo-name>/`.

Every path in the project is relative, so it works under a repo sub-path.

**Each time you deploy changes**, bump the version in BOTH `app/app.js` (`version`) and `app/service-worker.js` (`VERSION`) so installed copies update. `npm test` checks they match. See SETUP.md → “Releasing safely”.

**Website and app:** visitors land on `/` (the website). The app lives at `/app/` and is closed until someone signs in (`requireLogin` in `app/js/config.js`; set it to `false` only for local testing). Only the app has a manifest, so only the app is installable.

## Structure

```
index.html          Public landing page (the website visitors see)
site/               Landing page styles, script, screenshots, social image
privacy.html terms.html   Legal pages (shared by the site and the app)
service-worker.js   Retired bridge: removes the old root worker from existing installs
app/                The installed app (start_url and scope are /app/)
  index.html          App shell, log-in gate, sheets and markup
  styles.css          Design system and layout
  app.js              Core: Config · Utils · Store · Entitlements · UI · Renderers · Flows · Router
  js/                 ES modules (plug in through window.Hivora)
    config.js           Public settings (Supabase URL + anon key, VAPID key, requireLogin)
    supabase.js · auth.js · sync.js · migration.js · mapping.js · schedule.js
    notifications.js · push.js · memory.js · billing.js · ads.js · assistant.js …
  manifest.json       PWA manifest
  service-worker.js   Offline app shell + push handlers (scope /app/)
  assets/ icons/      Logo and app icons
supabase/           SQL migration, RLS tests, Edge Functions, scheduler example
scripts/            VAPID key generator
tests/              Node / Playwright tests
```

## Where later stages plug in

- **Stripe:** write `entitlements` from a verified webhook (see SETUP.md). The app only displays the plan; the database enforces it.
- **AI memory:** see "Future AI memory" in SETUP.md.
- **Feature catalogue:** `FEATURES` in `app.js` lists every Free/Premium feature.
