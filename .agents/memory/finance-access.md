---
name: Finance explicit-only access
description: The Finance section (P&L/BS/CF) permission follows the Bookkeeping explicit-only rules.
---
The `finance` permission is explicit-only, exactly like `bookkeeping`: never implied by admin role or full access, never for external users, seeded once per user (so admin revokes stick), and re-checked in the DB on every request.
**Why:** user specified only two named people may see Finance; admins must not get it automatically.
**How to apply:** any new restricted page should be added to the shared explicit-pages list rather than given its own access logic; never send Finance rows to the AI chat.
