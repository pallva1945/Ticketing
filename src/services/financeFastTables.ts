import type { BigQuery } from '@google-cloud/bigquery';

/**
 * Stored copies of the heavy finance views. The views stay the source of truth;
 * `finance.refresh_fast()` rebuilds each `_t` table from its view (about one minute)
 * and stamps `site_settings.fast_refreshed_at`. Website READS go to the copies;
 * writes (and every read inside a write, e.g. the treatment hash) stay on the views.
 */
export const FINANCE_DS = 'ticketing-migration.finance';
export const FAST_TABLES: Record<string, string> = {
  bk_movements_status: 'bk_movements_status_t',
  bk_cases_status: 'bk_cases_status_t',
  bk_movement_lines: 'bk_movement_lines_t',
  site_ledger: 'site_ledger_t',
  site_lines_monthly: 'site_lines_monthly_t',
  ledger_preview_pv: 'ledger_preview_pv_t',
  inv_document_movements: 'inv_document_movements_t',
  fin_pl_monthly: 'fin_pl_monthly_t',
  fin_bs_monthly: 'fin_bs_monthly_t',
  fin_cf_report: 'fin_cf_report_t',
};
/** Views without a copy that are re-expressed on top of the copies (same definition as the view). */
export const DERIVED_ON_COPIES = ['bk_case_members'];

const T = (name: string) => `\`${FINANCE_DS}.${name}\``;
/**
 * Writes made after the last rebuild are overlaid live from the small base tables,
 * so a review, note or decision shows at once. A 10-minute margin covers writes made
 * while the rebuild was running (the stamp is taken at its end).
 */
const CUTOFF = `(SELECT TIMESTAMP_SUB(SAFE.TIMESTAMP(value), INTERVAL 10 MINUTE) FROM ${T('site_settings')} WHERE key = 'fast_refreshed_at')`;
const latestAfterCutoff = (table: string, at: string, where = '') => `(SELECT * EXCEPT(rn) FROM (
    SELECT x.*, ROW_NUMBER() OVER (PARTITION BY x.movement_key ORDER BY x.${at} DESC) rn FROM ${T(table)} x
    WHERE x.${at} >= IFNULL(${CUTOFF}, TIMESTAMP '1970-01-01') ${where}) WHERE rn = 1)`;

/**
 * Status copy + live overlay. A review written after the rebuild is taken as it was
 * written (its hash was read from the view at that moment, so it matched); notes and
 * AI opinions written after the rebuild replace the copied ones.
 */
const STATUS_FAST = `(SELECT s.* REPLACE (
    IF(r.movement_key IS NULL, s.review_status, IF(r.status = 'unreviewed', 'unreviewed', r.status)) AS review_status,
    IF(r.movement_key IS NULL, s.reviewed_by, r.reviewed_by) AS reviewed_by,
    IF(r.movement_key IS NULL, s.reviewed_at, r.reviewed_at) AS reviewed_at,
    IF(r.movement_key IS NULL, s.review_comment, r.comment) AS review_comment,
    IF(e.movement_key IS NULL, s.explanation, e.explanation) AS explanation,
    IF(e.movement_key IS NULL, s.explanation_author, e.author) AS explanation_author,
    IF(e.movement_key IS NULL, s.explanation_author_kind, e.author_kind) AS explanation_author_kind,
    IF(e.movement_key IS NULL, s.explanation_written_at, e.written_at) AS explanation_written_at,
    IF(a.movement_key IS NULL, s.ai_opinion, a.explanation) AS ai_opinion,
    IF(a.movement_key IS NULL, s.ai_confidence, a.confidence) AS ai_confidence,
    IF(a.movement_key IS NULL, s.ai_basis, a.basis) AS ai_basis,
    IF(a.movement_key IS NULL, s.ai_author, a.author) AS ai_author,
    IF(a.movement_key IS NULL, s.ai_written_at, a.written_at) AS ai_written_at)
  FROM ${T('bk_movements_status_t')} s
  LEFT JOIN ${latestAfterCutoff('bk_reviews', 'reviewed_at')} r ON r.movement_key = s.movement_key
  LEFT JOIN ${latestAfterCutoff('bk_explanations', 'written_at', "AND x.author_kind = 'person'")} e ON e.movement_key = s.movement_key
  LEFT JOIN ${latestAfterCutoff('bk_explanations', 'written_at', "AND x.author_kind = 'assistant'")} a ON a.movement_key = s.movement_key)`;

/** Case copy with the latest decision read live (bk_decisions is small), exactly as the view does. */
const CASES_FAST = `(SELECT c.* REPLACE (d.decision_id AS last_decision_id, d.chosen_option AS last_chosen_option, d.free_text AS last_free_text,
    d.scope AS last_scope, d.status AS last_decision_status, d.decided_by AS last_decided_by, d.decided_at AS last_decided_at)
  FROM ${T('bk_cases_status_t')} c
  LEFT JOIN (SELECT * EXCEPT(rn) FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY case_key ORDER BY decided_at DESC) rn
    FROM ${T('bk_decisions')} WHERE case_key IS NOT NULL) WHERE rn = 1) d ON d.case_key = c.case_key)`;

/** bk_case_members has no copy; same definition as the view, on the status copy (membership uses static columns only). */
const CASE_MEMBERS_FAST = `(SELECT m.movement_key,
    CONCAT('C-', TO_HEX(MD5(CONCAT(IFNULL(m.booked_month,''),'|',IFNULL(m.company,''),'|',IFNULL(m.counterparty,''),'|',IFNULL(m.xero_account,''),'|',IFNULL(m.account_name,''),'|',IFNULL(m.report_lines,''),'|',IFNULL(m.accrual_rules,''),'|',IFNULL(m.business_units,''),'|',m.source)))) AS case_key
  FROM ${T('bk_movements_status_t')} m WHERE m.in_ledger)`;

const NAME_RE = new RegExp(`\`${FINANCE_DS.replace(/[.-]/g, m => `\\${m}`)}\\.([a-z0-9_]+)\``, 'g');

/** SQL with every listed view replaced by its stored copy (or overlay). Base tables are untouched. */
export function toFastSql(sql: string): string {
  return sql.replace(NAME_RE, (whole, name: string) => {
    if (name === 'bk_movements_status') return STATUS_FAST;
    if (name === 'bk_cases_status') return CASES_FAST;
    if (name === 'bk_case_members') return CASE_MEMBERS_FAST;
    const copy = FAST_TABLES[name];
    return copy ? T(copy) : whole;
  });
}

/**
 * Read through the stored copies; if that fails (copy missing, being replaced),
 * read the views instead so nothing breaks. Logs only the error code.
 */
export async function queryFast(
  client: BigQuery, opts: { query: string; params?: Record<string, unknown>; location: string },
): Promise<Record<string, unknown>[]> {
  const fast = toFastSql(opts.query);
  if (fast !== opts.query) {
    try {
      const [rows] = await client.query({ ...opts, query: fast });
      return rows as Record<string, unknown>[];
    } catch (error) {
      const code = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
      console.warn(`[finance-fast] stored copy read failed, using the view (code: ${code})`);
    }
  }
  const [rows] = await client.query(opts);
  return rows as Record<string, unknown>[];
}
