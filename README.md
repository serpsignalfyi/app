# SerpSignal Page Watcher

Get told when a competitor changes their title, meta description, headings, CTAs, pricing text or schema.

- **App:** https://app.serpsignal.fyi (index.html, app.css, app.js)
- **Checker:** `checker/` runs every hour on GitHub Actions (`.github/workflows/check.yml`). Each watched page is checked at most once a day; new pages within the hour.
- **Data:** Firebase (project serpsignal-78fca), collections `pw_watches`, `pw_changes`, `pw_users`. Rules in `firestore.rules`.
- **Checker identity:** `SerpSignalPageWatcher/1.0 (+https://serpsignal.fyi)`. Respects robots.txt.

The checker needs one GitHub secret, `FIREBASE_SERVICE_ACCOUNT`. Never commit that key.
