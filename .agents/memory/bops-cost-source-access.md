---
name: BOPs cost source access
description: Keep stored BOps cost configuration, but no source-editing or manual-refresh controls on its detail page.
---

Keep the existing stored BOps cost Sheet configuration and the authoritative owner restriction on server-side source-changing endpoints. Do not show Configure Sheet or manual sync/update controls on the BOps cost detail page, including for the owner.

**Why:** The user first restricted configuration to the owner, then replaced manual updates with live cached reads, and finally explicitly removed the remaining Configure Sheet control. This did not authorize deleting the working source configuration.

**How to apply:** Preserve stored settings and server owner checks; do not reintroduce source-editing or refresh UI. Keep this cost source distinct from BOps revenue and the general SG&A ledger.