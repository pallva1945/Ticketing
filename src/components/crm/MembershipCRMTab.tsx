import React, { useEffect, useState } from 'react';
import { ProgramRoster } from './ProgramPanels';
import { BOpsMembershipSection } from '../BOpsMembershipSection';
import { bopsMembershipAccrual, parseBopsSheetData } from '../BOpsDashboard';

/** Members list (moved from the BOps revenue page). "Accrued to date" is the BOps ledger's Membership line, as before. */
export const MembershipCRMTab: React.FC<{ open: (id: string) => void }> = ({ open }) => {
  const [accrual, setAccrual] = useState<{ accrued: number | null; through: string }>({ accrued: null, through: '—' });
  useEffect(() => {
    let cancelled = false;
    fetch('/api/revenue/sheet-data/bops').then(r => r.json()).then(res => {
      if (!cancelled && res?.success && res.data) setAccrual(bopsMembershipAccrual(parseBopsSheetData(res.data)));
    }).catch(() => { /* stays "—" */ });
    return () => { cancelled = true; };
  }, []);
  return <>
    <ProgramRoster open={open} />
    <h2 className="text-lg font-semibold">BOps · Membership</h2>
    <BOpsMembershipSection accrued={accrual.accrued} accruedThrough={accrual.through} />
  </>;
};
