// Retrouver quelqu'un par son nom, comme on l'écrit : « NOM Prénom » ou « Prénom NOM », sans accents, avec ou sans tirets, le début des mots suffit.
export const plainName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint').trim();
const words = (s: string) => plainName(s).split(' ').filter(Boolean);

/** Tous les mots tapés se retrouvent dans le nom, chacun au début d'un mot différent, dans n'importe quel ordre. */
export function matchesName(name: string, query: string): boolean {
  const left = words(name);
  // Les mots les plus longs d'abord : « Jean Je » ne doit pas consommer « Jean » avec « Je ».
  return words(query).sort((a, b) => b.length - a.length).every((q) => {
    const i = left.findIndex((w) => w.startsWith(q));
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
}

/** Même nom, quel que soit l'ordre des mots : « MOREAU Léa » et « Léa Moreau ». */
export const sameName = (a: string, b: string) => { const k = (s: string) => words(s).sort().join(' '); return k(a) !== '' && k(a) === k(b); };
