---
name: Corporate goals from the management books
description: 2026/27 goals and "earned (books)" come from finance.corp_screen_monthly; no silent fallback to constants.
---
2026/27 goals come only from the books view (via /api/corp/verticals). If it fails, show "goal unavailable" with a warning; never fall back to old constants. Older seasons keep their constants.
**Why:** user wants one source for the corporate numbers; silent fallbacks hid disagreements.
**How to apply:** any new 26/27 goal or YTD figure should read the books; competition subsets take goal × fixtures/19. Page totals that differ from the books by > €1 must be shown, not hidden. Page-vs-books match tolerance is under €5 (user, Dec 2026: GameDay's €2 is source rounding). Home cards stay uniform: no extra lines; phase lines only on detail pages.


## Same-period rule (user, Dec 2026)
Goal and actual must cover the same months: prorated goals = goal_to_date; actuals = earned_to_date or page figures filtered to the closed months; pace games = books home_games_played through the cut-off. Live open-month figures are labelled and never compared with a goal.
**Why:** the user: "if the books count through November at most, the prorated goal must not include December".
**How to apply:** any new goal comparison must use the closed-month cut-off from /api/corp/verticals.

## Goal by competition phase (Dec 2026)
GameDay budget was re-phased by competition phase and calendar (management decision); later phases are contingent ("if we qualify"). Phases are display-only; pace stays on goal_to_date. Checks must read expected values from the route — the books get re-phased (phase weights changed again Dec 2026: playoff home game = 80% of a regular-season one).
**Why:** user: "En cuanto pasemos a la nueva fase, le agregas la proxima goal." 

## Arena merchandise stays in GameDay (final, Dec 2026)
Decided by management: arena merch is GameDay, as in the books; Merch = store sales outside games plus non-store revenue booked directly to Merchandising. Only rule: no double counting (home total = sum of route earned). The user flip-flopped on this once; don't move it again without an explicit request.
**Why:** user: "es mejor que este en gameday ... por el momento solo asegurate de no doble counting."
