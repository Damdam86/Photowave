// Repères historiques français (hors ligne) pour situer une vie dans son époque.
// Volontairement courts et sobres : régimes, guerres, grandes ruptures. Chaque repère : année de début, année de fin éventuelle.

export type HistoryKind = 'regime' | 'war' | 'event';
export interface HistoryFact { from: number; to?: number; label: string; kind: HistoryKind }

export const HISTORY: HistoryFact[] = [
  { from: 1715, to: 1774, label: 'Règne de Louis XV', kind: 'regime' },
  { from: 1774, to: 1792, label: 'Règne de Louis XVI', kind: 'regime' },
  { from: 1789, label: 'Révolution française', kind: 'event' },
  { from: 1792, to: 1804, label: 'Première République', kind: 'regime' },
  { from: 1793, to: 1794, label: 'La Terreur', kind: 'event' },
  { from: 1804, to: 1814, label: 'Premier Empire (Napoléon Ier)', kind: 'regime' },
  { from: 1792, to: 1815, label: 'Guerres de la Révolution et de l’Empire', kind: 'war' },
  { from: 1814, to: 1830, label: 'Restauration (Louis XVIII, Charles X)', kind: 'regime' },
  { from: 1830, to: 1848, label: 'Monarchie de Juillet (Louis-Philippe)', kind: 'regime' },
  { from: 1848, to: 1852, label: 'Deuxième République', kind: 'regime' },
  { from: 1852, to: 1870, label: 'Second Empire (Napoléon III)', kind: 'regime' },
  { from: 1870, to: 1871, label: 'Guerre franco-prussienne ; perte de l’Alsace-Moselle', kind: 'war' },
  { from: 1870, to: 1940, label: 'Troisième République', kind: 'regime' },
  { from: 1892, label: 'Loi sur le travail des enfants et des femmes', kind: 'event' },
  { from: 1905, label: 'Séparation des Églises et de l’État', kind: 'event' },
  { from: 1914, to: 1918, label: 'Première Guerre mondiale', kind: 'war' },
  { from: 1918, to: 1919, label: 'Grippe espagnole', kind: 'event' },
  { from: 1929, to: 1939, label: 'Crise économique des années 30', kind: 'event' },
  { from: 1936, label: 'Front populaire : congés payés', kind: 'event' },
  { from: 1939, to: 1945, label: 'Seconde Guerre mondiale', kind: 'war' },
  { from: 1940, to: 1944, label: 'Occupation ; régime de Vichy', kind: 'regime' },
  { from: 1944, label: 'Libération de la France', kind: 'event' },
  { from: 1944, label: 'Droit de vote des femmes', kind: 'event' },
  { from: 1946, to: 1958, label: 'Quatrième République', kind: 'regime' },
  { from: 1945, to: 1975, label: 'Les Trente Glorieuses', kind: 'event' },
  { from: 1954, to: 1962, label: 'Guerre d’Algérie', kind: 'war' },
  { from: 1958, label: 'Cinquième République', kind: 'regime' },
  { from: 1968, label: 'Mai 68', kind: 'event' },
  { from: 1975, label: 'Loi sur le divorce par consentement mutuel ; loi Veil', kind: 'event' },
  { from: 1981, label: 'Abolition de la peine de mort', kind: 'event' },
  { from: 1989, label: 'Chute du mur de Berlin', kind: 'event' },
  { from: 1999, label: 'Création du PACS', kind: 'event' },
  { from: 2002, label: 'Passage à l’euro', kind: 'event' },
  { from: 2013, label: 'Mariage pour tous', kind: 'event' },
  { from: 2020, to: 2021, label: 'Pandémie de Covid-19', kind: 'event' },
];

/** Repères qui chevauchent l'intervalle [from, to] (inclus), triés par date de début. */
export function historyBetween(from: number, to: number): HistoryFact[] {
  return HISTORY.filter((h) => h.from <= to && (h.to ?? h.from) >= from).sort((a, b) => a.from - b.from);
}

const DAYS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** « mar 14 juil. 1789 » pour une date complète (calendrier grégorien). Null si année/mois/jour invalides. */
export function weekdayLabel(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1583 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${DAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

const FULL_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const deacc = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Jour de la semaine d'une date saisie en toutes lettres ou en chiffres (14 juillet 1789, 14/07/1789, 1789-07-14). Null si la date n'est pas complète. */
export function weekdayOfText(text: string): string | null {
  const t = deacc(text.trim());
  let m = /^(\d{1,2})(?:er)?\s+([a-z]+)\.?\s+(\d{4})$/.exec(t);
  if (m) {
    const idx = FULL_MONTHS.findIndex((x) => deacc(x) === m![2] || deacc(x).slice(0, 4) === m![2] || deacc(x).slice(0, 3) === m![2]);
    return idx >= 0 ? weekdayLabel(+m[3], idx + 1, +m[1]) : null;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return weekdayLabel(+m[3], +m[2], +m[1]);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return m ? weekdayLabel(+m[1], +m[2], +m[3]) : null;
}
