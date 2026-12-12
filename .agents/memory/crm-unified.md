---
name: Unified CRM
description: Rules for the #crm section joining Ticketing, Merchandising and Membership customers.
---

One customer database lives in the CRM section; the Revenue Center pages only link to it.
Spend is attributed once: tickets to the buyer (holder gets a zero-amount "used"), memberships to the member (payer gets zero), merch orders without e-mail stay anonymous sales.
Visibility reuses existing permissions (ticketing → Ticketing + Membership; merchandising → Merchandising; admin/full → all), and the identity database is built only from visible sources.

**Why:** the user wants one place to analyse the whole customer base, ready for F&B and TV, without double counting or leaking contact details across permissions.

**How to apply:** new sources plug in as adapters with their own totals check against the source's page. When testing with a hand-made session cookie, include role/accessLevel claims: merch routes read JWT claims, CRM routes read the database, so a claimless token gives misleading 403s on merch only.
