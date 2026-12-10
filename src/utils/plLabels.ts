/**
 * Display names for P&L report lines (screen and PDF). The report_line value itself
 * is unchanged and is what every query uses.
 */
export const PL_LINE_LABELS: Record<string, string> = {
  'Varese Basketball Rev': 'Varese Basketball – Sales',
  'Varese Basketball': 'Varese Basketball – Cost of sales',
  'Varese Basketball SG&A': 'Varese Basketball – SG&A',
};

export const plLineLabel = (reportLine: string) => PL_LINE_LABELS[reportLine] ?? reportLine;
