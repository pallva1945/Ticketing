import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

export type FinanceAccess = 'loading' | 'allowed' | 'denied';
type Known = Exclude<FinanceAccess, 'loading'>;

// Last answer for the signed-in user, in memory only. It only decides whether the card
// and route are drawn; every Finance API request is still checked on the server.
let cached: { email: string; state: Known } | null = null;
let inflight: { email: string; promise: Promise<Known> } | null = null;

function check(email: string) {
  if (inflight?.email === email) return inflight.promise;
  const promise = fetch('/api/finance/access', { credentials: 'include', cache: 'no-store' })
    .then((res): Known => (res.ok ? 'allowed' : 'denied'))
    .catch((): Known => 'denied')
    .then(state => { cached = { email, state }; return state; })
    .finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { email, promise };
  return promise;
}

/** Start the check early (e.g. on the hub) so the Financial Center opens with its final layout. */
export function prefetchFinanceAccess(email: string | null | undefined) {
  if (email && cached?.email !== email) void check(email);
}

/**
 * Asks the server (explicit `finance` permission in the database) whether the current
 * user may see Finance. Role, access level and the token's permission list are ignored.
 */
export function useFinanceAccess(): FinanceAccess {
  const key = useAuth().userEmail ?? '';
  const [state, setState] = useState<FinanceAccess>(cached?.email === key ? cached.state : 'loading');
  useEffect(() => {
    let cancelled = false;
    setState(cached?.email === key ? cached.state : 'loading');
    check(key).then(s => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, [key]);
  return state;
}
