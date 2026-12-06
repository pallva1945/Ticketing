import React from 'react';
import { CheckCircle2, Clock3, HelpCircle, XCircle } from 'lucide-react';
import type { DecisionStatus } from './api';
import { DECISION_STATUS_LABEL } from './caseText';
import type { Bk } from './useBk';

/** Green only for done; the rest stay calm. */
export const DecisionChip: React.FC<{ bk: Bk; status: DecisionStatus }> = ({ bk, status }) => {
  const base = 'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ring-1 ring-inset';
  const label = bk.t(DECISION_STATUS_LABEL[status] ?? status);
  if (status === 'applied') return <span className={`${base} bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300`}><CheckCircle2 size={13} />{label}</span>;
  if (status === 'needs_info') return <span className={`${base} bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300`}><HelpCircle size={13} />{label}</span>;
  if (status === 'withdrawn') return <span className={`${base} bg-gray-100 text-gray-500 ring-gray-500/15 dark:bg-gray-800 dark:text-gray-400`}><XCircle size={13} />{label}</span>;
  return <span className={`${base} bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300`}><Clock3 size={13} />{label}</span>;
};

