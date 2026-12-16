---
name: Unified CRM
description: Rules for the #crm section joining Ticketing, Merchandising and Membership customers.
---

One customer database lives in the CRM section; the Revenue Center pages only link to it.
Spend is attributed once: tickets to the buyer (holder gets a zero-amount "used"), memberships to the member (payer gets zero), merch orders without e-mail stay anonymous sales. The Overview must reconcile: people + companies + not linked = source total.
Visibility reuses existing permissions (ticketing → Ticketing + Membership; merchandising → Merchandising; sponsorship → Sponsorship; admin/full → all), and the identity database is built only from visible sources.

User decisions (Dec 2026): shared e-mail = >3 names owning it in the same source+role; unreadable dates are empty, never guessed (CRM_2526 has a few month-first rows); placeholder places are unknown and "NA" is Napoli only with address support.
Data reality: most remaining shared e-mails are ticket BUYER e-mails with many different buyer names (one personal address can carry 70+ names), not holders.

**Why:** the user wants one place to analyse the whole customer base, ready for F&B and TV, without double counting or leaking contact details across permissions.

**How to apply:** new sources plug in as adapters with their own totals check against the source's page. When testing with a hand-made session cookie, include role/accessLevel claims: merch routes read JWT claims, CRM routes read the database, so a claimless token gives misleading 403s on merch only.

The user describes School Cup contacts as mostly minors: “this is internal... no intent to send emails or anything”.
**Why:** inclusion in the unified database is for analysis, not permission to contact students.
**How to apply:** keep School Cup out of mailing workflows, including future CRM integrations. Do not loosen identity matching to hit an estimated overlap count.

Luis wants the full Sponsor DataBase, not just sponsor tags on ticket buyers. Treat commercial contract value as a company attribute, never a customer purchase.
**Why:** the Sponsorship vertical already counts the money. A staff email domain is evidence of a personal affiliation, not confirmation that a ticketing company is linked. Never promote review pairs to linked.
