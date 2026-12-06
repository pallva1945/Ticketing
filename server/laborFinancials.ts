import type { LaborDepartment, LaborSeasonData } from '../src/utils/costFinancials';

const normalize = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const blank = (value: unknown) => value === undefined || value === null || String(value).trim() === '';

/** Run before PV allocation/caching: no identifiable one-person department may leave the server. */
function protectDepartments(groups: LaborDepartment[]): LaborDepartment[] {
  const retained = groups.filter(group => group.headcount >= 2 && normalize(group.department) !== 'other');
  const small = groups.filter(group => group.headcount < 2 || normalize(group.department) === 'other');
  if (!small.length) return retained;
  const other: LaborDepartment = { department: 'Other', headcount: 0, netSalary: 0, taxes: 0, relatedCost: 0, total: 0 };
  const add = (target: LaborDepartment, source: LaborDepartment) => {
    target.headcount += source.headcount;
    target.netSalary += source.netSalary;
    target.taxes += source.taxes;
    target.relatedCost += source.relatedCost;
    target.total += source.total;
  };
  for (const group of small) add(other, group);
  if (other.headcount >= 2) retained.push(other);
  else {
    if (!retained.length) throw new Error('Not enough Labor headcount to return privacy-safe aggregates.');
    const smallest = retained.reduce((best, group) => group.headcount < best.headcount ? group : best);
    add(smallest, other);
  }
  return retained;
}

/** Error messages never contain a cell value, person identifier or row payload. */
function amount(value: unknown, optional = false): number {
  if (blank(value)) {
    if (optional) return 0;
    throw new Error('A required Labor financial amount is missing.');
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  let text = String(value).trim().replace(/[€\s\u00a0]/g, '');
  if (/^\(.*\)$/.test(text)) text = '-' + text.slice(1, -1);
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (text.includes(',')) {
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) throw new Error('An invalid Labor financial amount was found.');
  return Number(text);
}

/** Raw rows exist only transiently here. Only PV department aggregates leave this function. */
export function aggregateLaborRows(rows: unknown[][]): LaborSeasonData {
  const header = rows[0]?.map(normalize);
  if (!header) throw new Error('Labor financials has no header row.');
  const column = (name: string) => {
    const indices = header.flatMap((value, index) => value === normalize(name) ? [index] : []);
    if (indices.length !== 1) throw new Error(`Missing or ambiguous Labor header: ${name}`);
    return indices[0];
  };
  const department = column('Department'), net = column('Agree Net'), house = column('House');
  const car = column('Car'), food = column('Food'), total = column('Total Cost');
  // The source's person column has an empty header; locate it by that header, never assume financial column positions.
  const namedPerson = header.indexOf('person');
  const emptyHeaders = header.flatMap((value, index) => !value ? [index] : []);
  if (namedPerson < 0 && emptyHeaders.length !== 1) throw new Error('Missing or ambiguous Labor person column.');
  const person = namedPerson >= 0 ? namedPerson : emptyHeaders[0];
  const groups = new Map<string, LaborDepartment>();
  let index = 1;
  for (; index < rows.length && !blank(rows[index]?.[person]); index++) {
    const row = rows[index];
    const label = String(row[department] ?? '').trim();
    if (!label || ['pvamount', 'vbamount'].includes(normalize(row[person]))) throw new Error('Invalid Labor department rows or missing separator.');
    const relatedCost = amount(row[house], true) + amount(row[car], true) + amount(row[food], true);
    const netSalary = amount(row[net], true), totalCost = amount(row[total]);
    if (!groups.has(label)) groups.set(label, { department: label, headcount: 0, netSalary: 0, taxes: 0, relatedCost: 0, total: 0 });
    const group = groups.get(label)!;
    group.headcount++;
    group.netSalary += netSalary;
    group.taxes += totalCost - netSalary - relatedCost;
    group.relatedCost += relatedCost;
    group.total += totalCost;
  }
  if (!groups.size) throw new Error('Labor financials contains no department data.');
  const tail = rows.slice(index);
  const totalsRow = tail.find(row => blank(row[person]) && !blank(row[total]));
  const pvRow = tail.find(row => row.some(value => normalize(value) === 'pvamount'));
  if (!totalsRow || !pvRow) throw new Error('Labor totals or PV Amount row is missing.');
  const allCost = amount(totalsRow[total]), pvCost = amount(pvRow[total]);
  if (allCost <= 0 || pvCost < 0 || pvCost > allCost) throw new Error('Invalid Labor PV allocation.');
  const sourceTotal = [...groups.values()].reduce((sum, group) => sum + group.total, 0);
  if (Math.abs(sourceTotal - allCost) > 0.02) throw new Error('Labor department totals do not reconcile with the sheet total.');
  const pvShare = pvCost / allCost;
  const totals = { headcount: 0, netSalary: 0, taxes: 0, relatedCost: 0, total: pvCost };
  const departments = protectDepartments([...groups.values()]).map(group => {
    const result = {
      department: group.department, headcount: group.headcount, netSalary: group.netSalary * pvShare,
      taxes: group.taxes * pvShare, relatedCost: group.relatedCost * pvShare, total: group.total * pvShare,
    };
    totals.headcount += result.headcount;
    totals.netSalary += result.netSalary;
    totals.taxes += result.taxes;
    totals.relatedCost += result.relatedCost;
    return result;
  });
  return { departments, totals, pvShare };
}
