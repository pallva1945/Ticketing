import { useState, useEffect } from 'react';
import { ArrowUpDown, Download, X } from 'lucide-react';
import { usePanel } from './ProgramPanels';
import { useCopy, Panel, input, muted, money, count } from '../fb/shared';
import type { ServiceAccount } from '../../crm/sources/hospitality';
import type { servicePeople } from '../../crm/hospitality';
import { csvCell } from '../../utils/hospitality';
import { foldText } from '../../crm/normalize';

type Open = { open: (id: string) => void };
const url = '/api/crm/unified/companies';
export default function CompaniesTab({ open }: Open) {
  const l = useCopy();
  const { data, failed } = usePanel<{ rows: ServiceAccount[] }>(url);
  const [q, search] = useState(''),
    [filter, select] = useState('');
  const [selected, choose] = useState<ServiceAccount>();
  const [sort, setSort] = useState<{ key: keyof ServiceAccount; desc: boolean }>({
    key: 'n_services',
    desc: true,
  });
  if (failed)
    return (
      <p role="alert" className="rounded-lg bg-amber-50 text-amber-800 p-4">
        {l('Company data unavailable', 'Dati aziendali non disponibili')}
      </p>
    );
  if (!data) return <p>{l('Loading…', 'Caricamento…')}</p>;
  const filters: [string, string, (r: ServiceAccount) => boolean][] = [
    ['all', l('In all three', 'Tutti e tre i servizi'), (r) => r.n_services === 3],
    [
      'noPass',
      l('Sponsor without hospitality', 'Sponsor senza hospitality'),
      (r) => r.is_sponsor && !r.in_hospitality,
    ],
    [
      'noContract',
      l('Hospitality without sponsor contract (26/27)', 'Hospitality senza contratto sponsor (26/27)'),
      (r) => r.in_hospitality && !r.sponsor_2627,
    ],
    [
      'prospect',
      l('Ticketing company not sponsor', 'Azienda ticketing non sponsor'),
      (r) => r.in_ticketing && !r.is_sponsor,
    ],
  ];
  const predicate = filters.find(([key]) => key === filter)?.[2];
  const rows = data.rows
    .filter(
      (r) =>
        (!predicate || predicate(r)) && foldText([r.account_name, r.sector].join(' ')).includes(foldText(q)),
    )
    .sort((a, b) => {
      const x = a[sort.key],
        y = b[sort.key];
      const compare =
        x == null || y == null
          ? (x == null ? 0 : 1) - (y == null ? 0 : 1)
          : typeof x === 'string'
            ? x.localeCompare(String(y), 'it')
            : Number(x) - Number(y);
      return compare * (sort.desc ? -1 : 1) || a.account_name.localeCompare(b.account_name);
    });
  const columns: [keyof ServiceAccount, string][] = [
    ['account_name', l('Account', 'Azienda')],
    ['n_services', l('Services', 'Servizi')],
    ['is_sponsor', 'Sponsor'],
    ['sponsor_2627', 'Sponsor 26/27'],
    ['sponsorship_value_2627', l('Contract 26/27', 'Contratto 26/27')],
    ['ticket_net', l('Ticket net', 'Netto ticketing')],
    ['hospitality_value', l('Hospitality value', 'Valore hospitality')],
    ['ticket_rows', l('Seat records', 'Posti')],
    ['corp_rows', l('Corporate rows', 'Posti corporate')],
    ['free_rows', l('Free rows', 'Posti gratuiti')],
    ['hospitality_passes', 'Pass'],
    ['hospitality_paid_passes', l('Paid passes', 'Pass a pagamento')],
    ['hospitality_giveaway_passes', l('Giveaways', 'Omaggi')],
    ['hospitality_guests', l('Guests', 'Ospiti')],
    ['hospitality_games', l('Games', 'Partite')],
    ['sector', l('Sector', 'Settore')],
  ];
  const cell = (r: ServiceAccount, key: keyof ServiceAccount, csv = false) => {
    const v = r[key];
    if (v == null) return csv ? '' : '—';
    if (typeof v === 'boolean') return v ? l('Yes', 'Sì') : 'No';
    if (csv || typeof v === 'string') return v;
    return ['sponsorship_value_2627', 'ticket_net', 'hospitality_value'].includes(key) ? money(v) : count(v);
  };
  function download() {
    const lines = [
      columns.map(([, label]) => label),
      ...rows.map((r) => columns.map(([k]) => cell(r, k, true))),
    ].map((row) => row.map(csvCell).join(';'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
    );
    a.download = 'crm-companies.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Panel
      title={`${l('Companies across services', 'Aziende per servizio')} · ${rows.length}`}
      note={l(
        'Corporate tickets and hospitality for sponsors are part of their contract. Do not add the three amounts.',
        'I biglietti corporate e l’hospitality degli sponsor fanno parte del contratto. Non sommare i tre importi.',
      )}
    >
      <div className="px-5 pb-4 flex gap-3 flex-wrap">
        <input
          type="search"
          aria-label={l('Search companies', 'Cerca aziende')}
          className={input}
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder={l('Company or sector', 'Azienda o settore')}
        />
        <select
          aria-label={l('Services', 'Servizi')}
          className={`${input} max-w-full`}
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">{l('All companies', 'Tutte le aziende')}</option>
          {filters.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button
          className={`${input} inline-flex items-center gap-2`}
          disabled={!rows.length}
          onClick={download}
        >
          <Download size={15} />
          CSV
        </button>
      </div>
      <div className="overflow-auto max-h-[65vh]">
        <table className="w-full text-sm text-right tabular-nums whitespace-nowrap">
          <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-800">
            <tr>
              {columns.map(([key, label], i) => (
                <th
                  key={key}
                  className={`p-3 text-xs ${i ? '' : 'sticky left-0 bg-gray-50 dark:bg-gray-800 text-left'}`}
                  aria-sort={sort.key !== key ? 'none' : sort.desc ? 'descending' : 'ascending'}
                >
                  <button
                    onClick={() =>
                      setSort({ key, desc: sort.key === key ? !sort.desc : key !== 'account_name' })
                    }
                    className="inline-flex items-center gap-1"
                  >
                    {label}
                    {sort.key === key ? sort.desc ? '↓' : '↑' : <ArrowUpDown size={12} />}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.account_key}
                onClick={() => choose(r)}
                className="border-t border-gray-100 dark:border-gray-700 hover:bg-teal-50 dark:hover:bg-teal-950 cursor-pointer"
              >
                {columns.map(([key], i) => (
                  <td
                    key={key}
                    className={i ? 'p-3' : 'p-3 text-left sticky left-0 bg-white dark:bg-gray-800'}
                  >
                    {i ? (
                      cell(r, key)
                    ) : (
                      <button
                        className="block max-w-[14rem] truncate font-semibold text-teal-700 dark:text-teal-300"
                        title={r.account_name}
                      >
                        {r.account_name}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-5">{l('No matching companies', 'Nessuna azienda trovata')}</p>}
      </div>
      {selected && (
        <Company key={selected.account_key} account={selected} close={() => choose(undefined)} open={open} />
      )}
    </Panel>
  );
}
function Company({ account, close, open }: Open & { account: ServiceAccount; close: () => void }) {
  const l = useCopy();
  const { data, failed } = usePanel<ReturnType<typeof servicePeople>>(
    `${url}?company=${encodeURIComponent(account.account_key)}`,
  );
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [close]);
  const sections = {
    contacts: l('Sponsor contacts', 'Contatti sponsor'),
    employees: l('Employees', 'Dipendenti'),
    users: l('Ticketing contacts', 'Contatti ticketing'),
    guests: l('Hospitality guests', 'Ospiti hospitality'),
  };
  return (
    <div className="fixed inset-0 z-[90] bg-black/40 flex justify-end" onClick={close}>
      <aside
        role="dialog"
        aria-label={account.account_name}
        aria-modal="true"
        className="w-full max-w-xl p-6 space-y-5 overflow-auto bg-white dark:bg-gray-950"
        onClick={(e) => e.stopPropagation()}
      >
        <button aria-label={l('Close', 'Chiudi')} className="float-right" onClick={close}>
          <X />
        </button>
        <h2 className="text-xl font-bold">{account.account_name}</h2>
        {failed ? (
          <p role="alert">{l('Data unavailable', 'Dati non disponibili')}</p>
        ) : !data ? (
          '…'
        ) : (
          (Object.keys(sections) as (keyof typeof sections)[]).map((k) => (
            <section key={k}>
              <h3 className="font-semibold mb-2">
                {sections[k]} · {data[k].length}
              </h3>
              {data[k].map((p) => (
                <button
                  key={p.id}
                  className="block w-full text-left py-2 border-t dark:border-gray-800 hover:text-teal-600"
                  onClick={() => {
                    close();
                    open(p.id);
                  }}
                >
                  {p.name} <span className={muted}>{p.email}</span>
                </button>
              ))}
            </section>
          ))
        )}
      </aside>
    </div>
  );
}
