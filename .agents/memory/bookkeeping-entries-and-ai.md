---
name: Bookkeeping entries and AI opinion
description: Why Bookkeeping groups by entry_group_key and how the AI opinion is shown
---
Related rows are grouped by accountant **entry** (company | registration no. | entry date), never by company + registration number: numbers are reused (about 1,500 company+number pairs span several entries).
**Why:** user asked for "same entry"; grouping by number mixed unrelated invoices.
**How to apply:** "Same entry", "line X of Y" and grouped search all use the entry key; Italian label stays "registrazione".

The AI opinion, the reviewer's note and the automatic summary are three separate, labelled sources; never merge them and never generate an opinion in the app (no Gemini). Agree/Disagree feedback is append-only.
**Why:** user wants to see "lo que piensa la IA" and judge it, and row contents must not go to AI.
