import { tr } from "@/lib/i18n";
import type { SmartRule } from "@/lib/api";

/** Décrit en français ce que contient un album intelligent. */
export function describeRule(r: SmartRule): string {
  const parts: string[] = [];
  if (r.tags?.length) parts.push(tr("mot-clé {0}", r.tags.map(t => tr("« {0} »", t)).join(tr(" ou "))));
  if (r.people?.length) parts.push(tr("avec {0}", r.people.join(tr(" ou "))));
  if (r.yearFrom != null && r.yearTo != null) parts.push(r.yearFrom === r.yearTo ? tr("en {0}", r.yearFrom) : tr("de {0} à {1}", r.yearFrom, r.yearTo));
  else if (r.yearFrom != null) parts.push(tr("depuis {0}", r.yearFrom));
  else if (r.yearTo != null) parts.push(tr("jusqu'en {0}", r.yearTo));
  if (r.minRating) parts.push(tr("{0}★ et plus", r.minRating));
  if (r.favorite) parts.push(tr("favoris"));
  if (r.query) parts.push(tr("contient « {0} »", r.query));
  return parts.join(' · ');
}
