---
name: BigQuery DATE array parameters
description: Node BigQuery client silently matches nothing when DATE params are typed plain strings.
---
Pass DATE query parameters (including `IN UNNEST(@periods)` arrays) as `bq.date('YYYY-MM-DD')` objects. Plain strings with `types: { periods: ['DATE'] }` run without error but return zero rows.

**Why:** the first P&L detail query returned 0 entries for every cell while the same SQL with literals matched exactly.
**How to apply:** any new parameterised finance query with DATE values; verify against a known sum before trusting an empty result.
