import { getBigQueryClient } from '../src/services/bigQueryService';
import { plain } from './bookkeepingStore';

/**
 * Read-only score of the invoice rule book (how much of the supplier invoices it
 * classifies on its own). Fixed SQL only; nothing here writes to BigQuery.
 */
export const RULE_BOOK_LOCATION = 'EU';
export const RULE_BOOK_QUERY =
  'SELECT measured_on, test_months, version, invoices, amount, right_pct, ask_pct, wrong_pct, right_when_decides_pct, in_sample, note '
  + 'FROM `ticketing-migration.finance.inv_rule_book_score` ORDER BY measured_on, version';

export interface RuleBookScore {
  measuredOn: string; testMonths: string; version: string; invoices: number | null; amount: number | null;
  rightPct: number | null; askPct: number | null; wrongPct: number | null; rightWhenDecidesPct: number | null;
  inSample: boolean; note: string | null;
}

type Row = Record<string, unknown>;
const numOrNull = (v: unknown) => {
  const p = plain(v);
  if (p === null || p === '') return null;
  const n = Number(p);
  return Number.isFinite(n) ? n : null;
};

export function shapeRuleBook(rows: Row[]): RuleBookScore[] {
  return rows.map(r => ({
    measuredOn: String(plain(r.measured_on) ?? ''),
    testMonths: String(plain(r.test_months) ?? ''),
    version: String(plain(r.version) ?? ''),
    invoices: numOrNull(r.invoices),
    amount: numOrNull(r.amount),
    rightPct: numOrNull(r.right_pct),
    askPct: numOrNull(r.ask_pct),
    wrongPct: numOrNull(r.wrong_pct),
    rightWhenDecidesPct: numOrNull(r.right_when_decides_pct),
    inSample: plain(r.in_sample) === true,
    note: r.note === null || r.note === undefined ? null : String(plain(r.note)),
  }));
}

export async function loadRuleBookScore(): Promise<RuleBookScore[]> {
  const [rows] = await getBigQueryClient().query({ query: RULE_BOOK_QUERY, location: RULE_BOOK_LOCATION });
  return shapeRuleBook(rows as Row[]);
}
