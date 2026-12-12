import type { CRMContact, CRMFlag } from './types';
import { foldText, normalizeEmail } from './normalize';

/**
 * Identity resolution for the unified CRM (server only; contacts carry personal data).
 *
 * Rules:
 *  - Records link on the same e-mail OR the same last name + first name + birth date (union-find).
 *  - An e-mail used by more than SHARED_EMAIL_NAMES distinct full names is shared (family, office):
 *    nobody is merged through it; those records fall back to name + birth date, else name + e-mail,
 *    and the person is flagged "Shared email".
 *  - Companies only link to companies with the same name; they are never people.
 *  - No e-mail and no birth date: grouped by full name inside the same source only, flagged "Low confidence".
 * Names compare accent-, case- and space-insensitively; e-mails lower-case and trimmed; dates ISO.
 */
export const SHARED_EMAIL_NAMES = 3;

export interface ResolvedIdentity {
  id: string;
  type: 'person' | 'company';
  /** Indexes into the input contacts. */
  members: number[];
  flags: CRMFlag[];
}

/** 53-bit string hash (cyrb53), stable across runs and platforms. */
export function stableHash(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, '0');
}

export const fullNameKey = (c: Pick<CRMContact, 'firstName' | 'lastName'>) => {
  const last = foldText(c.lastName), first = foldText(c.firstName);
  return last || first ? `${last}|${first}` : '';
};

export function resolveIdentities(contacts: CRMContact[]): ResolvedIdentity[] {
  const parent = contacts.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb); };

  // Which e-mails are shared by many different people.
  const namesByEmail = new Map<string, Set<string>>();
  contacts.forEach(c => {
    if (c.isCompany) return;
    const email = normalizeEmail(c.email), name = fullNameKey(c);
    if (!email || !name) return;
    if (!namesByEmail.has(email)) namesByEmail.set(email, new Set());
    namesByEmail.get(email)!.add(name);
  });
  const isShared = (email: string) => (namesByEmail.get(email)?.size ?? 0) > SHARED_EMAIL_NAMES;

  const anchors = new Map<string, number>();
  const keysOf: string[][] = contacts.map(() => []);
  const flagsOf: Set<CRMFlag>[] = contacts.map(() => new Set());
  const link = (i: number, key: string) => {
    keysOf[i].push(key);
    const first = anchors.get(key);
    if (first === undefined) anchors.set(key, i); else union(first, i);
  };

  contacts.forEach((c, i) => {
    const email = normalizeEmail(c.email), name = fullNameKey(c), dob = c.dob || '';
    if (c.isCompany) {
      link(i, `co:${foldText(`${c.firstName} ${c.lastName}`)}`);
      return;
    }
    const shared = !!email && isShared(email);
    if (email && !shared) link(i, `e:${email}`);
    if (name && dob) link(i, `nd:${name}|${dob}`);
    if (shared) {
      flagsOf[i].add('shared_email');
      if (name && !dob) link(i, `ne:${name}|${email}`);
    }
    if (!email && !dob) {
      if (name) link(i, `ln:${c.source}:${name}`);
      flagsOf[i].add('low_confidence');
    }
    if (!keysOf[i].length) keysOf[i].push(`solo:${c.source}:${c.ref}`);
  });

  const groups = new Map<number, number[]>();
  contacts.forEach((_, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(i);
  });

  const rank = (key: string) => (key.startsWith('e:') ? 0 : key.startsWith('nd:') ? 1 : key.startsWith('co:') ? 2 : 3);
  const used = new Set<string>();
  const result: ResolvedIdentity[] = [];
  for (const members of groups.values()) {
    // The id comes from the strongest, alphabetically first key, so it survives rebuilds.
    const keys = members.flatMap(i => keysOf[i]).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    let id = stableHash(keys[0]);
    for (let n = 1; used.has(id); n++) id = stableHash(`${keys[0]}#${n}`);
    used.add(id);
    const flags = new Set<CRMFlag>();
    members.forEach(i => flagsOf[i].forEach(f => flags.add(f)));
    result.push({ id, type: contacts[members[0]].isCompany ? 'company' : 'person', members, flags: [...flags] });
  }
  return result;
}
