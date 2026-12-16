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
