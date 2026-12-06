import React from 'react';
import { MovementDetailView } from './MovementDetail';
import { useBk } from './useBk';

interface Props {
  movementKey: string | null;
  refreshToken: number;
  busy: boolean;
  onClose: () => void;
  onReview: (key: string, action: 'review' | 'unreview', comment: string) => void;
  onOpenKey: (key: string) => void;
  onToast: (message: string) => void;
  onChanged: (message: string) => void;
  reportLines: string[];
}

/** Side drawer (about 600 px on desktop) around the shared movement detail. */
export const MovementDrawer: React.FC<Props> = ({ movementKey, onClose, ...rest }) => {
  const { t } = useBk();
  const open = !!movementKey;
  return (
    <>
      <div onClick={onClose} className={`fixed inset-0 z-40 bg-gray-950/30 transition-opacity duration-150 ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} aria-hidden />
      <aside
        role="dialog" aria-modal="true" aria-label={t('Movement details')}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[620px] flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-150 ease-out dark:border-gray-800 dark:bg-gray-950 ${open ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {movementKey && <MovementDetailView movementKey={movementKey} variant="drawer" onClose={onClose} {...rest} />}
      </aside>
    </>
  );
};
