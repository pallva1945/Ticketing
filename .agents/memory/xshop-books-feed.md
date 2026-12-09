---
name: XShop monthly feed for the books
description: Why the portal writes XShop monthly totals to BigQuery and how arena sales are identified.
---
The ledger books store sales from XShop as they happen, before the money arrives ("you already know this sell, payment will come later"). The portal writes monthly sales per product (family, product, SKU, channel) on every committed refresh; the ledger maps each product to a budget line in BigQuery. Never write only a store total: XShop also sells experiences, memberships, tickets and gift cards that are not merchandising.

**Why:** The user's colleague wants the books to follow XShop automatically instead of waiting for payments.

**How to apply:** XShop has no game-day/arena tag (checked Dec 2026: order tags empty). Arena = till (xshop-pos) orders on home game dates of the GameDay table. Till sales also happen on non-game days (shop events), so never treat all till orders as arena. Keep whole_store_net as product revenue only (no VAT, shipping, fees) — it differs from the Merchandising banner's XShop net, which includes shipping.

**Game-day view on the Merchandising page (Dec 2026):** the user wants game-day buying behaviour visible on the Merchandising page ("it has value to see how people behave on game days"), but strictly as a view: the goal banner and the home card always compare books (store outside games) with the goal, whatever the toggle says. Page view and books feed must use the same arena rule.
