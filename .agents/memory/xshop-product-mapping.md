---
name: XShop product mapping and feed grouping
description: How Luis's BigQuery treatment mapping interacts with the XShop books feed and the Merchandising page tick.
---
The product mapping is regex on the feed's product_name, so every feed row must hold one product. Lines with no product id and no SKU (deleted products) must be grouped by name too.
**Why:** before Dec 2026 they were merged under the first line's name; the view then mis-mapped €221 of Shootaround experience as merchandise and €176 of merchandise as tickets, so the page (per line) and the books (per row) differed by €53.44.
**How to apply:** any change to feed row granularity changes the mapped view; the books only follow after Luis rebuilds them, so a page/books gap right after a feed change may just mean "books not rebuilt yet".
Gift-card redemptions make an order unsplittable (header < lines): only the paid part is counted, as unsplit. Native XShop shipping carries no VAT in the source.

Shipping charged to customers is Merchandising revenue in the books (Luis, Dec 2026): Store sales outside games = merchandise products + shipping − books arena. Live checks compare with the live books, never saved literals.

Luis chose to present direct non-store bookings separately below store sales, but include them in the Merchandising goal comparison.
**Why:** a VB kit transferred at cost can be pro-forma pending a real invoice, not an XShop sale. Never assume a discrepancy is an adjustment or mark up a transfer at cost.

Preorder is not a product family. Luis wants the regular item's family even for an old preorder; Taza/Tazza Nera and Orsacchiotto are accessories.
**Why:** preorder listings can disappear after launch while historical order lines remain.
**How to apply:** use the underlying item name for these historical lines, not a generic missing-product fallback.

XShop COGS: observed multi-unit orders have a cost already extended over the entire line. Positive product/variant costs are current unit costs, not historical sale costs.
**Why:** multiplying sale cost by quantity again overstates COGS, and missing historical costs do not prove stock was free.
**How to apply:** show coverage separately, and keep the sales-cost review distinct from booked Finance figures.

Luis: “pack estivo es el camp”, Bloc Notes and MagSafe are accessories; Canotta is a game jersey. Apply these meanings to historic order titles even without a current catalogue ID.
**Why:** Pack estivo is a camp service rather than a generic bundle. The product family does not by itself change the books treatment.

Luis wants the recorded cost first, then the current variant or parent cost explicitly labelled estimated. Margin only covers sales with known or estimated cost; gifts are outside it. Untagged Shopify imports and non-game tills are not assumed to be arena or web orders.
**Why:** missing costs must not inflate performance. The earlier ledger estimate stays separate until specifically authorized.

CFO update, 2026-12-28: July–November management books already use `merch cogs v3` (recorded, then catalogue, then 70.2% for merchandise without cost). Do not post a second adjustment or treat the earlier v2 preview as the current baseline.
**Why:** the ledger was updated outside the portal. The departmental gift review needs actual or catalogue cost only, never that accounting fallback. Keep free lines on paid orders and a blank paying-department field for Merch.
