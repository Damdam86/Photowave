// Grandes images déjà préparées par la visionneuse. Un Map garde l'ordre d'arrivée ; un objet simple trierait les numéros de photo
// et pourrait jeter l'image affichée, rechargée puis rejetée sans fin.

/** Ajoute une image et oublie les plus anciennes, jamais celle qui est affichée. */
export function rememberPreview(cache: ReadonlyMap<number, string>, id: number, jpeg: string, shown: number, max = 5): Map<number, string> {
  const next = new Map(cache);
  next.delete(id); next.set(id, jpeg);
  for (const k of next.keys()) { if (next.size <= max) break; if (k !== shown && k !== id) next.delete(k); }
  return next;
}

/** La miniature à la taille exacte de la grande image qui va la remplacer : rien ne bouge à l'écran quand elle arrive. */
export function thumbAtFullSize(jpeg: string, width?: number | null, height?: number | null, maxDim = 2400): string {
  const thumb = `data:image/jpeg;base64,${jpeg}`;
  if (!width || !height) return thumb;
  const k = Math.min(1, maxDim / Math.max(width, height)), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image href="${thumb}" width="${w}" height="${h}"/></svg>`)}`;
}
