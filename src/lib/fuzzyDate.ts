// Côté interface : extraction de l'année d'une date généalogique saisie librement
// (« 12 juin 1987 », « vers 1950 », « entre 1940 et 1945 », « 1987-06-12 », « 12/06/1987 »…).
// Le calcul complet (intervalles, GEDCOM) est fait côté base : voir fuzzyDate.cjs.
export function yearOf(text?: string | null): number | null {
  if (!text) return null;
  const m = String(text).match(/\b(\d{4})\b/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1 && y <= 2999 ? y : null;
}

/** Année d'une personne : celle calculée par la base (tous calendriers), sinon lue dans le texte saisi. */
export function yearOfPerson(p: { birthDate?: string; deathDate?: string; birthYear?: number; deathYear?: number } | null | undefined, kind: 'birth' | 'death'): number | null {
  if (!p) return null;
  const known = kind === 'birth' ? p.birthYear : p.deathYear;
  return known ?? yearOf(kind === 'birth' ? p.birthDate : p.deathDate);
}
