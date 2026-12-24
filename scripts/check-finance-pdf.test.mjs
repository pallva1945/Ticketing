import assert from 'node:assert/strict';
import test from 'node:test';
import { plStatement, bsStatement, cfStatement, amount } from '../server/financePdf.ts';

const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 6 + i, 1)).toISOString().slice(0, 7));
const labels = ['Jul 26', 'Aug 26', 'Sep 26', 'Oct 26', 'Nov 26', 'Dec 26', 'Jan 27', 'Feb 27', 'Mar 27', 'Apr 27', 'May 27', 'Jun 27'];
const values = months.map((_, i) => i + 1.4);
const budget = values.map(v => -2 * v);
const sum = a => a.reduce((x, y) => x + y, 0);

for (let n = 1; n <= 12; n++) test(`Finance PDF: close through ${labels[n - 1]}`, () => {
  const closed = months.slice(0, n);
  const groups = [];
  for (let i = 0; i < n;) {
    const size = n - i >= 3 ? 3 : 1;
    groups.push({ head: size === 3 ? `Q${i / 3 + 1} 26/27` : labels[i], start: i, end: i + size });
    i += size;
  }
  const heads = groups.map(g => g.head);
  const ytd = sum(values.slice(0, n));
  const row = { label: 'Test', actual: values, budget, ytd: { actual: ytd, budget: -2 * ytd, variance: 3 * ytd, variancePct: 1.5 } };
  const section = { title: 'Test', lines: [row], subtotal: row };
  const pl = plStatement({ months: months.map((month, i) => ({ month, closed: i < n })), revenue: section, costs: [], below: section, ebitda: row, net: row });
  const bs = bsStatement({ columns: ['2026-06', ...closed].map((m, i) => ({ date: `${m}-30`, opening: !i })), difference: [],
    sides: [{ id: 'assets', blocks: [], total: [0, ...values], change: values[n - 1] }] });
  const cf = cfStatement({ months: closed, blocks: [], net: { lines: [{ values: values.slice(0, n), ytd }] } });
  for (const statement of [pl, bs, cf]) {
    assert.deepEqual(statement.columns.filter(c => c.head && !c.band && c.sub !== 'Opening').map(c => c.head), heads);
  }
  const cells = statement => statement.rows.at(-1).cells.map(c => c.text);
  const total = (a, g) => amount(sum(a.slice(g.start, g.end)));
  assert.deepEqual(cells(pl), [...groups.flatMap(g => [total(values, g), total(budget, g)]), amount(ytd), amount(-2*ytd), amount(3*ytd), '150,0%']);
  assert.deepEqual(cells(bs), ['0', ...groups.map(g => amount(values[g.end - 1])), amount(values[n - 1])]);
  assert.deepEqual(cells(cf), [...groups.map(g => total(values, g)), amount(ytd)]);
});
