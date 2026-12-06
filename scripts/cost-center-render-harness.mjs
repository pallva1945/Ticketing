import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadFinanceParser } from './finance-parser-harness.mjs';
import { costCenterTotals, costLineSubtitle, GENERAL_ADMIN_GROUPS } from '../src/utils/costFinancials.ts';
import { financePeriodLabel } from '../src/utils/financeLedgerClient.ts';
import { formatEuro } from '../src/utils/currency.ts';

/** Render the real overview with supplied API states, without bypassing application authentication. */
export function renderCostOverview({ costs, bops, labor, vbPnl = null, periods }) {
  const states = ['overview', costs, false, false, false, '', '', false, vbPnl, '', false, periods, bops, labor];
  let index = 0;
  const CostCenter = loadFinanceParser('CostCenter', '__END_OF_FILE__', 'CostCenter', {
    React, useState: () => [states[index++], () => {}], useEffect: () => {},
    useTheme: () => ({ theme: 'light', toggleTheme: () => {} }),
    useLanguage: () => ({ language: 'en', t: value => value, toggleLanguage: () => {} }),
    useAuth: () => ({ isAdmin: false }),
    costCenterTotals, costLineSubtitle, GENERAL_ADMIN_GROUPS, financePeriodLabel, formatEuro, PV_LOGO_URL: '',
  });
  return renderToStaticMarkup(React.createElement(CostCenter, { onBackToLanding: () => {} }));
}

export function renderCostDetails({ bops, labor, isAdmin = false }) {
  const common = {
    React, useEffect: () => {},
    useLanguage: () => ({ t: value => value }),
    useAuth: () => ({ isAdmin }), formatEuro,
  };
  const states = ['26/27', bops.annualData, false, '', bops.updatedAt || null];
  let index = 0;
  const BOps = loadFinanceParser('BOpsCostDashboard', '__END_OF_FILE__', 'BOpsCostDashboard', {
    ...common, useState: () => [states[index++], () => {}],
  });
  const Labor = loadFinanceParser('LaborCostDashboard', '__END_OF_FILE__', 'LaborCostDashboard', common);
  return {
    bops: renderToStaticMarkup(React.createElement(BOps)),
    labor: renderToStaticMarkup(React.createElement(Labor, { financials: labor })),
  };
}

export function renderCostVerticals({ costs, bops, labor, periods, revenue = { gameday: 0, sponsorship: 0, merchandising: 0, ebp: 0 },
  bopsRevenue = 0, venueRevenue = 0, vbPnl = { revenueSections: [], cosSections: [], sga: [] }, error = '' }) {
  const states = [costs, bopsRevenue, venueRevenue, revenue, vbPnl, error, false, periods,
    bops.data.find(row => row.season === '26/27').totalBops, labor.data.totals.total];
  let index = 0;
  const Component = loadFinanceParser('VerticalsPnL', '__END_OF_FILE__', 'VerticalsPnL', {
    React, useState: () => [states[index++], () => {}], useEffect: () => {},
    useTheme: () => ({ theme: 'light', toggleTheme: () => {} }),
    useLanguage: () => ({ language: 'en', t: value => value, toggleLanguage: () => {} }),
    costCenterTotals, financePeriodLabel, formatEuro, PV_LOGO_URL: '',
  });
  return renderToStaticMarkup(React.createElement(Component, { onBackToLanding: () => {} }));
}
