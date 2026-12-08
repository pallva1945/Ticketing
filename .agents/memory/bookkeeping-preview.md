---
name: Bookkeeping PV preview semantics
description: How the read-only Preview tab reads ledger_preview_pv against budget_monthly — signs, month range, difference colour
---
Preview runs from July to the latest month with data, capped at the current Rome calendar month; the management ledger also holds small accrual spreads up to June, which are not shown as months.
**Why:** user asked for "July to the latest month that has data" with the current month greyed as in progress; future accrual-only months would look like real months.

Differences are coloured by whether they are good for the club (revenue above budget or cost below budget = green), never by sign. Signs differ between sources: preview has revenue negative / cost positive, budget has revenue positive / cost negative.
**How to apply:** convert both to club direction before comparing; exclude 'Varese Basketball', 'Varese Basketball Rev', 'Varese Basketball SG&A' from the budget side.
