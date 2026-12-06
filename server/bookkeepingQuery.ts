/**
 * Pure SQL builders for the Bookkeeping section. Every user-supplied value goes
 * through a named BigQuery parameter; only whitelisted identifiers are inlined.
 */
export const BK_DATASET = 'ticketing-migration.finance';
export const BK_STATUS_VIEW = `\`${BK_DATASET}.bk_movements_status\``;
export const BK_LINES_VIEW = `\`${BK_DATASET}.bk_movement_lines\``;
export const BK_REVIEWS_TABLE = `\`${BK_DATASET}.bk_reviews\``;
export const BK_LOCATION = 'EU';
export const BK_PAGE_SIZE = 50;
export const BK_EXPORT_LIMIT = 5000;
export const BK_BULK_LIMIT = 200;

export const REVIEW_STATUSES = ['unreviewed', 'reviewed', 'changed_since_review'] as const;
export type ReviewStatus = typeof REVIEW_STATUSES[number];

export interface MovementFilters {
  q?: string;
  inLedger?: 'yes' | 'no';
  status?: ReviewStatus;
  bookedMonth?: string;
  period?: string;            // YYYY-MM accrual period (from bk_movement_lines)
  company?: string;
  reportLine?: string;
  businessUnit?: string;
  accrualRule?: string;
  flagged?: 'yes' | 'no';
  amountMin?: number;
  amountMax?: number;
  dateFrom?: string;          // YYYY-MM-DD
  dateTo?: string;
  account?: string;
  plSection?: string;
  side?: 'debit' | 'credit';
}

export const SORTS = {
  date_desc: 'movement_date DESC NULLS LAST, movement_key',
  date_asc: 'movement_date ASC NULLS FIRST, movement_key',
  amount_desc: 'ABS(COALESCE(amount_booked, ledger_amount, 0)) DESC, movement_key',
  amount_asc: 'ABS(COALESCE(amount_booked, ledger_amount, 0)) ASC, movement_key',
} as const;
export type SortKey = keyof typeof SORTS;

export const LIST_COLUMNS = [
  'movement_key', 'source', 'movement_date', 'booked_month', 'company', 'description', 'document_ref',
  'registration_no', 'account_code', 'account_name', 'subaccount_name', 'xero_account', 'xero_pl_section',
  'debit', 'credit', 'amount_booked', 'ledger_amount', 'in_ledger', 'n_lines', 'first_period', 'last_period',
  'report_lines', 'accrual_rules', 'business_units', 'flag', 'to_review', 'review_status', 'reviewed_by', 'reviewed_at',
] as const;

const SEARCH_FIELDS = ['description', 'document_ref', 'registration_no', 'account_code', 'account_name', 'subaccount_name', 'xero_account'];
const MAX_TEXT = 200;
const MAX_WORDS = 8;

/** Lower-case and strip accents so "Società" and "societa" match. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
const foldSql = (expr: string) => `REGEXP_REPLACE(NORMALIZE_AND_CASEFOLD(${expr}, NFD), r'\\pM', '')`;

const text = (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, MAX_TEXT);
  return trimmed || undefined;
};
const num = (value: unknown) => {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
};
const isoDate = (value: unknown) => {
  const v = text(value);
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]) =>
  (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : undefined);

/** Parse and whitelist an untrusted query string. Unknown keys are dropped. */
export function parseFilters(query: Record<string, unknown>): { filters: MovementFilters; sort: SortKey; page: number } {
  const period = text(query.period);
  const filters: MovementFilters = {
    q: text(query.q),
    inLedger: oneOf(query.inLedger, ['yes', 'no'] as const),
    status: oneOf(query.status, REVIEW_STATUSES),
    bookedMonth: text(query.bookedMonth),
    period: period && /^\d{4}-\d{2}$/.test(period) ? period : undefined,
    company: text(query.company),
    reportLine: text(query.reportLine),
    businessUnit: text(query.businessUnit),
    accrualRule: text(query.accrualRule),
    flagged: oneOf(query.flagged, ['yes', 'no'] as const),
    amountMin: num(query.amountMin),
    amountMax: num(query.amountMax),
    dateFrom: isoDate(query.dateFrom),
    dateTo: isoDate(query.dateTo),
    account: text(query.account),
    plSection: text(query.plSection),
    side: oneOf(query.side, ['debit', 'credit'] as const),
  };
  for (const key of Object.keys(filters) as (keyof MovementFilters)[]) if (filters[key] === undefined) delete filters[key];
  const sort = oneOf(query.sort, Object.keys(SORTS) as SortKey[]) ?? 'date_desc';
  const page = Math.max(1, Math.min(10_000, Math.floor(num(query.page) ?? 1)));
  return { filters, sort, page };
}

export interface BuiltWhere { where: string; params: Record<string, string | number | boolean> }

/** WHERE clause over bk_movements_status aliased `m`. Values are only ever parameters. */
export function buildWhere(filters: MovementFilters): BuiltWhere {
  const clauses: string[] = [];
  const params: BuiltWhere['params'] = {};
  const lineExists = (column: string, param: string, value: string) => {
    params[param] = value;
    clauses.push(`EXISTS (SELECT 1 FROM ${BK_LINES_VIEW} l WHERE l.movement_key = m.movement_key AND l.${column} = @${param})`);
  };

  if (filters.q) {
    const words = foldText(filters.q).split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
    const haystack = foldSql(`CONCAT(${SEARCH_FIELDS.map(f => `IFNULL(m.${f}, '')`).join(", ' ', ")})`);
    words.forEach((word, i) => { params[`q${i}`] = word; clauses.push(`STRPOS(${haystack}, @q${i}) > 0`); });
  }
  if (filters.inLedger) { params.inLedger = filters.inLedger === 'yes'; clauses.push('IFNULL(m.in_ledger, FALSE) = @inLedger'); }
  if (filters.status) { params.status = filters.status; clauses.push('m.review_status = @status'); }
  if (filters.bookedMonth) { params.bookedMonth = filters.bookedMonth; clauses.push('m.booked_month = @bookedMonth'); }
  if (filters.period) {
    params.period = `${filters.period}-01`;
    clauses.push(`EXISTS (SELECT 1 FROM ${BK_LINES_VIEW} l WHERE l.movement_key = m.movement_key AND l.period = DATE(@period))`);
  }
  if (filters.company) { params.company = filters.company; clauses.push('m.company = @company'); }
  if (filters.reportLine) lineExists('report_line', 'reportLine', filters.reportLine);
  if (filters.businessUnit) lineExists('business_unit', 'businessUnit', filters.businessUnit);
  if (filters.accrualRule) lineExists('accrual_rule', 'accrualRule', filters.accrualRule);
  if (filters.flagged === 'yes') clauses.push(`(NULLIF(TRIM(m.flag), '') IS NOT NULL OR NULLIF(TRIM(m.to_review), '') IS NOT NULL)`);
  if (filters.flagged === 'no') clauses.push(`(NULLIF(TRIM(m.flag), '') IS NULL AND NULLIF(TRIM(m.to_review), '') IS NULL)`);
  const amount = 'ABS(CAST(COALESCE(m.amount_booked, m.ledger_amount, 0) AS FLOAT64))';
  if (filters.amountMin !== undefined) { params.amountMin = Math.abs(filters.amountMin); clauses.push(`${amount} >= @amountMin`); }
  if (filters.amountMax !== undefined) { params.amountMax = Math.abs(filters.amountMax); clauses.push(`${amount} <= @amountMax`); }
  if (filters.dateFrom) { params.dateFrom = filters.dateFrom; clauses.push('m.movement_date >= DATE(@dateFrom)'); }
  if (filters.dateTo) { params.dateTo = filters.dateTo; clauses.push('m.movement_date <= DATE(@dateTo)'); }
  if (filters.account) {
    params.account = foldText(filters.account);
    clauses.push(`STRPOS(${foldSql(`CONCAT(IFNULL(m.account_code, ''), ' ', IFNULL(m.account_name, ''), ' ', IFNULL(m.xero_account, ''))`)}, @account) > 0`);
  }
  if (filters.plSection) { params.plSection = filters.plSection; clauses.push('m.xero_pl_section = @plSection'); }
  if (filters.side === 'debit') clauses.push('IFNULL(m.debit, 0) > 0');
  if (filters.side === 'credit') clauses.push('IFNULL(m.credit, 0) > 0');
  return { where: clauses.length ? `WHERE ${clauses.join('\n  AND ')}` : '', params };
}

export function buildListQuery(filters: MovementFilters, sort: SortKey, page: number, pageSize = BK_PAGE_SIZE) {
  const { where, params } = buildWhere(filters);
  return {
    query: `SELECT ${LIST_COLUMNS.map(c => `m.${c}`).join(', ')}\nFROM ${BK_STATUS_VIEW} m\n${where}\nORDER BY ${SORTS[sort]}\nLIMIT @limit OFFSET @offset`,
    params: { ...params, limit: pageSize, offset: (page - 1) * pageSize },
  };
}

export function buildTotalsQuery(filters: MovementFilters) {
  const { where, params } = buildWhere(filters);
  return {
    query: `SELECT COUNT(*) AS n, CAST(IFNULL(SUM(m.debit), 0) AS FLOAT64) AS debit, CAST(IFNULL(SUM(m.credit), 0) AS FLOAT64) AS credit\nFROM ${BK_STATUS_VIEW} m\n${where}`,
    params,
  };
}

export function buildSummaryQuery(inLedger: 'yes' | 'all') {
  const where = inLedger === 'yes' ? 'WHERE IFNULL(m.in_ledger, FALSE)' : '';
  return {
    query: `SELECT m.booked_month, m.review_status, COUNT(*) AS n\nFROM ${BK_STATUS_VIEW} m\n${where}\nGROUP BY 1, 2`,
    params: {},
  };
}

/**
 * Append review rows. The treatment hash is read from the status view inside the
 * same statement, so a client can never supply or forge it.
 */
export function buildReviewInsert(keys: string[], status: 'reviewed' | 'unreviewed', reviewer: string, comment: string) {
  return {
    query: `INSERT INTO ${BK_REVIEWS_TABLE} (movement_key, status, treatment_hash, reviewed_by, reviewed_at, comment)\nSELECT m.movement_key, @status, m.treatment_hash, @reviewer, CURRENT_TIMESTAMP(), NULLIF(@comment, '')\nFROM ${BK_STATUS_VIEW} m\nWHERE m.movement_key IN UNNEST(@keys)`,
    params: { keys, status, reviewer, comment: comment.slice(0, 1000) },
  };
}

const CSV_COLUMNS: [string, string][] = [
  ['movement_date', 'Date'], ['booked_month', 'Booked month'], ['company', 'Company'], ['description', 'Description'],
  ['document_ref', 'Document ref'], ['registration_no', 'Registration no'], ['account_code', 'Account code'],
  ['account_name', 'Account'], ['subaccount_name', 'Subaccount'], ['xero_account', 'Xero account'],
  ['xero_pl_section', 'P&L section'], ['debit', 'Debit'], ['credit', 'Credit'], ['amount_booked', 'Amount booked'],
  ['in_ledger', 'In ledger'], ['report_lines', 'Report lines'], ['accrual_rules', 'Accrual rules'],
  ['first_period', 'First period'], ['last_period', 'Last period'], ['n_lines', 'Lines'],
  ['review_status', 'Review status'], ['reviewed_by', 'Reviewed by'], ['reviewed_at', 'Reviewed at'], ['movement_key', 'Movement key'],
];

const csvCell = (value: unknown) => {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: Record<string, unknown>[]): string {
  const lines = [CSV_COLUMNS.map(([, label]) => csvCell(label)).join(',')];
  for (const row of rows) lines.push(CSV_COLUMNS.map(([key]) => csvCell(row[key])).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
