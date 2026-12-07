/**
 * SQL builders for stage 2 (review by cases). Pure and parameterised: every
 * user-supplied value is a named BigQuery parameter; nothing is inlined.
 * bk_decisions is append-only (INSERT only); undo is a new 'withdrawn' row.
 */
import { BK_DATASET, BK_DECISIONS_LATEST, BK_DECISIONS_TABLE, BK_EFFECTIVE_VIEW, BK_REVIEWS_TABLE, BK_SOURCE, BK_STATUS_VIEW, LIST_COLUMNS } from './bookkeepingQuery';

export { BK_DECISIONS_TABLE };

export const BK_CASES_VIEW = `\`${BK_DATASET}.bk_cases_status\``;
export const BK_CASE_MEMBERS_VIEW = `\`${BK_DATASET}.bk_case_members\``;
export const BK_CASE_APPROVE_LIMIT = 100;
export const BK_DECISIONS_PAGE = 200;

export const CASE_COLUMNS = [
  'case_key', 'booked_month', 'company', 'counterparty', 'xero_account', 'account_name', 'report_lines', 'accrual_rules',
  'business_units', 'source', 'n_movements', 'amount_booked', 'ledger_amount', 'first_period', 'last_period', 'n_reviewed',
  'n_open', 'n_flagged', 'mapping_notes', 'sample_descriptions', 'sample_documents', 'opinion_kind', 'opinion', 'question',
  'options', 'suggested_option', 'confidence', 'opinion_author', 'opinion_written_at', 'last_decision_id', 'last_chosen_option',
  'last_free_text', 'last_scope', 'last_decision_status', 'last_decided_by', 'last_decided_at', 'priority_rank',
] as const;

const cols = (alias: string) => CASE_COLUMNS.map(c => `${alias}.${c}`).join(', ');
/**
 * Per-case movement counts as the reviewer sees them: left to do (unreviewed or
 * changed) and decided (covered by a decision waiting to be applied).
 */
const EFF_COUNTS = (where: string) => `(SELECT cm.case_key,
    COUNTIF(e.review_status IN ('unreviewed', 'changed_since_review')) AS n_left,
    COUNTIF(e.review_status = 'decided') AS n_decided,
    SUM(IF(e.review_status IN ('unreviewed', 'changed_since_review'), CAST(COALESCE(e.amount_booked, e.ledger_amount, 0) AS FLOAT64), 0)) AS open_amount
  FROM ${BK_CASE_MEMBERS_VIEW} cm JOIN ${BK_EFFECTIVE_VIEW} e ON e.movement_key = cm.movement_key
  ${where} GROUP BY cm.case_key)`;
const CASE_EXTRA = `IFNULL(eff.n_left, 0) AS n_left, IFNULL(eff.n_decided, 0) AS n_decided, IFNULL(eff.open_amount, 0) AS open_amount, ld.applied_note AS last_applied_note,
  JSON_VALUE(ld.proposed_treatment, '$.ledger') AS last_ledger, TO_JSON_STRING(JSON_QUERY(ld.proposed_treatment, '$.change')) AS last_change,
  ld.applied_at AS last_applied_at`;
const CASE_JOINS = (where: string) => `LEFT JOIN ${EFF_COUNTS(where)} eff ON eff.case_key = c.case_key
LEFT JOIN ${BK_DECISIONS_LATEST} ld ON ld.decision_id = c.last_decision_id`;
const AMOUNT = 'ABS(CAST(COALESCE(c.amount_booked, c.ledger_amount, 0) AS FLOAT64))';

/** All cases of one booked month, queue order: priority, then largest amount. */
export function buildCasesQuery(month: string) {
  return {
    query: `SELECT ${cols('c')}, ${CASE_EXTRA} FROM ${BK_CASES_VIEW} c
${CASE_JOINS(`WHERE cm.case_key IN (SELECT case_key FROM ${BK_CASES_VIEW} WHERE booked_month = @month)`)}
WHERE c.booked_month = @month ORDER BY c.priority_rank, ${AMOUNT} DESC, c.case_key`,
    params: { month },
  };
}

export function buildCaseQuery(caseKey: string) {
  return { query: `SELECT ${cols('c')}, ${CASE_EXTRA} FROM ${BK_CASES_VIEW} c
${CASE_JOINS('WHERE cm.case_key = @caseKey')}
WHERE c.case_key = @caseKey LIMIT 1`, params: { caseKey } };
}

/** Per-month case counts (sections, open cases, movements left) for the progress strip. */
export function buildCaseMonthsQuery() {
  return {
    query: `SELECT c.booked_month, c.opinion_kind, COUNT(*) AS cases,
  COUNTIF(IFNULL(eff.n_left, 0) > 0 OR c.last_decision_status = 'needs_info') AS open_cases,
  SUM(c.n_movements) AS movements, SUM(IFNULL(eff.n_left, 0)) AS open_movements,
  COUNTIF(IFNULL(eff.n_decided, 0) > 0 OR c.last_decision_status = 'pending_apply') AS pending_decisions,
  COUNTIF(c.last_decision_status = 'needs_info') AS needs_info
FROM ${BK_CASES_VIEW} c LEFT JOIN ${EFF_COUNTS('')} eff ON eff.case_key = c.case_key
GROUP BY 1, 2 ORDER BY 1, 2`,
    params: {},
  };
}

/** Movements of a case (same columns as the row table). */
export function buildCaseMovementsQuery(caseKey: string, limit = 500) {
  return {
    query: `SELECT ${LIST_COLUMNS.map(c => `m.${c}`).join(', ')}
FROM ${BK_SOURCE} m JOIN ${BK_CASE_MEMBERS_VIEW} cm ON cm.movement_key = m.movement_key
WHERE cm.case_key = @caseKey
ORDER BY ABS(COALESCE(m.amount_booked, m.ledger_amount, 0)) DESC, m.movement_key
LIMIT @limit`,
    params: { caseKey, limit },
  };
}

export function buildCaseMemberKeysQuery(caseKeys: string[]) {
  return {
    query: `SELECT cm.case_key, cm.movement_key FROM ${BK_CASE_MEMBERS_VIEW} cm WHERE cm.case_key IN UNNEST(@caseKeys)`,
    params: { caseKeys },
  };
}

/**
 * Movements of some cases still to decide (unreviewed or changed), with their
 * amounts. A whole-case answer covers only these: movements already decided on
 * their own ("These are not all the same") keep their own decision.
 */
export function buildCaseOpenMembersQuery(caseKeys: string[]) {
  return {
    query: `SELECT cm.case_key, cm.movement_key, CAST(COALESCE(e.amount_booked, e.ledger_amount, 0) AS FLOAT64) AS amount
FROM ${BK_CASE_MEMBERS_VIEW} cm JOIN ${BK_EFFECTIVE_VIEW} e ON e.movement_key = cm.movement_key
WHERE cm.case_key IN UNNEST(@caseKeys) AND e.review_status IN ('unreviewed', 'changed_since_review')`,
    params: { caseKeys },
  };
}

/** The case a movement belongs to (if it is in the P&L ledger). */
export function buildMovementCaseQuery(movementKey: string) {
  return {
    query: `SELECT ${cols('c')}, ${CASE_EXTRA} FROM ${BK_CASE_MEMBERS_VIEW} m0 JOIN ${BK_CASES_VIEW} c ON c.case_key = m0.case_key
${CASE_JOINS(`WHERE cm.case_key IN (SELECT case_key FROM ${BK_CASE_MEMBERS_VIEW} WHERE movement_key = @key)`)}
WHERE m0.movement_key = @key LIMIT 1`,
    params: { key: movementKey },
  };
}

/**
 * "Similar cases this season": other open cases of the same season (Jul–Jun)
 * with the same company, counterparty and account. Season bounds are derived in
 * SQL from the reference case, never from client input.
 */
export function buildSimilarCasesQuery(caseKey: string) {
  return {
    query: `WITH ref AS (
  SELECT company, counterparty, xero_account, account_name, booked_month,
    IF(SAFE_CAST(SUBSTR(booked_month, 6, 2) AS INT64) >= 7, SAFE_CAST(SUBSTR(booked_month, 1, 4) AS INT64), SAFE_CAST(SUBSTR(booked_month, 1, 4) AS INT64) - 1) AS season
  FROM ${BK_CASES_VIEW} WHERE case_key = @caseKey LIMIT 1)
SELECT c.case_key, c.booked_month, c.n_movements, c.n_open
FROM ${BK_CASES_VIEW} c CROSS JOIN ref
LEFT JOIN ${EFF_COUNTS('')} eff ON eff.case_key = c.case_key
WHERE c.case_key != @caseKey AND IFNULL(eff.n_left, 0) > 0
  AND c.company IS NOT DISTINCT FROM ref.company AND c.counterparty IS NOT DISTINCT FROM ref.counterparty
  AND c.xero_account IS NOT DISTINCT FROM ref.xero_account AND c.account_name IS NOT DISTINCT FROM ref.account_name
  AND c.booked_month BETWEEN FORMAT('%d-07', ref.season) AND FORMAT('%d-06', ref.season + 1)
ORDER BY c.booked_month`,
    params: { caseKey },
  };
}

export interface DecisionRow {
  decisionId: string;
  caseKey: string | null;
  movementKeys: string[];
  scope: string;
  question: string;
  chosenOption: string | null;
  freeText: string | null;
  split: unknown;
  proposedTreatment: unknown;
  decidedBy: string;
  /** 'applied' when the ledger was changed in the same request (bk_treatments). */
  status?: 'pending_apply' | 'applied';
  appliedNote?: string | null;
}

/**
 * Insert one or more decision rows in a single statement (status 'pending_apply').
 * Movement keys are re-checked against the status view inside the statement, so
 * a decision can only cover movements that exist.
 */
export function buildDecisionInsert(rows: DecisionRow[]) {
  if (!rows.length) throw new Error('No decision rows');
  const params: Record<string, string | string[]> = {};
  const selects = rows.map((r, i) => {
    params[`id${i}`] = r.decisionId;
    params[`case${i}`] = r.caseKey ?? '';
    params[`keys${i}`] = r.movementKeys;
    params[`scope${i}`] = r.scope;
    params[`question${i}`] = r.question.slice(0, 2000);
    params[`chosen${i}`] = r.chosenOption ?? '';
    params[`free${i}`] = r.freeText ?? '';
    params[`split${i}`] = r.split ? JSON.stringify(r.split) : '';
    params[`treatment${i}`] = r.proposedTreatment ? JSON.stringify(r.proposedTreatment) : '';
    params[`by${i}`] = r.decidedBy;
    params[`applied${i}`] = r.status === 'applied' ? 'applied' : '';
    params[`note${i}`] = (r.appliedNote ?? '').slice(0, 500);
    // Guarded by the id, so a Retry never writes the same decision twice.
    return `SELECT @id${i}, NULLIF(@case${i}, ''),
  ARRAY(SELECT k FROM UNNEST(@keys${i}) k WHERE k IN (SELECT movement_key FROM ${BK_STATUS_VIEW})),
  @scope${i}, NULLIF(@question${i}, ''), NULLIF(@chosen${i}, ''), NULLIF(@free${i}, ''),
  IF(@split${i} = '', NULL, PARSE_JSON(@split${i})), IF(@treatment${i} = '', NULL, PARSE_JSON(@treatment${i})),
  IF(@applied${i} = 'applied', 'applied', 'pending_apply'), @by${i}, CURRENT_TIMESTAMP(),
  IF(@applied${i} = 'applied', CURRENT_TIMESTAMP(), NULL), NULLIF(@note${i}, '')
FROM (SELECT 1) WHERE NOT EXISTS (SELECT 1 FROM ${BK_DECISIONS_TABLE} x WHERE x.decision_id = @id${i})`;
  });
  return {
    query: `INSERT INTO ${BK_DECISIONS_TABLE} (decision_id, case_key, movement_keys, scope, question, chosen_option, free_text, split, proposed_treatment, status, decided_by, decided_at, applied_at, applied_note)
${selects.join('\nUNION ALL\n')}`,
    params,
  };
}

/** Latest row per decision id (the engine and Undo append rows; never UPDATE). */
const LATEST = BK_DECISIONS_LATEST.slice(1, -1);
const FIRST = `SELECT * EXCEPT(rn) FROM (
  SELECT d.decision_id, d.decided_by, d.decided_at, ROW_NUMBER() OVER (PARTITION BY d.decision_id ORDER BY d.decided_at) AS rn
  FROM ${BK_DECISIONS_TABLE} d) WHERE rn = 1`;

const DECISION_SELECT = `l.decision_id, l.case_key, ARRAY_LENGTH(l.movement_keys) AS n_movements, l.movement_keys,
  JSON_VALUE(l.proposed_treatment, '$.supersedes') AS supersedes, JSON_VALUE(l.proposed_treatment, '$.revert_of') AS revert_of,
  JSON_VALUE(l.proposed_treatment, '$.from_case') AS from_case, l.scope, l.question, l.chosen_option, l.free_text,
  TO_JSON_STRING(l.split) AS split, TO_JSON_STRING(l.proposed_treatment) AS proposed_treatment, l.status,
  f.decided_by, f.decided_at, l.decided_by AS status_by, l.decided_at AS status_at, l.applied_at, l.applied_note,
  c.counterparty, c.account_name, c.xero_account, c.booked_month, c.opinion_kind`;

/** Decisions log, newest first (by the original decision time). */
export function buildDecisionsLogQuery(status?: string, limit = BK_DECISIONS_PAGE) {
  return {
    query: `SELECT ${DECISION_SELECT}
FROM (${LATEST}) l JOIN (${FIRST}) f USING (decision_id)
LEFT JOIN ${BK_CASES_VIEW} c ON c.case_key = l.case_key
${status ? 'WHERE l.status = @status' : ''}
ORDER BY f.decided_at DESC
LIMIT @limit`,
    params: status ? { status, limit } : { limit },
  };
}

/** Decisions whose movement list includes a movement (for the drawer). */
export function buildMovementDecisionsQuery(movementKey: string) {
  return {
    query: `SELECT ${DECISION_SELECT}
FROM (${LATEST}) l JOIN (${FIRST}) f USING (decision_id)
LEFT JOIN ${BK_CASES_VIEW} c ON c.case_key = l.case_key
WHERE @key IN UNNEST(l.movement_keys)
ORDER BY f.decided_at DESC
LIMIT 20`,
    params: { key: movementKey },
  };
}

/**
 * Undo: append a 'withdrawn' copy of a decision, only while its latest status is
 * still 'pending_apply'. Returns the affected row count (0 = nothing to undo).
 */
export function buildWithdrawInsert(decisionId: string, by: string, note = 'Withdrawn in the app') {
  return {
    query: `INSERT INTO ${BK_DECISIONS_TABLE} (decision_id, case_key, movement_keys, scope, question, chosen_option, free_text, split, proposed_treatment, status, decided_by, decided_at, applied_note)
SELECT l.decision_id, l.case_key, l.movement_keys, l.scope, l.question, l.chosen_option, l.free_text, l.split, l.proposed_treatment,
  'withdrawn', @by, CURRENT_TIMESTAMP(), @note
FROM (${LATEST}) l
WHERE l.decision_id = @decisionId AND l.status IN ('pending_apply', 'needs_info')`,
    params: { decisionId, by, note: note.slice(0, 500) },
  };
}

/**
 * Append a status row ('withdrawn') to a decision whatever its current status,
 * e.g. an applied decision that was put back or replaced. Skips if the latest
 * row already has that status.
 */
export function buildDecisionStatusInsert(decisionId: string, status: 'withdrawn', by: string, note: string) {
  return {
    query: `INSERT INTO ${BK_DECISIONS_TABLE} (decision_id, case_key, movement_keys, scope, question, chosen_option, free_text, split, proposed_treatment, status, decided_by, decided_at, applied_at, applied_note)
SELECT l.decision_id, l.case_key, l.movement_keys, l.scope, l.question, l.chosen_option, l.free_text, l.split, l.proposed_treatment,
  @status, @by, CURRENT_TIMESTAMP(), l.applied_at, @note
FROM (${LATEST}) l
WHERE l.decision_id = @decisionId AND l.status != @status`,
    params: { decisionId, status, by, note: note.slice(0, 500) },
  };
}

/**
 * Approve whole cases: one 'reviewed' row per movement still open, with each
 * movement's treatment hash read from the status view in the same statement.
 * Only routine and closing cases can be approved in bulk; doubtful cases go
 * through their question.
 */
export function buildCaseReviewInsert(caseKeys: string[], reviewer: string, comment: string) {
  return {
    query: `INSERT INTO \`${BK_DATASET}.bk_reviews\` (movement_key, status, treatment_hash, reviewed_by, reviewed_at, comment)
SELECT m.movement_key, 'reviewed', m.treatment_hash, @reviewer, CURRENT_TIMESTAMP(), NULLIF(@comment, '')
FROM ${BK_EFFECTIVE_VIEW} m
JOIN ${BK_CASE_MEMBERS_VIEW} cm ON cm.movement_key = m.movement_key
JOIN ${BK_CASES_VIEW} c ON c.case_key = cm.case_key
WHERE cm.case_key IN UNNEST(@caseKeys) AND c.opinion_kind IN ('routine', 'closing') AND IFNULL(c.last_decision_status, '') != 'needs_info'
  AND m.review_status IN ('unreviewed', 'changed_since_review')`,
    params: { caseKeys, reviewer, comment: comment.slice(0, 1000) },
  };
}

/** Latest row of one decision, with the movements it covers. */
export function buildDecisionByIdQuery(decisionId: string) {
  return {
    query: `SELECT ${DECISION_SELECT}
FROM (${LATEST}) l JOIN (${FIRST}) f USING (decision_id)
LEFT JOIN ${BK_CASES_VIEW} c ON c.case_key = IFNULL(l.case_key, JSON_VALUE(l.proposed_treatment, '$.from_case'))
WHERE l.decision_id = @decisionId LIMIT 1`,
    params: { decisionId },
  };
}

/**
 * Revert an applied decision: a NEW decision (pending_apply) that puts the
 * movements back as they were before, linked by proposed_treatment.revert_of.
 */
export function buildRevertInsert(newId: string, decisionId: string, by: string) {
  return {
    query: `INSERT INTO ${BK_DECISIONS_TABLE} (decision_id, case_key, movement_keys, scope, question, chosen_option, free_text, split, proposed_treatment, status, decided_by, decided_at)
SELECT @newId, l.case_key, l.movement_keys, l.scope, l.question, NULL, 'Put it back as it was before this decision', NULL,
  JSON_OBJECT('revert_of', l.decision_id, 'from_case', JSON_VALUE(l.proposed_treatment, '$.from_case'), 'keeps_treatment', FALSE),
  'pending_apply', @by, CURRENT_TIMESTAMP()
FROM (${LATEST}) l
WHERE l.decision_id = @decisionId AND l.status = 'applied'`,
    params: { newId, decisionId, by },
  };
}

/**
 * Full history (every appended row, newest first) of the decisions that touch a
 * case, a movement, or one decision and the decisions it replaces or is replaced by.
 */
export function buildDecisionHistoryQuery(target: { caseKey?: string; movementKey?: string; decisionId?: string }) {
  const pt = (f: string) => `JSON_VALUE(d.proposed_treatment, '$.${f}')`;
  let where: string;
  let params: Record<string, string>;
  if (target.caseKey) { where = `d.case_key = @caseKey OR ${pt('from_case')} = @caseKey`; params = { caseKey: target.caseKey }; }
  else if (target.movementKey) { where = '@movementKey IN UNNEST(d.movement_keys)'; params = { movementKey: target.movementKey }; }
  else {
    where = `d.decision_id = @decisionId OR ${pt('supersedes')} = @decisionId OR ${pt('revert_of')} = @decisionId
    OR d.decision_id IN (SELECT IFNULL(JSON_VALUE(x.proposed_treatment, '$.supersedes'), JSON_VALUE(x.proposed_treatment, '$.revert_of')) FROM ${BK_DECISIONS_TABLE} x WHERE x.decision_id = @decisionId)`;
    params = { decisionId: target.decisionId ?? '' };
  }
  return {
    query: `SELECT d.decision_id, d.case_key, d.movement_keys, ARRAY_LENGTH(d.movement_keys) AS n_movements, d.scope, d.chosen_option, d.free_text,
  TO_JSON_STRING(d.split) AS split, TO_JSON_STRING(d.proposed_treatment) AS proposed_treatment,
  ${pt('supersedes')} AS supersedes, ${pt('revert_of')} AS revert_of, ${pt('from_case')} AS from_case,
  d.status, d.decided_by, d.decided_at, d.applied_at, d.applied_note
FROM ${BK_DECISIONS_TABLE} d
WHERE d.decision_id IN (SELECT d.decision_id FROM ${BK_DECISIONS_TABLE} d WHERE ${where})
ORDER BY d.decided_at DESC
LIMIT 300`,
    params,
  };
}

/** Reopen a case: one 'unreviewed' row per movement that is reviewed (or changed since). */
export function buildCaseReopenInsert(caseKey: string, by: string, reason: string) {
  return {
    query: `INSERT INTO ${BK_REVIEWS_TABLE} (movement_key, status, treatment_hash, reviewed_by, reviewed_at, comment)
SELECT m.movement_key, 'unreviewed', m.treatment_hash, @by, CURRENT_TIMESTAMP(), NULLIF(@reason, '')
FROM ${BK_STATUS_VIEW} m JOIN ${BK_CASE_MEMBERS_VIEW} cm ON cm.movement_key = m.movement_key
WHERE cm.case_key = @caseKey AND m.review_status IN ('reviewed', 'changed_since_review')`,
    params: { caseKey, by, reason: reason.slice(0, 1000) },
  };
}

const LATEST_REVIEW = `(SELECT * EXCEPT(rn) FROM (SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.movement_key ORDER BY r.reviewed_at DESC) AS rn FROM ${BK_REVIEWS_TABLE} r) WHERE rn = 1)`;

/**
 * Reopen exactly the movements whose latest review row carries a tag (a bulk
 * batch "batch:<id>" or a decision "decision:<id>") and is still 'reviewed'.
 * Movements reviewed again later by someone else are left alone.
 */
export function buildReopenTaggedInsert(tag: string, by: string, comment: string) {
  return {
    query: `INSERT INTO ${BK_REVIEWS_TABLE} (movement_key, status, treatment_hash, reviewed_by, reviewed_at, comment)
SELECT m.movement_key, 'unreviewed', m.treatment_hash, @by, CURRENT_TIMESTAMP(), @comment
FROM ${BK_STATUS_VIEW} m JOIN ${LATEST_REVIEW} lr ON lr.movement_key = m.movement_key
WHERE (lr.comment = @tag OR STARTS_WITH(lr.comment, CONCAT(@tag, ' '))) AND lr.status = 'reviewed'`,
    params: { tag, by, comment: comment.slice(0, 1000) },
  };
}

/** Movement keys of a review tag (for the published-month check). */
export function buildTaggedKeysQuery(tag: string) {
  return { query: `SELECT DISTINCT r.movement_key FROM ${BK_REVIEWS_TABLE} r WHERE (r.comment = @tag OR STARTS_WITH(r.comment, CONCAT(@tag, ' '))) AND r.status = 'reviewed'`, params: { tag } };
}

/** Bulk approvals, newest first, with how many of their movements are still reviewed by them. */
export function buildBatchesQuery(limit = 100) {
  return {
    query: `SELECT REGEXP_EXTRACT(b.comment, r'^batch:([0-9A-Za-z-]+)') AS batch_id, ANY_VALUE(b.reviewed_by) AS reviewed_by, MIN(b.reviewed_at) AS reviewed_at,
  ANY_VALUE(b.comment) AS comment, COUNT(DISTINCT b.movement_key) AS n,
  COUNT(DISTINCT IF(lr.status = 'reviewed' AND lr.comment = b.comment, b.movement_key, NULL)) AS n_active,
  ARRAY_AGG(DISTINCT m.booked_month IGNORE NULLS ORDER BY m.booked_month) AS months
FROM ${BK_REVIEWS_TABLE} b
LEFT JOIN ${LATEST_REVIEW} lr ON lr.movement_key = b.movement_key
LEFT JOIN ${BK_STATUS_VIEW} m ON m.movement_key = b.movement_key
WHERE STARTS_WITH(b.comment, 'batch:') AND b.status = 'reviewed' AND b.reviewed_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 400 DAY)
GROUP BY batch_id
ORDER BY reviewed_at DESC
LIMIT @limit`,
    params: { limit },
  };
}
