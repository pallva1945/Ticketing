/**
 * SQL builders for decisions that change the ledger at once: append-only
 * INSERTs into bk_treatments (read by the management ledger views). Every user
 * value is a named parameter; the parts travel as ONE JSON string and are
 * expanded in SQL, so nothing is inlined. Never UPDATE or DELETE.
 *
 * The latest treatment decision per movement wins (by decided_at); a
 * 'withdrawn' row puts the movement back to its original treatment.
 */
import { BK_DATASET, BK_REVIEWS_TABLE, BK_STATUS_VIEW } from './bookkeepingQuery';
import type { TreatmentPart } from '../src/components/bookkeeping/decisionRules';

export const BK_TREATMENTS_TABLE = `\`${BK_DATASET}.bk_treatments\``;
export const BK_REPORT_LINES_TABLE = `\`${BK_DATASET}.bk_report_lines\``;
export const BK_BASE_LINES_VIEW = `\`${BK_DATASET}.bk_movement_lines_base\``;
export const BK_LEDGER_LINES_VIEW = `\`${BK_DATASET}.bk_movement_lines\``;

/** Only journal movements can be re-treated; ledger-only ('L-') ones stay with the assistant. */
export const isTreatable = (key: string) => key.startsWith('J-');

/** Latest treatment row per movement (any status) — which decision currently governs it. */
const LATEST_T = `(SELECT movement_key, ARRAY_AGG(STRUCT(decision_id, status, decided_by, decided_at) ORDER BY decided_at DESC LIMIT 1)[OFFSET(0)] AS d
  FROM ${BK_TREATMENTS_TABLE} GROUP BY movement_key)`;

/** Parts as stored: part numbers from 1, notes dropped (they live on the decision). */
export const partsJson = (parts: TreatmentPart[]) => JSON.stringify(parts.map((p, i) => ({
  part_no: i + 1, share: p.share, report_line: p.report_line, pv_share: p.pv_share, start_period: p.start_period, n_months: p.n_months,
  category: p.category ?? null, subcategory: p.subcategory ?? null, detail: p.detail ?? null,
})));

/**
 * (a) One row per part per movement, same decision id, status 'active'. Only
 * existing 'J-' movements; does nothing if this decision id was already written
 * (so Retry after a later failure is safe).
 */
export function buildTreatmentInsert(decisionId: string, keys: string[], parts: TreatmentPart[], by: string, ruleLabel: string | null) {
  return {
    query: `INSERT INTO ${BK_TREATMENTS_TABLE} (decision_id, movement_key, part_no, share, report_line, pv_share, start_period, n_months, category, subcategory, detail, rule_label, status, decided_by, decided_at)
SELECT @decisionId, k, p.part_no, p.share, p.report_line, p.pv_share, p.start_period, p.n_months, p.category, p.subcategory, p.detail, NULLIF(@ruleLabel, ''), 'active', @by, CURRENT_TIMESTAMP()
FROM UNNEST(@keys) k
CROSS JOIN (
  SELECT CAST(JSON_VALUE(j, '$.part_no') AS INT64) AS part_no, CAST(JSON_VALUE(j, '$.share') AS FLOAT64) AS share,
    JSON_VALUE(j, '$.report_line') AS report_line, CAST(JSON_VALUE(j, '$.pv_share') AS FLOAT64) AS pv_share,
    CAST(JSON_VALUE(j, '$.start_period') AS DATE) AS start_period, CAST(JSON_VALUE(j, '$.n_months') AS INT64) AS n_months,
    JSON_VALUE(j, '$.category') AS category, JSON_VALUE(j, '$.subcategory') AS subcategory, JSON_VALUE(j, '$.detail') AS detail
  FROM UNNEST(JSON_QUERY_ARRAY(@parts)) j) p
WHERE STARTS_WITH(k, 'J-') AND k IN (SELECT movement_key FROM ${BK_STATUS_VIEW})
  AND NOT EXISTS (SELECT 1 FROM ${BK_TREATMENTS_TABLE} t WHERE t.decision_id = @decisionId)`,
    params: { decisionId, keys, parts: partsJson(parts), by, ruleLabel: (ruleLabel ?? '').slice(0, 200) },
  };
}

/**
 * Put it back as it was: one 'withdrawn' row (part 0, no fields) per movement
 * still governed by `target`. Movements changed again later are left alone.
 */
export function buildTreatmentWithdrawInsert(newId: string, target: string, keys: string[], by: string) {
  return {
    query: `INSERT INTO ${BK_TREATMENTS_TABLE} (decision_id, movement_key, part_no, share, report_line, pv_share, start_period, n_months, category, subcategory, detail, rule_label, status, decided_by, decided_at)
SELECT @newId, lt.movement_key, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'withdrawn', @by, CURRENT_TIMESTAMP()
FROM ${LATEST_T} lt
WHERE lt.movement_key IN UNNEST(@keys) AND lt.d.decision_id = @target AND lt.d.status = 'active'
  AND NOT EXISTS (SELECT 1 FROM ${BK_TREATMENTS_TABLE} t WHERE t.decision_id = @newId)`,
    params: { newId, target, keys, by },
  };
}

/**
 * (c) Reviewed rows for a decision: the treatment hash is read from the status
 * view in the same statement — i.e. AFTER the treatment insert — so the review
 * matches the new lines. Skips movements already tagged with this comment.
 */
export function buildDecisionReviewInsert(keys: string[], status: 'reviewed' | 'unreviewed', reviewer: string, comment: string) {
  return {
    query: `INSERT INTO ${BK_REVIEWS_TABLE} (movement_key, status, treatment_hash, reviewed_by, reviewed_at, comment)
SELECT m.movement_key, @status, m.treatment_hash, @reviewer, CURRENT_TIMESTAMP(), @comment
FROM ${BK_STATUS_VIEW} m
WHERE m.movement_key IN UNNEST(@keys)
  AND NOT EXISTS (SELECT 1 FROM ${BK_REVIEWS_TABLE} r WHERE r.movement_key = m.movement_key AND r.comment = @comment AND r.status = @status)`,
    params: { keys, status, reviewer, comment: comment.slice(0, 1000) },
  };
}

/** Effective ledger lines of some movements (what the P&L shows now). */
export function buildLedgerLinesQuery(keys: string[]) {
  return {
    query: `SELECT movement_key, FORMAT_DATE('%Y-%m', period) AS month, report_line, business_unit, SUM(amount) AS amount, ANY_VALUE(decision_id) AS decision_id,
  ANY_VALUE(category) AS category, ANY_VALUE(subcategory) AS subcategory, ANY_VALUE(detail) AS detail
FROM ${BK_LEDGER_LINES_VIEW} WHERE movement_key IN UNNEST(@keys)
GROUP BY movement_key, month, report_line, business_unit ORDER BY month, report_line`,
    params: { keys },
  };
}

/** Original (base) lines of some movements, as they were before any Bookkeeping change. */
export function buildBaseLinesQuery(keys: string[]) {
  return {
    query: `SELECT movement_key, FORMAT_DATE('%Y-%m', period) AS month, report_line, business_unit, SUM(amount) AS amount
FROM ${BK_BASE_LINES_VIEW} WHERE movement_key IN UNNEST(@keys)
GROUP BY movement_key, month, report_line, business_unit ORDER BY month, report_line`,
    params: { keys },
  };
}

/** The treatment decision currently governing each movement (active only), with its parts. */
export function buildActiveTreatmentsQuery(keys: string[]) {
  return {
    query: `SELECT t.movement_key, t.decision_id, t.part_no, t.share, t.report_line, t.pv_share, FORMAT_DATE('%Y-%m-%d', t.start_period) AS start_period,
  t.n_months, t.category, t.subcategory, t.detail, t.decided_by, t.decided_at
FROM ${BK_TREATMENTS_TABLE} t JOIN ${LATEST_T} lt ON lt.movement_key = t.movement_key AND lt.d.decision_id = t.decision_id
WHERE t.movement_key IN UNNEST(@keys) AND lt.d.status = 'active'
ORDER BY t.movement_key, t.part_no`,
    params: { keys },
  };
}

/** Report lines the form can choose from (VB-side lines are reached through the PV/VB unit). */
export function buildReportLinesQuery() {
  return { query: `SELECT report_line, statement_section FROM ${BK_REPORT_LINES_TABLE} WHERE report_line IS NOT NULL ORDER BY statement_section, report_line`, params: {} };
}

/** Has this decision id already written treatment rows? (Retry starts after step a.) */
export function buildTreatmentExistsQuery(decisionId: string) {
  return { query: `SELECT COUNT(*) AS n FROM ${BK_TREATMENTS_TABLE} WHERE decision_id = @decisionId`, params: { decisionId } };
}

/**
 * Category / subcategory / detail already used on a report line in the
 * management ledger, most used first (suggestions for the booking form).
 */
export function buildClassificationQuery(reportLine: string, limit = 400) {
  return {
    query: `SELECT category, subcategory, detail, COUNT(*) AS n
FROM \`${BK_DATASET}.management_ledger_effective\`
WHERE report_line = @reportLine AND (category IS NOT NULL OR subcategory IS NOT NULL OR detail IS NOT NULL)
GROUP BY category, subcategory, detail ORDER BY n DESC, category, subcategory, detail LIMIT @limit`,
    params: { reportLine, limit },
  };
}
