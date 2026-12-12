import React, { useEffect, useState } from 'react';
import { CRMView } from '../CRMView';
import { useLanguage } from '../../contexts/LanguageContext';
import { assertCompleteCRMResponse } from '../../utils/crmResponse';
import { convertBigQueryToCRMData, convertBigQueryToGameData, processSponsorData } from '../../utils/dataProcessor';
import type { BigQueryTicketingRow } from '../../utils/dataProcessor';

type CRMViewProps = React.ComponentProps<typeof CRMView>;

/**
 * The Ticketing CRM (unchanged CRMView), loaded only when the tab opens. Same feeds as the
 * Revenue Center used: /api/crm/bigquery (stats, then full rows), /api/ticketing (games) and
 * /api/sponsorship/bigquery (sponsors).
 */
export const TicketingCRMTab: React.FC = () => {
  const { t } = useLanguage();
  const [stats, setStats] = useState<CRMViewProps['serverStats']>(null);
  const [rows, setRows] = useState<CRMViewProps['data']>([]);
  const [games, setGames] = useState<NonNullable<CRMViewProps['games']>>([]);
  const [sponsors, setSponsors] = useState<NonNullable<CRMViewProps['sponsorData']>>([]);
  const [loading, setLoading] = useState(true);
  const [loadingSearch, setLoadingSearch] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/crm/bigquery', { credentials: 'include' });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body) throw new Error(res.status === 403 ? 'forbidden' : 'unavailable');
        assertCompleteCRMResponse(body);
        if (!cancelled) { setStats({ all: body.stats, fixed: body.fixedStats, flexible: body.flexibleStats }); setLoading(false); }
      } catch (e: any) {
        if (!cancelled) { setError(e?.message === 'forbidden' ? t('You do not have access to Ticketing.') : t('Ticketing CRM data unavailable.')); setLoading(false); setLoadingSearch(false); }
        return;
      }
      const [full, ticketing, sponsorship] = await Promise.all([
        fetch('/api/crm/bigquery?full=true', { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch('/api/ticketing', { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch('/api/sponsorship/bigquery', { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null),
      ]);
      if (cancelled) return;
      try {
        if (full) {
          assertCompleteCRMResponse(full, true);
          if (full.success && full.rawRows) {
            setRows(convertBigQueryToCRMData(full.rawRows));
            setStats({ all: full.stats, fixed: full.fixedStats, flexible: full.flexibleStats });
          }
        }
      } catch { /* search stays on the server stats */ }
      if (ticketing?.success && Array.isArray(ticketing.data)) {
        const gameData = convertBigQueryToGameData(ticketing.data as BigQueryTicketingRow[], ticketing.rawRows);
        setGames(gameData.map(g => ({ id: g.id, opponent: g.opponent, date: g.date, season: g.season })));
      }
      if (sponsorship?.success && sponsorship.csvContent) setSponsors(processSponsorData(sponsorship.csvContent));
      setLoadingSearch(false);
    })();
    return () => { cancelled = true; };
  }, []);

  if (error) return <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-4 text-sm text-amber-800 dark:text-amber-300">{error}</div>;
  return <CRMView data={rows} sponsorData={sponsors} isLoading={loading} isLoadingSearch={loadingSearch} serverStats={stats} games={games} viewMode="total" />;
};
