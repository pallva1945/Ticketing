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

test('banner and home card figures do not change with the game-day toggle', () => {
  // Everything the orange goal banner reads is computed without the view-filtered collections.
  for (const name of ['scopeOrders', 'goalScopeOrders', 'closedMerch', 'bannerLive', 'adjustedSeasonGoal', 'cutoff', 'merchBooks', 'baseSeasonGoal']) {
    assert.doesNotMatch(declaration(name), VIEW_DEPENDENT, `${name} must not depend on the game-day view`);
  }
  const inputs = view.slice(view.indexOf('// GOAL BANNER INPUTS'), view.indexOf('// END GOAL BANNER INPUTS'));
  assert.ok(inputs.includes('bannerRevenue') && inputs.includes('bannerProgress'));
  assert.doesNotMatch(inputs, VIEW_DEPENDENT);
  const bannerStart = view.indexOf("{selectedFamily === 'all' && <div className=\"bg-gradient-to-r");
  const banner = view.slice(bannerStart, view.indexOf("{gameDayView === 'gameday' && <div data-testid=\"merch-gameday-table\""));
  assert.ok(banner.length > 0 && banner.length < 8000, 'banner block located');
  for (const id of ['merch-current', 'merch-achieved', 'merch-remaining', 'merch-goal-to-date', 'merch-arena-info']) assert.ok(banner.includes(id), id);
  assert.match(banner, /Sold at the arena on game days[\s\S]*counted in GameDay[\s\S]*Whole store/);
  assert.doesNotMatch(banner, VIEW_DEPENDENT, 'banner JSX must read only toggle-independent figures');
  // The home card reads the books from /api/corp/verticals; nothing in the app shell knows the toggle.
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /\bgameDayView\b|setGameDayView|merchandisingGameDay/);
  assert.match(view, /View only\. Arena sales count toward the GameDay goal\./);
});

test('the books feed and the page use the same arena rule', () => {
  const feed = readFileSync(new URL('../server/xshopSalesMonthly.ts', import.meta.url), 'utf8');
  assert.match(feed, /import \{ isArenaOrder \} from '..\/src\/utils\/merchandisingGameDay'/);
});
