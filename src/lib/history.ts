import { LANG, tr } from "@/lib/i18n";
// Repères historiques français (hors ligne) pour situer une vie dans son époque.
// Volontairement courts et sobres : régimes, guerres, grandes ruptures. Chaque repère : année de début, année de fin éventuelle.

export type HistoryKind = 'regime' | 'war' | 'event';
export interface HistoryFact { from: number; to?: number; label: string; kind: HistoryKind }

export const HISTORY: HistoryFact[] = [
  { from: 1715, to: 1774, label: tr("Règne de Louis XV"), kind: 'regime' },
  { from: 1774, to: 1792, label: tr("Règne de Louis XVI"), kind: 'regime' },
  { from: 1789, label: tr("Révolution française"), kind: 'event' },
  { from: 1792, to: 1804, label: tr("Première République"), kind: 'regime' },
  { from: 1793, to: 1794, label: tr("La Terreur"), kind: 'event' },
  { from: 1804, to: 1814, label: tr("Premier Empire (Napoléon Ier)"), kind: 'regime' },
  { from: 1792, to: 1815, label: tr("Guerres de la Révolution et de l’Empire"), kind: 'war' },
  { from: 1814, to: 1830, label: tr("Restauration (Louis XVIII, Charles X)"), kind: 'regime' },
  { from: 1830, to: 1848, label: tr("Monarchie de Juillet (Louis-Philippe)"), kind: 'regime' },
  { from: 1848, to: 1852, label: tr("Deuxième République"), kind: 'regime' },
  { from: 1852, to: 1870, label: tr("Second Empire (Napoléon III)"), kind: 'regime' },
  { from: 1870, to: 1871, label: tr("Guerre franco-prussienne ; perte de l’Alsace-Moselle"), kind: 'war' },
  { from: 1870, to: 1940, label: tr("Troisième République"), kind: 'regime' },
  { from: 1892, label: tr("Loi sur le travail des enfants et des femmes"), kind: 'event' },
  { from: 1905, label: tr("Séparation des Églises et de l’État"), kind: 'event' },
  { from: 1914, to: 1918, label: tr("Première Guerre mondiale"), kind: 'war' },
  { from: 1918, to: 1919, label: tr("Grippe espagnole"), kind: 'event' },
  { from: 1929, to: 1939, label: tr("Crise économique des années 30"), kind: 'event' },
  { from: 1936, label: tr("Front populaire : congés payés"), kind: 'event' },
  { from: 1939, to: 1945, label: tr("Seconde Guerre mondiale"), kind: 'war' },
  { from: 1940, to: 1944, label: tr("Occupation ; régime de Vichy"), kind: 'regime' },
  { from: 1944, label: tr("Libération de la France"), kind: 'event' },
  { from: 1944, label: tr("Droit de vote des femmes"), kind: 'event' },
  { from: 1946, to: 1958, label: tr("Quatrième République"), kind: 'regime' },
  { from: 1945, to: 1975, label: tr("Les Trente Glorieuses"), kind: 'event' },
  { from: 1954, to: 1962, label: tr("Guerre d’Algérie"), kind: 'war' },
  { from: 1958, label: tr("Cinquième République"), kind: 'regime' },
  { from: 1968, label: tr("Mai 68"), kind: 'event' },
  { from: 1975, label: tr("Loi sur le divorce par consentement mutuel ; loi Veil"), kind: 'event' },
  { from: 1981, label: tr("Abolition de la peine de mort"), kind: 'event' },
  { from: 1989, label: tr("Chute du mur de Berlin"), kind: 'event' },
  { from: 1999, label: tr("Création du PACS"), kind: 'event' },
  { from: 2002, label: tr("Passage à l’euro"), kind: 'event' },
  { from: 2013, label: tr("Mariage pour tous"), kind: 'event' },
  { from: 2020, to: 2021, label: tr("Pandémie de Covid-19"), kind: 'event' },
];

/** Repères qui chevauchent l'intervalle [from, to] (inclus), triés par date de début. */
export function historyBetween(from: number, to: number): HistoryFact[] {
  return HISTORY.filter((h) => h.from <= to && (h.to ?? h.from) >= from).sort((a, b) => a.from - b.from);
}

const DAYS = [tr("dim"), tr("lun"), tr("mar"), tr("mer"), tr("jeu"), tr("ven"), tr("sam")];
const MONTHS = [tr("janv."), tr("févr."), tr("mars"), tr("avr."), tr("mai"), tr("juin"), tr("juil."), tr("août"), tr("sept."), tr("oct."), tr("nov."), tr("déc.")];
/** « mar 14 juil. 1789 » pour une date complète (calendrier grégorien). Null si année/mois/jour invalides. */
export function weekdayLabel(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1583 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${DAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}

const FULL_MONTHS = ['janvier', 'février', tr("mars"), 'avril', tr("mai"), tr("juin"), 'juillet', tr("août"), 'septembre', 'octobre', 'novembre', 'décembre'];
const deacc = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Jour de la semaine d'une date saisie en toutes lettres ou en chiffres (14 juillet 1789, 14/07/1789, 1789-07-14). Null si la date n'est pas complète. */
export function weekdayOfText(text: string): string | null {
  const t = deacc(text.trim());
  let m = /^(\d{1,2})(?:er)?\s+([a-z]+)\.?\s+(\d{4})$/.exec(t);
  if (m) {
    const EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const en = EN.findIndex((x) => x === m![2] || x.slice(0, 3) === m![2]);
    const idx = en >= 0 && LANG === 'en' ? en : FULL_MONTHS.findIndex((x) => deacc(x) === m![2] || deacc(x).slice(0, 4) === m![2] || deacc(x).slice(0, 3) === m![2]);
    return idx >= 0 ? weekdayLabel(+m[3], idx + 1, +m[1]) : null;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return weekdayLabel(+m[3], +m[2], +m[1]);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return m ? weekdayLabel(+m[1], +m[2], +m[3]) : null;
}
