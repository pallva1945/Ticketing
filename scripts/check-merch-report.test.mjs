// Merchandising board report: merchandise-only scope, arena split, same dates last year, exceptional orders, books goal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMerchReport } from '../src/utils/merchBoardReport.ts';
import { merchReportHtml } from '../src/components/merchReportHtml.ts';
import { compileProductMap } from '../src/utils/xshopTreatments.ts';

let n = 0;
function order({ at, net, source = 'checkout', email = '', title = 'Felpa Rossa', qty = 1, ship = 0 }) {
  const id = String(++n);
  return { id, name: `#${id}`, processedAt: at, financialStatus: 'paid', sourceName: source, customerEmail: email, customerName: '',
    totalPrice: net * 1.22, totalTax: net * 0.22, shippingRevenue: ship, itemCount: qty,
    lineItems: [{ productId: title, title, quantity: qty, price: net * 1.22 / qty, netRevenue: net }] };
}
const products = [{ id: 'Felpa Rossa', title: 'Felpa Rossa', productType: 'Apparel', variants: [{ price: 50 }] },
  { id: 'Canotta Home', title: 'Canotta Home', productType: 'Game Jerseys', variants: [{ price: 80 }] }];
const map = compileProductMap([{ ord: 1, pattern: 'birthday', treatment: 'venue_ops' }, { ord: 2, pattern: '.*', treatment: 'merchandise' }]);
const orders = [
  // last season (Shopify): small orders + one team-kit supply
  ...Array.from({ length: 10 }, (_, i) => order({ at: `2025-10-0${i % 9 + 1}T10:00:00Z`, net: 40, source: 'shopify-import', email: `a${i}@x.it` })),
  order({ at: '2025-08-15T10:00:00Z', net: 20000, source: 'shopify-import', email: 'club@x.it', qty: 500 }),
  // this season (XShop)
  order({ at: '2026-10-05T10:00:00Z', net: 100, email: 'a1@x.it', ship: 5 }),
  order({ at: '2026-10-06T10:00:00Z', net: 60, email: 'new@x.it' }),
  order({ at: '2026-10-06T12:00:00Z', net: 30, email: 'new@x.it' }),
  order({ at: '2026-10-10T18:00:00Z', net: 80, source: 'xshop-pos', title: 'Canotta Home' }),
  order({ at: '2026-10-11T18:00:00Z', net: 25, source: 'xshop-pos' }),
  order({ at: '2026-10-12T10:00:00Z', net: 200, title: 'Birthday party' }),
  order({ at: '2026-12-20T10:00:00Z', net: 999 }), // after asOf
];
const gameDays = [{ date: '10/10/2026', season: '26-27', opponent: 'Trieste', league: 'LBA', merchRevenue: 0 },
  { date: '05/10/2025', season: '25-26', opponent: 'Bologna', league: 'LBA', merchRevenue: 70 }];
const books = { merch: { vertical: 'Merchandising', goal_full_year: 1000, goal_to_date: 400, earned_to_date: 300, closed_months: 4, last_closed_period: '2026-10-01', home_games_to_date: 0 },
  rows: [{ vertical: 'Merchandising', period: '2026-10-01', closed_month: true, goal_revenue: 200, earned_revenue: 210 }], arena: 80, closedThrough: '2026-10-01' };
const base = { orders, products, productMap: map, gameDays, books, asOf: '2026-12-09' };

test('YTD: merchandise only, arena = tills on home game dates, same dates last year', () => {
  const r = buildMerchReport({ ...base, scope: { kind: 'ytd' } });
  assert.equal(r.current.productsNet, 295);
  assert.equal(r.current.shipping, 5);
  assert.equal(r.current.arena, 80);
  assert.equal(r.current.outsideArena, 220);
  assert.equal(r.current.customers, 2);
  assert.equal(r.current.newCustomers, 1);
  assert.equal(r.current.repeatCustomers, 1);
  assert.equal(r.previous.arenaSource, 'gameday-table');
  assert.equal(r.previous.arena, 70);
  assert.deepEqual(r.countedElsewhere, [{ treatment: 'venue_ops', net: 200 }]);
  assert.equal(r.games.length, 1);
  assert.equal(r.games[0].revenue, 80);
  assert.ok(Math.abs(r.books.pace - (300 / 400 - 1)) < 1e-9);
});

test('exceptional supply orders are flagged, not hidden', () => {
  const r = buildMerchReport({ ...base, scope: { kind: 'ytd' } });
  assert.equal(r.previous.exceptional.orders, 1);
  assert.equal(r.previous.exceptional.net, 20000);
  assert.equal(r.previous.storeNet, 20400);
  assert.equal(r.current.exceptional.orders, 0);
  assert.match(merchReportHtml(r), /ordine straordinario/);
});

test('month scope, missing books and mapping, two pages', () => {
  const r = buildMerchReport({ ...base, books: null, productMap: null, scope: { kind: 'month', month: '2026-10' } });
  assert.equal(r.current.productsNet, 495); // the birthday party is counted when the mapping is missing
  assert.equal(r.previous.from, '2025-10-01');
  const html = merchReportHtml(r);
  assert.equal((html.match(/<article class="page/g) || []).length, 2);
  assert.match(html, /obiettivo non disponibile/);
  assert.match(html, /Classificazione prodotti non disponibile/);
  assert.throws(() => buildMerchReport({ ...base, scope: { kind: 'month', month: '2027-01' } }), /fuori dalla stagione/);
});
