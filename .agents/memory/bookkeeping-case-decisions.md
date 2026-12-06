---
name: Bookkeeping case decisions
description: Rules for Stage 2 case review — decision = approval, going back, published-month confirm, what the app may write
---
The app only records decisions; the bookkeeping engine applies them. A keep-treatment preset (no split, no timing change) marks movements reviewed at once; anything else shows "Decided · being applied" and counts as done. Unrecognised presets count as changes (safe side).
**Why:** user (2026-12): a second check after deciding is "repetitive and unnecessary" — the decision IS the approval. Never reintroduce a final-approval step.
**How to apply:** pending decisions suppress the amber "Changed since review"; the engine's 'applied' row + review in the decider's name shows "Reviewed by X · decision applied"; 'needs_info' puts the case back to decide with the note on top.

Everything must stay reversible, append-only: change = new decision with `supersedes`; withdraw pending = 'withdrawn' row; undo applied = new decision with `revert_of`; reopen movement/case/bulk batch = new 'unreviewed' review rows. No months are locked, but changes in months ≤ the site's published cut-off need the exact confirm text (server 409 `published_month`, fail-closed 503 when the cut-off can't be read).
**Why:** user: "always let us go back and change something we did by mistake".

Every question must always allow free text ("Other…") and splitting/taking movements out of the case.
**Why:** user: cases that look alike are sometimes not; invoices sometimes need splitting; presets are never exhaustive.
