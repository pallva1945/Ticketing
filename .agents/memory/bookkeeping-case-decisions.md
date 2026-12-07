---
name: Bookkeeping case decisions
description: Rules for Stage 2 case review — decision = approval, going back, published-month confirm, what the app may write
---
Structured decisions change the ledger IMMEDIATELY from the UI: append-only `bk_treatments` rows, then an 'applied' decision row, then reviews (hash re-read after the insert), then cache invalidation. Only text-only answers and 'L-' (ledger-only) movements stay 'pending_apply' and must clearly read "Waiting to be applied by Claude" (never look done). A form left equal to the current treatment sends no treatment (keeps-treatment path). The decision is still the approval — no second check.
**Why:** user (2026-12-07): "the whole idea was for us to use the user interface to change the ledger"; earlier (2026-12): a second check after deciding is "repetitive and unnecessary".
**How to apply:** never route structured answers back to an engine queue; never reintroduce a final-approval step; 'needs_info' still puts a case back to decide with the note on top.

Everything must stay reversible, append-only: change = new decision with `supersedes`; withdraw pending = 'withdrawn' row; undo applied = new decision with `revert_of` (for ledger decisions: 'withdrawn' treatment rows restore the original); reopen movement/case/bulk batch = new 'unreviewed' review rows. No months are locked, but changes in months ≤ the site's published cut-off need the exact confirm text (server 409 `published_month`, fail-closed 503 when the cut-off can't be read).
**Why:** user: "always let us go back and change something we did by mistake".

Every question must always allow free text ("Other…") and splitting/taking movements out of the case.
**Why:** user: cases that look alike are sometimes not; invoices sometimes need splitting; presets are never exhaustive.

Movements decided on their own ("These are not all the same") leave the case's open set: a later whole-case or also-similar answer covers only unreviewed/changed movements, never re-covering them.
**Why:** user (2026-12-07): taken-out movements "keep appearing in the list after I confirmed".

Transfers/contributions between group companies (PV, Campus Varese SSD, Robur et Fides, LSG) go on report line 'Intercompany (eliso)', category 'Intercompany', detail "Intercompany: <from> → <to>" — tracked, never cost or revenue.
**Why:** user asked for advice on logging contributions between companies; this matches existing ledger rows on that line.
