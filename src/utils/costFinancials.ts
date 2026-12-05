import type { BopsCostSeasonData } from './bopsCostSheet';

export interface LaborDepartment {
  department: string;
  headcount: number;
  netSalary: number;
  taxes: number;
  relatedCost: number;
  total: number;
}
export interface LaborSeasonData {
  departments: LaborDepartment[];
  totals: Omit<LaborDepartment, 'department'>;
  pvShare: number;
}
export interface FinancialPeriod {
  cutoff: string;
  periods: string[];
  factor: number;
  months: number;
  updatedAt: string;
}
export interface LaborFinancials extends FinancialPeriod {
  data: LaborSeasonData;
  annual: LaborSeasonData;
}
export interface BopsFinancials extends FinancialPeriod {
  data: BopsCostSeasonData[];
  annualData: BopsCostSeasonData[];
}
export const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function accrual(cutoff: string, kind: 'bops' | 'labor', season = '26/27') {
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(cutoff)) throw new Error('No valid published finance cut-off is available.');
  const match = season.match(/^(\d{2})\/(\d{2})$/);
  if (!match || (Number(match[1]) + 1) % 100 !== Number(match[2])) throw new Error('Invalid financial season.');
  const startYear = 2000 + Number(match[1]);
  const count = kind === 'bops' ? 10 : 12;
  const start = startYear * 12 + (kind === 'bops' ? 8 : 6);
  const end = Number(cutoff.slice(0, 4)) * 12 + Number(cutoff.slice(5, 7)) - 1;
  const months = Math.max(0, Math.min(count, end - start + 1));
  return { months, factor: months / count };
}

export function scaleBopsSeason(data: BopsCostSeasonData, factor: number): BopsCostSeasonData {
  const category = (row: BopsCostSeasonData['players']) => ({
    name: row.name, salaries: roundMoney(row.salaries * factor), taxes: roundMoney(row.taxes * factor),
    agents: roundMoney(row.agents * factor), relatedCost: roundMoney(row.relatedCost * factor), total: roundMoney(row.total * factor),
  });
  return {
    season: data.season, players: category(data.players), coaches: category(data.coaches),
    management: category(data.management), staff: category(data.staff),
    anr: { personnel: roundMoney(data.anr.personnel * factor), softServices: roundMoney(data.anr.softServices * factor), total: roundMoney(data.anr.total * factor) },
    luxuryTax: roundMoney(data.luxuryTax * factor), totalBops: roundMoney(data.totalBops * factor),
    netSalaryRatio: data.netSalaryRatio,
  };
}

export function scaleLabor(data: LaborSeasonData, factor: number): LaborSeasonData {
  const amounts = (row: Omit<LaborDepartment, 'department'>) => ({
    headcount: row.headcount, netSalary: roundMoney(row.netSalary * factor),
    taxes: roundMoney(row.taxes * factor), relatedCost: roundMoney(row.relatedCost * factor), total: roundMoney(row.total * factor),
  });
  return {
    departments: data.departments.map(row => ({ department: row.department, ...amounts(row) })),
    totals: amounts(data.totals), pvShare: data.pvShare,
  };
}

export type SummaryLine = { name: string; total: number };
export const GENERAL_ADMIN_GROUPS = [
  ['team_ops', 'Team Ops'], ['marketing', 'Marketing'], ['office', 'Office'],
  ['utilities', 'Utilities & Maint.'], ['financial', 'Financial'], ['contingencies', 'Contingencies'],
  ['professional_services', 'Professional Services'],
] as const;
export function costCenterTotals(costs: Record<string, SummaryLine[]>, bops: number, labor: number) {
  const section = (key: string) => (costs[key] || []).reduce((sum, line) => sum + line.total, 0);
  const generalAdministrative = roundMoney(GENERAL_ADMIN_GROUPS.reduce((sum, [key]) => sum + section(key), 0));
  return {
    bops, labor, generalAdministrative, sga: roundMoney(labor + generalAdministrative),
    costOfSales: roundMoney(bops + ['gameday', 'sponsorship', 'merchandising', 'venue_ops'].reduce((sum, key) => sum + section(key), 0)),
  };
}
export function costLineSubtitle(lines: SummaryLine[] | undefined, t: (key: string) => string, top = 0) {
  const active = (lines || []).filter(line => line.total !== 0).sort((a, b) => b.total - a.total);
  if (!active.length) return t('No costs recorded YTD');
  const total = active.reduce((sum, line) => sum + line.total, 0);
  if (!top || total === 0) return `${active.length} ${t('categories')}`;
  return active.slice(0, top).map(line => `${t(line.name)}: ${(line.total / total * 100).toFixed(1)}%`).join(' · ');
}
