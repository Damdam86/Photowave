import type { SmartRule } from "@/lib/api";

/** Décrit en français ce que contient un album intelligent. */
export function describeRule(r: SmartRule): string {
  const parts: string[] = [];
  if (r.tags?.length) parts.push(`mot-clé ${r.tags.map(t => `« ${t} »`).join(' ou ')}`);
  if (r.people?.length) parts.push(`avec ${r.people.join(' ou ')}`);
  if (r.yearFrom != null && r.yearTo != null) parts.push(r.yearFrom === r.yearTo ? `en ${r.yearFrom}` : `de ${r.yearFrom} à ${r.yearTo}`);
  else if (r.yearFrom != null) parts.push(`depuis ${r.yearFrom}`);
  else if (r.yearTo != null) parts.push(`jusqu'en ${r.yearTo}`);
  if (r.minRating) parts.push(`${r.minRating}★ et plus`);
  if (r.favorite) parts.push('favoris');
  if (r.query) parts.push(`contient « ${r.query} »`);
  return parts.join(' · ');
}
