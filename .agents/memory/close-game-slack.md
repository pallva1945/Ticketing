---
name: Close game → Slack report
description: Decisions behind the server-side Ticketing Game report posted to Slack when the sheet closes a game.
---
- No shared password: authorisation = the game is listed in the sheet's "Partite chiuse" tab. **Why:** user found a secret "too complicated".
- Read sheet tabs through BigQuery query jobs with a temporary external table definition (Drive scope), never the Sheets API. **Why:** the Sheets API is disabled in the service account's project and the user does not want to enable anything in Google Cloud.
- A missing tab returns "Unable to parse range" from BigQuery; treat as an empty tab.
- The closed game must come from the live sheet (`extended_db`); never fall back to `extended_db_final` for it.
- Report goes to #ticketing and #elt by default; a game counts as sent only when every channel succeeded; retries post only failed channels.
- Server PDFs embed the crest and an Arial-metric font (Nix Chromium only has DejaVu; the browser print uses Helvetica/Arial).
- Do not trigger the scheduled queries from the app (would change BigQuery; user rule).
**How to apply:** any change to the Ticketing Game report HTML must keep the server render at 2 A4 pages (`npm run check:close-game`).
