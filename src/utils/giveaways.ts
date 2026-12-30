export interface GiftLine {
  id: string;
  number: string;
  day: string;
  product: string;
  family: string;
  units: number;
  cost: number | null;
  source: 'recorded' | 'estimated' | 'missing';
  reason: string | null;
  approver: string | null;
  status: 'approved' | 'missing' | 'outside';
  fetched: boolean;
}
export function giftTotals(lines: GiftLine[]) {
  const total = { units: 0, missing: 0, estimated: 0, cents: 0, orders: new Set<string>() };
  for (const r of lines) {
    total.orders.add(r.id);
    total.units += r.units;
    if (r.cost == null) total.missing += r.units;
    else total.cents += Math.round(r.cost * 100);
    if (r.source === 'estimated') total.estimated += r.units;
  }
  return total;
}
export function groupGifts(lines: GiftLine[], key: 'id' | 'approver' | 'reason') {
  const groups = new Map<string, GiftLine[]>();
  for (const line of lines) {
    const label = line[key] || '—';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(line);
  }
  const rows = [...groups].map(([label, items]) => ({ label, items, ...giftTotals(items) }));
  return key === 'id' ? rows : rows.sort((a, b) => b.cents - a.cents);
}
