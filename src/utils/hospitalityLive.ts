export const rooms = ['Skybox', 'Panorama', 'VIP Lounge', 'Corporate'] as const;
export type Room = (typeof rooms)[number];
export type PresenceStatus = 'in' | 'arena' | 'absent';
export type SeatPresence = {
  source: 'premium' | 'tickets';
  uid: string;
  seat: string;
  status: PresenceStatus;
  arrival: string | null;
  room: Room | null;
  since: string | null;
  entries: number;
};
export type LiveGroup = {
  count: number;
  people?: {
    status?: PresenceStatus;
    room?: Room | null;
    uid?: string;
    name: string;
    company: string;
    seat: string;
    enteredAt: string | null;
  }[];
  companies?: { company: string; count: number; byStatus?: Record<PresenceStatus, number> }[];
};
export type LiveGame = { id: string; date: string; name: string };
export type LiveSnapshot = {
  seats?: SeatPresence[];
  games: LiveGame[];
  game: LiveGame | null;
  generatedAt: string;
  lastScanAt: string | null;
  rooms: Record<
    Room,
    LiveGroup & { expected: number; inside: number; listed: LiveGroup; remaining: LiveGroup }
  >;
  arena: LiveGroup;
  notArrived: LiveGroup;
  totals: { inVip: number; inArena: number; notArrived: number; expected: number };
};
