import React from 'react';
import { CRM_SOURCES, sourceDef } from '../../crm/sources/registry';

/** Coloured dot + label for a CRM source. */
export const SourceBadge: React.FC<{ id: string; label: string; small?: boolean }> = ({ id, label, small }) => {
  const def = sourceDef(id);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 ${small ? 'py-0 text-[10px]' : 'py-0.5 text-xs'} font-medium`}
      style={{ borderColor: `${def?.color ?? '#9ca3af'}55`, color: def?.color ?? '#6b7280', backgroundColor: `${def?.color ?? '#9ca3af'}14` }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: def?.color ?? '#9ca3af' }} />
      {label}
    </span>
  );
};

export const sourceColor = (id: string) => sourceDef(id)?.color ?? '#9ca3af';
export { CRM_SOURCES };

export function SponsorBadges({relations}: {relations: import('../../crm/types').CRMPersonRow['sponsors']}) {
  const labels = {sponsor_contact:'Sponsor contact of',company_email:'Works at sponsor',seat_user:'Uses seats of sponsor'};
  return <>{relations?.map(r => <span key={r.key} className="mt-1 block text-xs text-pink-700 dark:text-pink-300">{labels[r.relation]} {r.name}</span>)}</>;
}
