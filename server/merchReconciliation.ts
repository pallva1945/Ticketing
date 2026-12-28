import { getBigQueryClient, type FinPlRow } from '../src/services/bigQueryService';
import type { CostData } from '../src/utils/merchCosts';
import { costsCache } from './xshopCosts';

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const groups = [
  /\bcanott[ae]\b/,
  /\bt ?shirt\b/,
  /\b(felpa|hoodie)\b/,
  /\btazz?a\b/,
  /\bsciarpa\b/,
  /\bportachiavi\b/,
  /\b(cappellino|cap)\b/,
  /\b(zaino|zainetto)\b/,
  /\basciugamano\b/,
  /\bgiacca\b/,
  /\bmini ball\b/,
  /\b(pantaloncino|bermuda|pantaloncini)\b/,
  /\b(borsa|sacca|tote)\b/,
];
function median(values: number[]) {
  const a = values.slice().sort((a, b) => a - b);
  return Math.round((a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2);
}
// Review-only comparables. Each product votes once, not once per colour/size.
export function estimates({ inventory, lines }: CostData) {
  const products = new Map<string, { family: string; costs: number[]; prices: number[] }>();
  for (const r of inventory) {
    if (!r.cost) continue;
    const key = normalize(r.name);
    const p = products.get(key) ?? { family: r.family, costs: [] as number[], prices: [] as number[] };
    p.costs.push(Math.round(r.cost * 100));
    if (r.price) p.prices.push(Math.round(r.price * 100));
    products.set(key, p);
  }
  const refs = [...products].map(([name, p]) => ({
    name,
    family: p.family,
    cost: median(p.costs),
    price: p.prices.length ? median(p.prices) : null,
  }));
  const unitPrices = new Map<string, number[]>();
  for (const line of lines)
    if (line.units > 0 && line.net > 0 && !line.unsplit) {
      const list = unitPrices.get(line.product) ?? [];
      list.push(Math.round((line.net * 100) / line.units));
      unitPrices.set(line.product, list);
    }
  return lines.map((line) => {
    const result = (amount: number | null, method: string, peers: string[] = []) => ({
      line,
      amount,
      method,
      peers,
    });
    if (line.cost != null) return result(Math.round(line.cost * 100), line.source);
    if (line.unsplit || !line.units || !line.name) return result(null, 'Da riconciliare');
    const name = normalize(line.name);
    const match = refs.find((r) => r.name === name);
    if (match) return result(match.cost * line.units, 'Stesso nome', [match.name]);
    const group = groups.find((re) => re.test(name));
    const similar = refs.filter((p) => group?.test(p.name) && p.family === line.family);
    if (similar.length)
      return result(
        median(similar.map((r) => r.cost)) * line.units,
        'Mediana articolo simile',
        similar.map((r) => r.name),
      );
    // Only use family peers near the actual net unit price. Never price a camp as merchandise.
    const price = median(unitPrices.get(line.product) ?? [0]);
    const peers = refs
      .filter((r) => r.price && r.family === line.family && price > 0 && Math.abs(r.price - price) <= price * 0.35)
      .sort((a, b) => Math.abs(a.price! - price) - Math.abs(b.price! - price))
      .slice(0, 5);
    if (peers.length >= 3)
      return result(
        median(peers.map((r) => r.cost)) * line.units,
        'Stima debole: famiglia e prezzo',
        peers.map((r) => r.name),
      );
    return result(null, 'Da confermare');
  });
}

// Historical provision: the original 80% on store turnover, less shipping and
// the two actual posted corrections. The stock adjustment itself also offsets
// purchases: replacing that whole entry would re-expense the purchases.
const priorSql = `WITH store AS (
 SELECT period, ROUND(SUM(amount)*0.8,2) AS initial
 FROM finance.fin_pl_detail WHERE report_line='Merchandising Rev' AND source_text='X Shop store'
 GROUP BY period
), adjustments AS (
 SELECT period, SUM(IF(report_line='GameDay',amount,0)) AS arena,
 SUM(IF(report_line='Merchandising',amount,0)) AS corrections,
 COUNTIF(detail LIKE 'Inventory adjustment: goods cost at 70.2%') AS rules
 FROM finance.ledger_estimates WHERE detail LIKE 'Merchandise sold at games:%'
 OR detail LIKE 'Inventory adjustment: goods cost at 70.2%' OR detail='Inventory adjustment: no goods cost on shipping revenue'
 GROUP BY period
) SELECT FORMAT_DATE('%Y-%m',period) AS month, CAST(ROUND(initial+corrections,2) AS FLOAT64) AS store,
 CAST(arena AS FLOAT64) AS arena FROM store JOIN adjustments USING(period) WHERE rules=1`;
export async function projectCosts(rows: FinPlRow[], refresh = false) {
  const [{ value }, [prior]] = await Promise.all([
    costsCache(refresh),
    getBigQueryClient().query({ query: priorSql, location: 'EU' }),
  ]);
  const cases = estimates(value);
  const details: {
    month: string;
    segment: string;
    previous: number;
    cost: number;
    retained: number;
    delta: number;
  }[] = [];
  const result = rows.map((row) => {
    if (
      !row.closed_month ||
      !['Merchandising', 'GameDay'].includes(row.report_line) ||
      row.period < '2026-07-01' ||
      row.period > '2027-06-01'
    )
      return row;
    const arena = row.report_line === 'GameDay',
      month = row.period.slice(0, 7);
    const base = prior.find((r) => r.month === month);
    if (!base) throw new Error('No matched prior merchandise provision');
    const sales = cases.filter(
      (r) => r.line.month === month && !r.line.gift && (r.line.channel === 'arena') === arena,
    );
    const old = Math.round((arena ? base.arena : base.store) * 100);
    const missing = sales.filter((r) => r.amount == null).reduce((n, r) => n + Math.round(r.line.net * 100), 0);
    const total = sales.reduce((n, r) => n + Math.round(r.line.net * 100), 0);
    if (old && !total) throw new Error('Missing XShop period');
    // Preserve a proportional share of the booked provision for unresolved sales;
    // this is not a unit cost or an input to reported sales margins.
    const retained = total > 0 ? Math.round((old * Math.max(0, missing)) / total) : 0;
    const cost = sales.reduce((n, r) => n + (r.amount ?? 0), 0);
    const delta = old - cost - retained;
    details.push({
      month,
      segment: row.report_line,
      previous: old / 100,
      cost: cost / 100,
      retained: retained / 100,
      delta: delta / 100,
    });
    return { ...row, actual: (Math.round((row.actual ?? 0) * 100) + delta) / 100 };
  });
  return { rows: result, details };
}
