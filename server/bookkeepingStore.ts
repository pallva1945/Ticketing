import { getBigQueryClient } from '../src/services/bigQueryService';
import { queryFast } from '../src/services/financeFastTables';
import {
  BK_LINES_VIEW, BK_LOCATION, BK_REVIEWS_TABLE, BK_STATUS_VIEW, buildListQuery, buildReviewInsert, buildSummaryQuery,
  buildTotalsQuery, BK_EXPORT_LIMIT, DETAIL_COLUMNS, buildGroupQuery, buildGroupCountQuery, buildSameEntryQuery,
  buildExplanationInsert, buildExplanationHistoryQuery, buildDetailQuery, buildAiFeedbackInsert, buildAiFeedbackLatestQuery,
  BK_AI_FEEDBACK_DDL, type AiVerdict, type MovementFilters, type SortKey,
} from './bookkeepingQuery';
import {
  buildCasesQuery, buildCaseQuery, buildCaseMonthsQuery, buildCaseMovementsQuery, buildCaseMemberKeysQuery, buildSimilarCasesQuery,
  buildDecisionInsert, buildDecisionsLogQuery, buildWithdrawInsert, buildMovementCaseQuery, buildMovementDecisionsQuery, buildCaseReviewInsert, type DecisionRow,
  buildCaseOpenMembersQuery, buildDecisionByIdQuery, buildRevertInsert, buildDecisionHistoryQuery, buildCaseReopenInsert, buildReopenTaggedInsert, buildTaggedKeysQuery, buildBatchesQuery,
} from './bookkeepingCases';
import { buildMovementMonthsQuery } from './bookkeepingQuery';
import { buildDecisionStatusInsert } from './bookkeepingCases';
import {
  buildTreatmentInsert, buildTreatmentWithdrawInsert, buildDecisionReviewInsert, buildLedgerLinesQuery, buildBaseLinesQuery,
  buildActiveTreatmentsQuery, buildReportLinesQuery, buildTreatmentExistsQuery, buildClassificationQuery,
} from './bookkeepingTreatments';
import type { TreatmentPart } from '../src/components/bookkeeping/decisionRules';
import { loadFinanceLedger } from './financeLedgerStore';
import { financePeriods } from './financeLedger';

/** Convert BigQuery wrapper values (DATE/TIMESTAMP objects, NUMERIC Big) to plain JSON. */
export function plain(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plain);
  if ('value' in (value as any)) return (value as any).value;
  if (typeof (value as any).toFixed === 'function' && typeof (value as any).toString === 'function') {
    const n = Number(String(value));
    return Number.isFinite(n) ? n : String(value);
  }
  return value;
}
const plainRow = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)]));

/** Reads go to the stored copies (`_t` tables, live overlay for recent writes), falling back to the views. */
async function run(query: string, params: Record<string, unknown> = {}) {
  return (await queryFast(getBigQueryClient(), { query, params, location: BK_LOCATION })).map(plainRow);
}
/** Reads that are part of a write (before/after of a decision) must see the live views. */
async function runLive(query: string, params: Record<string, unknown> = {}) {
  const [rows] = await getBigQueryClient().query({ query, params, location: BK_LOCATION });
  return (rows as Record<string, unknown>[]).map(plainRow);
}

export interface MovementDetail {
  movement: Record<string, unknown> | null;
  lines: Record<string, unknown>[];
  reviews: Record<string, unknown>[];
  explanations: Record<string, unknown>[];
  /** Other rows of the same accountant entry (entry_group_key), this row included. */
  entry: Record<string, unknown>[];
  /** Latest Agree/Disagree verdict on the AI opinion, if any. */
  aiFeedback: Record<string, unknown> | null;
  /** The review case this movement belongs to (P&L movements only). */
  case?: Record<string, unknown> | null;
  /** Decisions whose movement list includes this movement, newest first. */
  decisions?: Record<string, unknown>[];
  /** Active Bookkeeping treatment parts (empty when the movement keeps its original treatment). */
  treatment?: Record<string, unknown>[];
  /** Original lines (before the Bookkeeping change), month × line. */
  baseLines?: Record<string, unknown>[];
}

// The feedback table is created on first use (CREATE TABLE IF NOT EXISTS); retried after a failure.
let feedbackTableReady: Promise<void> | null = null;
function ensureFeedbackTable() {
  feedbackTableReady ??= getBigQueryClient().query({ query: BK_AI_FEEDBACK_DDL, location: BK_LOCATION })
    .then(() => undefined)
    .catch(error => { feedbackTableReady = null; throw error; });
  return feedbackTableReady;
}

async function dml(query: string, params: Record<string, unknown>) {
  const [job] = await getBigQueryClient().createQueryJob({ query, params, location: BK_LOCATION });
  await job.getQueryResults();
  const [meta] = await job.getMetadata();
  return Number(meta?.statistics?.query?.numDmlAffectedRows ?? 0);
}

export interface BookkeepingStore {
  list(filters: MovementFilters, sort: SortKey, page: number): Promise<Record<string, unknown>[]>;
  totals(filters: MovementFilters): Promise<{ n: number; debit: number; credit: number }>;
  summary(scope: 'yes' | 'all'): Promise<{ booked_month: string; review_status: string; n: number }[]>;
  facets(): Promise<Record<string, string[]>>;
  movement(key: string): Promise<MovementDetail>;
  groups(filters: MovementFilters, sort: SortKey, page: number): Promise<{ rows: Record<string, unknown>[]; total: number }>;
  insertExplanation(key: string, explanation: string, language: 'en' | 'it', author: string): Promise<number>;
  insertAiFeedback(key: string, verdict: AiVerdict, comment: string, userEmail: string): Promise<number>;
  existingKeys(keys: string[]): Promise<string[]>;
  insertReviews(keys: string[], status: 'reviewed' | 'unreviewed', reviewer: string, comment: string): Promise<number>;
  exportRows(filters: MovementFilters, sort: SortKey): Promise<Record<string, unknown>[]>;
  // Stage 2 — cases and decisions
  cases(month: string): Promise<Record<string, unknown>[]>;
  caseMonths(): Promise<Record<string, unknown>[]>;
  caseByKey(caseKey: string): Promise<Record<string, unknown> | null>;
  caseMovements(caseKey: string): Promise<Record<string, unknown>[]>;
  /** case_key → member movement keys, for the given cases only. */
  caseMemberKeys(caseKeys: string[]): Promise<Map<string, string[]>>;
  /** case_key → movements still to decide (unreviewed/changed) with amounts. */
  caseOpenMembers(caseKeys: string[]): Promise<Map<string, { movement_key: string; amount: number }[]>>;
  similarCases(caseKey: string): Promise<Record<string, unknown>[]>;
  insertDecisions(rows: DecisionRow[]): Promise<number>;
  decisions(status?: string): Promise<Record<string, unknown>[]>;
  withdrawDecision(decisionId: string, by: string, note?: string): Promise<number>;
  approveCases(caseKeys: string[], reviewer: string, comment: string): Promise<number>;
  // Going back: every change is a new appended row.
  decisionById(decisionId: string): Promise<Record<string, unknown> | null>;
  revertDecision(newId: string, decisionId: string, by: string): Promise<number>;
  decisionHistory(target: { caseKey?: string; movementKey?: string; decisionId?: string }): Promise<Record<string, unknown>[]>;
  reopenCase(caseKey: string, by: string, reason: string): Promise<number>;
  /** Reopen the movements whose latest review carries this tag (batch:<id> or decision:<id>). */
  reopenTagged(tag: string, by: string, comment: string): Promise<number>;
  taggedKeys(tag: string): Promise<string[]>;
  batches(): Promise<Record<string, unknown>[]>;
  movementMonths(keys: string[]): Promise<string[]>;
  /** Last month published on the site (YYYY-MM), from the finance ledger cut-off. */
  publishedThrough(): Promise<string | null>;
  // Decisions that change the ledger at once (bk_treatments, append-only).
  reportLines(): Promise<{ report_line: string; statement_section: string | null }[]>;
  insertTreatments(decisionId: string, keys: string[], parts: TreatmentPart[], by: string, ruleLabel: string | null): Promise<number>;
  treatmentExists(decisionId: string): Promise<boolean>;
  withdrawTreatments(newId: string, target: string, keys: string[], by: string): Promise<number>;
  /** Review rows tagged with a decision; hash read inside the INSERT; skips rows already written. */
  insertDecisionReviews(keys: string[], status: 'reviewed' | 'unreviewed', by: string, comment: string): Promise<number>;
  markDecision(decisionId: string, status: 'withdrawn', by: string, note: string): Promise<number>;
  ledgerLines(keys: string[]): Promise<Record<string, unknown>[]>;
  baseLines(keys: string[]): Promise<Record<string, unknown>[]>;
  activeTreatments(keys: string[]): Promise<Record<string, unknown>[]>;
  /** Category / subcategory / detail used on a report line, most used first. */
  classification(reportLine: string): Promise<{ category: string | null; subcategory: string | null; detail: string | null; n: number }[]>;
}

export const bigQueryBookkeepingStore: BookkeepingStore = {
  async list(filters, sort, page) {
    const { query, params } = buildListQuery(filters, sort, page);
    return run(query, params);
  },
  async totals(filters) {
    const { query, params } = buildTotalsQuery(filters);
    const [row] = await run(query, params);
    return { n: Number(row?.n ?? 0), debit: Number(row?.debit ?? 0), credit: Number(row?.credit ?? 0) };
  },
  async summary(scope) {
    const { query, params } = buildSummaryQuery(scope);
    return (await run(query, params)).map(r => ({ booked_month: String(r.booked_month ?? ''), review_status: String(r.review_status ?? 'unreviewed'), n: Number(r.n ?? 0) }));
  },
  async facets() {
    const distinct = (sql: string) => run(sql).then(rows => rows.map(r => String(r.v)).filter(Boolean));
    const [companies, bookedMonths, plSections, reportLines, businessUnits, accrualRules, periods, counterparties] = await Promise.all([
      distinct(`SELECT DISTINCT company AS v FROM ${BK_STATUS_VIEW} WHERE company IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT booked_month AS v FROM ${BK_STATUS_VIEW} WHERE booked_month IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT xero_pl_section AS v FROM ${BK_STATUS_VIEW} WHERE xero_pl_section IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT report_line AS v FROM ${BK_LINES_VIEW} WHERE report_line IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT business_unit AS v FROM ${BK_LINES_VIEW} WHERE business_unit IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT accrual_rule AS v FROM ${BK_LINES_VIEW} WHERE accrual_rule IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT FORMAT_DATE('%Y-%m', period) AS v FROM ${BK_LINES_VIEW} WHERE period IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT counterparty AS v FROM ${BK_STATUS_VIEW} WHERE counterparty IS NOT NULL ORDER BY v`),
    ]);
    return { companies, bookedMonths, plSections, reportLines, businessUnits, accrualRules, periods, counterparties };
  },
  async movement(key) {
    const history = buildExplanationHistoryQuery(key);
    const detail = buildDetailQuery(key);
    const feedback = buildAiFeedbackLatestQuery(key);
    const ofCase = buildMovementCaseQuery(key);
    const covering = buildMovementDecisionsQuery(key);
    const [movements, lines, reviews, explanations, feedbackRows, caseRows, decisions] = await Promise.all([
      run(detail.query, detail.params),
      run(`SELECT period, entry_type, description, business_unit, report_line, statement_section, category, subcategory, detail,
             accrual_rule, rule_source, split_weight, amount_booked, amount, decision_id
           FROM ${BK_LINES_VIEW} WHERE movement_key = @key ORDER BY period, report_line, category`, { key }),
      run(`SELECT status, reviewed_by, reviewed_at, comment FROM ${BK_REVIEWS_TABLE}
           WHERE movement_key = @key ORDER BY reviewed_at DESC`, { key }),
      run(history.query, history.params),
      ensureFeedbackTable().then(() => run(feedback.query, feedback.params)),
      run(ofCase.query, ofCase.params),
      run(covering.query, covering.params),
    ]);
    const movement = movements[0] ?? null;
    let entry: Record<string, unknown>[] = [];
    if (movement?.entry_group_key) {
      const same = buildSameEntryQuery(String(movement.entry_group_key));
      entry = await run(same.query, same.params);
    }
    // "Changed in Bookkeeping": the active treatment and the original lines it replaced.
    const treated = lines.some(l => l.decision_id);
    const [treatment, baseLines] = treated
      ? await Promise.all([bigQueryBookkeepingStore.activeTreatments([key]), bigQueryBookkeepingStore.baseLines([key])])
      : [[], []];
    return { movement, lines, reviews, explanations, entry, aiFeedback: feedbackRows[0] ?? null, case: caseRows[0] ?? null, decisions, treatment, baseLines };
  },
  async groups(filters, sort, page) {
    const list = buildGroupQuery(filters, sort, page);
    const count = buildGroupCountQuery(filters);
    const [rows, [n]] = await Promise.all([run(list.query, list.params), run(count.query, count.params)]);
    return { rows, total: Number(n?.n ?? 0) };
  },
  async insertExplanation(key, explanation, language, author) {
    const { query, params } = buildExplanationInsert(key, explanation, language, author);
    return dml(query, params);
  },
  async insertAiFeedback(key, verdict, comment, userEmail) {
    await ensureFeedbackTable();
    const { query, params } = buildAiFeedbackInsert(key, verdict, comment, userEmail);
    return dml(query, params);
  },
  async existingKeys(keys) {
    const rows = await run(`SELECT movement_key FROM ${BK_STATUS_VIEW} WHERE movement_key IN UNNEST(@keys)`, { keys });
    return rows.map(r => String(r.movement_key));
  },
  async insertReviews(keys, status, reviewer, comment) {
    const { query, params } = buildReviewInsert(keys, status, reviewer, comment);
    return dml(query, params);
  },
  async exportRows(filters, sort) {
    const { query, params } = buildListQuery(filters, sort, 1, BK_EXPORT_LIMIT, DETAIL_COLUMNS);
    return run(query, params);
  },
  async cases(month) {
    const { query, params } = buildCasesQuery(month);
    return run(query, params);
  },
  async caseMonths() {
    const { query, params } = buildCaseMonthsQuery();
    return run(query, params);
  },
  async caseByKey(caseKey) {
    const { query, params } = buildCaseQuery(caseKey);
    return (await run(query, params))[0] ?? null;
  },
  async caseMovements(caseKey) {
    const { query, params } = buildCaseMovementsQuery(caseKey);
    return run(query, params);
  },
  async caseMemberKeys(caseKeys) {
    const out = new Map<string, string[]>();
    if (!caseKeys.length) return out;
    const { query, params } = buildCaseMemberKeysQuery(caseKeys);
    for (const r of await run(query, params)) {
      const list = out.get(String(r.case_key)) ?? [];
      list.push(String(r.movement_key));
      out.set(String(r.case_key), list);
    }
    return out;
  },
  async caseOpenMembers(caseKeys) {
    const out = new Map<string, { movement_key: string; amount: number }[]>();
    if (!caseKeys.length) return out;
    const { query, params } = buildCaseOpenMembersQuery(caseKeys);
    for (const r of await run(query, params)) {
      const list = out.get(String(r.case_key)) ?? [];
      list.push({ movement_key: String(r.movement_key), amount: Number(r.amount ?? 0) });
      out.set(String(r.case_key), list);
    }
    return out;
  },
  async similarCases(caseKey) {
    const { query, params } = buildSimilarCasesQuery(caseKey);
    return run(query, params);
  },
  async insertDecisions(rows) {
    const { query, params } = buildDecisionInsert(rows);
    return dml(query, params);
  },
  async decisions(status) {
    const { query, params } = buildDecisionsLogQuery(status);
    return run(query, params);
  },
  async withdrawDecision(decisionId, by, note) {
    const { query, params } = buildWithdrawInsert(decisionId, by, note);
    return dml(query, params);
  },
  async decisionById(decisionId) {
    const { query, params } = buildDecisionByIdQuery(decisionId);
    return (await run(query, params))[0] ?? null;
  },
  async revertDecision(newId, decisionId, by) {
    const { query, params } = buildRevertInsert(newId, decisionId, by);
    return dml(query, params);
  },
  async decisionHistory(target) {
    const { query, params } = buildDecisionHistoryQuery(target);
    return run(query, params);
  },
  async reopenCase(caseKey, by, reason) {
    const { query, params } = buildCaseReopenInsert(caseKey, by, reason);
    return dml(query, params);
  },
  async reopenTagged(tag, by, comment) {
    const { query, params } = buildReopenTaggedInsert(tag, by, comment);
    return dml(query, params);
  },
  async taggedKeys(tag) {
    const { query, params } = buildTaggedKeysQuery(tag);
    return (await run(query, params)).map(r => String(r.movement_key));
  },
  async batches() {
    const { query, params } = buildBatchesQuery();
    return run(query, params);
  },
  async movementMonths(keys) {
    if (!keys.length) return [];
    const { query, params } = buildMovementMonthsQuery(keys);
    return (await run(query, params)).map(r => String(r.booked_month ?? '')).filter(Boolean);
  },
  async publishedThrough() {
    const { rows } = await loadFinanceLedger();
    const last = financePeriods(rows).at(-1);
    return last ? last.slice(0, 7) : null;
  },
  async reportLines() {
    const { query, params } = buildReportLinesQuery();
    return (await run(query, params)).map(r => ({ report_line: String(r.report_line), statement_section: r.statement_section == null ? null : String(r.statement_section) }));
  },
  async insertTreatments(decisionId, keys, parts, by, ruleLabel) {
    const { query, params } = buildTreatmentInsert(decisionId, keys, parts, by, ruleLabel);
    return dml(query, params);
  },
  async treatmentExists(decisionId) {
    const { query, params } = buildTreatmentExistsQuery(decisionId);
    return Number((await run(query, params))[0]?.n ?? 0) > 0;
  },
  async withdrawTreatments(newId, target, keys, by) {
    const { query, params } = buildTreatmentWithdrawInsert(newId, target, keys, by);
    return dml(query, params);
  },
  async insertDecisionReviews(keys, status, by, comment) {
    const { query, params } = buildDecisionReviewInsert(keys, status, by, comment);
    return dml(query, params);
  },
  async markDecision(decisionId, status, by, note) {
    const { query, params } = buildDecisionStatusInsert(decisionId, status, by, note);
    return dml(query, params);
  },
  async ledgerLines(keys) {
    if (!keys.length) return [];
    const { query, params } = buildLedgerLinesQuery(keys);
    return runLive(query, params);
  },
  async baseLines(keys) {
    if (!keys.length) return [];
    const { query, params } = buildBaseLinesQuery(keys);
    return run(query, params);
  },
  async activeTreatments(keys) {
    if (!keys.length) return [];
    const { query, params } = buildActiveTreatmentsQuery(keys);
    return run(query, params);
  },
  async classification(reportLine) {
    const { query, params } = buildClassificationQuery(reportLine);
    return (await run(query, params)).map(r => ({
      category: r.category == null ? null : String(r.category), subcategory: r.subcategory == null ? null : String(r.subcategory),
      detail: r.detail == null ? null : String(r.detail), n: Number(r.n ?? 0),
    }));
  },
  async approveCases(caseKeys, reviewer, comment) {
    const { query, params } = buildCaseReviewInsert(caseKeys, reviewer, comment);
    return dml(query, params);
  },
};
