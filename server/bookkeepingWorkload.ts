import { getBigQueryClient } from '../src/services/bigQueryService';
import { plain } from './bookkeepingStore';

/**
 * Read-only bookkeeping workload (calculated hours per accounting month) from the
 * `workload` views. Fixed SQL only; nothing here writes to BigQuery.
 */
export const WORKLOAD_LOCATION = 'EU';
export const WORKLOAD_HOURS_QUERY =
  'SELECT period, hours_needed, hours_done, hours_left FROM `ticketing-migration.workload.bookkeeping_hours` ORDER BY period';
export const WORKLOAD_DETAIL_QUERY =
  'SELECT period, task_type, task_name, unit, minutes_per_unit, units_needed, units_done, hours_needed, hours_done, hours_left '
  + 'FROM `ticketing-migration.workload.bookkeeping_hours_detail` ORDER BY period, task_type';

export interface WorkloadTask {
  taskType: string; taskName: string; unit: string;
  minutesPerUnit: number; unitsNeeded: number; unitsDone: number;
  hoursNeeded: number; hoursDone: number; hoursLeft: number;
}
export interface WorkloadMonth {
  period: string; hoursNeeded: number; hoursDone: number; hoursLeft: number; tasks: WorkloadTask[];
}
export interface WorkloadResponse { months: WorkloadMonth[] }

type Row = Record<string, unknown>;

const num = (v: unknown, field: string): number => {
  const n = Number(plain(v));
  if (v === null || v === undefined || !Number.isFinite(n)) throw Object.assign(new Error('bad workload value'), { code: `workload_bad_${field}` });
  return n;
};
const date = (v: unknown): string => {
  const s = String(plain(v) ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw Object.assign(new Error('bad workload period'), { code: 'workload_bad_period' });
  return s;
};
const str = (v: unknown) => String(plain(v) ?? '');

/** Shape the two views into the API response; months ascending, tasks grouped by period. */
export function shapeWorkload(hours: Row[], detail: Row[]): WorkloadResponse {
  const tasksByPeriod = new Map<string, WorkloadTask[]>();
  for (const r of detail) {
    const period = date(r.period);
    const list = tasksByPeriod.get(period) ?? [];
    list.push({
      taskType: str(r.task_type), taskName: str(r.task_name), unit: str(r.unit),
      minutesPerUnit: num(r.minutes_per_unit, 'minutes_per_unit'),
      unitsNeeded: num(r.units_needed, 'units_needed'), unitsDone: num(r.units_done, 'units_done'),
      hoursNeeded: num(r.hours_needed, 'hours_needed'), hoursDone: num(r.hours_done, 'hours_done'), hoursLeft: num(r.hours_left, 'hours_left'),
    });
    tasksByPeriod.set(period, list);
  }
  const months = hours.map(r => {
    const period = date(r.period);
    return {
      period,
      hoursNeeded: num(r.hours_needed, 'hours_needed'), hoursDone: num(r.hours_done, 'hours_done'), hoursLeft: num(r.hours_left, 'hours_left'),
      tasks: tasksByPeriod.get(period) ?? [],
    };
  });
  months.sort((a, b) => a.period.localeCompare(b.period));
  return { months };
}

export async function loadBookkeepingWorkload(): Promise<WorkloadResponse> {
  const bq = getBigQueryClient();
  const [[hours], [detail]] = await Promise.all([
    bq.query({ query: WORKLOAD_HOURS_QUERY, location: WORKLOAD_LOCATION }),
    bq.query({ query: WORKLOAD_DETAIL_QUERY, location: WORKLOAD_LOCATION }),
  ]);
  return shapeWorkload(hours as Row[], detail as Row[]);
}
