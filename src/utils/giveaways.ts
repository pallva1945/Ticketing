export interface GiftLine {
  id: string;
  number: string;
  day: string;
  product: string;
  family: string;
  units: number;
  cost: number | null;
  source: 'recorded' | 'estimated' | 'reference' | 'missing';
  kind: 'merchandise' | 'gift_card';
  nominal: number | null;
  department: string | null;
  referenceNote: string | null;
  reason: string | null;
  approver: string | null;
  status: 'approved' | 'missing' | 'outside';
  fetched: boolean;
}
export function giftTotals(lines: GiftLine[]) {
  const total = {
    units: 0,
    missing: 0,
    estimated: 0,
    reference: 0,
    bySource: { recorded: 0, estimated: 0, reference: 0 },
    cents: 0,
    orders: new Set<string>(),
  };
  for (const r of lines) {
    if (r.kind === 'gift_card') continue;
    total.orders.add(r.id);
    total.units += r.units;
    if (r.cost == null) total.missing += r.units;
    else {
      const cents = Math.round(r.cost * 100);
      total.cents += cents;
      if (r.source && r.source !== 'missing') total.bySource[r.source] += cents;
    }
    if (r.source === 'reference') total.reference += r.units;
    if (r.source === 'estimated') total.estimated += r.units;
  }
  return total;
}
export function groupGifts(lines: GiftLine[], key: 'id' | 'approver' | 'reason' | 'department') {
  const groups = new Map<string, GiftLine[]>();
  for (const line of lines) {
    if (line.kind === 'gift_card') continue;
    const label = line[key] || '—';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(line);
  }
  const rows = [...groups].map(([label, items]) => ({ label, items, ...giftTotals(items) }));
  return key === 'id' ? rows : rows.sort((a, b) => b.cents - a.cents);
}
