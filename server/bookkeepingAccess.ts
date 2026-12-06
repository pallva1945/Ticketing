/**
 * Bookkeeping is the only section that is never implied by role or access level.
 * Only an explicit `bookkeeping` row in user_permissions grants it, and external
 * (invited, password) users can never hold it.
 */
export const BOOKKEEPING_PAGE = 'bookkeeping';
export const BOOKKEEPING_SEED_EMAILS = ['luisscola@pallacanestrovarese.it', 'f.bellotto@pallacanestrovarese.it'];

/** Pages implied by "full" access: everything except the explicit-only section. */
export function impliedPages(allPages: readonly string[]): string[] {
  return allPages.filter(page => page !== BOOKKEEPING_PAGE);
}

/**
 * Resolve the page rows to store for a grant made in the admin panel.
 * `full` grants every implied page; bookkeeping is kept only when explicitly
 * requested and the user is internal.
 */
export function resolveGrantedPages(
  allPages: readonly string[],
  accessLevel: string,
  requested: unknown,
  options: { external: boolean },
): string[] {
  const asked = Array.isArray(requested) ? requested.map(String).filter(page => allPages.includes(page)) : [];
  const base = accessLevel === 'full' ? impliedPages(allPages) : asked.filter(page => page !== BOOKKEEPING_PAGE);
  const explicit = !options.external && asked.includes(BOOKKEEPING_PAGE);
  return [...new Set(explicit ? [...base, BOOKKEEPING_PAGE] : base)];
}

export interface BookkeepingUser { id: number; email: string; name?: string | null; status?: string; expires_at?: string | Date | null; is_external?: boolean; }
export interface BookkeepingAccessDeps {
  authenticateUser: (req: any) => { email?: string } | null;
  getUserByEmail: (email: string) => Promise<BookkeepingUser | null>;
  getUserPermissions: (userId: number) => Promise<string[]>;
}

export type BookkeepingAccessResult =
  | { ok: true; user: BookkeepingUser }
  | { ok: false; status: 401 | 403; message: string };

/** Database-backed check, run on every request (never trusts the token's permission list). */
export async function checkBookkeepingAccess(req: any, deps: BookkeepingAccessDeps): Promise<BookkeepingAccessResult> {
  const session = deps.authenticateUser(req);
  if (!session?.email) return { ok: false, status: 401, message: 'Not authenticated' };
  const user = await deps.getUserByEmail(String(session.email));
  const denied = { ok: false as const, status: 403 as const, message: 'Bookkeeping access required' };
  if (!user || user.status !== 'active' || user.is_external) return denied;
  if (user.expires_at && new Date(user.expires_at) < new Date()) return denied;
  const pages = await deps.getUserPermissions(user.id);
  return pages.includes(BOOKKEEPING_PAGE) ? { ok: true, user } : denied;
}
