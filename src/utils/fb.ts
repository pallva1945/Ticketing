import { BOOKS_MATCH_TOLERANCE } from './corpVerticals';

export interface FBGame {
  Game_ID: string; Season: string; Liga: string; Data: string; Contro: string; Tier: number | null;
  Total_Attendance: number | null; GameDay_Sales: number | null; Total_Transactions: number | null;
  GameDay_Page_FB_eur: number | null; Fix_Rent: number | null; Share_Revenue: number | null;
  Source: 'sheet' | 'xshop' | null; Estimated: boolean | null;
}
interface Location { Game_ID: string; Bar: string; Bar_Name: string }
export interface FBBar extends Location { Sales: number | null; Transactions: number | null; Attendance: number | null; Reach: number | null }
export interface FBItem extends Location { Item: string; Quantity: number; Net: number }
export interface FBDetail {
  Season: string; Liga: string; kind: 'time' | 'payment' | 'bar' | 'customers'; label: string;
  sales: number; receipts: number; identified: number; anonymous: number; holders: number; repeat: number; buyers: number;
}
export interface FBData { fbConnected?: boolean; games: FBGame[]; bars: FBBar[]; items: FBItem[]; xshop: FBDetail[] }
export type Value = number | null;
export const ratio = (a: Value, b: Value) => a == null || b == null || b <= 0 ? null : a / b;
export const sum = <T,>(rows: T[], pick: (r: T) => Value) => {
  let total: Value = null;
  for (const row of rows) {
    const n = pick(row);
    if (n != null) total = (total ?? 0) + n;
  }
  return total;
};
export function group<T>(rows: T[], key: (r: T) => string) {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(r);
  }
  return [...out.values()];
}
export const pv = (g: FBGame) => g.Fix_Rent == null || g.Share_Revenue == null ? null : g.Fix_Rent + g.Share_Revenue;
export function mismatch(g: FBGame) {
  const keep = pv(g);
  return keep != null && g.GameDay_Page_FB_eur != null && Math.abs(Math.round((keep - g.GameDay_Page_FB_eur) * 100)) > BOOKS_MATCH_TOLERANCE * 100;
}
export function metrics(played: FBGame[]) {
  const sold = played.filter(g => g.GameDay_Sales != null);
  const retained = played.filter(g => pv(g) != null);
  const attendance = sum(sold, g => g.Total_Attendance);
  const receipts = sum(sold, g => g.Total_Transactions);
  const sales = sum(sold, g => g.GameDay_Sales);
  const revenue = sum(retained, pv);
  return { count: sold.length, revenue, sales, pvAverage: ratio(revenue, retained.length),
    average: ratio(sales, sold.length), perHead: ratio(sales, attendance), ticket: ratio(sales, receipts),
    penetration: ratio(receipts, attendance), rent: sum(played, g => g.Fix_Rent), share: sum(played, g => g.Share_Revenue),
    page: sum(played, g => g.GameDay_Page_FB_eur) };
}
export function byBar(rows: FBBar[], games: FBGame[]) {
  const gamesById = new Map(games.filter(g => g.GameDay_Sales != null).map(g => [g.Game_ID, g]));
  return group(rows.filter(b => gamesById.has(b.Game_ID)), b => b.Bar).map(all => {
    const { Bar: code, Bar_Name: name } = all[0];
    const active = all.filter(b => b.Sales != null);
    const sales = sum(active, b => b.Sales), receipts = sum(active, b => b.Transactions);
    const attendance = sum(active, b => code === 'FZ' ? gamesById.get(b.Game_ID)!.Total_Attendance : b.Attendance);
    return { code, name, sales, receipts, attendance, average: ratio(sales, receipts), penetration: ratio(receipts, attendance) };
  }).filter(b => b.code !== 'ALTRO' || !!b.sales).sort((a,b) => Number(a.code === 'ALTRO') - Number(b.code === 'ALTRO') || a.code.localeCompare(b.code));
}
export function products(rows: FBItem[]) {
  const total = sum(rows, i => i.Net);
  return group(rows, i => i.Item).map(items => {
    const net = sum(items, i => i.Net);
    return { item: items[0].Item, units: sum(items, i => i.Quantity), net, share: ratio(net, total),
      bars: group(items, i => i.Bar).map(lines => ({ bar: lines[0].Bar, name: lines[0].Bar_Name,
        units: sum(lines, i => i.Quantity), net: sum(lines, i => i.Net) })) };
  }).sort((a,b) => (b.net ?? 0) - (a.net ?? 0));
}
