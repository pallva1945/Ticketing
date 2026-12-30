---
name: Ticketing board report conventions
description: Agreed meaning of the Italian 2-page Ticketing "Download report" (YTD / Mese / Gara) and what must not come from the ticket office's PDF.
---
The report reproduces the ticket office's board PDF (Ticketing Report + Fix Capacity & Gameday), in Italian, for YTD, one month or one game.

- Goals: books' phase goals × Ticketing share only; the original PDF's €1.85M / €210K were the ticket manager's own figures and must not be copied.
- Month/Game compare the same home-game calendar positions and opponents in earlier seasons; cards use the full previous-season average.
- Earlier games are excluded only when the user ticks them in the dialog (nothing ticked by default).
- Fixed capacity = app's 26/27 capacity map (2,930), not the PDF's 2,944. Full price / discounted Tix are estimates.

**Why:** user accepted these proposals ("Sugestions are fine") on 2026-12-10.
**How to apply:** keep these semantics when changing the report or adding scopes.

**GameDay board report (Dec 2026):** same concept and dialog as Ticketing, button in the GameDay left menu. Revenue = total − Ticketing (what the GameDay goal measures), goals = in-play phases × GameDay share. Games whose operational streams are not entered yet count toward the goal but stay out of averages and comparisons, never read as zero.
**Why:** user asked for "a similar report of Game Day, same concept"; the sheet often has sponsorship/tix before operational figures.
**How to apply:** keep both reports on the shared report kit so layout changes apply to both.

**Merchandising report (YTD/Monthly only, no Game tab):** compares the same calendar dates one year earlier; only `merchandise`-treatment products in both seasons; goal panel = books Merchandising (outside arena), arena tills shown apart (counted in GameDay). 15/08/2025 had two team-kit supply orders (~€71K, ROBUR + VB) that dwarf the season: they are flagged as "ordini straordinari" (relative rule: > 50× median order) and set aside in the monthly chart, never silently removed from totals.
**Why:** a board member would otherwise read a −45% YTD that is really +134% like for like.

**Print window and build time:** browsers block `window.open` once the click's user activation expires (~5 s). Open the print window first, then build the report into it; and never call Rome-date formatting per order inside per-period loops (the Merchandising report took 12 s that way, so the download silently failed).

## Monthly board report (Executive Overview, Revenue and Cost)
- One combined Italian report for a closed month of the books: cover (books by area), GameDay, Merchandising, BOps "advanced report", P&L/BS/CF.
- BOps section is a placeholder until the club portal's advanced-report-27 page (behind Cognito login) can be read; user said they will arrange access — never ask for credentials in chat.
- Financial pages only for explicit Finance access; otherwise a "restricted" page and no financial figure anywhere in the document (cover tiles included).

**Arena report preference:** use continuous heat fields for multiple games but retain individual seats for one game.
**Why:** the user preferred the smoother regional comparison for print, where seats cannot be clicked, but wants the distinction between sold, complimentary and empty for one game.
**How to apply:** keep this preference specific to the report, not the interactive arena.

Board reports should keep a standard option alongside conversational customization. Keep the assistant layout-only; fill figures from the portal after validating the outline.
**Why:** Luis wants flexible reports without giving AI access to private Finance rows. Board YTD aligns operational pages to the last close, unlike Ticketing/GameDay standalone monthly reporting, which can include open months.
