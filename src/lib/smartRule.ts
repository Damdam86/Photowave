import { tr, LOCALE } from "@/lib/i18n";
import type { AlbumIdea, SmartRule } from "@/lib/api";

const dateOf = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
export const dayLabel = (day: string) => dateOf(day).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
// `formatRange` existe dans Electron, mais pas encore dans les types ES2020 du projet.
const rangeFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", year: "numeric" }) as Intl.DateTimeFormat & { formatRange(a: Date, b: Date): string };
const rangeLabel = (from: string, to: string) => rangeFormat.formatRange(dateOf(from), dateOf(to));
const monthLabel = (day: string) => dateOf(day).toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
/** « Cluny, Saône-et-Loire, France » → « Cluny » */
export const shortPlace = (place: string) => place.split(",")[0].trim() || place;

/** Décrit en français ce que contient un album intelligent. */
export function describeRule(r: SmartRule): string {
  const parts: string[] = [];
  if (r.tags?.length) parts.push(tr("mot-clé {0}", r.tags.map(t => tr("« {0} »", t)).join(tr(" ou "))));
  if (r.people?.length) parts.push(r.together && r.people.length > 1 ? tr("{0} ensemble", r.people.join(tr(" et "))) : tr("avec {0}", r.people.join(tr(" ou "))));
  if (r.location) parts.push(tr("lieu « {0} »", r.location));
  if (r.awayFrom?.length) parts.push(tr("en voyage (ailleurs que {0})", r.awayFrom.join(", ")));
  if (r.dateFrom && r.dateTo) parts.push(r.dateFrom === r.dateTo ? tr("le {0}", dayLabel(r.dateFrom)) : tr("du {0} au {1}", dayLabel(r.dateFrom), dayLabel(r.dateTo)));
  else if (r.dateFrom) parts.push(tr("à partir du {0}", dayLabel(r.dateFrom)));
  else if (r.dateTo) parts.push(tr("jusqu'au {0}", dayLabel(r.dateTo)));
  if (r.yearFrom != null && r.yearTo != null) parts.push(r.yearFrom === r.yearTo ? tr("en {0}", r.yearFrom) : tr("de {0} à {1}", r.yearFrom, r.yearTo));
  else if (r.yearFrom != null) parts.push(tr("depuis {0}", r.yearFrom));
  else if (r.yearTo != null) parts.push(tr("jusqu'en {0}", r.yearTo));
  if (r.minRating) parts.push(tr("{0}★ et plus", r.minRating));
  if (r.favorite) parts.push(tr("favoris"));
  if (r.query) parts.push(tr("contient « {0} »", r.query));
  return parts.join(' · ');
}

/** Nom proposé pour une idée d'album. */
export function ideaName(i: AlbumIdea): string {
  const [a, b] = i.people ?? [];
  switch (i.kind) {
    case "couple": return tr("{0} et {1}", a.name, b.name);
    case "family": return a.surname ? tr("Famille {0}", a.surname) : tr("Famille de {0} et {1}", a.given, b.given);
    case "wedding": return tr("Mariage de {0} et {1}", a.name, b.name);
    case "travels": return tr("{0} en voyage", a.name);
    case "trip": return `${shortPlace(i.place ?? "")}, ${monthLabel(i.from as string)}`;
    case "place": return shortPlace(i.place ?? "");
    case "day": return tr("Le {0}", dayLabel(i.from as string));
    case "tag": return (i.tag ?? "").charAt(0).toUpperCase() + (i.tag ?? "").slice(1);
    case "favorites": return tr("Mes photos préférées");
    default: return a?.name ?? "";
  }
}

/** Pourquoi cette idée : ce que l'album contiendra, en quelques mots. */
export function ideaReason(i: AlbumIdea): string {
  switch (i.kind) {
    case "couple": return tr("Tous les deux sur la même photo");
    case "family": return tr("Les parents et leurs enfants");
    case "wedding": return tr("Photos du jour de leur mariage");
    case "travels": return tr("Ses photos prises ailleurs que {0}", i.place);
    case "trip": return i.from === i.to ? tr("Une journée ailleurs") : tr("Séjour : {0}", rangeLabel(i.from as string, i.to as string));
    case "place": return tr("Toutes les photos de ce lieu");
    case "day": return tr("Beaucoup de photos ce jour-là");
    case "tag": return tr("Mot-clé « {0} »", i.tag);
    case "favorites": return tr("Les photos marquées d'un cœur");
    default: return tr("Toutes ses photos");
  }
}

/** Nom proposé d'après les filtres choisis, pour ne pas partir d'une case vide. */
export function ruleName(r: SmartRule): string {
  const who = r.people?.length ? (r.people.length <= 3 ? r.people.join(tr(" et ")) : tr("{0} et {1} autres", r.people[0], r.people.length - 1)) : "";
  const where = r.location ? shortPlace(r.location) : r.awayFrom?.length ? tr("en voyage") : "";
  const what = r.tags?.length ? r.tags.join(", ") : r.favorite ? tr("favoris") : r.query ?? "";
  const when = r.yearFrom != null && r.yearTo != null ? (r.yearFrom === r.yearTo ? String(r.yearFrom) : `${r.yearFrom}-${r.yearTo}`) : r.dateFrom ? monthLabel(r.dateFrom) : String(r.yearFrom ?? r.yearTo ?? "");
  const place = r.location ? where : who ? "" : where;
  const s = [who && r.awayFrom?.length && !r.location ? `${who} ${where}` : who, place, what, when].filter(Boolean).join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
