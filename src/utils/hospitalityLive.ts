export const rooms = ['Skybox', 'Panorama', 'VIP Lounge', 'Corporate'] as const;
export type Room = (typeof rooms)[number];
export type LiveGroup = {
  count: number;
  people?: { uid?: string; name: string; company: string; seat: string; enteredAt: string | null }[];
  companies?: { company: string; count: number }[];
};
export type LiveGame = { id: string; date: string; name: string };
export type LiveSnapshot = {
  seats?: {
    uid: string;
    seat: string;
    status: 'in' | 'arena' | 'absent';
    arrival: string | null;
    room: Room | null;
    since: string | null;
    entries: number;
  }[];
  games: LiveGame[];
  game: LiveGame | null;
  generatedAt: string;
  lastScanAt: string | null;
  rooms: Record<Room, LiveGroup & { expected: number; inside: number }>;
  arena: LiveGroup;
  notArrived: LiveGroup;
  totals: { inVip: number; inArena: number; notArrived: number; expected: number };
};
