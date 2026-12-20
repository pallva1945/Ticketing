import geometry from '../../public/seatmap/seats.json';
import exclusions from '../../public/seatmap/nonsellable.json';
import { TicketZone } from '../types';

// Luis maintains the explicit labels in nonsellable.json, also read by the iframe.
export const nonSellableSeats: ReadonlySet<string> = new Set(exclusions.labels);
const zones = new Map<string, TicketZone>([
  ['Trib G', TicketZone.TRIB_G], ['Trib S', TicketZone.TRIB_S],
  ['Par O', TicketZone.PAR_O], ['Par E', TicketZone.PAR_E], ['Par Ex', TicketZone.PAR_EX],
  ['Courtside', TicketZone.COURTSIDE], ['Gall G', TicketZone.GALL_G], ['Gall S', TicketZone.GALL_S],
  ['Curva', TicketZone.CURVA], ['Ospiti', TicketZone.OSPITI], ['Skyboxes', TicketZone.SKYBOX],
]);

export function seatLabel([, , sector, row, number]: (string | number)[]) {
  const prefix = /^SKYBOX|^DIVANETTI/.test(String(sector)) ? 'Settore ' : '';
  return `${prefix}${sector}${row ? ` Fila ${row}` : ''} Posto ${number}`;
}

function zoneCapacities() {
  const totals = Object.fromEntries(Object.values(TicketZone).map(zone => [zone, 0])) as Record<TicketZone, number>;
  const seen = new Set<string>();
  for (const seat of geometry) {
    const label = seatLabel(seat);
    if (seen.has(label)) throw new Error(`Duplicate arena seat: ${label}`);
    seen.add(label);
    if (nonSellableSeats.has(label)) continue;
    const zone = zones.get(String(seat[5]));
    if (!zone) throw new Error(`Unmapped sellable zone: ${seat[5]} (${label})`);
    totals[zone]++;
  }
  for (const label of nonSellableSeats) {
    if (!seen.has(label)) throw new Error(`Unknown non-sellable seat: ${label}`);
  }
  return totals;
}

export const sellableByZone = zoneCapacities();
export const sellableCapacity = Object.values(sellableByZone).reduce((sum, n) => sum + n, 0);
