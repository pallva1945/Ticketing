---
name: XShop webhooks instead of polling
description: Why XShop data arrives by webhooks + one-off export, and the limits that come with it.
---
XShop's bot protection blocks the published app's API calls and XShop will not whitelist us, so orders arrive by WooCommerce webhooks plus a one-off history export (decided 2026-12-09).
**Why:** polling from production failed for weeks ("connection interrupted").
**How to apply:**
- Production serves from webhooks only after the export is imported with final=true; until then it keeps the last complete snapshot.
- Webhook payloads carry refund ids/amounts only: refunds are dated at first receipt and split by value; do not claim exact refund dates for webhook-only orders.
- BigQuery xshop tables are shared by dev and prod; never let an older version overwrite a newer one.
- Public URL for XShop comes from the deployment info (custom domain), never built by hand.
