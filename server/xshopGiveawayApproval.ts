import type { XShopOrderNote } from './xshopOrderNotes';

// Only confirmed people. Never infer authority from a title, department or prefix.
export const approvers = [
  { initials: 'ZS', name: 'Zach Sogolow', elt: true },
  { initials: 'MH', name: 'Max Horowitz', elt: true },
  { initials: 'MZ', name: 'Marco Zamberletti', elt: true },
  { initials: 'FB', name: 'Federico Bellotto', elt: true, aliases: ['Fede'] },
  { initials: 'LS', name: 'Luis Scola', elt: true },
];
const normalize = (s: string) => s.replace(/[.\s]/g, '').toUpperCase();
const byAlias = new Map(
  approvers.flatMap(person =>
    [person.initials, person.name, ...person.name.split(' '), ...(person.aliases ?? [])]
      .map(alias => [normalize(alias), person] as const)),
);
// Recognition does not grant approval rights. Only the five entries above can approve.
function signatureLabel(raw: string): string {
  const key = normalize(raw);
  const member = byAlias.get(key);
  if (member) return member.name;
  if (key === 'RD' || key === 'RAFFAELA' || key === 'RAFFAELA(RD)') return 'Raffaela (RD)';
  if (key === 'X') return 'X (firma no válida)';
  if (key === 'GIVEAWAY') return 'Giveaway (firma no válida)';
  // Preserve an unlisted full name for review, but never infer a person from a lone word.
  return /^[\p{L}'-]{2,}(?:\s+[\p{L}'-]{2,})+$/u.test(raw) ? raw : 'Firma no válida';
}
export function approval(notes: XShopOrderNote[]) {
  // In timestamp order, the latest explicit tag corrects earlier entries.
  let reason: string | null = null,
    raw: string | null = null;
  for (const { text } of notes) {
    const parts = text.split(/(?:^|[\s,;|]+)(AUT|MOT|DET|DIP)\b\.?\s*(?:[:–-]\s*|\s+)/i);
    for (let i = 1; i < parts.length; i += 2) {
      const value = parts[i + 1]?.trim() || null;
      if (parts[i].toUpperCase() === 'MOT') reason = value;
      if (parts[i].toUpperCase() === 'AUT') raw = value;
    }
  }
  const person = raw ? byAlias.get(normalize(raw)) : undefined;
  const name = raw ? signatureLabel(raw) : null;
  const elt = raw ? person?.elt === true : null;
  return {
    reason,
    authorized_by_raw: raw,
    authorized_by_name: name,
    authorized_by_is_elt: elt,
    status: raw && !elt ? 'outside' : !reason || !raw ? 'missing' : 'approved',
  } as const;
}
