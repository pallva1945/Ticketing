import { useEffect, useState } from 'react';
import type { CorpVerticalsPayload, CorpVerticalsState } from '../utils/corpVerticals';

// One shared request for every screen; refreshCorpVerticals() re-reads the books.
let current: CorpVerticalsState = { status: 'loading' };
let pending: Promise<void> | null = null;
const listeners = new Set<(state: CorpVerticalsState) => void>();

function publish(state: CorpVerticalsState) {
  current = state;
  listeners.forEach(listener => listener(state));
}

function load(refresh = false): Promise<void> {
  if (pending && !refresh) return pending;
  const request = fetch(`/api/corp/verticals${refresh ? '?refresh=1' : ''}`)
    .then(async response => {
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.success) throw new Error(body?.message || `HTTP ${response.status}`);
      publish({ status: 'ok', data: body as CorpVerticalsPayload });
    })
    .catch((error: Error) => publish({ status: 'error', message: error.message || 'The management books could not be read.' }))
    .finally(() => { if (pending === request) pending = null; });
  pending = request;
  return request;
}

export function refreshCorpVerticals() {
  return load(true);
}

export function useCorpVerticals(): CorpVerticalsState {
  const [state, setState] = useState(current);
  useEffect(() => {
    listeners.add(setState);
    setState(current);
    if (current.status !== 'ok' && !pending) void load();
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}
