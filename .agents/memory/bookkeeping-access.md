---
name: Bookkeeping explicit-only access
description: Why the Bookkeeping section's permission must never be implied by admin/full access, and how initial grants are seeded.
---

Bookkeeping is the one section whose permission is never implied by role or access level. Admins and "full" users only see it with an explicit `bookkeeping` permission row; external (invited) users can never hold it.

**Why:** The owner wants it invisible to everyone except people he picks (initially himself and Fede); it contains payroll lines with people's names.

**How to apply:** Any new grant path (presets, approvals, invitations, bulk "full access") must exclude `bookkeeping` unless explicitly requested for an internal user. Server checks must read the database on each request, not the session token. Seeding is once per user via a marker so a later revoke is not undone on restart. Never send bookkeeping rows to the AI chat or logs.
