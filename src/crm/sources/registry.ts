import type { CRMSourceId } from '../types';

/**
 * Every CRM source, live or planned. The page draws one chip per entry; the server builds
 * the unified database from the live ones the user may see.
 *
 * Adding a source: see "CRM (unified)" in replit.md — add an entry here, an adapter file next to
 * this one that returns CRMSourceData, a loader in the registerCRMUnifiedRoutes call (server/index.ts), and its permission.
 */
export interface CRMSourceDef {
  id: CRMSourceId;
  label: string;
  /** Hex colour used for chips, badges and bars. */
  color: string;
  status: 'live' | 'coming';
  /** Page permission that grants the source (admin and full access see every live source). */
  permission: 'ticketing' | 'merchandising' | 'sponsorship' | 'gameday' | null;
}

export const CRM_SOURCES: CRMSourceDef[] = [
  { id: 'ticketing', label: 'Ticketing', color: '#2563eb', status: 'live', permission: 'ticketing' },
  { id: 'merchandising', label: 'Merchandising', color: '#ea580c', status: 'live', permission: 'merchandising' },
  { id: 'membership', label: 'Membership', color: '#0d9488', status: 'live', permission: 'ticketing' },
  { id: 'schoolCup', label: 'School Cup', color: '#8751cc', status: 'live', permission: null },
  { id: 'sponsorship', label: 'Sponsorship', color: '#be185d', status: 'live', permission: 'sponsorship' },
  { id: 'hospitality', label: 'Hospitality', color: '#036b86', status: 'live', permission: 'gameday' },
  { id: 'fnb', label: 'Food & Beverage', color: '#9ca3af', status: 'coming', permission: null },
  { id: 'tv', label: 'TV', color: '#9ca3af', status: 'coming', permission: null },
];

export const sourceDef = (id: string) => CRM_SOURCES.find(s => s.id === id);
