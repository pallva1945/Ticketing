import { getBigQueryClient } from '../src/services/bigQueryService';
import {
  BK_LINES_VIEW, BK_LOCATION, BK_REVIEWS_TABLE, BK_STATUS_VIEW, buildListQuery, buildReviewInsert, buildSummaryQuery,
  buildTotalsQuery, BK_EXPORT_LIMIT, LIST_COLUMNS, type MovementFilters, type SortKey,
} from './bookkeepingQuery';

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

async function run(query: string, params: Record<string, unknown> = {}) {
  const [rows] = await getBigQueryClient().query({ query, params, location: BK_LOCATION });
  return (rows as Record<string, unknown>[]).map(plainRow);
}

export interface BookkeepingStore {
  list(filters: MovementFilters, sort: SortKey, page: number): Promise<Record<string, unknown>[]>;
  totals(filters: MovementFilters): Promise<{ n: number; debit: number; credit: number }>;
  summary(scope: 'yes' | 'all'): Promise<{ booked_month: string; review_status: string; n: number }[]>;
  facets(): Promise<Record<string, string[]>>;
  movement(key: string): Promise<{ movement: Record<string, unknown> | null; lines: Record<string, unknown>[]; reviews: Record<string, unknown>[] }>;
  existingKeys(keys: string[]): Promise<string[]>;
  insertReviews(keys: string[], status: 'reviewed' | 'unreviewed', reviewer: string, comment: string): Promise<number>;
  exportRows(filters: MovementFilters, sort: SortKey): Promise<Record<string, unknown>[]>;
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
    const [companies, bookedMonths, plSections, reportLines, businessUnits, accrualRules, periods] = await Promise.all([
      distinct(`SELECT DISTINCT company AS v FROM ${BK_STATUS_VIEW} WHERE company IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT booked_month AS v FROM ${BK_STATUS_VIEW} WHERE booked_month IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT xero_pl_section AS v FROM ${BK_STATUS_VIEW} WHERE xero_pl_section IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT report_line AS v FROM ${BK_LINES_VIEW} WHERE report_line IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT business_unit AS v FROM ${BK_LINES_VIEW} WHERE business_unit IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT accrual_rule AS v FROM ${BK_LINES_VIEW} WHERE accrual_rule IS NOT NULL ORDER BY v`),
      distinct(`SELECT DISTINCT FORMAT_DATE('%Y-%m', period) AS v FROM ${BK_LINES_VIEW} WHERE period IS NOT NULL ORDER BY v`),
    ]);
    return { companies, bookedMonths, plSections, reportLines, businessUnits, accrualRules, periods };
  },
  async movement(key) {
    const columns = [...LIST_COLUMNS, 'journal_row_id', 'entry_nature', 'entry_types', 'review_comment'].map(c => `m.${c}`).join(', ');
    const [movements, lines, reviews] = await Promise.all([
      run(`SELECT ${columns} FROM ${BK_STATUS_VIEW} m WHERE m.movement_key = @key LIMIT 1`, { key }),
      run(`SELECT period, entry_type, description, business_unit, report_line, statement_section, category, subcategory, detail,
             accrual_rule, rule_source, split_weight, amount_booked, amount
           FROM ${BK_LINES_VIEW} WHERE movement_key = @key ORDER BY period, report_line, category`, { key }),
      run(`SELECT status, reviewed_by, reviewed_at, comment FROM ${BK_REVIEWS_TABLE}
           WHERE movement_key = @key ORDER BY reviewed_at DESC`, { key }),
    ]);
    return { movement: movements[0] ?? null, lines, reviews };
  },
  async existingKeys(keys) {
    const rows = await run(`SELECT movement_key FROM ${BK_STATUS_VIEW} WHERE movement_key IN UNNEST(@keys)`, { keys });
    return rows.map(r => String(r.movement_key));
  },
  async insertReviews(keys, status, reviewer, comment) {
    const { query, params } = buildReviewInsert(keys, status, reviewer, comment);
    const [job] = await getBigQueryClient().createQueryJob({ query, params, location: BK_LOCATION });
    await job.getQueryResults();
    const [meta] = await job.getMetadata();
    return Number(meta?.statistics?.query?.numDmlAffectedRows ?? 0);
  },
  async exportRows(filters, sort) {
    const { query, params } = buildListQuery(filters, sort, 1, BK_EXPORT_LIMIT);
    return run(query, params);
  },
};

