/** Response types of the restricted Finance API (`/api/finance/{pl,bs,cf}`). */

export interface PlYtd { actual: number; budget: number; variance: number; variancePct: number | null; }
export interface PlRow { label: string; actual: (number | null)[]; budget: (number | null)[]; ytd: PlYtd; }
export interface PlSection { id: string; title: string; lines: PlRow[]; subtotal: PlRow; }
export interface PlResponse {
  reconciliation?: {month:string;segment:string;previous:number;cost:number;retained:number;delta:number}[];
  updatedAt: string;
  fiscalYear: string;
  months: { month: string; closed: boolean }[];
  closedMonths: string[];
  revenue: PlSection;
  costs: PlSection[];
  ebitda: PlRow;
  below: PlSection;
  net: PlRow;
}

export interface BsLine { ord: number; line: string; values: (number | null)[]; change: number; }
export interface BsBlock { block: string; lines: BsLine[]; subtotal: number[]; change: number; }
export interface BsSide { id: 'assets' | 'equity_liabilities'; title: string; blocks: BsBlock[]; total: number[]; change: number; }
export interface BsResponse {
  updatedAt: string;
  columns: { monthEnd: string; date: string; opening: boolean }[];
  sides: BsSide[];
  difference: number[];
}

export interface CfLine { line: string; values: number[]; ytd: number; }
export interface CfBlock { block: string; lines: CfLine[]; subtotal: number[]; ytd: number; }
export interface CfResponse { updatedAt: string; months: string[]; blocks: CfBlock[]; reconcile: CfBlock | null; net: CfBlock | null; }

export class FinanceError extends Error {
  constructor(public status: number, public code?: string) { super(code || 'Request failed'); }
}

export async function financeFetch<T>(path: string): Promise<T> {
  const res = await fetch(`/api/finance${path}`, { credentials: 'include', cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new FinanceError(res.status, data.code);
  return data as T;
}
