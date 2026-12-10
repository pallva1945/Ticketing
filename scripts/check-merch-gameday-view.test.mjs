import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { filterMerchGameDayView, buildGameDayMerchTable, homeGamesBySeason, isArenaOrder } from '../src/utils/merchandisingGameDay.ts';

const order = (id, processedAt, sourceName, net, lines = []) => ({ id, orderNumber: id, createdAt: processedAt, processedAt, totalPrice: net * 1.22, totalTax: net * 0.22,
  currency: 'EUR', customerName: 'Guest', customerEmail: '', itemCount: 1, paymentMethod: 'Card', lineItems: lines, financialStatus: 'paid',
  fulfillmentStatus: 'fulfilled', sourceName, tags: '' });
const line = (productId, title, quantity, netRevenue) => ({ productId, title, quantity, netRevenue, price: 0, sku: '' });
const games = homeGamesBySeason([
  { date: '27/09/2026', season: '26-27', opponent: 'Bologna', league: 'LBA' },
  { date: '10/10/26', season: '26-27', opponent: 'Trieste', league: 'LBA' },
  { date: '28/09/2025', season: '25-26', opponent: 'Old', league: 'LBA' },
], '26/27');
const orders = [
  order('a', '2026-09-27T18:30:00Z', 'xshop-pos', 100, [line('1', 'Felpa', 2, 80), line('2', 'Sciarpa', 1, 20)]),
  order('b', '2026-09-27T22:30:00Z', 'xshop-pos', 50, [line('2', 'Sciarpa', 3, 50)]), // 28 Sep in Rome: not a game day
  order('c', '2026-09-27T12:00:00Z', 'checkout', 40, [line('1', 'Felpa', 1, 40)]), // online on a game day: not arena
  order('d', '2026-10-10T19:00:00Z', 'xshop-pos', 30, [line('2', 'Sciarpa', 1, 30)]),
];

test('the three views: game days only + excluding game days = whole store, no overlap', () => {
  assert.deepEqual([...games.keys()], ['2026-09-27', '2026-10-10']);
  const all = filterMerchGameDayView(orders, 'all', games);
  const gd = filterMerchGameDayView(orders, 'gameday', games);
  const out = filterMerchGameDayView(orders, 'outside', games);
  assert.equal(all, orders);
  assert.deepEqual(gd.map(o => o.id), ['a', 'd']);
  assert.deepEqual(out.map(o => o.id), ['b', 'c']);
  assert.equal(gd.length + out.length, all.length);
  assert.ok(!gd.some(o => out.includes(o)));
  assert.equal(isArenaOrder(orders[1], games), false, 'Rome date decides');
});

test('per-game table: orders, revenue, average order value, units, top product', () => {
  const rows = buildGameDayMerchTable(filterMerchGameDayView(orders, 'gameday', games), games);
  assert.deepEqual(rows.map(r => [r.day, r.opponent, r.orders, r.revenue, r.avgOrderValue, r.units, r.topProduct?.title]),
    [['2026-09-27', 'Bologna', 1, 100, 100, 3, 'Felpa'], ['2026-10-10', 'Trieste', 1, 30, 30, 1, 'Sciarpa']]);
});

const view = readFileSync(new URL('../src/components/MerchandisingView.tsx', import.meta.url), 'utf8');
const declaration = name => {
  const start = view.indexOf(`  const ${name} = `);
  assert.ok(start >= 0, `${name} not found`);
  const next = view.slice(start + 1).search(/\n  (const|\/\/|useEffect)/);
  return view.slice(start, start + 1 + next);
};
const VIEW_DEPENDENT = /gameDayView|baseFilteredOrders|filteredOrders|\bstats\b|setGameDayView/;

test('banner: each game-day view has its own books goal; whole store = store + arena', () => {
  // Analytics-independent inputs stay free of the view-filtered collections.
  for (const name of ['scopeOrders', 'goalScopeOrders', 'closedMerch', 'bannerLive', 'adjustedSeasonGoal', 'cutoff', 'merchBooks', 'baseSeasonGoal']) {
    assert.doesNotMatch(declaration(name), VIEW_DEPENDENT, `${name} must not depend on the game-day view`);
  }
  const inputs = view.slice(view.indexOf('// GOAL BANNER INPUTS'), view.indexOf('// END GOAL BANNER INPUTS'));
  assert.ok(inputs.includes('bannerRevenue') && inputs.includes('bannerProgress') && inputs.includes('bannerGoal'));
  // The toggle only picks which books figures feed the banner; never XShop-filtered orders.
  assert.doesNotMatch(inputs, /baseFilteredOrders|filteredOrders|\bstats\b|setGameDayView/);
  assert.match(inputs, /gameDayView === 'outside'\) return store/);
  assert.match(inputs, /gameDayView === 'gameday'\) return arena/);
  assert.match(inputs, /goal: add\(store\.goal, arena\.goal\), goalToDate: add\(store\.goalToDate, arena\.goalToDate\), earned: add\(store\.earned, arena\.earned\)/);
  const bannerStart = view.indexOf("{selectedFamily === 'all' && <div data-testid=\"merch-goal-banner\"");
  const banner = view.slice(bannerStart, view.indexOf("{gameDayView === 'gameday' && <div data-testid=\"merch-gameday-table\""));
  assert.ok(banner.length > 0 && banner.length < 14000, 'banner block located');
  // Pace mark at goal to date / season goal of the selected view; green at or beyond it, red behind.
  assert.match(inputs, /position: Math\.min\(100, bannerBooksView\.goalToDate \/ bannerBooksView\.goal \* 100\)/);
  assert.match(inputs, /ahead: bannerBooksView\.earned >= bannerBooksView\.goalToDate/);
  for (const id of ['merch-pace-mark', 'merch-pace-label', 'merch-pace-status', 'merch-banner-details-toggle']) assert.ok(banner.includes(id), id);
  // Secondary lines live inside the collapsed Details section; its state is not reset by the toggle.
  const details = banner.slice(banner.indexOf('data-testid="merch-banner-details"'));
  for (const id of ['merch-achieved', 'merch-remaining', 'merch-goal-to-date', 'merch-shipping', 'merch-arena-info']) assert.ok(details.includes(id), `${id} in Details`);
  assert.match(view, /const \[bannerDetailsOpen, setBannerDetailsOpen\] = useState\(false\)/);
  assert.doesNotMatch(view, /setGameDayView\([^)]*\);[^}]*setBannerDetailsOpen/);
  for (const id of ['merch-goal', 'merch-current', 'merch-achieved', 'merch-remaining', 'merch-goal-to-date', 'merch-arena-info', 'merch-banner-view']) assert.ok(banner.includes(id), id);
  assert.match(banner, /Sold at the arena on game days[\s\S]*counted in GameDay[\s\S]*Whole store/);
  assert.doesNotMatch(banner, /baseFilteredOrders|filteredOrders|\bstats\b/, 'banner JSX reads books figures only');
  // The home card reads the books from /api/corp/verticals; nothing in the app shell knows the toggle.
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /\bgameDayView\b|setGameDayView|merchandisingGameDay/);
  assert.match(view, /View only\. Arena sales count toward the GameDay goal\./);
});

test('arena merchandise summary uses the books cut-off for goal and earned', async () => {
  const { summariseArenaMerchandise } = await import('../src/utils/corpVerticals.ts');
  const rows = [
    { period: '2026-10-01', closed_month: true, goal_revenue: 100.1, earned_revenue: 90.2 },
    { period: '2026-11-01', closed_month: true, goal_revenue: 50, earned_revenue: 70 },
    { period: '2026-12-01', closed_month: false, goal_revenue: 30, earned_revenue: null },
  ];
  assert.deepEqual(summariseArenaMerchandise(rows, ['2026-10-01']), { goal_full_year: 180.1, goal_to_date: 100.1, earned_to_date: 90.2, counted_in: 'GameDay' });
  assert.deepEqual(summariseArenaMerchandise(rows), { goal_full_year: 180.1, goal_to_date: 150.1, earned_to_date: 160.2, counted_in: 'GameDay' });
});

test('the books feed and the page use the same arena rule', () => {
  const feed = readFileSync(new URL('../server/xshopSalesMonthly.ts', import.meta.url), 'utf8');
  assert.match(feed, /import \{ isArenaOrder \} from '..\/src\/utils\/merchandisingGameDay'/);
});
