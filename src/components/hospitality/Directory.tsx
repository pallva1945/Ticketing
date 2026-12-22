import { useState } from 'react';
import { ArrowUpDown, Download, Search } from 'lucide-react';
import { csvCell, type HospitalityData } from '../../utils/hospitality';
import { count, input, money, muted, Panel, useCopy } from '../fb/shared';

type Cell = string | number;
function Directory({
  title,
  headers,
  rows,
  file,
  moneyIndex,
}: {
  title: string;
  headers: string[];
  rows: Cell[][];
  file: string;
  moneyIndex: number;
}) {
  const l = useCopy();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ index: moneyIndex, desc: true });
  const filtered = rows
    .filter((row) => row.some((v) => String(v).toLowerCase().includes(search.trim().toLowerCase())))
    .sort((a, b) => {
      const x = a[sort.index],
        y = b[sort.index];
      return (
        (sort.desc ? -1 : 1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'it', { numeric: true }))
      );
    });
  function download() {
    const csv = [headers, ...filtered].map((row) => row.map(csvCell).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `hospitality-${file}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Panel
      title={`${title} · ${count(filtered.length)}`}
      action={
        <div className="flex gap-2 flex-wrap">
          <label className="relative">
            <Search size={15} className="absolute left-3 top-3 text-gray-400" />
            <input
              type="search"
              className={`${input} pl-9 w-48`}
              aria-label={`${l('Search', 'Cerca')} ${title}`}
              placeholder={l('Search…', 'Cerca…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button
            disabled={!filtered.length}
            className={`${input} flex items-center gap-2 disabled:opacity-40`}
            onClick={download}
          >
            <Download size={15} />
            CSV
          </button>
        </div>
      }
    >
      <div className="overflow-auto max-h-[460px] rounded-b-xl">
        <table className="w-full text-sm tabular-nums whitespace-nowrap text-right">
          <thead className="sticky top-0 bg-gray-50 dark:bg-gray-900">
            <tr>
              {headers.map((label, i) => (
                <th
                  key={label}
                  aria-sort={sort.index !== i ? 'none' : sort.desc ? 'descending' : 'ascending'}
                  className={`px-4 py-3 first:text-left ${muted}`}
                >
                  <button
                    className="inline-flex items-center gap-1"
                    onClick={() =>
                      setSort({ index: i, desc: i === sort.index ? !sort.desc : typeof rows[0]?.[i] === 'number' })
                    }
                  >
                    {label}
                    {sort.index === i ? sort.desc ? '↓' : '↑' : <ArrowUpDown size={12} />}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((row, i) => (
              <tr
                key={i}
                className="border-t border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40"
              >
                {row.map((v, j) => (
                  <td key={j} className="px-4 py-3 first:text-left first:font-medium">
                    {typeof v === 'number' ? (j === moneyIndex ? money(v) : count(v)) : v || '—'}
                  </td>
                ))}
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td className="p-5 text-center" colSpan={headers.length}>
                  {l('No results', 'Nessun risultato')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
export function Directories({ data: d }: { data: HospitalityData }) {
  const l = useCopy(),
    company = l('Company', 'Azienda'),
    games = l('Games', 'Partite'),
    revenue = l('Revenue', 'Ricavi'),
    areas = l('Areas', 'Aree'),
    guests = l('Guests', 'Ospiti');
  return (
    <>
      <Directory
        title={l('Companies and sponsors', 'Aziende e sponsor')}
        file="companies"
        moneyIndex={5}
        headers={[
          company,
          'Sponsor',
          'Pass',
          l('Paid', 'Paganti'),
          l('Giveaways', 'Omaggi'),
          revenue,
          games,
          guests,
          areas,
        ]}
        rows={d.companies.map((a) => [
          a.company,
          a.sponsor ? l('Yes', 'Sì') : 'No',
          a.passes,
          a.paid,
          a.giveaways,
          a.revenue,
          a.games,
          a.guests,
          a.areas,
        ])}
      />
      {d.guests && (
        <Directory
          title={guests}
          file="guests"
          moneyIndex={6}
          headers={[
            l('Name', 'Nome'),
            company,
            areas,
            l('Sell', 'Vendita'),
            games,
            'Pass',
            l('Value', 'Valore'),
            'Email',
            l('Phone', 'Telefono'),
          ]}
          rows={d.guests.map((g) => [
            g.name,
            g.company,
            g.areas,
            g.sells,
            g.games,
            g.passes,
            g.revenue,
            g.email,
            g.phone,
          ])}
        />
      )}
    </>
  );
}
