import React from 'react';
import { CircleDashed, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { ReviewStatus } from './api';
import { useBk } from './useBk';

const firstName = (name: string | null | undefined) => (name ? name.split(/[\s@]/)[0] : '');

/** Icon + text, never colour alone. One size everywhere. */
export const StatusChip: React.FC<{ status: ReviewStatus; reviewer?: string | null; compact?: boolean }> = ({ status, reviewer, compact }) => {
  const { t, v } = useBk();
  const base = 'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset';
  if (status === 'reviewed') {
    return (
      <span className={`${base} bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20`}>
        <CheckCircle2 size={13} aria-hidden />
        {compact || !reviewer ? v('status', 'reviewed') : t('Reviewed by {name}', { name: firstName(reviewer) })}
      </span>
    );
  }
  if (status === 'changed_since_review') {
    return (
      <span className={`${base} bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25`}>
        <AlertTriangle size={13} aria-hidden />
        {v('status', 'changed_since_review')}
      </span>
    );
  }
  return (
    <span className={`${base} bg-gray-100 text-gray-600 ring-gray-500/15 dark:bg-gray-800 dark:text-gray-400 dark:ring-gray-500/20`}>
      <CircleDashed size={13} aria-hidden />
      {v('status', 'unreviewed')}
    </span>
  );
};
