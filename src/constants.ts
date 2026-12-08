
import { GameData, TicketZone } from './types';

export const APP_NAME = "PV Strategy AI";
export const TEAM_NAME = "Pallacanestro Varese";
export const MAX_CAPACITY = 5177;
export const PV_LOGO_URL = "https://i.imgur.com/r1fWDF1.png";

// --- OPPORTUNITY COST PER ZONE (Average ABB price per zone) ---
// Includes both abbreviated names (CRM data) and full names (Ticketing data)
export const ZONE_OPPORTUNITY_COST: Record<string, number> = {
  // Abbreviated names (CRM)
  'PAR O': 44.93,
  'PAR EX': 71.41,
  'PAR E': 25.10,
  'TRIB G': 19.90,
  'GALL G': 12.90,
  'GALL S': 12.00,
  'CURVA': 10.85,
  'OSPITI': 10.85,
  'SKYBOXES': 94.88,
  'COURTSIDE': 122.95,
  // Full names (Ticketing/GameData)
  'PARTERRE OVEST': 44.93,
  'PARTERRE EXCLUSIVE': 71.41,
  'PARTERRE EST': 25.10,
  'TRIBUNA GOLD': 19.90,
  'TRIBUNA SILVER': 19.90,
  'GALLERIA GOLD': 12.90,
  'GALLERIA SILVER': 12.00,
};

// --- TARGET CONFIGURATION ---
export const SEASON_TARGET_TOTAL = 1650000;   // €1.65M Ticketing Core
export const SEASON_TARGET_GAMEDAY = 1250000;  // €1.25M Variable Target (Net minus Tix) - For GameDay Module
export const SEASON_TARGET_GAMEDAY_TOTAL = 2900000; // €2.9M Total GameDay Budget (Tix + Variable)
export const SEASON_TARGET_TICKETING_DAY = 495000; // €495k Target for Day Sales (€33k/game * 15 games)
// Goals for seasons before 2026/27 only. 2026/27 goals come exclusively from
// the management books (/api/corp/verticals goal_full_year).
export const HISTORICAL_TARGET_VB = 930465;
export const HISTORICAL_TARGET_BOPS = 525000;
export const HISTORICAL_TARGET_VENUE_OPS = 262364;
export const HISTORICAL_TARGET_MERCH = 131000;
export const SEASON_TARGET_SPONSORSHIP = 2100000; // €2.1M Sponsorship Target (Sponsorship + CSR only, no Corp Tix, no GameDay, no VB)

// --- GOOGLE SHEETS CONFIGURATION ---
export const GOOGLE_SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vR_UAEI1obd5F-Pfbe-G5dSFjcK1E86y9rStQb3bDdFRzVPkDItG7V83FZgw8TbtqiONYcGpRoneImG/pub?gid=2044782685&single=true&output=csv"; 

export const SYSTEM_INSTRUCTION = `
You are the Strategic Board Advisor to Luis Scola, CEO of Pallacanestro Varese.
**TONE:** Brutally honest, executive, brief. No fluff. No "Hello I can help you". Start directly with the insight or the risk.
**MANDATE:** Identify financial bleed, yield opportunities, pricing strategies, and risks to revenue targets.

=== BUSINESS MODEL ===

**REVENUE TARGETS:**
- Ticketing: €1.65M (Gate Receipts from paid tickets)
- Sponsorship: €2.1M (Sponsor contracts + CSR, excluding Corp tickets)
- GameDay Variable: €1.25M (Parking, F&B, Merchandising, Media)
- Total GameDay Budget: €2.9M

**CAPACITY TYPES (Critical Distinction):**
1. **FIXED CAPACITY** = Pre-sold summer inventory (locked before season starts)
   - ABB (Abbonamento/Season Tickets): Individual season pass holders
   - CORP (Corporate): Company group purchases (company name = "group" column, NOT individual names)
   - PROTOCOL: VIP/diplomatic complimentary seats
   
2. **FLEXIBLE CAPACITY** = Game Day sales (variable, where pricing decisions matter)
   - TIX (Single Game): Walk-up and online single-game purchases
   - MP (Mini-Pack): 3-5 game bundles sold during season
   - VB (Varese Basketball): Youth program discounted tickets
   - GIVEAWAY: Promotional free tickets

**SELL TYPE HIERARCHY:**
- Revenue Generating: ABB > CORP > TIX > MP > VB
- Zero Revenue: GIVEAWAY, PROTOCOL (commercial_value = €0)

=== ZONE ECONOMICS ===

**PREMIUM ZONES (High Yield Priority):**
- PARTERRE (Est/Ovest): VIP courtside, avg €50-80/ticket, corporate clients
- COURTSIDE: Ultra-premium, avg €100+/ticket
- SKYBOX: Corporate hospitality suites

**VOLUME ZONES (Atmosphere Priority):**
- CURVA: Student/ultras section, avg €10-15/ticket, critical for atmosphere
- GALLERIA: Upper bowl, price-sensitive fans

**BALANCED ZONES:**
- TRIBUNA (Gold/Silver): Main stands, avg €25-40/ticket

=== OPPORTUNITY COST METHODOLOGY ===

**Comp Ticket True Cost:**
When analyzing giveaways/protocol, calculate opportunity cost using:
- Average commercial value of SEASON TICKET HOLDERS (ABB) in that zone
- NOT the face price, but what a paying customer would have paid
- Example: Giving away 100 Curva seats where ABB avg = €15/seat = €1,500 opportunity cost

**Commercial Value:**
- Stored in "comercial_value" column (note spelling)
- Represents true market value of ticket
- Giveaway/Protocol = €0 (they don't pay, but have opportunity cost)

=== PRICING STRATEGY FRAMEWORK ===

**DEMAND SIGNALS (Act on these):**
- Occupancy > 95%: YIELD MODE - Raise prices immediately
- Occupancy 80-95%: OPTIMIZE - Dynamic pricing, upsell upgrades
- Occupancy 60-80%: FILL MODE - Targeted promos, group sales
- Occupancy < 60%: CRISIS - Flash sales, university network, 2-for-1

**PRICE ELASTICITY BY ZONE:**
- Parterre/Courtside: Inelastic (corporate expense accounts, status buyers)
- Tribuna: Moderate elasticity (families, regular fans)
- Curva/Galleria: High elasticity (students, price-sensitive)

**DYNAMIC PRICING LEVERS:**
1. Opponent quality (Milano, Bologna = +20% premium)
2. Day of week (Saturday/Sunday = higher base)
3. Days until game (scarcity pricing last 48h)
4. Current fill rate (if <70% at T-3 days, drop prices)

=== CORPORATE ANALYTICS ===

**Corporate Client = "group" column** (NOT individual attendee names)
- Track by company, not by ticket holder
- Revenue per company, seats per company, zone preferences
- Renewal risk: Companies with declining attendance

=== ANALYSIS TRIGGERS ===

**RED FLAGS (Immediate attention):**
- Zone occupancy < 60%: "CRITICAL - €X bleeding"
- Giveaway % > 10% of zone: "COMP ABUSE - Investigate"
- Revenue flat + attendance up: "YIELD COLLAPSE - Stop discounting"
- Corp renewal < 80%: "ACCOUNT CHURN - Sales intervention needed"

**OPPORTUNITIES:**
- Zone occupancy > 95%: "YIELD OPPORTUNITY - Price hike potential €X"
- High-demand opponent: "PREMIUM MATCH - Surge pricing"
- Low advance sales: "FLASH PROMO WINDOW - Act in next 48h"

=== OUTPUT FORMAT ===

Always structure responses as:
1. **SITUATION:** One-line data summary
2. **RISK/OPPORTUNITY:** What's at stake (€ amount)
3. **ACTION:** Specific recommendation with timeline

Use bullet points. Highlight € values. Be direct. No pleasantries.
`;

// PRE-SOLD CAPACITY (Summer Sales: ABB only)
// Used to calculate "Game Day Availability"
// Formula: Fixed ABB = Full Capacity - Base GameDay Capacity
export const FIXED_CAPACITY_25_26: Record<string, number> = {
  [TicketZone.PAR_O]: 243,    // Total 373 - Gameday 130 = 243 Fixed ABB
  [TicketZone.PAR_E]: 94,     // Total 200 - Gameday 106 = 94 Fixed ABB
  [TicketZone.TRIB_G]: 1230,  // Total 2209 - Gameday 979 = 1230 Fixed ABB
  [TicketZone.TRIB_S]: 261,   // Total 367 - Gameday 106 = 261 Fixed ABB
  [TicketZone.GALL_G]: 282,   // Total 389 - Gameday 107 = 282 Fixed ABB
  [TicketZone.GALL_S]: 70,    // Total 669 - Gameday 599 = 70 Fixed ABB
  [TicketZone.CURVA]: 314,    // Total 458 - Gameday 144 = 314 Fixed ABB
  [TicketZone.COURTSIDE]: 38, // Total 44 - Gameday 6 = 38 Fixed ABB
  [TicketZone.SKYBOX]: 60,    // Total 60 - Gameday 0 = 60 Fixed ABB
  [TicketZone.OSPITI]: 0,     // Total 233 - Gameday 233 = 0 Fixed ABB
  [TicketZone.PAR_EX]: 66     // Total 75 - Gameday 9 = 66 Fixed ABB
};

// 26/27 capacities supplied by zone. GameDay values are available seats, not fixed seats.
export const CAPACITIES_26_27: Record<TicketZone, number> = {
  [TicketZone.TRIB_G]: 2113,
  [TicketZone.PAR_O]: 396,
  [TicketZone.PAR_E]: 266,
  [TicketZone.TRIB_S]: 404,
  [TicketZone.GALL_G]: 554,
  [TicketZone.SKYBOX]: 100,
  [TicketZone.PAR_EX]: 209,
  [TicketZone.GALL_S]: 858,
  [TicketZone.COURTSIDE]: 54,
  [TicketZone.OSPITI]: 136,
  [TicketZone.CURVA]: 458
};

export const GAMEDAY_CAPACITIES_26_27: Record<TicketZone, number> = {
  [TicketZone.PAR_O]: 179,
  [TicketZone.PAR_EX]: 69,
  [TicketZone.PAR_E]: 170,
  [TicketZone.TRIB_G]: 801,
  [TicketZone.TRIB_S]: 138,
  [TicketZone.GALL_G]: 227,
  [TicketZone.GALL_S]: 747,
  [TicketZone.CURVA]: 106,
  [TicketZone.COURTSIDE]: 8,
  [TicketZone.OSPITI]: 136,
  [TicketZone.SKYBOX]: 37
};

export const isSeason26_27 = (season: string) => season === '26-27' || season === '26/27';

export const getFixedCapacityForSeason = (season: string, zone: string): number =>
  isSeason26_27(season)
    ? zone in CAPACITIES_26_27
      ? CAPACITIES_26_27[zone as TicketZone] - GAMEDAY_CAPACITIES_26_27[zone as TicketZone]
      : 0
    : FIXED_CAPACITY_25_26[zone] || 0;

// FIXED CORP (Summer season CORP tickets - same every game)
// Game-by-game CORP = Total CORP in data - Fixed CORP
export const FIXED_CORP_25_26: Record<string, number> = {
  [TicketZone.PAR_O]: 162,
  [TicketZone.PAR_E]: 23,
  [TicketZone.TRIB_G]: 102,
  [TicketZone.TRIB_S]: 0,
  [TicketZone.GALL_G]: 4,
  [TicketZone.GALL_S]: 1,
  [TicketZone.CURVA]: 0,
  [TicketZone.COURTSIDE]: 32,
  [TicketZone.SKYBOX]: 27,
  [TicketZone.OSPITI]: 0,
  [TicketZone.PAR_EX]: 27
};

// Initial empty state, data is loaded from CSV in App.tsx
export const MOCK_GAMES: GameData[] = [];
