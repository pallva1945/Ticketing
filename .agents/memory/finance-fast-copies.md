---
name: Finance stored copies (_t tables)
description: Why Bookkeeping/Finance read `_t` copies with a live overlay, and what must stay on the views.
---
Views in `ticketing-migration.finance` are the source of truth; `refresh_fast()` copies them into `_t` tables (~1 min). Website reads use the copies; any read inside a write (treatment hash, decision before/after lines, published guard) stays on the live views.

**Why:** the views took 1–10 s per query (cases ~10 s); the copies take ~0.4–1.5 s. The user asked for speed but required identical numbers and immediate feedback after a review.

**How to apply:** the status copy overlays reviews and notes written after `fast_refreshed_at` (10-min margin), and the latest case decisions are read live. Otherwise a click would look undone until the next rebuild. Copy text columns such as sample_descriptions may differ in order from the view (STRING_AGG without ORDER), but counts and amounts match. After any change, verify with `npm run check:finance-fast`.
