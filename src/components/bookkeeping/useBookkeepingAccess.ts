import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

export type BookkeepingAccess = 'loading' | 'allowed' | 'denied';
type Known = Exclude<BookkeepingAccess, 'loading'>;

// Last answer for the signed-in user, kept in memory only (never persisted), so going
// back to a page does not re-show the "loading" layout. It only decides whether the
// card is drawn; every Bookkeeping API request is still checked on the server.
let cached: { email: string; state: Known } | null = null;
let inflight: { email: string; promise: Promise<Known> } | null = null;

function check(email: string) {
  if (inflight?.email === email) return inflight.promise;
  const promise = fetch('/api/bookkeeping/access', { credentials: 'include', cache: 'no-store' })
    .then((res): Known => (res.ok ? 'allowed' : 'denied'))
    .catch((): Known => 'denied')
    .then(state => {
      cached = { email, state };
      return state;
    })
    .finally(() => { if (inflight?.promise === promise) inflight = null; });
  inflight = { email, promise };
  return promise;
}

/** Start the check early (e.g. on the hub) so the Financial Center opens with its final layout. */
export function prefetchBookkeepingAccess(email: string | null | undefined) {
  if (email && cached?.email !== email) void check(email);
}

/**
 * Asks the server (which checks the explicit permission in the database) whether
 * the current user may see Bookkeeping. Role, access level and the session token's
 * permission list are deliberately ignored here.
 */
export function useBookkeepingAccess(enabled = true): BookkeepingAccess {
  // Pages are only shown once signed in, so the email is known; '' just guards against a stall.
  const key = useAuth().userEmail ?? '';
  const known = enabled && cached?.email === key ? cached.state : null;
  const [state, setState] = useState<BookkeepingAccess>(!enabled ? 'denied' : known ?? 'loading');
  useEffect(() => {
    if (!enabled) { setState('denied'); return; }
    let cancelled = false;
    setState(cached?.email === key ? cached.state : 'loading');
    // Always re-validate; a revoked permission hides the card on the next answer.
    check(key).then(s => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, [enabled, key]);
  return state;
}
