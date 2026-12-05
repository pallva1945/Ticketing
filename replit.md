# PV Internal Portal

## Overview
The PV Internal Portal is a React-based application for Pallacanestro Varese, designed as a central hub for Revenue, Cost, and Verticals P&Ls. Its main purpose is to provide real-time data visualization for strategic decision-making, operational efficiency, and enhanced fan engagement. It consolidates diverse data sources into a single, intuitive platform to support business growth and market potential within the sports industry. The Revenue Center is currently active, offering executive overviews and detailed analytics for ticketing, game day, and various business operations.

## User Preferences
Not specified.

## System Architecture
The application uses a modern web stack: React 18 and TypeScript for the frontend, styled with Tailwind CSS, and Recharts for data visualization. The backend is an Express.js server acting as an API proxy.

**Key Architectural Decisions and Features:**

*   **Frontend Technologies**: React 18, TypeScript, Tailwind CSS (via CDN), Recharts.
*   **Backend Technologies**: Express.js server (port 5001) for data processing and API handling.
*   **Development & Build**: Vite (port 5000) for frontend serving and backend proxying.
*   **Data Handling**: Supports international number formats, normalizes headers, and deduplicates entries. Achieves parallel data loading using `Promise.all()`.
*   **Server-Side Processing**: Aggregates and caches critical CRM, corporate commercial value, demographics, and behavioral analytics data on the Express backend.
*   **Data Source Prioritization**: Firebase for detailed ticketing data (zone-level); BigQuery for aggregate data and other modules.
*   **UI/UX & Navigation**:
    *   Responsive design optimized for mobile devices.
    *   Full-page snap-scroll experience with quintic ease animation, sticky navigation, and section indicators for Internal Hub and VB Hub.
    *   Hash-based routing with a split landing page allowing users to choose between Pallacanestro Varese (PV) or Varese Basketball (VB) post-login.
    *   **Landing Page**: 3 cards — Pallacanestro Varese (→ InternalHub), Varese Basketball (→ VBHub), Our Projects (→ ProjectsHub).
    *   **ProjectsHub**: Card picker with 2 project cards: "Training Facility - Campus" (emerald theme) and "Arena Remodelation" (blue theme). Each card opens a detail page with hero image, status badge, project details grid, milestone tracker with progress bar, and a placeholder for future content. Route: `#projects`.
    *   **InternalHub (PV)**: Card picker layout — 3 cards: "Us" (→ PVUsPage with 8 horizontal sub-slides), "Corp" (→ Financial Center), "BOps" (→ external link). PV logo, animated entrance, admin settings button.
    *   **VBHub (VB)**: Card picker layout — 2 cards: "Us" (→ VBUsPage with 4 fade sub-slides: VMV, About Us, Our Method, Our Team), "Youth Development" (→ VBDashboard). VB logo, orange theme, animated entrance.
    *   **VBUsPage**: Standalone page with 4 fade sub-slides (VMV, About Us, Our Method, Our Team) with scroll/touch/keyboard interception, sub-slide indicators, and nav bar.
    *   Color coding for scores (blue ≥100, emerald ≥80, amber ≥60, orange ≥40, red <40).
*   **Finance ledger sources**: Cost Center cost data and only the revenue modules `vb_pnl`, `venue_ops`, and `bops` come exclusively from BigQuery `ticketing-migration.finance.site_lines_monthly` (EU), using the existing BigQuery credentials. A shared server-side cache lasts 10 minutes. The view controls the publication cut-off; adapters preserve July-first monthly costs and the existing frontend revenue row formats. Their legacy Sheet/CSV configuration and sync routes return HTTP 410, their overwrite controls are hidden, and neither old PostgreSQL snapshots nor hardcoded values are used as fallback after a finance read failure. Other Sheet modules, including `five_year`, `energy`, `van`, `gameday`, `sponsorship`, `merchandising`, and `ticketing`, are unchanged. BOps **costs** retain their separate owner-managed source and are not the migrated BOps **revenue** feed.
*   **Financial & Analytics Features**:
    *   **Cost Center time basis**: BOps and PV Labor amounts are **YTD prorated only on Executive Overview cards and the totals built from them**, including Verticals P&L. BOps detail uses `annualData` for every season and every line; Labor detail uses the PV-scaled department `annual` aggregates. Both detail pages and their comparison/table columns are labelled **Full season** and never apply accrual factors. Overview links explicitly say **YTD prorated / Open full season**. Labor currently has no previous-season comparison; no extra person-level data or Sheet columns are fetched for this distinction. Sources, privacy guarantees, cache rules and API responses are unchanged.
    *   **Live BOps and Labor costs**: Cost Center overview/details and the explicitly shared Verticals P&L totals use live Google Sheets reads with separate 10-minute in-memory caches, not saved snapshots or fixed cost figures. BOps uses the owner-configured `bops_cost_sheet_config` source (Financial Format), the existing season parser, and September–June accrual (10 months). Labor uses spreadsheet `1dXr9X9Sj_2qHK-Iu7VnPLGGyy-Wi-TzxGB16Rrmse2I`, tab `Labor 26-27`, PV allocation from the PV Amount / totals-row Total Cost ratio, and July–June accrual (12 months). Both use the latest month published by the shared BigQuery finance ledger cache, never today's date. Read underlying unformatted numeric values so spreadsheet display rounding does not break reconciliation. BOps's owner-only source configuration remains; manual Update is retired. Failed reads return an error without an expired-cache, snapshot, or hardcoded fallback.
    *   **Labor privacy and cost classification**: Labor rows are aggregated server-side by the source's Department labels. Never log, persist, cache, or send person names, roles, raw rows or per-person amounts to clients; cache only PV department aggregates and totals. Financial columns are located by header; duplicate unused Other Taxes headers are harmless. Cost-authorized readers receive department aggregates; P&L-only readers receive just BOps/Labor totals through the financial-summary endpoint. The displayed headcount is the source row count, not a fixed internal/external split. Professional Services belongs to General & Administrative exactly once and is excluded from Labor. The shared total helper keeps Cost Center and Verticals P&L consistent. Ledger card subtitles use live nonzero line counts/shares and badges say Ledger; BOps and Labor identify their respective Financial sheets.
    *   **Financial Metric Adjustments**: Toggle for "Accounting" vs. "Realistic" views for corporate ticket reclassification (default: "Realistic").
    *   **Pacing Logic**: Variable (games-based) and absolute (percentage-based) season pacing, with prorated pacing for sponsorship revenue.
    *   **Deal Quality Metric**: In sponsorship analytics, calculated as `Delta` (Revenue Received - Value Given).
    *   **Cost Center finance ledger**: Reads `site_tab='sga'` from BigQuery `finance.site_lines_monthly`, adapting section totals and July-first monthly values to the existing cost API. The old CSV/Google Sheet writes and PostgreSQL snapshot reads are retired for this feed.
    *   **Google Sheets Integration**: Retained unchanged for the other modules, but not for Cost Center costs, `vb_pnl`, `venue_ops`, or BOps revenue `bops`.
    *   **VB P&L finance ledger**: Dedicated `vb_pnl` module reads `site_tab='vb'` from BigQuery through the existing two-dimensional row contract. Parses Revenue (Sponsorship, BOps, Gameday, EBP), Cost of Sales (BOps, EBP), and SG&A with section grouping into: Team Operations, Labor & Professional Services (combined), Marketing, Office, Utilities & Maintenance (combined), Financial. Monthly breakdowns with `sgaSections` in `VbPnlData`. Data feeds dynamically into Revenue Executive Overview, Cost Center (CoS under "Varese Basketball" in CoS group, SG&A under "Varese Basketball" in SG&A group), and Verticals P&L.
    *   **Cost Control Center**: Dedicated section with Energy Consumption (LTM mode, YoY comparisons, facility breakdowns), Van Costs (season-based filtering, detailed metrics), and Transaction Search (Xero integration).
    *   **5 Year Financial Plan**: Google Sheets-synced long-term financial projections page covering 10 fiscal years (4 historical actuals + 6 projected). Uses `five_year` module key with the standard sheet-config/sync-sheet/sheet-data pattern. Features: sparkline key metric cards (EBITDA, EBIT, EBT, NI) with actual vs projected distinction; stacked revenue breakdown chart with projection divider line; profitability path chart with zero-line reference; cost structure & gross margin dual-axis chart; collapsible P&L/Balance Sheet/Cash Flow tables with sticky label column, current-year highlighting (amber), and muted projected columns. Projection start auto-detected from current fiscal year. Locale-safe number parsing handles both EU (1.234,56) and US (1,234.56) formats, parenthesized negatives. Component: `src/components/FiveYearPlan.tsx`, route: `#five-year`, accessible from 5th card in FinancialCenter.
*   **Authentication & Access Control**:
    *   Dual authentication: Google OAuth for internal users (@pallacanestrovarese.it) and password-based for external invited users.
    *   JWT sessions with httpOnly cookies for security.
    *   Role-based access control (Internal, External users with varying access levels).
    *   Admin panel for user management, access requests, and invitation link generation.
    *   PostgreSQL stores user, permission, and invitation data.
*   **Youth Development (Varese Basketball - VB Dashboard)**:
    *   Player profiles, session data, progression tracking, and a scouting database using BigQuery.
    *   Server-side endpoints for profile and prospect data, including anthropometric calculations.
    *   **CAS (Composite Athleticism Score)**: NBA-benchmarked (100 = NBA Draft Combine Average) based on archetypes (Playmaker, 3&D, Center) and age factor.
    *   **APS (Anthropometric Potential Score)**: NBA-benchmarked (100 = NBA Draft Combine Average) using projected measurements and age factor.
    *   **PVB Potential Score**: Composite 5-pillar player evaluation (Size/APS, Athleticism/CAS, Work Ethic, Talent, Character) with weighted factors and age adjustment.
    *   **Search**: Compound query parser supports player name, date, month, season, category, role, and **week numbers** (e.g., `w28`, `scola prato w28 w29`). Weeks are relative to season start dates with player-specific overrides.
*   **Game Performance Dashboard**:
    *   Sources individual and team game statistics from BigQuery.
    *   Features Team Performance, Player Performance (with advanced stats like eFG%, TS%, USG%, PPP, Win Shares), and a powerful Stats Search engine.
    *   Includes a `Skill Score (Talent)` metric, NBA-benchmarked, derived from game stats (3PT%, FT%, AST/TO, USG%, Intensity, Win Shares per game), which feeds into the PVB Potential Score.
    *   Data fetched via `/api/vb/ind-games` with a 10-minute server-side cache.
*   **Community Intelligence Hub**: Integrates XShop/WooCommerce order history (including imported Shopify orders) for behavioral insights, including RFM segmentation, gateway analysis, bundle analysis, and cohort retention heatmaps.
*   **Market Watch (BOps)**: LBA player market intelligence dashboard sourced from BigQuery `european_market` table (954 rows, 4 seasons, 41 teams). Five tabs: Overview (league stats, payroll charts, salary distribution, payroll trends), Teams (spending analysis with Gini coefficient, Top 1/3/5 salary concentration, Max/Avg ratio, Cost/WS efficiency, Top 3 Salary vs WS Share scatter, Gini vs Cost/WS scatter), Players (searchable/sortable/filterable player database), Value Map (Net Paid vs performance scatter, best/worst value rankings by Cost/WS = net_paid÷ws), Varese (detailed roster breakdown with salary/performance analysis). Route: `#market-watch`, API: `/api/market` with 10-min cache. Component: `src/components/MarketWatch.tsx`.

## External Dependencies
*   **Firebase**: Primary data source for ticketing, cloud storage.
*   **Google Gemini AI**: Powers the AI Consultant chatbot with persistent memory via PostgreSQL + pgvector. Server-side API at `/api/ai/chat` handles Gemini calls, embedding generation (`text-embedding-004`), and semantic memory retrieval. Conversation history stored in `chat_memory` table with 768-dim vector embeddings for relevance-based recall. Routes in `server/aiRoutes.ts`.
*   **Replit App Storage**: For large file uploads, particularly CRM data.
*   **BigQuery**: Data source for Ticketing, CRM, Sponsorship, GameDay, and VB Dashboard.
*   **XShop / WooCommerce REST API**: Read-only merchandising analytics (orders, products, customers), including the historical orders migrated from Shopify. Uses server-side Consumer Key/Secret authentication; XShop is the sole active sales source.
*   **Resend API**: For sending access request notification emails.
*   **Google OAuth**: For internal user authentication.
*   **`google-auth-library`**: Backend verification of Google ID tokens.
*   **Xero Integration**: OAuth 2.0 for live accounting data search and management.