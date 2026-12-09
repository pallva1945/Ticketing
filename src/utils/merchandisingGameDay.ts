import type { MerchOrder, MerchProduct } from '../types/merchandising';
import { isMerchSale, merchLineNetRevenue } from '../types/merchandising';

/**
 * Game-day merchandise, from XShop orders. XShop has no game-day tag, so an arena sale is a
 * till (POS) order on a home game date (Europe/Rome). The BigQuery feed for the books
 * (`gameday_tagged_net`) and the Merchandising page's game-day view share this rule.
 */
export type MerchGameDayView = 'all' | 'gameday' | 'outside';
export const MERCH_GAMEDAY_VIEWS: MerchGameDayView[] = ['all', 'gameday', 'outside'];

export interface HomeGame { day: string; opponent: string; league: string }

export const romeDay = (iso: string) => new Date(iso).toLocaleDateString('sv', { timeZone: 'Europe/Rome' });

/** GameDay table date (dd/mm/yy, dd/mm/yyyy or yyyy-mm-dd) → yyyy-mm-dd; null if unreadable. */
export function gameDayIsoDate(date: string): string | null {
  const text = String(date || '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const it = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!it) return null;
  const year = Number(it[3]) + (it[3].length === 2 ? 2000 : 0);
  return `${year}-${it[2].padStart(2, '0')}-${it[1].padStart(2, '0')}`;
}

/** Home games of a season (GameDay rows use "26-27"), keyed by Rome date. */
export function homeGamesBySeason(rows: { date: string; season: string; opponent: string; league: string }[], season: string): Map<string, HomeGame> {
  const normalized = season.replace('/', '-');
  const games = new Map<string, HomeGame>();
  for (const row of rows) {
    if (row.season !== normalized) continue;
    const day = gameDayIsoDate(row.date);
    if (day && !games.has(day)) games.set(day, { day, opponent: row.opponent, league: row.league });
  }
  return games;
}

export function isArenaOrder(order: MerchOrder, homeGameDays: { has(day: string): boolean }): boolean {
  return order.sourceName === 'xshop-pos' && homeGameDays.has(romeDay(order.processedAt));
}

/** "Game days only" and "Excluding game days" split the whole store with no overlap. */
export function filterMerchGameDayView(orders: MerchOrder[], view: MerchGameDayView, homeGameDays: { has(day: string): boolean }): MerchOrder[] {
  if (view === 'all') return orders;
  return orders.filter(order => isArenaOrder(order, homeGameDays) === (view === 'gameday'));
}

export interface GameDayMerchRow {
  day: string; opponent: string; league: string;
  orders: number; revenue: number; avgOrderValue: number; units: number;
  topProduct: { title: string; revenue: number } | null;
}

/** Per home game: arena orders (already filtered), net revenue ex VAT as on the page, units and top product. */
export function buildGameDayMerchTable(orders: MerchOrder[], games: Map<string, HomeGame>, products: MerchProduct[] = []): GameDayMerchRow[] {
  const names = new Map(products.map(product => [product.id, product.title]));
  const byGame = new Map<string, { orders: number; cents: number; units: number; items: Map<string, { title: string; cents: number }> }>();
  for (const order of orders) {
    if (!isMerchSale(order) || !isArenaOrder(order, games)) continue;
    const day = romeDay(order.processedAt);
    const row = byGame.get(day) ?? { orders: 0, cents: 0, units: 0, items: new Map() };
    row.orders += 1;
    row.cents += Math.round((order.totalPrice - order.totalTax) * 100);
    for (const item of order.lineItems) {
      row.units += item.quantity;
      const key = item.productId || item.title;
      const entry = row.items.get(key) ?? { title: names.get(item.productId) || item.title, cents: 0 };
      entry.cents += Math.round(merchLineNetRevenue(order, item) * 100);
      row.items.set(key, entry);
    }
    byGame.set(day, row);
  }
  return [...byGame].map(([day, row]) => {
    const game = games.get(day)!;
    const top = [...row.items.values()].sort((a, b) => b.cents - a.cents)[0];
    return {
      day, opponent: game.opponent, league: game.league, orders: row.orders,
      revenue: row.cents / 100, avgOrderValue: row.orders ? Math.round(row.cents / row.orders) / 100 : 0, units: row.units,
      topProduct: top && top.cents > 0 ? { title: top.title, revenue: top.cents / 100 } : null,
    };
  }).sort((a, b) => a.day.localeCompare(b.day));
}
