import { getBigQueryClient } from '../src/services/bigQueryService.js';
import type { sheets_v4 } from 'googleapis';
import { getUncachableGoogleSheetClient } from './googleSheets.js';
import type { VenueEvent } from '../src/utils/venueEvents.js';

const spreadsheetId = '1FD8X5-K6qdzgR3dOr8vVOYSLtA9KIMQoXMFWXIij6P8';

function yellow(cell: sheets_v4.Schema$CellData) {
  const bg = cell.effectiveFormat?.backgroundColor;
  return !!bg && (bg.red ?? 0) >= .95 && (bg.green ?? 0) >= .9 && (bg.blue ?? 0) < .8;
}

export function parseEvents(rows: sheets_v4.Schema$RowData[]): VenueEvent[] {
  const columns = rows[0]?.values?.map(c => c.formattedValue?.trim().toLowerCase()) ?? [];
  const fields = ['season','event_date','length (days)','stream','event_name','venue','revenue_net','status'];
  if (!fields.every(field => columns.includes(field))) throw Error('Unexpected Events columns');
  const result: VenueEvent[] = [];
  for (const {values} of rows.slice(1)) {
    if (!values?.length) continue;
    const get = (key: string) => values[columns.indexOf(key)];
    const text = (key: string) => get(key)?.formattedValue?.trim() ?? '';
    // Check the row highlighting, not isolated cells marked for editing.
    if (['season','event_date','event_name','venue'].filter(key => yellow(get(key) ?? {})).length >= 2) continue;
    if (text('season') !== '26/27') continue;
    const serial = get('event_date')?.effectiveValue?.numberValue;
    if (serial == null) throw Error('Invalid event date');
    const date = new Date((Math.floor(serial) - 25569)*86400000).toISOString().slice(0,10);
    if (date < '2026-07-01' || date >= '2027-07-01') continue;
    const number = (key: string) => {
      const n = get(key)?.effectiveValue?.numberValue;
      if (n == null && text(key)) throw Error('Invalid event value');
      return n ?? null;
    };
    result.push({ date, name:text('event_name'), venue:text('venue'), type:text('stream'),
      status:text('status'), days:number('length (days)'), revenue:number('revenue_net') });
  }
  return result.sort((a,b) => a.date.localeCompare(b.date));
}

export async function readVenueEvents() {
  const sheets = await getUncachableGoogleSheetClient();
  const {data} = await sheets.spreadsheets.get({spreadsheetId, ranges:["'Events'!A:S"],
    fields:'sheets(data(rowData(values(formattedValue,effectiveValue(numberValue),effectiveFormat(backgroundColor)))))'
  }, {timeout:15000});
  return parseEvents(data.sheets?.[0]?.data?.[0]?.rowData ?? []);
}

async function readArenaGames(): Promise<VenueEvent[]> {
  const [rows] = await getBigQueryClient().query({location:'EU',query:`
    SELECT DISTINCT CAST(Data AS STRING) AS day, Contro, Liga
    FROM \`ticketing-migration.ticketing_migration.gameday_db\`
    WHERE Data BETWEEN '2026-07-01' AND LEAST(CURRENT_DATE('Europe/Rome'), DATE '2027-06-30')
      AND Game_ID IS NOT NULL AND TRIM(Contro) != ''`});
  return rows.map(r => ({date:r.day, name:`PV – ${r.Contro} (${r.Liga})`, venue:'Arena',
    type:'Game', days:1, revenue:null, status:'—'}));
}

let cached: {events:VenueEvent[], at:number} | undefined;
let pending: Promise<{events:VenueEvent[], at:number}> | undefined;
export function venueSnapshot() {
  if (cached && Date.now() - cached.at < 60_000) return cached;
  return pending ??= Promise.all([readVenueEvents(), readArenaGames()])
    .then(([entries, games]) => cached = {events:[...entries,...games], at:Date.now()})
    .finally(() => { pending = undefined; });
}
