export type HospitalityFilters = Partial<Record<'competition' | 'game' | 'area' | 'sell', string>>;
export interface Metrics {
  passes: number;
  paid: number;
  giveaways: number;
  revenue: number;
}
export interface Breakdown extends Metrics {
  label: string;
}
export interface HospitalityGame extends Metrics {
  id: string;
  date: string;
  opponent: string;
  competition: string;
  listTotal: number;
  gameDay: number | null;
  areas: Breakdown[];
  sells: Breakdown[];
}
export interface Account extends Metrics {
  company: string;
  sponsor: boolean;
  games: number;
  guests: number;
  areas: string;
}
export interface Guest {
  name: string;
  company: string;
  areas: string;
  sells: string;
  games: number;
  passes: number;
  revenue: number;
  email: string;
  phone: string;
}
export interface HospitalityData {
  loadedAt: string;
  options: {
    competition: string[];
    area: string[];
    sell: string[];
    game: { id: string; label: string; competition: string }[];
  };
  totals: Metrics;
  guestCount: number;
  games: HospitalityGame[];
  areas: Breakdown[];
  sells: Breakdown[];
  categories: Breakdown[];
  companies: Account[];
  guests?: Guest[];
}
export function csvCell(value: string | number) {
  const text = String(value);
  const prefix =
    typeof value === 'string' && /^(?:[\r\n\t]|[\s\u0000-\u001f]*[=+@\-＝＋＠－])/.test(text) ? "'" : '';
  return `"${prefix}${text.replace(/"/g, '""')}"`;
}
