import type { MerchOrder, MerchProduct, MerchFamily } from '../types/merchandising';
import { isMerchGiveaway, isMerchSale, merchLineNetRevenue } from '../types/merchandising';
import type { CorpScreenRow, CorpVerticalSummary } from './corpVerticals';
import { inPlayForecast } from './corpVerticals';
import { MERCH_FAMILIES, productFamily } from './merchandisingFamilies';
import { gameDayIsoDate, romeDay } from './merchandisingGameDay';
import { normalizeMerchEmail } from './merchandisingCustomers';
import { scopeOrdersToTreatment, treatmentOf, type XShopProductMap } from './xshopTreatments';
import { growth, monthLabelIt } from './ticketingBoardReport';

/**
 * Figures for the Merchandising board report (YTD or one month of the current season) against the same
 * dates one year earlier. Everything comes from XShop orders (Shopify history imported), the GameDay
 * table and the books.
 *
 * Definitions (as on the Merchandising page and in the books):
 *  - only products the BigQuery mapping treats as `merchandise`, applied to both seasons (like for like);
 *    other XShop sales are listed as "counted elsewhere".
 *  - vendite negozio = merchandise ex VAT, net of refunds, + shipping charged to customers.
 *  - arena = till (POS) orders on a home game date; counted in GameDay, not in the Merchandising goal.
 *    Before XShop (Shopify history) tills are not identifiable: the arena share is the GameDay table's
 *    merchandise of those games, as the page does for earlier seasons.
 *  - Merchandising (goal) = vendite negozio − arena; goal and earned come only from the books' closed months.
 */

export type MerchScope = { kind: 'ytd' } | { kind: 'month'; month: string };

export interface MerchGameRow { day: string; opponent: string; league: string; orders: number; revenue: number; units: number; avgOrder: number | null; top: string | null; preSeason: boolean }
export interface MerchPeriod {
  from: string; to: string;
  storeNet: number; productsNet: number; shipping: number; arena: number; outsideArena: number;
  orders: number; avgOrder: number | null; units: number;
  customers: number; newCustomers: number; repeatCustomers: number; anonymousOrders: number; top10Share: number | null;
  families: Record<MerchFamily, number>;
  channels: { key: string; label: string; net: number; orders: number }[];
  giveaways: { orders: number; units: number; listValue: number };
  arenaSource: 'xshop' | 'gameday-table';
  /** Exceptional orders (net above EXCEPTIONAL_MULTIPLE × the period's median order): team-kit supplies and similar. */
  exceptional: { orders: number; net: number; days: string[] };
}

/** An order counts as exceptional when its net is above this multiple of the period's median paid order. */
export const EXCEPTIONAL_MULTIPLE = 50;

export interface MerchReport {
  scope: MerchScope; season: string; previousSeason: string; title: string; subtitle: string;
  current: MerchPeriod; previous: MerchPeriod;
  /** Store sales outside the arena per month (the goal's scope), without exceptional orders. */
  months: { month: string; current: number | null; previous: number; goal: number | null; books: number | null; closed: boolean }[];
  topProducts: { title: string; family: MerchFamily; units: number; net: number; share: number }[];
  games: MerchGameRow[]; previousGamesAvg: number | null;
  books: {
    goal: number | null; goalToDate: number | null; earnedToDate: number | null; closedThrough: string | null;
    pace: number | null; projection: number | null; arenaToDate: number | null;
    month: { goal: number; earned: number | null; closed: boolean } | null;
  };
  countedElsewhere: { treatment: string; net: number }[];
  mappingAvailable: boolean;
  generatedOn: string; fileName: string;
}

export interface MerchReportInput {
  orders: MerchOrder[]; products: MerchProduct[];
  /** Luis's product mapping; null = unavailable (every product counted, flagged in the report). */
  productMap: XShopProductMap | null;
  /** GameDay rows (date, season, opponent, league, merchRevenue) for home game dates. */
  gameDays: { date: string; season: string; opponent: string; league: string; merchRevenue: number }[];
  /** Books: Merchandising summary, monthly rows, arena merchandise to date; null when unavailable. */
  books: { merch: CorpVerticalSummary | null; rows: CorpScreenRow[]; arena: number | null; closedThrough: string | null } | null;
  /** Europe/Rome day (YYYY-MM-DD) the report covers up to (inclusive). */
  asOf: string;
  scope: MerchScope;
}

const ONLINE = new Set(['checkout', 'web', 'admin', 'dsgn_asta']);
const CHANNELS = [
  { key: 'online', label: 'Online (sito, ordini manuali, aste)' },
  { key: 'shop', label: 'Cassa fuori dalle gare' },
  { key: 'arena', label: 'Arena nei giorni gara' },
  { key: 'shopify', label: 'Shopify (prima di XShop)' },
];
const cents = (v: number) => Math.round(v * 100) / 100;
const shiftYear = (day: string, years: number) => `${Number(day.slice(0, 4)) + years}${day.slice(4)}`;
const seasonStart = (day: string) => `${Number(day.slice(5, 7)) >= 7 ? day.slice(0, 4) : Number(day.slice(0, 4)) - 1}-07-01`;
const seasonName = (start: string) => `${start.slice(2, 4)}/${String(Number(start.slice(0, 4)) + 1).slice(2)}`;
const lastDayOfMonth = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);

export function buildMerchReport(input: MerchReportInput): MerchReport {
  const { asOf } = input;
  const start = seasonStart(asOf);
  const season = seasonName(start);
  const previousSeason = seasonName(shiftYear(start, -1));
  let from = start; let to = asOf;
  if (input.scope.kind === 'month') {
    from = `${input.scope.month}-01`;
    to = lastDayOfMonth(input.scope.month) < asOf ? lastDayOfMonth(input.scope.month) : asOf;
    if (from > asOf || from < start) throw new Error('Mese fuori dalla stagione in corso.');
  }

  const catalog = new Map(input.products.map(p => [p.id, p]));
  const sales = input.orders.filter(isMerchSale);
  const merch = input.productMap ? scopeOrdersToTreatment(sales, input.productMap, 'merchandise') : sales;
  // Rome day of each order, computed once (Intl date formatting is slow and every period re-reads it).
  const days = new Map<MerchOrder, string>();
  const dayOf = (o: MerchOrder) => { let d = days.get(o); if (d === undefined) { d = romeDay(o.processedAt); days.set(o, d); } return d; };
  const homeDays = new Map<string, { opponent: string; league: string; merch: number }>();
  for (const g of input.gameDays) {
    const d = gameDayIsoDate(g.date);
    if (d && !homeDays.has(d)) homeDays.set(d, { opponent: g.opponent, league: g.league, merch: g.merchRevenue || 0 });
  }
  const firstOrderDay = new Map<string, string>();
  for (const o of [...merch].sort((a, b) => a.processedAt.localeCompare(b.processedAt))) {
    const email = normalizeMerchEmail(o.customerEmail || '');
    if (email && !firstOrderDay.has(email)) firstOrderDay.set(email, dayOf(o));
  }

  const channelOf = (o: MerchOrder) => o.sourceName === 'xshop-pos' ? (homeDays.has(dayOf(o)) ? 'arena' : 'shop')
    : o.sourceName === 'shopify-import' ? 'shopify' : ONLINE.has(o.sourceName) ? 'online' : 'online';

  const period = (a: string, b: string): MerchPeriod => {
    const orders = merch.filter(o => { const d = dayOf(o); return d >= a && d <= b; });
    const raw = sales.filter(o => { const d = dayOf(o); return d >= a && d <= b; });
    const paid = orders.filter(o => o.totalPrice > 0);
    const net = (o: MerchOrder) => o.totalPrice - (o.totalTax || 0);
    const productsNet = cents(orders.reduce((s, o) => s + net(o), 0));
    const shipping = cents(raw.reduce((s, o) => s + (o.shippingRevenue || 0), 0));
    // Arena: real till orders when the period has XShop tills; otherwise the GameDay table's figure.
    const hasTills = raw.some(o => o.sourceName === 'xshop-pos');
    const arenaXShop = orders.filter(o => channelOf(o) === 'arena').reduce((s, o) => s + net(o), 0);
    const arenaTable = [...homeDays].filter(([d]) => d >= a && d <= b).reduce((s, [, g]) => s + g.merch, 0);
    const arena = cents(hasTills ? arenaXShop : arenaTable);
    const families = Object.fromEntries(MERCH_FAMILIES.map(f => [f, 0])) as Record<MerchFamily, number>;
    let units = 0;
    for (const o of orders) {
      for (const item of o.lineItems) {
        families[productFamily(catalog.get(item.productId), item.title)] += merchLineNetRevenue(o, item);
        units += item.quantity;
      }
      families.Unclassified += o.unallocatedRevenue || 0;
    }
    const byCustomer = new Map<string, { orders: number; net: number }>();
    let anonymousOrders = 0;
    for (const o of paid) {
      const email = normalizeMerchEmail(o.customerEmail || '');
      if (!email) { anonymousOrders++; continue; }
      const row = byCustomer.get(email) ?? { orders: 0, net: 0 };
      row.orders++; row.net += net(o);
      byCustomer.set(email, row);
    }
    const identifiedNet = [...byCustomer.values()].reduce((s, c) => s + c.net, 0);
    const top10 = [...byCustomer.values()].sort((x, y) => y.net - x.net).slice(0, 10).reduce((s, c) => s + c.net, 0);
    const giveawayOrders = raw.filter(isMerchGiveaway);
    const listValue = giveawayOrders.reduce((s, o) => s + o.lineItems.reduce((t, i) => t + (catalog.get(i.productId)?.variants?.[0]?.price || i.price || 0) * i.quantity, 0), 0);
    const nets = paid.map(net).sort((x, y) => x - y);
    const median = nets.length ? nets[Math.floor(nets.length / 2)] : 0;
    const big = median > 0 ? paid.filter(o => net(o) > median * EXCEPTIONAL_MULTIPLE) : [];
    const channels = CHANNELS.map(c => {
      const list = paid.filter(o => channelOf(o) === c.key);
      return { ...c, net: cents(list.reduce((s, o) => s + net(o), 0)), orders: list.length };
    }).filter(c => c.orders > 0);
    return {
      from: a, to: b, storeNet: cents(productsNet + shipping), productsNet, shipping, arena,
      outsideArena: cents(productsNet + shipping - arena), orders: paid.length,
      avgOrder: paid.length ? productsNet / paid.length : null, units,
      customers: byCustomer.size, newCustomers: [...byCustomer.keys()].filter(e => (firstOrderDay.get(e) ?? '') >= a).length,
      repeatCustomers: [...byCustomer.values()].filter(c => c.orders > 1).length, anonymousOrders,
      top10Share: identifiedNet > 0 ? top10 / identifiedNet : null,
      exceptional: { orders: big.length, net: cents(big.reduce((s, o) => s + net(o), 0)), days: [...new Set(big.map(dayOf))].sort() },
      families, channels, arenaSource: hasTills ? 'xshop' : 'gameday-table',
      giveaways: { orders: giveawayOrders.length, units: giveawayOrders.reduce((s, o) => s + o.itemCount, 0), listValue: cents(listValue) },
    };
  };

  const current = period(from, to);
  const previous = period(shiftYear(from, -1), shiftYear(to, -1));

  // Month by month across the season (July → June); current months after asOf stay empty.
  const booksRows = (input.books?.rows ?? []).filter(r => r.vertical === 'Merchandising');
  // Exceptional supply orders (flagged on page 1) would flatten every other month of the chart.
  const outside = (x: MerchPeriod) => cents(x.outsideArena - x.exceptional.net);
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = new Date(Date.UTC(Number(start.slice(0, 4)), 6 + i, 1)).toISOString().slice(0, 7);
    const last = lastDayOfMonth(m);
    const row = booksRows.find(r => r.period.slice(0, 7) === m);
    const prevM = shiftYear(`${m}-01`, -1).slice(0, 7);
    return {
      month: m,
      current: `${m}-01` <= asOf ? outside(period(`${m}-01`, last < asOf ? last : asOf)) : null,
      previous: outside(period(`${prevM}-01`, lastDayOfMonth(prevM))),
      goal: row ? row.goal_revenue : null, books: row?.closed_month ? row.earned_revenue : null, closed: !!row?.closed_month,
    };
  });

  // Top products of the period (net ex VAT).
  const byProduct = new Map<string, { title: string; family: MerchFamily; units: number; net: number }>();
  for (const o of merch.filter(o => { const d = dayOf(o); return d >= from && d <= to; })) {
    for (const item of o.lineItems) {
      const key = item.productId || item.title;
      const product = catalog.get(item.productId);
      const row = byProduct.get(key) ?? { title: product?.title || item.title, family: productFamily(product, item.title), units: 0, net: 0 };
      row.units += item.quantity; row.net += merchLineNetRevenue(o, item);
      byProduct.set(key, row);
    }
  }
  const productTotal = current.productsNet;
  const topProducts = [...byProduct.values()].filter(p => p.net > 0).sort((a, b) => b.net - a.net).slice(0, 10)
    .map(p => ({ ...p, net: cents(p.net), share: productTotal > 0 ? p.net / productTotal : 0 }));

  // Arena by home game in the period (XShop tills).
  const games: MerchGameRow[] = [...homeDays].filter(([d]) => d >= from && d <= to).sort(([a], [b]) => a.localeCompare(b)).map(([day, g]) => {
    const list = merch.filter(o => channelOf(o) === 'arena' && dayOf(o) === day && o.totalPrice > 0);
    const revenue = cents(list.reduce((s, o) => s + o.totalPrice - (o.totalTax || 0), 0));
    const items = new Map<string, number>();
    list.forEach(o => o.lineItems.forEach(i => items.set(catalog.get(i.productId)?.title || i.title, (items.get(catalog.get(i.productId)?.title || i.title) || 0) + merchLineNetRevenue(o, i))));
    const top = [...items].sort((a, b) => b[1] - a[1])[0];
    return { day, opponent: g.opponent, league: g.league, orders: list.length, revenue, units: list.reduce((s, o) => s + o.itemCount, 0),
      avgOrder: list.length ? revenue / list.length : null, top: top && top[1] > 0 ? top[0] : null, preSeason: /pre\s*season/i.test(g.league) };
  });
  const isPre = (league: string) => /pre\s*season/i.test(league);
  const prevGames = [...homeDays].filter(([d]) => d >= previous.from && d <= previous.to && !isPre(homeDays.get(d)!.league));
  const previousGamesAvg = prevGames.length ? prevGames.reduce((s, [, g]) => s + g.merch, 0) / prevGames.length : null;

  // Books (closed months only).
  const m = input.books?.merch ?? null;
  const pace = m && m.goal_to_date > 0 ? m.earned_to_date / m.goal_to_date - 1 : null;
  const monthRow = input.scope.kind === 'month' ? booksRows.find(r => r.period.slice(0, 7) === (input.scope as { month: string }).month) : null;
  const books = {
    goal: m?.goal_full_year ?? null, goalToDate: m?.goal_to_date ?? null, earnedToDate: m?.earned_to_date ?? null,
    closedThrough: input.books?.closedThrough ?? null, pace,
    projection: m ? inPlayForecast(m.earned_to_date, m.goal_to_date, m.goal_full_year)?.projection ?? null : null,
    arenaToDate: input.books?.arena ?? null,
    month: monthRow ? { goal: monthRow.goal_revenue, earned: monthRow.closed_month ? monthRow.earned_revenue : null, closed: monthRow.closed_month } : null,
  };

  // XShop sales of the period that count elsewhere (experiences, birthday parties, gift cards…).
  const elsewhere = new Map<string, number>();
  if (input.productMap) {
    for (const o of sales.filter(o => { const d = dayOf(o); return d >= from && d <= to; })) {
      for (const item of o.lineItems) {
        const t = treatmentOf(item.title, input.productMap);
        if (t && t !== 'merchandise') elsewhere.set(t, (elsewhere.get(t) || 0) + merchLineNetRevenue(o, item));
      }
    }
  }

  const seasonText = `Stagione 20${season.slice(0, 2)}/${season.slice(3)}`;
  const dd = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const title = input.scope.kind === 'ytd' ? 'Merchandising Report' : `Merchandising Report · ${monthLabelIt(input.scope.month).replace(/^./, c => c.toUpperCase())}`;
  const subtitle = `${seasonText} · vendite dal ${dd(from)} al ${dd(to)} · confronto con le stesse date del ${previousSeason}`;
  return {
    scope: input.scope, season, previousSeason, title, subtitle, current, previous, months, topProducts, games, previousGamesAvg,
    books, countedElsewhere: [...elsewhere].map(([treatment, net]) => ({ treatment, net: cents(net) })).filter(r => r.net > 0).sort((a, b) => b.net - a.net),
    mappingAvailable: !!input.productMap, generatedOn: asOf,
    fileName: `Pallacanestro_Varese_Report_merchandising_${input.scope.kind === 'ytd' ? `YTD_${to}` : input.scope.month}`,
  };
}

/** Months of the current season with at least one day elapsed, oldest first (YYYY-MM). */
export function merchReportMonths(asOf: string): string[] {
  const start = seasonStart(asOf);
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = new Date(Date.UTC(Number(start.slice(0, 4)), 6 + i, 1)).toISOString().slice(0, 7);
    if (`${m}-01` <= asOf) out.push(m);
  }
  return out;
}

export { growth };
