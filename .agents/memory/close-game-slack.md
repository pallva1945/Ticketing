---
name: Close game → Slack report
description: Decisions behind the server-side Ticketing Game report posted to Slack when the sheet closes a game.
---
- The closed game must come from the live sheet (`extended_db`); never fall back to `extended_db_final` for it.
  **Why:** user rule "never build the report on stale data for the closed game".
- Reading the external Sheets table needs the sheet shared (Viewer) with the service account AND the Drive scope; until shared, BigQuery says "Permission denied while getting Drive credentials".
- Server PDFs must embed the crest and an Arial-metric font: the browser print falls back to Helvetica/Arial (Inter is never loaded in the print window); Nix Chromium only has DejaVu.
- Do not trigger the scheduled queries from the app (would change BigQuery; user rule).
**How to apply:** any change to the Ticketing Game report HTML must keep the server render at 2 A4 pages (`npm run check:close-game`).
