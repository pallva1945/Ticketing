export type Source = 'recorded' | 'estimated' | 'missing';
export type CostLine = {
  orderId: string;
  month: string;
  product: string;
  name: string;
  family: string;
  channel: string;
  units: number;
  net: number;
  cost: number | null;
  source: Source | 'reference';
  gift: boolean;
  unsplit: boolean;
};
export type StockItem = {
  name: string;
  id: string;
  sku: string;
  family: string;
  variant: string;
  units: number | null;
  price: number | null;
  cost: number | null;
};
export type CostData = { syncedAt: string; lines: CostLine[]; inventory: StockItem[] };
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);
export const sources: Source[] = ['recorded', 'estimated', 'missing'];

// All money in the grouped reports is integer cents. Never divide partial cost by all sales.
export function summarize(lines: CostLine[], key: (r: CostLine) => string = () => 'Total') {
  const groups = new Map<string, ReturnType<typeof empty>>();
  function empty(name: string) {
    return {
      name,
      units: 0,
      net: 0,
      recorded: 0,
      estimated: 0,
      missing: 0,
      actualCost: 0,
      estimateCost: 0,
      gifts: 0,
      giftKnown: 0,
      giftRecorded: 0,
      giftEstimated: 0,
      giftReference: 0,
      unresolved: 0,
    };
  }
  for (const r of lines) {
    const id = key(r),
      row = groups.get(id) ?? empty(id === r.product ? r.name : id);
    groups.set(id, row);
    if (r.gift) {
      row.gifts += r.units;
      if (r.cost != null) {
        row.giftKnown += r.units;
        row[r.source === 'recorded' ? 'giftRecorded' : r.source === 'reference' ? 'giftReference' : 'giftEstimated'] += cents(r.cost);
      }
      continue;
    }
    if (r.unsplit || !r.units) row.unresolved += cents(r.net);
    row.units += r.units;
    row.net += cents(r.net);
    if (r.source === 'reference') throw Error('Reference costs are only valid for gifts');
    row[r.source] += cents(r.net);
    if (r.cost != null) row[r.source === 'recorded' ? 'actualCost' : 'estimateCost'] += cents(r.cost);
  }
  return [...groups].map(([id, row]) => {
    const covered = row.recorded + row.estimated;
    const cost = covered > 0 ? row.actualCost + row.estimateCost : null;
    const margin = cost == null ? null : covered - cost;
    return {
      ...row,
      id,
      cost,
      margin,
      rate: margin == null ? null : margin / covered,
      source: sources.filter((k) => row[k] !== 0).join(' / '),
    };
  });
}
export type Summary = ReturnType<typeof summarize>[number];
export function stockTotals(items: StockItem[]) {
  const positive = items.filter((r) => (r.units ?? 0) > 0);
  const missing = positive.filter((r) => r.cost == null);
  const negative = items.filter((r) => (r.units ?? 0) < 0);
  const total = (rows: StockItem[]) => rows.reduce((s, r) => s + r.units!, 0);
  const priced = positive.filter((r) => r.price != null);
  const known = positive.filter((r) => r.cost != null);
  const both = priced.filter((r) => r.cost != null);
  const value = (rows: StockItem[], k: 'price' | 'cost') => rows.reduce((s, r) => s + cents(r.units! * r[k]!), 0);
  const comparable = value(both, 'price');
  return {
    units: total(positive),
    missing,
    missingUnits: total(missing),
    negative,
    untracked: items.filter((r) => r.units == null).length,
    unpriced: total(positive) - total(priced),
    retail: priced.length ? value(priced, 'price') : null,
    cost: known.length ? value(known, 'cost') : null,
    potential: both.length ? comparable - value(both, 'cost') : null,
    rate: comparable ? (comparable - value(both, 'cost')) / comparable : null,
  };
}
