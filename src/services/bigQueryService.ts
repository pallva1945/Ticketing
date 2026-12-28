import { BigQuery } from '@google-cloud/bigquery';
import { readCompleteCRMQuery, CompleteCRMResult } from './crmPagination';
import { queryFast } from './financeFastTables';

const PROJECT_ID = process.env.BIGQUERY_PROJECT_ID || 'ticketing-migration';
const DATASET_ID = process.env.BIGQUERY_DATASET_ID || 'ticketing_migration';
const TABLE_ID = process.env.BIGQUERY_TABLE_ID || 'extended_db_final';

let bigquery: BigQuery | null = null;

export function getBigQueryClient(): BigQuery {
  if (!bigquery) {
    const credentials = process.env.GOOGLE_CLOUD_CREDENTIALS;
    if (!credentials) {
      throw new Error('GOOGLE_CLOUD_CREDENTIALS environment variable is not set');
    }
    
    try {
      const parsedCredentials = JSON.parse(credentials);
      bigquery = new BigQuery({
        projectId: PROJECT_ID,
        credentials: parsedCredentials
      });
    } catch (error) {
      throw new Error('Failed to parse GOOGLE_CLOUD_CREDENTIALS JSON');
    }
  }
  return bigquery;
}

const VB_TABLE = 'ticketing-migration.ticketing_migration.sg_db';

export interface FinanceSiteLine {
  site_tab: string;
  site_section: string;
  site_line: string;
  period: string;
  amount: number;
}

/** Finance has its own dataset/location; never redirect the other BigQuery readers. */
export async function fetchFinanceSiteLines(): Promise<FinanceSiteLine[]> {
  const rows = await queryFast(getBigQueryClient(), {
    query: `SELECT site_tab, site_section, site_line, period, amount
      FROM \`ticketing-migration.finance.site_lines_monthly\`
      WHERE site_tab IN ('sga', 'vb', 'venue_rev', 'bops_rev', 'vertical_rev')
      ORDER BY period, site_tab, site_section, site_line`,
    location: 'EU',
  });
  return rows.map((row: any) => {
    const period = typeof row.period === 'string' ? row.period : row.period?.value;
    const amount = Number(row.amount?.value ?? row.amount);
    if (!/^\d{4}-\d{2}-01$/.test(period || '') || !Number.isFinite(amount) || !row.site_line?.trim()) {
      throw new Error('Invalid period, amount or line label in finance.site_lines_monthly');
    }
    return { site_tab: row.site_tab, site_section: row.site_section, site_line: row.site_line, period, amount };
  });
}

/** Management-books screen: one row per vertical per month (goal, earned when closed). */
export interface CorpScreenRow {
  vertical: string; period: string; closed_month: boolean; goal_revenue: number;
  earned_revenue: number | null; cost: number | null; home_games_played: number | null; earned_source: string | null;
}

export async function fetchCorpScreenMonthly(): Promise<CorpScreenRow[]> {
  const rows = await queryFast(getBigQueryClient(), {
    query: `SELECT vertical, period, closed_month, goal_revenue, earned_revenue, cost, home_games_played, earned_source
      FROM \`ticketing-migration.finance.corp_screen_monthly\`
      ORDER BY vertical, period`,
    location: 'EU',
  });
  const num = (v: any): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v?.value ?? v);
    if (!Number.isFinite(n)) throw new Error('Invalid number in finance.corp_screen_monthly');
    return n;
  };
  return rows.map((row: any) => {
    const period = typeof row.period === 'string' ? row.period : row.period?.value;
    if (!/^\d{4}-\d{2}-01$/.test(period || '') || !String(row.vertical || '').trim()) {
      throw new Error('Invalid period or vertical in finance.corp_screen_monthly');
    }
    return {
      vertical: String(row.vertical), period, closed_month: row.closed_month === true,
      goal_revenue: num(row.goal_revenue) ?? 0, earned_revenue: num(row.earned_revenue),
      cost: num(row.cost), home_games_played: num(row.home_games_played), earned_source: row.earned_source ?? null,
    };
  });
}

/** Ticketing + GameDay goal by competition phase and month (combined goal). */
export async function fetchCorpPhaseGoals(): Promise<import('../utils/corpVerticals').CorpPhaseGoalRow[]> {
  const rows = await queryFast(getBigQueryClient(), {
    query: `SELECT period, phase, ord, home_games, weight, contingent, goal
      FROM \`ticketing-migration.finance.corp_gameday_phase_goals\`
      ORDER BY ord, period`,
    location: 'EU',
  });
  return rows.map((row: any) => {
    const period = typeof row.period === 'string' ? row.period : row.period?.value;
    const goal = Number(row.goal?.value ?? row.goal);
    const homeGames = Number(row.home_games?.value ?? row.home_games);
    if (!/^\d{4}-\d{2}-01$/.test(period || '') || !String(row.phase || '').trim() || !Number.isFinite(goal) || !Number.isFinite(homeGames)) {
      throw new Error('Invalid row in finance.corp_gameday_phase_goals');
    }
    return { period, phase: String(row.phase), ord: Number(row.ord?.value ?? row.ord), home_games: homeGames,
      weight: Number(row.weight), contingent: row.contingent === true, goal };
  });
}

/** Arena merchandise sold on game days, per month (booked inside GameDay in the books). */
export async function fetchCorpArenaMerchandise(): Promise<{ period: string; closed_month: boolean; goal_revenue: number; earned_revenue: number | null }[]> {
  const rows = await queryFast(getBigQueryClient(), {
    query: `SELECT period, closed_month, goal_revenue, earned_revenue
      FROM \`ticketing-migration.finance.corp_gameday_components_monthly\`
      WHERE component = 'Arena merchandise'
      ORDER BY period`,
    location: 'EU',
  });
  if (!rows.length) throw new Error('No arena merchandise rows in finance.corp_gameday_components_monthly');
  return rows.map((row: any) => {
    const period = typeof row.period === 'string' ? row.period : row.period?.value;
    const raw = row.earned_revenue;
    const earned = raw === null || raw === undefined ? null : Number(raw?.value ?? raw);
    const goal = Number(row.goal_revenue?.value ?? row.goal_revenue ?? 0);
    if (!/^\d{4}-\d{2}-01$/.test(period || '') || (earned !== null && !Number.isFinite(earned)) || !Number.isFinite(goal)) {
      throw new Error('Invalid arena merchandise row in finance.corp_gameday_components_monthly');
    }
    return { period, closed_month: row.closed_month === true, goal_revenue: goal, earned_revenue: earned };
  });
}

// ---- Finance section (restricted): P&L, balance sheet, cash flow ----------------
// Fixed, parameterless SELECTs on the EU finance dataset. Values are normalised here
// (DATE → 'YYYY-MM-DD', NUMERIC → number) so callers never see BigQuery wrapper types.

export interface FinPlRow { period: string; report_line: string; statement_section: string; kind: string; actual: number | null; budget: number | null; closed_month: boolean; }
export interface FinBsRow { month_end: string; ord: number; side: string; block: string; line: string; amount: number; }
export interface FinCfRow { period: string; ord: number; block: string; line: string; amount: number; }

const finDate = (v: any): string => {
  const d = typeof v === 'string' ? v : v?.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) throw Object.assign(new Error('Invalid date in finance report'), { code: 'invalid_date' });
  return d;
};
const finNum = (v: any): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(typeof v === 'object' ? String(v.value ?? v) : v);
  if (!Number.isFinite(n)) throw Object.assign(new Error('Invalid amount in finance report'), { code: 'invalid_amount' });
  return n;
};
/** Stored copies (`_t`) first, the views if that fails. */
const finQuery = async (query: string) => (await queryFast(getBigQueryClient(), { query, location: 'EU' })) as any[];

export async function fetchFinancePl(): Promise<FinPlRow[]> {
  const rows = await finQuery(`SELECT period, report_line, statement_section, kind, actual, budget, closed_month
    FROM \`ticketing-migration.finance.fin_pl_monthly\` ORDER BY period, statement_section, report_line`);
  return rows.map(r => ({
    period: finDate(r.period), report_line: String(r.report_line ?? ''), statement_section: String(r.statement_section ?? ''),
    kind: String(r.kind ?? ''), actual: finNum(r.actual), budget: finNum(r.budget), closed_month: r.closed_month === true,
  }));
}

/** One ledger entry behind a P&L cell (`finance.fin_pl_detail`). Descriptions arrive already masked. */
export interface FinPlDetailRow {
  period: string; reportLine: string; entryType: string | null; bookedDate: string | null; company: string | null;
  description: string | null; sourceText: string | null; documentRef: string | null; accountCode: string | null; accountName: string | null;
  businessUnit: string | null; category: string | null; subcategory: string | null; accrualRule: string | null; ruleSource: string | null;
  amountBooked: number | null; amount: number; movementKey: string | null;
}
export interface FinPlDetail { total: number; count: number; truncated: boolean; rows: FinPlDetailRow[]; }
export const PL_DETAIL_LIMIT = 2000;
/** Fixed query; only parameters vary. Total and count cover the full set, before the row cap. */
export const PL_DETAIL_QUERY = `SELECT period, report_line, entry_type, booked_date, company, description, source_text, document_ref,
    account_code, account_name, business_unit, category, subcategory, accrual_rule, rule_source, amount_booked, amount, movement_key,
    SUM(amount) OVER () AS total_amount, COUNT(*) OVER () AS total_count
  FROM \`ticketing-migration.finance.fin_pl_detail\`
  WHERE report_line IN UNNEST(@lines) AND period IN UNNEST(@periods)
  ORDER BY ABS(amount) DESC, period, report_line, booked_date
  LIMIT @limit`;

/** `lines` = report_line values, `months` = 'YYYY-MM' (already validated against the P&L by the caller). */
export async function fetchFinancePlDetail(lines: string[], months: string[]): Promise<FinPlDetail> {
  if (!lines.length || !months.length) return { total: 0, count: 0, truncated: false, rows: [] };
  const bq = getBigQueryClient();
  // DATE values must be BigQuery date objects: typed plain strings silently match nothing.
  const [rows] = await bq.query({
    query: PL_DETAIL_QUERY, location: 'EU',
    params: { lines, periods: months.map(m => bq.date(`${m}-01`)), limit: PL_DETAIL_LIMIT },
    types: { lines: ['STRING'], limit: 'INT64' },
  });
  const str = (v: any) => (v === null || v === undefined ? null : String(v));
  const date = (v: any) => (v === null || v === undefined ? null : finDate(v));
  const out = (rows as any[]).map((r): FinPlDetailRow => ({
    period: finDate(r.period), reportLine: String(r.report_line ?? ''), entryType: str(r.entry_type), bookedDate: date(r.booked_date),
    company: str(r.company), description: str(r.description), sourceText: str(r.source_text), documentRef: str(r.document_ref),
    accountCode: str(r.account_code), accountName: str(r.account_name), businessUnit: str(r.business_unit), category: str(r.category),
    subcategory: str(r.subcategory), accrualRule: str(r.accrual_rule), ruleSource: str(r.rule_source),
    amountBooked: finNum(r.amount_booked), amount: finNum(r.amount) ?? 0, movementKey: str(r.movement_key),
  }));
  const first = (rows as any[])[0];
  const count = first ? Number(finNum(first.total_count) ?? 0) : 0;
  return { total: first ? Math.round((finNum(first.total_amount) ?? 0) * 100) / 100 : 0, count, truncated: count > out.length, rows: out };
}

export async function fetchFinanceBs(): Promise<FinBsRow[]> {
  const rows = await finQuery(`SELECT month_end, ord, side, block, line, amount
    FROM \`ticketing-migration.finance.fin_bs_monthly\` ORDER BY month_end, ord`);
  return rows.map(r => ({
    month_end: finDate(r.month_end), ord: finNum(r.ord) ?? 0, side: String(r.side ?? ''), block: String(r.block ?? ''),
    line: String(r.line ?? ''), amount: finNum(r.amount) ?? 0,
  }));
}

export async function fetchFinanceCf(): Promise<FinCfRow[]> {
  const rows = await finQuery(`SELECT period, ord, block, line, amount
    FROM \`ticketing-migration.finance.fin_cf_report\` ORDER BY period, ord`);
  return rows.map(r => ({
    period: finDate(r.period), ord: finNum(r.ord) ?? 0, block: String(r.block ?? ''), line: String(r.line ?? ''), amount: finNum(r.amount) ?? 0,
  }));
}

export interface VBRawRow {
  timestamp: string;
  Practice_Load: number | null;
  Height: number | null;
  Player: string | null;
  Weight: number | null;
  Wingspan: number | null;
  Standing_Reach: number | null;
  Date_of_Session: string | null;
  Vitamins_Load: number | null;
  Weights_Load: number | null;
  BodyFat: number | null;
  Pure_Vertical_Jump: number | null;
  No_Step_Vertical_Jump: number | null;
  Sprint: number | null;
  Cone_Drill: number | null;
  Deadlift: number | null;
  Shoots_Taken: number | null;
  Shoots_Made: number | null;
  email: string | null;
  Game_Load: number | null;
  Form_Shooting: number | null;
  Injured: number | null;
  National_Team: number | null;
}

export interface VBMergedSession {
  player: string;
  date: string;
  practiceLoad: number | null;
  vitaminsLoad: number | null;
  weightsLoad: number | null;
  gameLoad: number | null;
  height: number | null;
  weight: number | null;
  wingspan: number | null;
  standingReach: number | null;
  bodyFat: number | null;
  pureVertical: number | null;
  noStepVertical: number | null;
  sprint: number | null;
  coneDrill: number | null;
  deadlift: number | null;
  shootsTaken: number | null;
  shootsMade: number | null;
  shootingPct: number | null;
  formShooting: number | null;
  injured: number | null;
  nationalTeam: number | null;
}

function getField(row: any, ...keys: string[]): any {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null) {
      const val = row[k];
      if (typeof val === 'object' && val !== null && val.value !== undefined) return val.value;
      return val;
    }
  }
  return null;
}

function parseSlashDate(s: string): string | null {
  const parts = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!parts) return null;
  const [, a, b, y] = parts;
  const aNum = parseInt(a, 10);
  const bNum = parseInt(b, 10);
  if (aNum > 12) {
    return `${y}-${bNum.toString().padStart(2, '0')}-${aNum.toString().padStart(2, '0')}`;
  }
  if (bNum > 12) {
    return `${y}-${aNum.toString().padStart(2, '0')}-${bNum.toString().padStart(2, '0')}`;
  }
  return `${y}-${bNum.toString().padStart(2, '0')}-${aNum.toString().padStart(2, '0')}`;
}

function unwrapBQValue(val: any): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'object' && val.value !== undefined) return String(val.value);
  return String(val);
}

function parseVBDate(row: any): string {
  const dos = unwrapBQValue(getField(row, 'date_of_session', 'Date_of_Session'));
  if (dos && dos.trim()) {
    const s = dos.trim();
    const parsed = parseSlashDate(s);
    if (parsed) return parsed;
    const dt = new Date(s);
    if (!isNaN(dt.getTime()) && dt.getFullYear() >= 2000) return dt.toISOString().split('T')[0];
  }
  const ts = unwrapBQValue(row.timestamp);
  if (ts) {
    const s = ts.trim();
    const parsed = parseSlashDate(s);
    if (parsed) return parsed;
    const dt = new Date(s);
    if (!isNaN(dt.getTime()) && dt.getFullYear() >= 2000) return dt.toISOString().split('T')[0];
  }
  return 'unknown';
}

function coalesce(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a !== null && a !== undefined && !isNaN(Number(a))) return Number(a);
  if (b !== null && b !== undefined && !isNaN(Number(b))) return Number(b);
  return null;
}

function mergeVBRows(rows: any[]): VBMergedSession[] {
  const groups = new Map<string, any[]>();
  
  for (const row of rows) {
    const player = getField(row, 'player', 'Player');
    if (!player || !String(player).trim()) continue;
    const playerName = String(player).trim();
    const date = parseVBDate(row);
    const key = `${playerName.toLowerCase()}|${date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  
  const merged: VBMergedSession[] = [];
  for (const [, groupRows] of groups) {
    const firstPlayer = getField(groupRows[0], 'player', 'Player');
    const base: VBMergedSession = {
      player: String(firstPlayer).trim(),
      date: parseVBDate(groupRows[0]),
      practiceLoad: null, vitaminsLoad: null, weightsLoad: null, gameLoad: null,
      height: null, weight: null, wingspan: null, standingReach: null, bodyFat: null,
      pureVertical: null, noStepVertical: null, sprint: null, coneDrill: null, deadlift: null,
      shootsTaken: null, shootsMade: null, shootingPct: null,
      formShooting: null, injured: null, nationalTeam: null,
    };
    
    for (const r of groupRows) {
      base.practiceLoad = coalesce(base.practiceLoad, getField(r, 'practice_load', 'Practice_Load'));
      base.vitaminsLoad = coalesce(base.vitaminsLoad, getField(r, 'vitamins_load', 'Vitamins_Load'));
      base.weightsLoad = coalesce(base.weightsLoad, getField(r, 'weights_load', 'Weights_Load'));
      base.gameLoad = coalesce(base.gameLoad, getField(r, 'game_load', 'Game_Load'));
      base.height = coalesce(base.height, getField(r, 'height', 'Height'));
      base.weight = coalesce(base.weight, getField(r, 'weight', 'Weight'));
      base.wingspan = coalesce(base.wingspan, getField(r, 'wingspan', 'Wingspan'));
      base.standingReach = coalesce(base.standingReach, getField(r, 'standing_reach', 'Standing_Reach'));
      const rawSF = getField(r, 'body_fat', 'BodyFat');
      if (rawSF !== null && rawSF !== undefined) {
        const S = Number(rawSF);
        if (!isNaN(S) && S > 0) {
          base.bodyFat = coalesce(base.bodyFat, S);
        }
      }
      base.pureVertical = coalesce(base.pureVertical, getField(r, 'pure_vertical_jump', 'Pure_Vertical_Jump'));
      base.noStepVertical = coalesce(base.noStepVertical, getField(r, 'no_step_vertical_jump', 'No_Step_Vertical_Jump'));
      const rawSprint = getField(r, 'sprint', 'Sprint');
      base.sprint = coalesce(base.sprint, rawSprint !== null && rawSprint > 50 ? Math.round(rawSprint) / 100 : rawSprint);
      const rawConeDrill = getField(r, 'cone_drill', 'Cone_Drill');
      base.coneDrill = coalesce(base.coneDrill, rawConeDrill !== null && rawConeDrill > 50 ? Math.round(rawConeDrill) / 100 : rawConeDrill);
      base.deadlift = coalesce(base.deadlift, getField(r, 'deadlift', 'Deadlift'));
      base.shootsTaken = coalesce(base.shootsTaken, getField(r, 'shots_taken', 'Shoots_Taken'));
      base.shootsMade = coalesce(base.shootsMade, getField(r, 'shots_made', 'Shoots_Made'));
      base.formShooting = coalesce(base.formShooting, getField(r, 'form_shooting', 'Form_Shooting'));
      base.injured = coalesce(base.injured, getField(r, 'injured', 'Injured'));
      base.nationalTeam = coalesce(base.nationalTeam, getField(r, 'national_team', 'National_Team'));
    }
    
    if (base.shootsTaken && base.shootsTaken > 0 && base.shootsMade !== null) {
      base.shootingPct = Math.round((base.shootsMade / base.shootsTaken) * 1000) / 10;
    }
    
    merged.push(base);
  }
  
  return merged.sort((a, b) => a.date.localeCompare(b.date));
}

const VB_PROFILE_TABLE = 'ticketing-migration.ticketing_migration.sg_profile';

export interface VBPlayerProfile {
  name: string;
  email: string | null;
  cellNumber: string | null;
  momHeight: number | null;
  dadHeight: number | null;
  dob: string | null;
  role: string | null;
  midParentalHeight: number | null;
  mugShot: string | null;
  season: string | null;
  passport: string | null;
  italianFormation: number | null;
  soyStatus: string | null;
  eoyStatus: string | null;
  year1Destination: string | null;
  revenueGenerated: number | null;
  minLate: number | null;
  strength1: string | null;
  strength2: string | null;
  strength3: string | null;
  weakness1: string | null;
  weakness2: string | null;
  weakness3: string | null;
  poe1: string | null;
  poe2: string | null;
  poe3: string | null;
  workEthic: number | null;
  personality: number | null;
}

export async function fetchVBProfilesFromBigQuery(): Promise<{ success: boolean; data: VBPlayerProfile[] }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT * FROM \`${VB_PROFILE_TABLE}\``;
    const [rows] = await client.query({ query });

    const HEADER_VALUES = new Set(['name', 'email', 'cell_n', 'mom_height', 'dad_height', 'dob', 'role', 'mid_parental_height', 'mug_shot', 'season', 'passport', 'italian_formation', 'soy_status', 'eoy_status', 'year_1_destination', 'revenue_generated']);
    const validRows = rows.filter((row: any) => {
      const name = getField(row, 'Name', 'name', 'string_field_0');
      if (!name || !String(name).trim()) return false;
      if (HEADER_VALUES.has(String(name).trim().toLowerCase())) return false;
      return true;
    });

    const profiles: VBPlayerProfile[] = validRows.map((row: any) => {
      const rawSeason = getField(row, 'Season', 'season', 'string_field_9');
      let season: string | null = null;
      if (rawSeason) {
        const s = String(rawSeason).trim();
        if (s.match(/^\d{2}-\d{2}$/)) {
          const [a, b] = s.split('-');
          season = `20${a}/${b}`;
        } else {
          season = s;
        }
      }

      return {
        name: String(getField(row, 'Name', 'name', 'string_field_0') || '').trim(),
        email: getField(row, 'Email', 'email', 'string_field_1') ? String(getField(row, 'Email', 'email', 'string_field_1')).trim() : null,
        cellNumber: getField(row, 'Cell_N', 'cell_n', 'string_field_2') ? String(getField(row, 'Cell_N', 'cell_n', 'string_field_2')).trim() : null,
        momHeight: parseFloat(getField(row, 'Mom_Height', 'mom_height', 'string_field_3')) || null,
        dadHeight: parseFloat(getField(row, 'Dad_Height', 'dad_height', 'string_field_4')) || null,
        dob: getField(row, 'DOB', 'dob', 'string_field_5') ? String(getField(row, 'DOB', 'dob', 'string_field_5')).trim() : null,
        role: getField(row, 'Role', 'role', 'string_field_6') ? String(getField(row, 'Role', 'role', 'string_field_6')).trim() : null,
        midParentalHeight: parseFloat(getField(row, 'Mid_Parental_Height', 'mid_parental_height', 'string_field_7')) || null,
        mugShot: getField(row, 'Mug_Shot', 'mug_shot', 'string_field_8') ? String(getField(row, 'Mug_Shot', 'mug_shot', 'string_field_8')).trim() : null,
        season,
        passport: getField(row, 'Passport', 'passport', 'string_field_10') ? String(getField(row, 'Passport', 'passport', 'string_field_10')).trim() : null,
        italianFormation: getField(row, 'Italian_Formation', 'italian_formation', 'string_field_11') != null ? parseInt(getField(row, 'Italian_Formation', 'italian_formation', 'string_field_11')) : null,
        soyStatus: getField(row, 'SoY_Status', 'soy_status', 'string_field_12') ? String(getField(row, 'SoY_Status', 'soy_status', 'string_field_12')).trim() : null,
        eoyStatus: getField(row, 'EoY_Status', 'eoy_status', 'string_field_13') ? String(getField(row, 'EoY_Status', 'eoy_status', 'string_field_13')).trim() : null,
        year1Destination: getField(row, 'Year_1_Destination', 'year_1_destination', 'string_field_14') ? String(getField(row, 'Year_1_Destination', 'year_1_destination', 'string_field_14')).trim() : null,
        revenueGenerated: parseFloat(getField(row, 'Revenue_Generated', 'revenue_generated', 'string_field_15')) || null,
        minLate: parseFloat(getField(row, 'Min_Late', 'min_late', 'string_field_16')) || null,
        strength1: getField(row, 'Strenght_1', 'strenght_1', 'Strength_1', 'strength_1', 'string_field_17') ? String(getField(row, 'Strenght_1', 'strenght_1', 'Strength_1', 'strength_1', 'string_field_17')).trim() : null,
        strength2: getField(row, 'Strenght_2', 'strenght_2', 'Strength_2', 'strength_2', 'string_field_18') ? String(getField(row, 'Strenght_2', 'strenght_2', 'Strength_2', 'strength_2', 'string_field_18')).trim() : null,
        strength3: getField(row, 'Strenght_3', 'strenght_3', 'Strength_3', 'strength_3', 'string_field_19') ? String(getField(row, 'Strenght_3', 'strenght_3', 'Strength_3', 'strength_3', 'string_field_19')).trim() : null,
        weakness1: getField(row, 'Weaknesess_1', 'weaknesess_1', 'Weakness_1', 'weakness_1', 'string_field_20') ? String(getField(row, 'Weaknesess_1', 'weaknesess_1', 'Weakness_1', 'weakness_1', 'string_field_20')).trim() : null,
        weakness2: getField(row, 'Weaknesess_2', 'weaknesess_2', 'Weakness_2', 'weakness_2', 'string_field_21') ? String(getField(row, 'Weaknesess_2', 'weaknesess_2', 'Weakness_2', 'weakness_2', 'string_field_21')).trim() : null,
        weakness3: getField(row, 'Weaknesess_3', 'weaknesess_3', 'Weakness_3', 'weakness_3', 'string_field_22') ? String(getField(row, 'Weaknesess_3', 'weaknesess_3', 'Weakness_3', 'weakness_3', 'string_field_22')).trim() : null,
        poe1: getField(row, 'POE_1', 'poe_1', 'string_field_23') ? String(getField(row, 'POE_1', 'poe_1', 'string_field_23')).trim() : null,
        poe2: getField(row, 'POE_2', 'poe_2', 'string_field_24') ? String(getField(row, 'POE_2', 'poe_2', 'string_field_24')).trim() : null,
        poe3: getField(row, 'POE_3', 'poe_3', 'string_field_25') ? String(getField(row, 'POE_3', 'poe_3', 'string_field_25')).trim() : null,
        workEthic: parseFloat(getField(row, 'Work_Ethic', 'work_ethic', 'string_field_26')) || null,
        personality: parseFloat(getField(row, 'Personality', 'personality', 'string_field_27')) || null,
        category: getField(row, 'Category', 'category', 'string_field_28') ? String(getField(row, 'Category', 'category', 'string_field_28')).trim() : null,
      };
    });

    return { success: true, data: profiles };
  } catch (error: any) {
    console.error('VB Profile BigQuery fetch error:', error.message);
    return { success: false, data: [] };
  }
}

const VB_IND_GAMES_TABLE = 'ticketing-migration.ticketing_migration.sg_ind_games';

export interface VBIndGame {
  player_name: string;
  player_id: number;
  game_date: number;
  team_name: string;
  opponent_name: string;
  final_score: string;
  team_score: number;
  opponent_score: number;
  competition_name: string;
  competition_team_id: number;
  side: string | null;
  win_lose: string | null;
  starter: number;
  minutes_calc: string | null;
  minute: number | null;
  seconds: number | null;
  pts: number;
  pts2_made: number;
  pts2_all: number;
  pts3_made: number;
  pts3_all: number;
  ft_made: number;
  ft_all: number;
  total_rebounds: number;
  offensive_rebound: number;
  defensive_rebound: number;
  assist: number;
  turnover: number;
  steal: number;
  block: number;
  personal_foul: number;
  plusminus_bs: number;
  val: number;
}

function excelDateToISO(serial: number | null): string | null {
  if (serial === null || serial === undefined || isNaN(serial) || serial < 1 || serial > 100000) return null;
  const epoch = new Date(1899, 11, 30);
  const d = new Date(epoch.getTime() + serial * 86400000);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().substring(0, 10);
}

export async function fetchVBIndGamesFromBigQuery(): Promise<{ success: boolean; data: VBIndGame[] }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT player_name, player_id, game_date, team_name, opponent_name, final_score, team_score, opponent_score, competition_name, competition_team_id, side, win_lose, starter, minutes_calc, minute, seconds, pts, pts2_made, pts2_all, pts2_per, pts3_made, pts3_all, pts3_per, ft_made, ft_all, ft_per, fg_made, fg_all, fg_per, efg_per, ts_per, total_rebounds, offensive_rebound, offensive_rebound_per, defensive_rebound, defensive_rebound_per, assist, turnover, to_per, steal, steal_chance, block, block_chance, personal_foul, plusminus_bs, val, usg_per, off_rtg, def_rtg, net_rtg, poss, poss_team, ppp, fta_per_40, kills FROM \`${VB_IND_GAMES_TABLE}\` WHERE player_name IS NOT NULL ORDER BY game_date DESC`;
    const [rows] = await client.query({ query });
    const data = rows.map((r: any) => ({
      ...r,
      game_date_iso: r.game_date ? excelDateToISO(r.game_date) : null,
      minute: r.minute != null ? parseFloat(r.minute) : null,
      seconds: r.seconds != null ? parseFloat(r.seconds) : null,
      pts: r.pts || 0,
      pts2_made: r.pts2_made || 0,
      pts2_all: r.pts2_all || 0,
      pts3_made: r.pts3_made || 0,
      pts3_all: r.pts3_all || 0,
      ft_made: r.ft_made || 0,
      ft_all: r.ft_all || 0,
      total_rebounds: r.total_rebounds || 0,
      offensive_rebound: r.offensive_rebound || 0,
      defensive_rebound: r.defensive_rebound || 0,
      assist: r.assist || 0,
      turnover: r.turnover || 0,
      steal: r.steal || 0,
      block: r.block || 0,
      personal_foul: r.personal_foul || 0,
      plusminus_bs: r.plusminus_bs || 0,
      val: r.val || 0,
    }));
    console.log(`Fetched ${data.length} individual game records from BigQuery`);
    return { success: true, data };
  } catch (error: any) {
    console.error('VB Ind Games BigQuery fetch error:', error.message);
    return { success: false, data: [] };
  }
}

const VB_TEAM_GAMES_TABLE = 'ticketing-migration.ticketing_migration.sg_team_games';

export interface VBTeamGame {
  game_id: number;
  game_date: string;
  game_date_iso: string | null;
  team_name: string;
  opponent_name: string;
  final_score: string;
  team_score: number;
  opponent_score: number;
  competition_name: string;
  league_name: string;
  competition_phase_name: string;
  side: string;
  win_lose: string;
  pts: number;
  pts2_made: number;
  pts2_all: number;
  pts2_per: number;
  pts3_made: number;
  pts3_all: number;
  pts3_per: number;
  ft_made: number;
  ft_all: number;
  ft_per: number;
  fg_made: number;
  fg_all: number;
  fg_per: number;
  efg_per: number;
  ts_per: number;
  total_rebounds: number;
  offensive_rebound: number;
  defensive_rebound: number;
  assist: number;
  turnover: number;
  steal: number;
  block: number;
  personal_foul: number;
  plusminus_bs: number;
  pace: number;
  off_rtg: number;
  def_rtg: number;
  net_rtg: number;
  poss: number;
  ppp: number;
  rim_made: number;
  rim_all: number;
  rim_freq: number;
  paint_made: number;
  paint_all: number;
  paint_freq: number;
  c3_made: number;
  c3_all: number;
  c3_freq: number;
  l3_made: number;
  l3_all: number;
  l3_freq: number;
  morey_fg_made: number;
  morey_fg_all: number;
  morey_per: number;
  morey_freq: number;
  minutes_calc: number;
}

export async function fetchVBTeamGamesFromBigQuery(): Promise<{ success: boolean; data: VBTeamGame[] }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT game_id, game_date, team_name, opponent_name, final_score, team_score, opponent_score, competition_name, league_name, competition_phase_name, side, win_lose, pts, pts2_made, pts2_all, pts2_per, pts3_made, pts3_all, pts3_per, ft_made, ft_all, ft_per, fg_made, fg_all, fg_per, efg_per, ts_per, total_rebounds, offensive_rebound, defensive_rebound, offensive_rebound_per, defensive_rebound_per, offensive_rebound_opp, defensive_rebound_opp, assist, turnover, turnover_per, steal, block, personal_foul, plusminus_bs, pace, off_rtg, def_rtg, net_rtg, poss, ppp, rim_made, rim_all, rim_freq, paint_made, paint_all, paint_freq, c3_made, c3_all, c3_freq, l3_made, l3_all, l3_freq, morey_fg_made, morey_fg_all, morey_per, morey_freq, minutes_calc, fta_per_40, ft_ratio FROM \`${VB_TEAM_GAMES_TABLE}\` ORDER BY game_date DESC`;
    const [rows] = await client.query({ query });
    const data = rows.map((r: any) => {
      const gd = r.game_date?.value || r.game_date;
      const isoDate = typeof gd === 'string' ? gd.substring(0, 10) : (typeof gd === 'number' ? excelDateToISO(gd) : null);
      return {
        ...r,
        game_date_iso: isoDate,
        pts: r.pts || 0,
        pts2_made: r.pts2_made || 0,
        pts2_all: r.pts2_all || 0,
        pts3_made: r.pts3_made || 0,
        pts3_all: r.pts3_all || 0,
        ft_made: r.ft_made || 0,
        ft_all: r.ft_all || 0,
        total_rebounds: r.total_rebounds || 0,
        offensive_rebound: r.offensive_rebound || 0,
        defensive_rebound: r.defensive_rebound || 0,
        assist: r.assist || 0,
        turnover: r.turnover || 0,
        steal: r.steal || 0,
        block: r.block || 0,
        personal_foul: r.personal_foul || 0,
        pace: r.pace || 0,
        poss: r.poss || 0,
      };
    });
    console.log(`Fetched ${data.length} team game records from BigQuery`);
    return { success: true, data };
  } catch (error: any) {
    console.error('VB Team Games BigQuery fetch error:', error.message);
    return { success: false, data: [] };
  }
}

const VB_PROSPECTS_TABLE = 'ticketing-migration.ticketing_migration.sg_prospects';

export interface VBProspect {
  name: string;
  dob: string | null;
  age: number | null;
  height: number | null;
  weight: number | null;
  wingspan: number | null;
  position: string | null;
  secondaryPosition: string | null;
  nationality: string | null;
  secondNationality: string | null;
  passport: string | null;
  teamSchool: string | null;
  language: string | null;
  headshot: string | null;
  video: string | null;
  handlerName: string | null;
  strength: number | null;
  speed: number | null;
  quickness: number | null;
  motor: number | null;
  stamina: number | null;
  athleticismNotes: string | null;
  dribbling: number | null;
  passing: number | null;
  finishing: number | null;
  shooting: number | null;
  defense: number | null;
  basketballIQ: number | null;
  skillsNotes: string | null;
  likeliness: number | null;
  workEthic: number | null;
  coachable: number | null;
  teammate: number | null;
  lifePersonality: number | null;
  generalNotes: string | null;
  timestamp: string | null;
}

export async function fetchVBProspectsFromBigQuery(): Promise<{ success: boolean; data: VBProspect[] }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT * FROM \`${VB_PROSPECTS_TABLE}\``;
    const [rows] = await client.query({ query });

    const prospects: VBProspect[] = rows.map((row: any) => {
      const dobRaw = row.DOB?.value || row.DOB;
      let dob: string | null = null;
      let age: number | null = null;
      if (dobRaw) {
        const d = new Date(dobRaw);
        if (!isNaN(d.getTime())) {
          dob = d.toISOString().substring(0, 10);
          const now = new Date();
          age = Math.floor((now.getTime() - d.getTime()) / (365.25 * 86400000));
        }
      }
      const tsRaw = row.Marca_temporal?.value || row.Marca_temporal;

      return {
        name: (row.Name || '').trim(),
        dob,
        age,
        height: row.Height != null ? Number(row.Height) : null,
        weight: row.Weight != null ? Number(row.Weight) : null,
        wingspan: row.Wingspan != null ? Number(row.Wingspan) : null,
        position: row.Position ? String(row.Position).trim() : null,
        secondaryPosition: row.Secondary_Position && row.Secondary_Position !== 'NA' ? String(row.Secondary_Position).trim() : null,
        nationality: row.Nationality ? String(row.Nationality).trim() : null,
        secondNationality: row.Second_Nationalty && row.Second_Nationalty !== 'NA' ? String(row.Second_Nationalty).trim() : null,
        passport: row.Passport || null,
        teamSchool: row.Team_School ? String(row.Team_School).trim() : null,
        language: row.Language ? String(row.Language).trim() : null,
        headshot: row.Headshot ? String(row.Headshot).replace(/^\[img\]/i, '').replace(/\[\/img\]$/i, '').trim() || null : null,
        video: row.Video || null,
        handlerName: row.Handler_s_Name ? String(row.Handler_s_Name).trim() : null,
        strength: row.Strength != null ? Number(row.Strength) : null,
        speed: row.Speed != null ? Number(row.Speed) : null,
        quickness: row.Quickness != null ? Number(row.Quickness) : null,
        motor: row.Motor != null ? Number(row.Motor) : null,
        stamina: row.Stamina != null ? Number(row.Stamina) : null,
        athleticismNotes: row.Athleticism_notes || null,
        dribbling: row.Dribbling != null ? Number(row.Dribbling) : null,
        passing: row.Passing != null ? Number(row.Passing) : null,
        finishing: row.Finishing != null ? Number(row.Finishing) : null,
        shooting: row.Shooting != null ? Number(row.Shooting) : null,
        defense: row.Defense != null ? Number(row.Defense) : null,
        basketballIQ: row.Basketball_IQ != null ? Number(row.Basketball_IQ) : null,
        skillsNotes: row.Skills_Notes || null,
        likeliness: row.Likeliness != null ? Number(row.Likeliness) : null,
        workEthic: row.Work_Ethic != null ? Number(row.Work_Ethic) : null,
        coachable: row.Coachable != null ? Number(row.Coachable) : null,
        teammate: row.Teammate != null ? Number(row.Teammate) : null,
        lifePersonality: row.Life_Personality != null ? Number(row.Life_Personality) : null,
        generalNotes: row.General_Notes || null,
        timestamp: tsRaw ? new Date(tsRaw).toISOString().substring(0, 10) : null,
      };
    });

    return { success: true, data: prospects };
  } catch (error: any) {
    console.error('VB Prospects BigQuery fetch error:', error.message);
    return { success: false, data: [] };
  }
}

export interface VBPlayerAttributes {
  minLate: number | null;
  strength1: string | null;
  strength2: string | null;
  strength3: string | null;
  weakness1: string | null;
  weakness2: string | null;
  weakness3: string | null;
  poe1: string | null;
  poe2: string | null;
  poe3: string | null;
  workEthic: number | null;
  personality: number | null;
}

function extractPlayerAttributes(rows: any[]): Record<string, VBPlayerAttributes> {
  const attrs: Record<string, VBPlayerAttributes> = {};
  const strField = (val: any): string | null => {
    if (val === null || val === undefined || String(val).trim() === '' || String(val).trim() === '0') return null;
    return String(val).trim();
  };
  for (const row of rows) {
    const player = getField(row, 'player', 'Player');
    if (!player || !String(player).trim()) continue;
    const name = String(player).trim();
    if (!attrs[name]) {
      attrs[name] = { minLate: null, strength1: null, strength2: null, strength3: null, weakness1: null, weakness2: null, weakness3: null, poe1: null, poe2: null, poe3: null, workEthic: null, personality: null };
    }
    const a = attrs[name];
    if (!a.strength1) a.strength1 = strField(getField(row, 'strenght_1', 'Strenght_1', 'Strength_1', 'strength_1'));
    if (!a.strength2) a.strength2 = strField(getField(row, 'strenght_2', 'Strenght_2', 'Strength_2', 'strength_2'));
    if (!a.strength3) a.strength3 = strField(getField(row, 'strenght_3', 'Strenght_3', 'Strength_3', 'strength_3'));
    if (!a.weakness1) a.weakness1 = strField(getField(row, 'Weaknesess_1', 'weaknesess_1', 'Weakness_1', 'weakness_1'));
    if (!a.weakness2) a.weakness2 = strField(getField(row, 'Weaknesess_2', 'weaknesess_2', 'Weakness_2', 'weakness_2'));
    if (!a.weakness3) a.weakness3 = strField(getField(row, 'Weaknesess_3', 'weaknesess_3', 'Weakness_3', 'weakness_3'));
    if (!a.poe1) a.poe1 = strField(getField(row, 'PoE_1', 'poe_1', 'POE_1'));
    if (!a.poe2) a.poe2 = strField(getField(row, 'PoE_2', 'poe_2', 'POE_2'));
    if (!a.poe3) a.poe3 = strField(getField(row, 'PoE_3', 'poe_3', 'POE_3'));
    if (a.workEthic === null) { const v = parseFloat(getField(row, 'Work_Ethic', 'work_ethic')); if (!isNaN(v) && v > 0) a.workEthic = v; }
    if (a.personality === null) { const v = parseFloat(getField(row, 'Personality', 'personality')); if (!isNaN(v) && v > 0) a.personality = v; }
    if (a.minLate === null) { const v = parseFloat(getField(row, 'min_late', 'Min_Late')); if (!isNaN(v) && v > 0) a.minLate = v; }
  }
  return attrs;
}

export async function fetchVBDataFromBigQuery(): Promise<{ success: boolean; data: VBMergedSession[]; rawCount: number; mergedCount: number; players: string[]; playerAttributes: Record<string, VBPlayerAttributes> }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT * FROM \`${VB_TABLE}\` ORDER BY timestamp DESC`;
    const [rows] = await client.query({ query });
    
    const merged = mergeVBRows(rows);
    const players = [...new Set(merged.map(r => r.player))].sort();
    const playerAttributes = extractPlayerAttributes(rows);
    
    return {
      success: true,
      data: merged,
      rawCount: rows.length,
      mergedCount: merged.length,
      players,
      playerAttributes,
    };
  } catch (error: any) {
    console.error('VB BigQuery fetch error:', error.message);
    return { success: false, data: [], rawCount: 0, mergedCount: 0, players: [], playerAttributes: {} };
  }
}

export interface TicketingRow {
  game_id: string;
  season: string;
  league: string;
  opponent: string;
  date: string;
  attendance: number;
  capacity: number;
  total_revenue: number;
  corp_revenue: number;
  tier: number;
  opp_rank: number | null;
  pv_rank: number | null;
  updated_at: string;
}

export async function syncTicketingToBigQuery(csvContent: string): Promise<{ success: boolean; rowCount: number; message: string }> {
  try {
    const client = getBigQueryClient();
    const rows = parseCSVToRows(csvContent);
    
    if (rows.length === 0) {
      return { success: false, rowCount: 0, message: 'No valid rows found in CSV' };
    }

    const dataset = client.dataset(DATASET_ID);
    const table = dataset.table(TABLE_ID);

    await table.insert(rows, {
      skipInvalidRows: true,
      ignoreUnknownValues: true
    });

    return { 
      success: true, 
      rowCount: rows.length, 
      message: `Successfully synced ${rows.length} rows to BigQuery` 
    };
  } catch (error: any) {
    if (error.name === 'PartialFailureError') {
      const failedRows = error.errors?.length || 0;
      const errorMessages = error.errors?.slice(0, 3).map((e: any) => 
        e.errors?.map((err: any) => err.message).join(', ')
      ).join('; ') || 'Unknown validation errors';
      
      console.error('BigQuery partial failure:', errorMessages);
      return {
        success: false,
        rowCount: 0,
        message: `${failedRows} rows failed validation: ${errorMessages}`
      };
    }
    console.error('BigQuery sync error:', error);
    return { 
      success: false, 
      rowCount: 0, 
      message: error.message || 'Unknown error during BigQuery sync' 
    };
  }
}

function parseCSVToRows(csvContent: string): TicketingRow[] {
  const lines = csvContent.split('\n').filter(line => line.trim());
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const headers = parseCSVLine(headerLine);
  
  const normalize = (str: string) => str.toLowerCase().replace(/[_\s]+/g, ' ').trim();
  const headerMap: Record<string, number> = {};
  headers.forEach((h, i) => { headerMap[normalize(h)] = i; });

  const getValue = (row: string[], keys: string[]): string => {
    for (const key of keys) {
      const idx = headerMap[normalize(key)];
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const parseCurrency = (val: string): number => {
    if (!val || val === '-' || val === '') return 0;
    let cleaned = val.replace(/[€$£\s]/g, '');
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
  };

  const parseInteger = (val: string): number => {
    if (!val || val === '-' || val === '') return 0;
    const cleaned = val.replace(/[.,\s]/g, '');
    const num = parseInt(cleaned, 10);
    return isNaN(num) ? 0 : num;
  };

  const rows: TicketingRow[] = [];
  const now = new Date().toISOString();

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    if (values.length < 5) continue;

    const season = getValue(values, ['Season', 'Stagione']);
    const opponent = getValue(values, ['Opponent', 'Avversario', 'Opp']);
    const dateStr = getValue(values, ['Date', 'Data', 'Gm Date']);
    
    if (!season || !opponent) continue;

    const gameId = `${season}-${opponent.replace(/\s+/g, '_')}-${dateStr.replace(/\//g, '')}`;

    rows.push({
      game_id: gameId,
      season,
      league: getValue(values, ['League', 'Lega', 'Comp']) || 'LBA',
      opponent,
      date: dateStr,
      attendance: parseInteger(getValue(values, ['Total Att', 'Tot Att', 'Attendance', 'Tot Num'])),
      capacity: parseInteger(getValue(values, ['Capacity', 'Cap', 'Stadium Cap'])) || 4068,
      total_revenue: parseCurrency(getValue(values, ['Total Eur', 'Tot Eur', 'Total Revenue', 'Revenue'])),
      corp_revenue: parseCurrency(getValue(values, ['Corp Eur', 'Corp Revenue'])),
      tier: parseInteger(getValue(values, ['Tier'])) || 1,
      opp_rank: parseInteger(getValue(values, ['Opp Rank', 'Opponent Rank'])) || null,
      pv_rank: parseInteger(getValue(values, ['PV Rank', 'Our Rank'])) || null,
      updated_at: now
    });
  }

  return rows;
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  
  return result.map(s => s.replace(/^"|"$/g, '').trim());
}

export async function testBigQueryConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const client = getBigQueryClient();
    
    const query = `SELECT 1 as test`;
    const [rows] = await client.query({ query });
    
    return { 
      success: true, 
      message: `Connected to BigQuery! Project: ${PROJECT_ID}` 
    };
  } catch (error: any) {
    console.error('BigQuery connection test error:', error);
    return { 
      success: false, 
      message: error.message || 'Connection failed' 
    };
  }
}

// Fetch ALL columns from BigQuery and return as raw rows
// This allows downstream processing to extract zone data
/** Extended DB rows (extended_db_final or the live extended_db) to the aggregate TicketingRow shape. */
export function toTicketingRows(rows: any[]): TicketingRow[] {
  const parseNumeric = (val: any): number => {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    if (typeof val === 'string') {
      // American format: comma thousands, dot decimal
      let cleaned = val.replace(/[€$£\s]/g, '').replace(/,/g, '');
      const num = parseFloat(cleaned);
      return isNaN(num) ? 0 : num;
    }
    return 0;
  };

  // Basic TicketingRow for backward compat (aggregate data)
  return rows.map(row => {
    let dateValue = '';
    if (row.Data) {
      if (typeof row.Data === 'object' && row.Data.value) {
        dateValue = row.Data.value;
      } else if (typeof row.Data === 'string') {
        dateValue = row.Data;
      }
    }
    // Convert ISO date (YYYY-MM-DD) to DD/MM/YYYY
    if (dateValue && dateValue.includes('-') && !dateValue.includes('/')) {
      const [year, month, day] = dateValue.split('-');
      dateValue = `${day}/${month}/${year}`;
    }

    return {
      game_id: row.Game_ID || row.game_id || `${row.Season || row.season}-${row.Contro || row.opponent}`,
      season: row.Season || row.season || '',
      league: row.Liga || row.league || 'LBA',
      opponent: row.Contro || row.opponent || '',
      date: dateValue || row.date || '',
      attendance: parseNumeric(row.Total_num || row.Tot_Att || row.attendance),
      capacity: 4068,
      total_revenue: parseNumeric(row.Tot_Eur || row.total_revenue),
      corp_revenue: parseNumeric(row.Corp_Eur || row.corp_revenue),
      tier: parseNumeric(row.Tier || row.tier) || 1,
      opp_rank: row.Opp_Rank ? parseNumeric(row.Opp_Rank) : null,
      pv_rank: row.PV_Rank ? parseNumeric(row.PV_Rank) : null,
      updated_at: new Date().toISOString()
    };
  });
}

export async function fetchTicketingFromBigQuery(): Promise<{ success: boolean; data: TicketingRow[]; rawRows?: any[]; message: string }> {
  try {
    const client = getBigQueryClient();
    
    // Fetch all columns - don't limit fields, disable cache for fresh data
    const query = `SELECT * FROM \`${PROJECT_ID}.${DATASET_ID}.${TABLE_ID}\` ORDER BY Data DESC LIMIT 1000`;
    
    const [rows] = await client.query({ query, useQueryCache: false });
    
    const ticketingData = toTicketingRows(rows as any[]);
    
    // Filter out incomplete rows (no opponent or date)
    const validData = ticketingData.filter(row => row.opponent && row.date);
    
    return {
      success: true,
      data: validData,
      rawRows: rows as any[], // Return raw rows for full zone data processing
      message: `Fetched ${ticketingData.length} games from BigQuery`
    };
  } catch (error: any) {
    console.error('BigQuery fetch error:', error);
    return {
      success: false,
      data: [],
      message: error.message || 'Failed to fetch from BigQuery'
    };
  }
}

/**
 * The live Ticketing DataBase sheet (external table `extended_db`, Google Sheets) for one game.
 * Reading it needs Drive access: the client asks for Drive read-only scope and the sheet must be
 * shared (Viewer) with the service account. Same schema as extended_db_final, so rows feed the
 * same converters. Read-only; throws (code `sheet_not_shared` when Drive refuses).
 */
let liveSheetClient: BigQuery | null = null;
function getLiveSheetClient(): BigQuery {
  if (!liveSheetClient) {
    const credentials = process.env.GOOGLE_CLOUD_CREDENTIALS;
    if (!credentials) throw new Error('GOOGLE_CLOUD_CREDENTIALS environment variable is not set');
    liveSheetClient = new BigQuery({
      projectId: PROJECT_ID,
      credentials: JSON.parse(credentials),
      scopes: ['https://www.googleapis.com/auth/bigquery', 'https://www.googleapis.com/auth/drive.readonly'],
    });
  }
  return liveSheetClient;
}

export async function fetchExtendedDbLiveRows(gameId: string): Promise<any[]> {
  const client = getLiveSheetClient();
  try {
    const [rows] = await client.query({
      query: `SELECT * FROM \`${PROJECT_ID}.${DATASET_ID}.extended_db\` WHERE Game_ID = @gameId`,
      params: { gameId }, useQueryCache: false,
    });
    return rows as any[];
  } catch (error: any) {
    const err = new Error(/Drive credentials/i.test(String(error?.message)) ? 'The Ticketing DataBase sheet is not shared with the service account.' : 'The live Ticketing DataBase sheet could not be read.');
    (err as any).code = /Drive credentials/i.test(String(error?.message)) ? 'sheet_not_shared' : 'live_read_failed';
    throw err;
  }
}

/** The Ticketing DataBase spreadsheet and its "Partite chiuse" tab (games closed by the ticket office). */
export const TICKETING_DB_SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/1ZnG7aqHMnR7FJI-DGlc_83A-BKB_u1cfzpnyQCywyX8';
export const CLOSED_GAMES_RANGE = 'Partite chiuse!A:K';
const CLOSED_GAMES_COLUMNS = ['game_id', 'liga', 'data', 'contro', 'chiusa_il', 'chiusa_da', 'omaggi', 'paganti', 'totale', 'incasso', 'report_inviato'];

/**
 * Whether `gameId` is recorded (exact match, first column) in the "Partite chiuse" tab, read live.
 * A query job with a temporary external table definition (GOOGLE_SHEETS, all STRING, header skipped):
 * nothing is created or changed in BigQuery or in the sheet. A missing tab ("Unable to parse range")
 * or a header-only tab means no game is closed. Other failures throw (code `closed_read_failed`).
 */
export async function isGameClosedInSheet(gameId: string): Promise<boolean> {
  try {
    const [rows] = await getLiveSheetClient().query({
      query: 'SELECT 1 AS hit FROM partite_chiuse WHERE game_id = @gameId LIMIT 1',
      params: { gameId },
      location: 'EU',
      useQueryCache: false,
      tableDefinitions: {
        partite_chiuse: {
          sourceFormat: 'GOOGLE_SHEETS',
          sourceUris: [TICKETING_DB_SPREADSHEET_URL],
          googleSheetsOptions: { range: CLOSED_GAMES_RANGE, skipLeadingRows: '1' },
          schema: { fields: CLOSED_GAMES_COLUMNS.map(name => ({ name, type: 'STRING' })) },
        },
      },
    } as any);
    return (rows as any[]).length > 0;
  } catch (error: any) {
    if (/Unable to parse range/i.test(String(error?.message))) return false;
    const err = new Error(/Drive credentials/i.test(String(error?.message))
      ? 'The Ticketing DataBase sheet is not shared with the service account.'
      : 'The "Partite chiuse" tab could not be read.');
    (err as any).code = 'closed_read_failed';
    throw err;
  }
}

// Fetch CRM data from BigQuery
const CRM_TABLE_ID = process.env.BIGQUERY_CRM_TABLE_ID || 'CRM_2526';

export async function fetchCRMFromBigQuery(): Promise<Partial<Omit<CompleteCRMResult, 'complete'>> & { success: boolean; complete: boolean; message: string }> {
  try {
    const client = getBigQueryClient();
    
    // Explicitly select all needed columns to ensure area/seat are included
    const query = `SELECT 
      uid, last_name, name, email, dob, pob, nationality, province, cell, address,
      buy_date, event, zone, \`group\`, type, net, iva, price, payment, state, quantity,
      pv_zone, abb_mp_price_gm, abb_corp_pvprice, gm, Gm_Date_time, 
      comercial_value as commercial_value,
      game_id, sell, giveawaytype, discount_type, season,
      IFNULL(area, '') as area,
      IFNULL(CAST(seat AS STRING), '') as seat,
      -- Buyer vs ticket holder (user_*): filled only on recent rows, NULL elsewhere.
      -- SAFE_CAST so a column type change cannot break the endpoint.
      SAFE_CAST(competition AS STRING) as competition,
      SAFE_CAST(buyer_gender AS STRING) as buyer_gender,
      SAFE_CAST(user_last_name AS STRING) as user_last_name,
      SAFE_CAST(user_name AS STRING) as user_name,
      SAFE_CAST(user_gender AS STRING) as user_gender,
      SAFE_CAST(user_email AS STRING) as user_email,
      SAFE_CAST(user_dob AS STRING) as user_dob,
      SAFE_CAST(user_province AS STRING) as user_province,
      SAFE_CAST(user_cell AS STRING) as user_cell,
      SAFE_CAST(category AS STRING) as category,
      SAFE_CAST(package AS STRING) as package,
      SAFE_CAST(has_lba AS INT64) as has_lba,
      SAFE_CAST(has_bcl AS INT64) as has_bcl,
      SAFE_CAST(has_mem AS INT64) as has_mem,
      SAFE_CAST(type_vivaticket AS STRING) as type_vivaticket
    FROM \`${PROJECT_ID}.${DATASET_ID}.${CRM_TABLE_ID}\``;
    
    const [job] = await client.createQueryJob({ query, useQueryCache: true });
    const completeResult = await readCompleteCRMQuery(job);
    const rows = completeResult.rawRows;
    
    return {
      success: true,
      ...completeResult,
      message: `Fetched ${rows.length} CRM records from BigQuery`
    };
  } catch (error: any) {
    console.error(`BigQuery CRM fetch error (${String(error?.errors?.[0]?.reason || error?.code || 'error')})`);
    return {
      success: false,
      complete: false,
      message: error.message || 'Failed to fetch CRM from BigQuery'
    };
  }
}

// Convert BigQuery CRM rows to CSV format for processing by processCRMData
export function convertBigQueryRowsToCRMCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  
  // Collect ALL unique column names from sample of rows (not just first row)
  // Some fields like 'group' only exist on certain records
  const columnSet = new Set<string>();
  const sampleSize = Math.min(rows.length, 1000);
  for (let i = 0; i < sampleSize; i++) {
    Object.keys(rows[i]).forEach(key => columnSet.add(key));
  }
  const columns = Array.from(columnSet);
  
  // Convert underscore column names to lowercase for CSV compatibility
  const headerRow = columns.map(col => col.toLowerCase()).join(',');
  
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    
    // Handle BigQuery date/timestamp objects
    if (typeof val === 'object' && val.value) {
      return String(val.value);
    }
    
    // Handle numbers - convert American format (dot decimal) to plain number
    if (typeof val === 'number') {
      return val.toString();
    }
    
    const strVal = String(val);
    if (strVal.includes(',') || strVal.includes('"') || strVal.includes('\n')) {
      return `"${strVal.replace(/"/g, '""')}"`;
    }
    return strVal;
  };
  
  const dataRows = rows.map(row => 
    columns.map(col => formatValue(row[col])).join(',')
  );
  
  return [headerRow, ...dataRows].join('\n');
}

// Fetch GameDay data from BigQuery
const configuredGameDay = process.env.BIGQUERY_GAMEDAY_TABLE_ID;
const GAMEDAY_TABLE_ID = !configuredGameDay || configuredGameDay === 'gameday_db' ? 'gameday_xshop_v1' : configuredGameDay;

export async function fetchGameDayFromBigQuery(): Promise<{ success: boolean; rawRows?: any[]; message: string }> {
  try {
    const client = getBigQueryClient();
    
    // Fetch all columns from gameday table - disable cache for fresh data
    const query = `SELECT * FROM \`${PROJECT_ID}.${DATASET_ID}.${GAMEDAY_TABLE_ID}\` LIMIT 50000`;
    
    const [rows] = await client.query({ query, useQueryCache: false });
    
    if (!rows || rows.length === 0) {
      return {
        success: false,
        message: 'No GameDay data found in BigQuery'
      };
    }
    
    return {
      success: true,
      rawRows: rows as any[],
      message: `Fetched ${rows.length} GameDay records from BigQuery`
    };
  } catch (error: any) {
    console.error('BigQuery GameDay fetch error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch GameDay from BigQuery'
    };
  }
}

// Convert BigQuery GameDay rows to CSV format for processing by processGameDayData
// BigQuery format: underscores in headers, Eur instead of $, Num instead of #, Pct instead of %
// US number format (dot decimal, comma thousands)
export function convertBigQueryRowsToGameDayCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  
  const columns = Object.keys(rows[0]);
  
  // Convert column names: special patterns first, then underscore to space, then symbols
  const headerRow = columns.map(col => {
    let header = col;
    // Handle special patterns before general underscore replacement
    header = header.replace(/F_B/gi, 'F&B');  // F_B → F&B
    header = header.replace(/_/g, ' ');        // remaining underscores to spaces
    header = header.replace(/\bEur\b/gi, '$'); // Eur → $
    header = header.replace(/\bNum\b/gi, '#'); // Num → #
    header = header.replace(/\bPct\b/gi, '%'); // Pct → %
    return header;
  }).join(',');
  
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    
    // Handle BigQuery date/timestamp objects
    if (typeof val === 'object' && val.value) {
      let dateStr = val.value;
      // Convert ISO date (YYYY-MM-DD) to DD/MM/YYYY
      if (dateStr && dateStr.includes('-') && !dateStr.includes('/')) {
        const [year, month, day] = dateStr.split('-');
        dateStr = `${day}/${month}/${year}`;
      }
      return dateStr;
    }
    
    // Handle numbers
    if (typeof val === 'number') {
      return val.toString();
    }
    
    const strVal = String(val);
    if (strVal.includes(',') || strVal.includes('"') || strVal.includes('\n')) {
      return `"${strVal.replace(/"/g, '""')}"`;
    }
    return strVal;
  };
  
  const dataRows = rows.map(row => 
    columns.map(col => formatValue(row[col])).join(',')
  );
  
  return [headerRow, ...dataRows].join('\n');
}

// Fetch Sponsorship data from BigQuery
const SPONSOR_TABLE_ID = process.env.BIGQUERY_SPONSOR_TABLE_ID || 'sponsor_db';

export async function fetchSponsorshipFromBigQuery(): Promise<{ success: boolean; rawRows?: any[]; message: string }> {
  try {
    const client = getBigQueryClient();
    
    // Fetch all columns from sponsor table - disable cache for fresh data
    const query = `SELECT * FROM \`${PROJECT_ID}.${DATASET_ID}.${SPONSOR_TABLE_ID}\` LIMIT 50000`;
    
    const [rows] = await client.query({ query, useQueryCache: false });
    
    if (!rows || rows.length === 0) {
      return {
        success: false,
        message: 'No sponsorship data found in BigQuery'
      };
    }
    
    return {
      success: true,
      rawRows: rows as any[],
      message: `Fetched ${rows.length} sponsorship records from BigQuery`
    };
  } catch (error: any) {
    console.error('BigQuery Sponsorship fetch error:', error);
    return {
      success: false,
      message: error.message || 'Failed to fetch Sponsorship from BigQuery'
    };
  }
}

// Convert BigQuery Sponsorship rows to CSV format for processing by processSponsorData
export function convertBigQueryRowsToSponsorCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  
  const columns = Object.keys(rows[0]);
  
  // Convert column names for CSV compatibility
  const headerRow = columns.map(col => col.replace(/_/g, ' ')).join(',');
  
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    
    // Handle BigQuery date/timestamp objects
    if (typeof val === 'object' && val.value) {
      return String(val.value);
    }
    
    // Handle numbers
    if (typeof val === 'number') {
      return val.toString();
    }
    
    const strVal = String(val);
    if (strVal.includes(',') || strVal.includes('"') || strVal.includes('\n')) {
      return `"${strVal.replace(/"/g, '""')}"`;
    }
    return strVal;
  };
  
  const dataRows = rows.map(row => 
    columns.map(col => formatValue(row[col])).join(',')
  );
  
  return [headerRow, ...dataRows].join('\n');
}

// Convert BigQuery raw rows to CSV format for processing by processGameData
// BigQuery uses underscores in headers; this normalizes them to spaces
export function convertBigQueryRowsToCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  
  // Get all column names from first row
  const columns = Object.keys(rows[0]);
  
  // Convert underscore column names to space-separated for CSV compatibility
  // e.g., Par_O_Abb_Num -> Par O Abb Num
  const headerRow = columns.map(col => col.replace(/_/g, ' ')).join(',');
  
  // Format values properly for CSV
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    
    // Handle BigQuery date objects
    if (typeof val === 'object' && val.value) {
      let dateStr = val.value;
      // Convert ISO date (YYYY-MM-DD) to DD/MM/YYYY
      if (dateStr && dateStr.includes('-') && !dateStr.includes('/')) {
        const [year, month, day] = dateStr.split('-');
        dateStr = `${day}/${month}/${year}`;
      }
      return dateStr;
    }
    
    // Handle numbers - format consistently
    if (typeof val === 'number') {
      return val.toString();
    }
    
    // Handle strings that might contain commas (escape with quotes)
    const strVal = String(val);
    if (strVal.includes(',') || strVal.includes('"') || strVal.includes('\n')) {
      return `"${strVal.replace(/"/g, '""')}"`;
    }
    return strVal;
  };
  
  const dataRows = rows.map(row => 
    columns.map(col => formatValue(row[col])).join(',')
  );
  
  return [headerRow, ...dataRows].join('\n');
}

const EUROPEAN_MARKET_TABLE = 'ticketing-migration.ticketing_migration.european_market';

export interface MarketPlayer {
  season: string;
  league: string;
  competition_team_id: number;
  team_name: string;
  player_id: string;
  player: string;
  min_play: number;
  ws: number;
  ws_40: number | null;
  tm_min_rk: number;
  tm_ws_rk: number;
  tm_ys_rk: number;
  tm_np_rk: number;
  nationality: string | null;
  ita: number | null;
  visa: number | null;
  youth: number | null;
  yearly_salary_usd: number | null;
  yearly_salary_eur: number | null;
  yearly_salary_norm: number;
  net_paid: number;
  source: string | null;
  varese_source: string | null;
  months: number | null;
  situation: string | null;
  confidence: number | null;
  tm_wins: number | null;
}

export async function fetchEuropeanMarketFromBigQuery(): Promise<{ success: boolean; data: MarketPlayer[] }> {
  try {
    const client = getBigQueryClient();
    const query = `SELECT * FROM \`${EUROPEAN_MARKET_TABLE}\` ORDER BY season DESC, team_name, tm_ys_rk`;
    const [rows] = await client.query({ query });
    const data = rows.map((r: any) => ({
      ...r,
      min_play: r.min_play || 0,
      ws: r.ws || 0,
      ws_40: r.ws_40 != null ? parseFloat(r.ws_40) : null,
      yearly_salary_norm: r.yearly_salary_norm || 0,
      net_paid: r.net_paid || 0,
      tm_wins: r.tm_wins != null ? parseFloat(r.tm_wins) : null,
    }));
    console.log(`Fetched ${data.length} european market records from BigQuery`);
    return { success: true, data };
  } catch (error: any) {
    console.error('European Market BigQuery fetch error:', error.message);
    return { success: false, data: [] };
  }
}

// F&B is an operating analysis only. Never join the till lines into the GameDay revenue feed.
const fbTable = (name: string) => `\`${PROJECT_ID}.${DATASET_ID}.fb_${name}\``;

/** Aggregate before leaving BigQuery. Count receipts once, not once per item.
 * Compute all-league counts independently: a buyer may attend multiple competitions. */
export function fbXShopSql(lines = fbTable('xshop_lines')) {
  return `WITH scoped AS (
    SELECT Season, competition AS Liga, order_id,
      IF(identified, COALESCE(CONCAT('id:',CAST(NULLIF(customer_id,0) AS STRING)),
        CONCAT('mail:',NULLIF(LOWER(TRIM(customer_email)),'')),CONCAT('card:',NULLIF(TRIM(fan_membership),'')),
        CONCAT('hash:',NULLIF(customer_hash,''))), NULL) AS buyer,
      IFNULL(identified, FALSE) AS known,
      NULLIF(TRIM(fan_membership),'') IS NOT NULL AS holder,
      CAST(15 * FLOOR(minutes_from_tip_off / 15) AS INT64) AS bucket,
      COALESCE(NULLIF(payment_method_title,''), NULLIF(payment_method,''), '—') AS method,
      COALESCE(Bar,'ALTRO') AS location, Net AS amount
    FROM ${lines} CROSS JOIN UNNEST([Liga, 'All']) competition
    WHERE Data < CURRENT_DATE('Europe/Rome')
  ), counted AS (
    SELECT *, COUNT(DISTINCT order_id) OVER (PARTITION BY Season,Liga,buyer) AS visits FROM scoped
  )
  SELECT Season, Liga, dim.kind, dim.label, CAST(SUM(amount) AS FLOAT64) AS sales,
    COUNT(DISTINCT order_id) AS receipts, COUNT(DISTINCT IF(known,order_id,NULL)) AS identified,
    COUNT(DISTINCT IF(NOT known,order_id,NULL)) AS anonymous, COUNT(DISTINCT buyer) AS buyers,
    COUNT(DISTINCT IF(holder,buyer,NULL)) AS holders, COUNT(DISTINCT IF(visits > 1,buyer,NULL)) AS repeat
  FROM counted CROSS JOIN UNNEST([
    STRUCT('time' AS kind, COALESCE(CAST(bucket AS STRING),'—') AS label),
    ('payment', method), ('bar', location), ('customers','All')]) dim
  GROUP BY Season,Liga,dim.kind,dim.label`;
}

export function fbItemsSql(games = fbTable('games'), items = fbTable('items'), lines = fbTable('xshop_lines')) {
  // The sheet and games view encode decimal times differently in Game_ID. Use the fixture tuple, then the canonical ID.
  return `WITH products AS (
    SELECT g.Game_ID, i.Bar, i.Bar_Name, i.Item, i.Quantity, i.Net
    FROM ${items} i JOIN ${games} g USING(Season, Data, Contro) WHERE g.Source IS DISTINCT FROM 'xshop'
    UNION ALL
    SELECT g.Game_ID, x.Bar, x.Bar_Name, x.Item, x.Quantity, x.Net
    FROM ${lines} x JOIN ${games} g USING(Season, Data, Contro) WHERE g.Source = 'xshop'
  ) SELECT Game_ID, Bar, Bar_Name, Item, SUM(Quantity) AS Quantity, CAST(SUM(Net) AS FLOAT64) AS Net
    FROM products GROUP BY Game_ID, Bar, Bar_Name, Item ORDER BY Game_ID, Bar, Item`;
}

export async function fetchFBFromBigQuery(): Promise<import('../utils/fb').FBData> {
  const client = getBigQueryClient();
  const read = async (query: string) => (await client.query({ query, location: 'EU' }))[0];
  const [games, bars, items, xshop] = await Promise.all([
    read(`SELECT Game_ID, Season, Liga, CAST(Data AS STRING) AS Data, Contro, Tier, Total_Attendance, Total_Transactions,
      CAST(GameDay_Sales AS FLOAT64) AS GameDay_Sales, CAST(PV_Revenue AS FLOAT64) AS PV_Revenue,
      GameDay_Page_FB_eur, CAST(Fix_Rent AS FLOAT64) AS Fix_Rent,
      CAST(Share_Revenue AS FLOAT64) AS Share_Revenue, Source, Estimated FROM ${fbTable('games')} ORDER BY Data, Game_ID`),
    read(`SELECT Game_ID, Bar, Bar_Name, Transactions, CAST(Sales AS FLOAT64) AS Sales, Attendance, Reach FROM ${fbTable('bars')}`),
    read(fbItemsSql()), read(fbXShopSql()),
  ]);
  return { games, bars, items, xshop };
}
