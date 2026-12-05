---
name: BOPs cost source access
description: Owner-only source configuration for automatically read Cost Center BOps financials.
---

Cost Center BOps Google Sheet source configuration must remain available only to the existing app owner, not everyone with general access or a broadly assigned admin role. The user subsequently replaced manual updates with live cached reads; do not restore the manual refresh requirement.

**Why:** The user explicitly restricted source-changing controls to their own account, then requested automatic reads instead of manual Update.

**How to apply:** Use the existing authoritative owner identity. Enforce the restriction in both the interface and source-changing server endpoints. Keep this cost source distinct from BOps revenue and the general SG&A ledger.