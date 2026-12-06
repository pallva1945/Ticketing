import { useEffect, useState } from 'react';

export type BookkeepingAccess = 'loading' | 'allowed' | 'denied';

/**
 * Asks the server (which checks the explicit permission in the database) whether
 * the current user may see Bookkeeping. Role, access level and the session token's
 * permission list are deliberately ignored here.
 */
export function useBookkeepingAccess(enabled = true): BookkeepingAccess {
  const [state, setState] = useState<BookkeepingAccess>(enabled ? 'loading' : 'denied');
  useEffect(() => {
    if (!enabled) { setState('denied'); return; }
    let cancelled = false;
    fetch('/api/bookkeeping/access', { credentials: 'include', cache: 'no-store' })
      .then(res => { if (!cancelled) setState(res.ok ? 'allowed' : 'denied'); })
      .catch(() => { if (!cancelled) setState('denied'); });
    return () => { cancelled = true; };
  }, [enabled]);
  return state;
}
