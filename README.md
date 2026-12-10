# Mes candidatures (job application tracker)

A job-application tracker that reads your recruiting emails for you. It is a Google Apps Script web app with no server and no database: everything runs on your own Google account. The interface is in French.

- **Replies.** It reads recruiting emails (acknowledgements, rejections, interviews, offers, action requests) and proposes updates. Nothing is saved until you confirm it.
- **Job offers.** It picks offers that match your criteria out of your job alerts (LinkedIn, Indeed, Welcome to the Jungle, HelloWork, Glassdoor…).
- **Reminders.** An evening email if the daily goal isn't met, with the best offers and follow-ups to send.
- **Calendar.** A confirmed interview with a date is added to Google Calendar.
- **Multi-user.** One link, separate data: each user has their own Google Sheet in their own Drive and their own Gemini key.

## How it works

A filtering funnel sorts emails **without AI** whenever possible: a targeted Gmail query, sender and subject rules, text scoring, and deterministic extraction of company and role. Only ambiguous emails go to Gemini, in batches of 5 to 8. Links never go through the AI. During the first 7 days (trial period), the app only observes, changes nothing, and fills a "Echantillons" tab so its decisions can be checked.

## Documentation

- Deployment, adding users, updating without changing the URL, tests, step-by-step guide for a new user: [README-webapp.md](README-webapp.md) (French).
- French overview: [README-fr.md](README-fr.md).
- Changes per version: [CHANGELOG.md](CHANGELOG.md).

## Quick start

1. **Install**: `npm install -g @google/clasp`, `clasp login`, copy `.clasp.json.example` to `.clasp.json` with your script ID, then `clasp push -f`.
2. **Deploy**: in the Apps Script editor, add the `UTILISATEURS_AUTORISES` script property, then Deploy > New deployment > Web app (execute as the user accessing the app, access: anyone with a Google account). To update without changing the URL: `clasp deploy -i <deployment ID>`.
3. **Add a user**: Settings > "Accès à l'app (administrateur)" in the app, then send them the link.
4. **Settings**: everything is set in the app (Settings screen); see section 10 of [README-webapp.md](README-webapp.md). Rollback to a previous version with the same URL: section 11.

## Code layout

- `src/` – the Apps Script project, pushed with `clasp` (`rootDir: src`).
- `tests/` – Node tests (`node tests/run-tests.js`), anonymised email fixtures, and a local UI preview (`node tests/ui/apercu.js`).
- `docs/maquettes/` – UI mockups.

MIT License.
