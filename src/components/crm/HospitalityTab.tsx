import { ArrowUpRight } from 'lucide-react';
import { usePanel } from './ProgramPanels';
import { useCopy, Panel, Table, money, count, card, muted } from '../fb/shared';
import type { hospitalitySummary } from '../../crm/hospitality';

export default function HospitalityTab() {
  const { data, failed } = usePanel<ReturnType<typeof hospitalitySummary>>('/api/crm/unified/hospitality');
  const l = useCopy();
  if (failed)
    return (
      <p role="alert" className="p-4 bg-amber-50 text-amber-800 rounded-lg">
        {l('Hospitality unavailable', 'Hospitality non disponibile')}
      </p>
    );
  if (!data) return <p>{l('Loading…', 'Caricamento…')}</p>;
  const guests = l('Guests', 'Ospiti'),
    paid = l('Paid', 'A pagamento'),
    revenue = l('Revenue', 'Ricavi');
  const stats = [
    [guests, count(data.guests)],
    ['Pass', count(data.passes)],
    [paid, count(data.paid)],
    [l('Giveaways', 'Omaggi'), count(data.giveaways)],
    [revenue, money(data.revenue)],
  ];
  const overlap = [
    [l('Ticket buyers', 'Acquirenti di biglietti'), data.buyers],
    [l('Members', 'Membri'), data.members],
    [l('Shop customers', 'Clienti dello shop'), data.shoppers],
  ] as const;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-xl">Hospitality · 2026/27</h2>
        <a
          href="#revenue"
          onClick={() => {
            localStorage.setItem('activeModule', 'gameday');
            localStorage.setItem('gameday-active-tab', 'hospitality');
            localStorage.setItem('activeTab', 'dashboard');
          }}
          className="inline-flex gap-1 items-center text-sm font-semibold text-teal-700 dark:text-teal-300"
        >
          GameDay → Hospitality <ArrowUpRight size={16} />
        </a>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {stats.map(([title, n]) => (
          <div key={title} className={`${card} p-4`}>
            <div className={muted}>{title}</div>
            <div className="text-xl font-bold tabular-nums mt-1">{n}</div>
          </div>
        ))}
      </div>
      <Panel
        title={l('Guests across services', 'Ospiti per servizio')}
        note={
          l(
            'Unified CRM identities · visible sources only. Hospitality register: ',
            'Identità CRM unificate · solo fonti visibili. Registro hospitality: ',
          ) + count(data.referenceGuests)
        }
      >
        <div className="grid sm:grid-cols-3 gap-5 px-5 pb-5">
          {overlap
            .filter(([, v]) => v !== null)
            .map(([label, n]) => (
              <div key={label}>
                <div className="flex justify-between text-sm mb-2">
                  <span>{label}</span>
                  <strong>{count(n)}</strong>
                </div>
                <div className="bg-gray-100 dark:bg-gray-700 rounded h-2">
                  <div
                    className="bg-cyan-700 rounded h-2"
                    style={{ width: `${data.guests ? (100 * n!) / data.guests : 0}%` }}
                  />
                </div>
              </div>
            ))}
          {overlap.every(([, v]) => v === null) && (
            <p className={muted}>
              {l('No other customer sources visible', 'Nessun’altra fonte clienti visibile')}
            </p>
          )}
        </div>
      </Panel>
      <Panel
        title={`${l('Top companies', 'Principali aziende')} · ${count(data.companies.length)}`}
        note={l(
          'By hospitality value · guest counts from the hospitality register',
          'Per valore hospitality · numero di ospiti dal registro hospitality',
        )}
      >
        <Table
          heads={[
            l('Company', 'Azienda'),
            guests,
            l('Games', 'Partite'),
            'Pass',
            paid,
            l('Areas', 'Aree'),
            revenue,
          ]}
          rows={data.companies.map((a) => [
            a.name,
            count(a.guests),
            count(a.games),
            count(a.passes),
            count(a.paid),
            a.areas,
            money(a.revenue),
          ])}
        />
      </Panel>
    </div>
  );
}
