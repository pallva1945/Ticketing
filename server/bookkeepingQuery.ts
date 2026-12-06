/**
 * Pure SQL builders for the Bookkeeping section. Every user-supplied value goes
 * through a named BigQuery parameter; only whitelisted identifiers are inlined.
 */
export const BK_DATASET = 'ticketing-migration.finance';
export const BK_STATUS_VIEW = `\`${BK_DATASET}.bk_movements_status\``;
export const BK_LINES_VIEW = `\`${BK_DATASET}.bk_movement_lines\``;
export const BK_REVIEWS_TABLE = `\`${BK_DATASET}.bk_reviews\``;
export const BK_EXPLANATIONS_TABLE = `\`${BK_DATASET}.bk_explanations\``;
export const BK_AI_FEEDBACK_TABLE = `\`${BK_DATASET}.bk_ai_feedback\``;
export const BK_AI_FEEDBACK_DDL = `CREATE TABLE IF NOT EXISTS ${BK_AI_FEEDBACK_TABLE} (
  movement_key STRING NOT NULL, verdict STRING NOT NULL, comment STRING, user_email STRING NOT NULL, created_at TIMESTAMP NOT NULL)`;
export const AI_VERDICTS = ['agree', 'disagree'] as const;
export type AiVerdict = typeof AI_VERDICTS[number];
export const BK_FEEDBACK_COMMENT_MAX = 1000;
/**
 * Status view plus the row's position inside its accountant entry (company +
 * registration no. + entry date). Registration numbers are reused, so the entry
 * key — not the registration number — defines "line X of Y".
 */
export const BK_DECISIONS_TABLE = `\`${BK_DATASET}.bk_decisions\``;
/** Latest row per decision id (the engine, Undo and replacements append rows; nothing is updated). */
export const BK_DECISIONS_LATEST = `(SELECT * EXCEPT(rn) FROM (
  SELECT d.*, ROW_NUMBER() OVER (PARTITION BY d.decision_id ORDER BY d.decided_at DESC, IFNULL(d.applied_at, d.decided_at) DESC) AS rn
  FROM ${BK_DECISIONS_TABLE} d) WHERE rn = 1)`;
/**
 * Status view as the reviewer sees it: while a decision waiting to be applied
 * covers a movement that is not reviewed, its status is 'decided' (the decision
 * is the approval), never 'changed_since_review' or 'unreviewed'. Also carries
 * the latest applied decision covering the movement.
 */
export const BK_EFFECTIVE_VIEW = `(SELECT s.* REPLACE (IF(pd.pending_decision_id IS NOT NULL AND s.review_status != 'reviewed', 'decided', s.review_status) AS review_status),
    pd.pending_decision_id, ad.applied_decision_id
  FROM ${BK_STATUS_VIEW} s
  LEFT JOIN (SELECT k AS movement_key, MAX(l.decision_id) AS pending_decision_id FROM ${BK_DECISIONS_LATEST} l, UNNEST(l.movement_keys) k
    WHERE l.status = 'pending_apply' GROUP BY k) pd ON pd.movement_key = s.movement_key
  LEFT JOIN (SELECT k AS movement_key, ARRAY_AGG(l.decision_id ORDER BY IFNULL(l.applied_at, l.decided_at) DESC LIMIT 1)[OFFSET(0)] AS applied_decision_id
    FROM ${BK_DECISIONS_LATEST} l, UNNEST(l.movement_keys) k WHERE l.status = 'applied' GROUP BY k) ad ON ad.movement_key = s.movement_key)`;
export const BK_SOURCE = `(SELECT s.*, IF(s.entry_group_key IS NULL, NULL,
    ROW_NUMBER() OVER (PARTITION BY s.entry_group_key ORDER BY SAFE_CAST(s.journal_row_id AS INT64), s.movement_key)) AS line_in_entry
  FROM ${BK_EFFECTIVE_VIEW} s)`;
export const BK_EXPLANATION_MAX = 4000;
export const BK_LOCATION = 'EU';
export const BK_PAGE_SIZE = 50;
export const BK_EXPORT_LIMIT = 5000;
export const BK_BULK_LIMIT = 200;

export const REVIEW_STATUSES = ['unreviewed', 'reviewed', 'changed_since_review', 'decided'] as const;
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
  /** AI opinion: present, missing, or low confidence. */
  aiOpinion?: 'has' | 'missing' | 'low';
  /** Counterparty name contains (case/accent-insensitive). */
  counterparty?: string;
  /** Same accountant entry (entry_group_key). */
  entryGroup?: string;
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
  'line_in_entry', 'rows_in_entry', 'entry_group_key', 'counterparty', 'subaccount_code', 'xero_code', 'explanation',
  'explanation_author_kind', 'auto_explanation', 'ai_opinion', 'ai_confidence', 'pending_decision_id', 'applied_decision_id',
] as const;

/** Every column of the status view a reader may see (treatment_hash stays server-side). */
export const DETAIL_COLUMNS = [
  ...LIST_COLUMNS, 'journal_row_id', 'entry_nature', 'entry_types', 'review_comment', 'accountant_section',
  'journal_entry_type', 'xero_group', 'model_line', 'reclass_source', 'mapping_note', 'loaded_on', 'rule_sources',
  'classifications', 'explanation_author', 'explanation_written_at', 'ai_basis', 'ai_author', 'ai_written_at',
] as const;

export const SEARCH_FIELDS = [
  'description', 'document_ref', 'registration_no', 'account_code', 'account_name', 'subaccount_code', 'subaccount_name',
  'xero_code', 'xero_account', 'xero_group', 'model_line', 'mapping_note', 'classifications', 'accrual_rules',
  'report_lines', 'explanation', 'auto_explanation', 'ai_opinion', 'counterparty',
];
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
    aiOpinion: oneOf(query.aiOpinion, ['has', 'missing', 'low'] as const),
    counterparty: text(query.counterparty),
    entryGroup: text(query.entryGroup),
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
  if (filters.aiOpinion === 'has') clauses.push(`NULLIF(TRIM(m.ai_opinion), '') IS NOT NULL`);
  if (filters.aiOpinion === 'missing') clauses.push(`NULLIF(TRIM(m.ai_opinion), '') IS NULL`);
  if (filters.aiOpinion === 'low') clauses.push(`NULLIF(TRIM(m.ai_opinion), '') IS NOT NULL AND m.ai_confidence = 'low'`);
  if (filters.counterparty) {
    params.counterparty = foldText(filters.counterparty);
    clauses.push(`STRPOS(${foldSql(`IFNULL(m.counterparty, '')`)}, @counterparty) > 0`);
  }
  if (filters.entryGroup) { params.entryGroup = filters.entryGroup; clauses.push('m.entry_group_key = @entryGroup'); }
  return { where: clauses.length ? `WHERE ${clauses.join('\n  AND ')}` : '', params };
}

export function buildListQuery(filters: MovementFilters, sort: SortKey, page: number, pageSize = BK_PAGE_SIZE, columns: readonly string[] = LIST_COLUMNS) {
  const { where, params } = buildWhere(filters);
  return {
    query: `SELECT ${columns.map(c => `m.${c}`).join(', ')}\nFROM ${BK_SOURCE} m\n${where}\nORDER BY ${SORTS[sort]}\nLIMIT @limit OFFSET @offset`,
    params: { ...params, limit: pageSize, offset: (page - 1) * pageSize },
  };
}

/** One group per accountant entry (entry_group_key); rows without one (ledger-only) stay on their own. */
const GROUP_KEY = `IFNULL(m.entry_group_key, CONCAT('#', m.movement_key))`;
const GROUP_SORTS: Record<SortKey, string> = {
  date_desc: 'movement_date DESC NULLS LAST, group_key',
  date_asc: 'movement_date ASC NULLS FIRST, group_key',
  amount_desc: 'ABS(debit - credit) DESC, group_key',
  amount_asc: 'ABS(debit - credit) ASC, group_key',
};

export function buildGroupQuery(filters: MovementFilters, sort: SortKey, page: number, pageSize = BK_PAGE_SIZE) {
  const { where, params } = buildWhere(filters);
  return {
    query: `SELECT ${GROUP_KEY} AS group_key, ANY_VALUE(m.company) AS company, ANY_VALUE(m.registration_no) AS registration_no,
  MAX(m.movement_date) AS movement_date, COUNT(*) AS n,
  CAST(IFNULL(SUM(m.debit), 0) AS FLOAT64) AS debit, CAST(IFNULL(SUM(m.credit), 0) AS FLOAT64) AS credit,
  MAX(m.rows_in_entry) AS rows_in_entry, ANY_VALUE(m.entry_group_key) AS entry_group_key,
  ARRAY_AGG(m.counterparty IGNORE NULLS LIMIT 1)[SAFE_OFFSET(0)] AS counterparty,
  ARRAY_AGG(m.description IGNORE NULLS ORDER BY ABS(IFNULL(m.debit, 0) - IFNULL(m.credit, 0)) DESC LIMIT 1)[SAFE_OFFSET(0)] AS description,
  ARRAY_AGG(m.document_ref IGNORE NULLS LIMIT 1)[SAFE_OFFSET(0)] AS document_ref,
  COUNTIF(m.review_status = 'reviewed') AS reviewed, COUNTIF(IFNULL(m.in_ledger, FALSE)) AS in_ledger
FROM ${BK_SOURCE} m
${where}
GROUP BY group_key
ORDER BY ${GROUP_SORTS[sort]}
LIMIT @limit OFFSET @offset`,
    params: { ...params, limit: pageSize, offset: (page - 1) * pageSize },
  };
}

export function buildGroupCountQuery(filters: MovementFilters) {
  const { where, params } = buildWhere(filters);
  return { query: `SELECT COUNT(DISTINCT ${GROUP_KEY}) AS n FROM ${BK_SOURCE} m\n${where}`, params };
}

/** Rows of the same accountant entry as a movement (the full double entry). */
export function buildSameEntryQuery(entryGroupKey: string, limit = 300) {
  return {
    query: `SELECT ${LIST_COLUMNS.map(c => `m.${c}`).join(', ')}
FROM ${BK_SOURCE} m
WHERE m.entry_group_key = @entryGroup
ORDER BY m.line_in_entry NULLS LAST, m.movement_key
LIMIT @limit`,
    params: { entryGroup: entryGroupKey, limit },
  };
}

export function buildDetailQuery(key: string) {
  return { query: `SELECT ${DETAIL_COLUMNS.map(c => `m.${c}`).join(', ')} FROM ${BK_SOURCE} m WHERE m.movement_key = @key LIMIT 1`, params: { key } };
}

/** Append one Agree/Disagree verdict on the AI opinion. Only for movements that exist. */
export function buildAiFeedbackInsert(key: string, verdict: AiVerdict, comment: string, userEmail: string) {
  return {
    query: `INSERT INTO ${BK_AI_FEEDBACK_TABLE} (movement_key, verdict, comment, user_email, created_at)
SELECT m.movement_key, @verdict, NULLIF(@comment, ''), @userEmail, CURRENT_TIMESTAMP()
FROM ${BK_STATUS_VIEW} m
WHERE m.movement_key = @key
LIMIT 1`,
    params: { key, verdict, comment: comment.slice(0, BK_FEEDBACK_COMMENT_MAX), userEmail },
  };
}

export function buildAiFeedbackLatestQuery(key: string) {
  return {
    query: `SELECT verdict, comment, user_email, created_at FROM ${BK_AI_FEEDBACK_TABLE}
WHERE movement_key = @key ORDER BY created_at DESC LIMIT 1`,
    params: { key },
  };
}

/** Append a new explanation version. Never UPDATE/DELETE: the view picks the latest row. */
export function buildExplanationInsert(key: string, explanation: string, language: 'en' | 'it', author: string) {
  return {
    query: `INSERT INTO ${BK_EXPLANATIONS_TABLE} (movement_key, explanation, language, author, author_kind, written_at)
SELECT m.movement_key, @explanation, @language, @author, 'person', CURRENT_TIMESTAMP()
FROM ${BK_STATUS_VIEW} m
WHERE m.movement_key = @key
LIMIT 1`,
    params: { key, explanation: explanation.slice(0, BK_EXPLANATION_MAX), language, author },
  };
}

export function buildExplanationHistoryQuery(key: string) {
  return {
    query: `SELECT explanation, language, author, author_kind, written_at FROM ${BK_EXPLANATIONS_TABLE}
WHERE movement_key = @key AND author_kind = 'person' ORDER BY written_at DESC LIMIT 50`,
    params: { key },
  };
}

export function buildTotalsQuery(filters: MovementFilters) {
  const { where, params } = buildWhere(filters);
  return {
    query: `SELECT COUNT(*) AS n, CAST(IFNULL(SUM(m.debit), 0) AS FLOAT64) AS debit, CAST(IFNULL(SUM(m.credit), 0) AS FLOAT64) AS credit\nFROM ${BK_SOURCE} m\n${where}`,
    params,
  };
}

export function buildSummaryQuery(inLedger: 'yes' | 'all') {
  const where = inLedger === 'yes' ? 'WHERE IFNULL(m.in_ledger, FALSE)' : '';
  return {
    query: `SELECT m.booked_month, m.review_status, COUNT(*) AS n\nFROM ${BK_EFFECTIVE_VIEW} m\n${where}\nGROUP BY 1, 2`,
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

export const CSV_COLUMNS: [string, string][] = [
  ['movement_date', 'Date'], ['booked_month', 'Booked month'], ['company', 'Company'], ['description', 'Description'],
  ['document_ref', 'Document ref'], ['registration_no', 'Registration no'], ['entry_group_key', 'Entry'],
  ['line_in_entry', 'Line in entry'], ['rows_in_entry', 'Rows in entry'], ['counterparty', 'Counterparty'], ['account_code', 'Account code'], ['account_name', 'Account'],
  ['subaccount_code', 'Subaccount code'], ['subaccount_name', 'Subaccount'], ['accountant_section', 'Accountant section'],
  ['journal_entry_type', 'Journal entry type'], ['entry_nature', 'Entry nature'], ['debit', 'Debit'], ['credit', 'Credit'],
  ['amount_booked', 'Amount booked'], ['ledger_amount', 'Ledger amount'], ['flag', 'Flag'], ['to_review', 'To review'],
  ['loaded_on', 'Loaded on'], ['xero_code', 'Xero code'], ['xero_account', 'Xero account'], ['xero_group', 'Xero group'],
  ['xero_pl_section', 'P&L section'], ['model_line', 'Model line'], ['reclass_source', 'Reclass source'],
  ['mapping_note', 'Mapping note'], ['in_ledger', 'In ledger'], ['n_lines', 'Ledger lines'], ['first_period', 'First period'],
  ['last_period', 'Last period'], ['report_lines', 'Report lines'], ['business_units', 'Business units'],
  ['accrual_rules', 'Accrual rules'], ['rule_sources', 'Rule sources'], ['classifications', 'Classifications'],
  ['entry_types', 'Ledger entry types'], ['explanation', 'Explanation'], ['explanation_author', 'Explanation author'],
  ['explanation_written_at', 'Explanation written at'], ['auto_explanation', 'Automatic summary'],
  ['ai_opinion', 'AI opinion'], ['ai_confidence', 'AI confidence'], ['ai_basis', 'AI basis'], ['ai_author', 'AI author'],
  ['ai_written_at', 'AI written at'],
  ['review_status', 'Review status'], ['reviewed_by', 'Reviewed by'], ['reviewed_at', 'Reviewed at'],
  ['review_comment', 'Review comment'], ['source', 'Source'], ['journal_row_id', 'Journal row'], ['movement_key', 'Movement key'],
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

/** Distinct booked months of some movements (for the published-month check). */
export function buildMovementMonthsQuery(keys: string[]) {
  return { query: `SELECT DISTINCT m.booked_month FROM ${BK_STATUS_VIEW} m WHERE m.movement_key IN UNNEST(@keys)`, params: { keys } };
}
