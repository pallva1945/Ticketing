import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import type { CRMLiveSourceId } from '../../crm/types';

/** 'loading' while asking; [] = no CRM source visible; otherwise the sources the user may see. */
export type CRMAccess = 'loading' | CRMLiveSourceId[];

// Last answer for the signed-in user, in memory only. It only decides whether the card is drawn;
// every CRM API request is checked again on the server.
let cached: { email: string; sources: CRMLiveSourceId[] } | null = null;
let inflight: { email: string; promise: Promise<CRMLiveSourceId[]> } | null = null;

function check(email: string) {
  if (inflight?.email === email) return inflight.promise;
  const promise = fetch('/api/crm/unified/access', { credentials: 'include', cache: 'no-store' })
    .then(async res => {
      const body = res.ok ? await res.json().catch(() => null) : null;
      return Array.isArray(body?.sources) ? body.sources as CRMLiveSourceId[] : [];
    })
    .catch(() => [] as CRMLiveSourceId[])
    .then(sources => { cached = { email, sources }; return sources; })
    .finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { email, promise };
  return promise;
}

export function useCRMAccess(): CRMAccess {
  const key = useAuth().userEmail ?? '';
  const [state, setState] = useState<CRMAccess>(cached?.email === key ? cached.sources : 'loading');
  useEffect(() => {
    let cancelled = false;
    setState(cached?.email === key ? cached.sources : 'loading');
    check(key).then(s => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, [key]);
  return state;
}
