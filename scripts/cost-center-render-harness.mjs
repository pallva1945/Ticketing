import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadFinanceParser } from './finance-parser-harness.mjs';
import { costCenterTotals, costLineSubtitle, GENERAL_ADMIN_GROUPS } from '../src/utils/costFinancials.ts';
import { financePeriodLabel } from '../src/utils/financeLedgerClient.ts';

/** Render the real overview with supplied API states, without bypassing application authentication. */
export function renderCostOverview({ costs, bops, labor, vbPnl = null, periods }) {
  const states = ['overview', costs, false, false, false, '', '', false, vbPnl, '', false, periods, bops, labor];
  let index = 0;
  const CostCenter = loadFinanceParser('CostCenter', '__END_OF_FILE__', 'CostCenter', {
    React, useState: () => [states[index++], () => {}], useEffect: () => {},
    useTheme: () => ({ theme: 'light', toggleTheme: () => {} }),
    useLanguage: () => ({ language: 'en', t: value => value, toggleLanguage: () => {} }),
    useAuth: () => ({ isAdmin: false }),
    costCenterTotals, costLineSubtitle, GENERAL_ADMIN_GROUPS, financePeriodLabel, PV_LOGO_URL: '',
  });
  return renderToStaticMarkup(React.createElement(CostCenter, { onBackToLanding: () => {} }));
}
