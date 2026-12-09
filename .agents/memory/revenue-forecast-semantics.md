---
name: Revenue forecast semantics and guaranteed fixtures
description: Keep headline forecasts comparable with season targets; the 2026/27 revenue fixture baseline includes BCL and a paid friendly.
---

Ticketing and GameDay's new competition-specific goals apply only to 2026/27; do not rebase last season's goals when changing the selected competition or sales view.

**Why:** The user explicitly required dynamic current-season budgets, separately emphasized that last season's goal must not change, and then supplied GameDay goals using the same competition breakdown.

**How to apply:** Keep historical total and day-sales budgets intact. For 2026/27, add the selected competitions' budgets and guaranteed fixture counts together, then use that same scope for pace, forecasts, reports and AI context.

Sponsorship goals measure Sponsorship plus CSR only, excluding corporate tickets, GameDay and VB; changes to the current season's goal must not rebase historical goals.

**Why:** The user explicitly excluded those three streams when setting the 2026/27 Sponsorship goal.

**How to apply:** Use the same season-specific goal and pure sponsorship revenue in the Sponsorship dashboard and Executive Overview, regardless of other commercial revenue display toggles.

Competition goals apply only where the revenue definition matches. Do not replace independent Google Sheet budgets or change accounting definitions to make their totals match the competition plans.

**Why:** Executive alignment was explicitly scoped to the same Ticketing and GameDay revenue streams, not a re-budgeting of Sponsorship, BOps, Venue Ops, or Varese Basketball.

**How to apply:** Check the actual revenue components before sharing a target. Keep annual contract recognition and monthly source budgets independent of competition selection.

Revenue Verticals and Season Pacing must compare the full-season forecast with the full-season target in their headline percentage, currency variance, and status colour. Any year-to-date versus expected-to-date measure must be explicitly labelled YTD and presented separately.

**Why:** The user rejected a display that called performance behind while the adjacent full-season forecast exceeded its target. They requested one consistent interpretation rather than making readers reconcile different periods.

**How to apply:** Do not place YTD shortfall amounts under forecast-versus-target percentages or colour forecast headlines according to YTD pace. Keep strategic forecast summaries consistent with the same comparison. Preserve real forecasts from known annual/monthly sources even before the first played game; unavailable forecasts remain unavailable.

The 2026/27 Ticketing and GameDay revenue baseline is 19 home fixtures: 15 LBA, 3 guaranteed BCL, and 1 friendly that earned revenue. More European games are possible but not yet guaranteed.

**Why:** The user explicitly confirmed the three guaranteed BCL fixtures and the revenue-generating friendly, and said both Ticketing and GameDay must count them.

**How to apply:** Use this baseline consistently in revenue pacing and forecasts without increasing revenue budgets or inventing additional games. Keep historical season assumptions intact. Upcoming sales must still be excluded from played-game averages. If more than the baseline have actually been played, forecasts must not project less than already earned revenue.

The friendly is already played, not merely an extra future fixture. Include its actual revenue and its completed-game count together.

**Why:** The user corrected counting it only in the 19-game denominator while the played count still excluded it. Its source competition is `LBA - Pre Season`, so the previous LBA-only default silently excluded it.

**How to apply:** Default 2026/27 revenue views to all competitions, including the friendly and BCL. Keep historical default LBA scope intact and preserve explicit competition filtering. Never add a synthetic played game without including its corresponding source revenue.

GameDay multi-competition forecasts must add the individual competition forecasts, never extrapolate one pooled average across all fixtures.

**Why:** Different revenue levels and unequal numbers of played fixtures produced a red combined forecast even when every individual league was green.

**How to apply:** Extrapolate each competition's completed-game average against its own guaranteed fixture count, then sum forecasts and budgets. If a selected competition has no completed-game data, show a neutral unavailable forecast rather than inventing revenue. Keep historical budgets intact.

**Superseded for 2026/27 with the books (Dec 2026):** projections no longer extrapolate by games or straight months. One rule for every vertical and the total: projection = in-play target × (1 + YTD pace vs goal_to_date), compared with the in-play target, so forecast vs target always has the pace's sign. Qualification phases not yet reached stay out of targets and projections and are shown apart as "If we qualify".

**Why:** Luis saw Ticketing "+19.6% pace" next to a red "-15.0% forecast vs target"; the full-year goal included unreached BCL/playoff phases and games/months extrapolation ignored the budget's monthly phasing ("we are clearly above, it can't be red").

**How to apply:** Any new forecast surface uses the same helpers; never compare a projection with a goal that includes contingent phases; never colour a positive figure red. The games-based rules above still apply to earlier seasons and filtered detail views.
