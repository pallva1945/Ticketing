import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { PUBLISHED_CONFIRM_TEXT, setPublishedConfirmHandler } from './publishedConfirm';
import type { Bk } from './useBk';

/** Asks before any change in a month the site has already published. */
export const PublishedConfirmDialog: React.FC<{ bk: Bk }> = ({ bk }) => {
  const { t } = bk;
  const [ask, setAsk] = useState<{ months: string[] } | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setPublishedConfirmHandler(months => new Promise<boolean>(resolve => {
      resolver.current?.(false);
      resolver.current = resolve;
      setAsk({ months });
    }));
    return () => { setPublishedConfirmHandler(null); resolver.current?.(false); resolver.current = null; };
  }, []);

  const answer = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; setAsk(null); };
  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); answer(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ask]);

  if (!ask) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-950/40 px-4" onClick={() => answer(false)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="bk-published-title" onClick={e => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-gray-900 shadow-2xl dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100">
        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="mt-0.5 flex-none text-amber-600 dark:text-amber-400" aria-hidden />
          <div>
            <h2 id="bk-published-title" className="font-semibold">{t(PUBLISHED_CONFIRM_TEXT)}</h2>
            {ask.months.length > 0 && (
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{t('Months')}: {ask.months.map(m => bk.month(m, true)).join(', ')}</p>
            )}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button autoFocus onClick={() => answer(false)} className="h-9 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button onClick={() => answer(true)} className="h-9 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">{t('Change it anyway')}</button>
        </div>
      </div>
    </div>
  );
};
