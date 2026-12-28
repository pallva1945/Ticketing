---
name: XShop webhooks instead of polling
description: Why XShop data arrives by webhooks + one-off export, and the limits that come with it.
---
XShop's bot protection blocks the published app's API calls and XShop will not whitelist us, so orders arrive by WooCommerce webhooks plus a one-off history export (decided 2026-12-09).
**Why:** polling from production failed for weeks ("connection interrupted").
**How to apply:**
- While production cannot reach XShop, use a reachable environment for manual pulls and BigQuery for shared merchandising sales. The stopgap must not add another store of customer names, email or addresses.
  **Why:** a successful snapshot rebuild can still serve weeks-old orders. A source sync and a cache read are different timestamps.
  **How to apply:** preserve local customer links without treating unmatched orders as identified customers. Do not mistake refreshing the published view for pulling from the provider.
- Webhook payloads carry refund ids/amounts only: refunds are dated at first receipt and split by value; do not claim exact refund dates for webhook-only orders.
- BigQuery xshop tables are shared by dev and prod; never let an older version overwrite a newer one.
- Public URL for XShop comes from the deployment info (custom domain), never built by hand.
- 2026-12-09, user correction: Luis needs ALL XShop data incl. customers in BigQuery `ticketing_migration` (earlier "no personal data in BQ" is superseded). Finance stays PII-free (finance order tables are now views over the club tables).
  **Why:** the user said excluding personal data was a mistake. Still never send to BQ: login tokens, card/payment secrets, order keys; never to the AI chat; never in logs.
- Gift-card codes/balances and loyalty balances have no XShop API; only the export (if XShop provides it) can bring them.
- 2026-12-09: giveaway AUT/MOT details live in XShop private order notes (not in orders/webhooks). Production cannot read the notes API, so notes there need XShop to add them to the payload; imported Shopify giveaways lost their tags (no Shopify token left).
- Luis clarified “Ojo, va a ser otro xshop”: the arena bars have a different store, not a product category of the merchandise store.
  **Why:** order, delivery and account IDs can overlap; never infer that two same-numbered records belong to the same sale or fan. Do not use the original credentials as a fallback.
