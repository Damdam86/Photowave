// Évolution d'un visage au fil des années : choix des photos à enchaîner.
// Calcul pur (aucune image, aucune base) pour pouvoir le tester à fond.

/**
 * @param candidates [{ faceId, takenDate (ms), year, age|null, reliable, quality (0..1) }] visages CONFIRMÉS d'une personne
 * @returns { frames: faceId[] dans l'ordre chronologique, gaps: [{ fromYear, toYear }] }
 *
 * Règles :
 *  - seulement les dates fiables (appareil ou saisie) : une date devinée d'après le fichier fausserait la chronologie ;
 *    `includeUncertain` les autorise ;
 *  - on écarte les visages de mauvaise qualité (flous, de profil, minuscules) sauf s'il n'y a rien d'autre ;
 *  - une seule image par année (la meilleure) : dix photos d'un même Noël ne font pas une évolution ;
 *  - au-delà de `maxFrames`, on garde la première, la dernière et on répartit le reste régulièrement dans le temps.
 */
function selectFrames(candidates, { maxFrames = 30, minQuality = 0.3, includeUncertain = false } = {}) {
  let pool = candidates.filter((c) => Number.isFinite(c.takenDate) && (includeUncertain || c.reliable));
  const good = pool.filter((c) => (c.quality ?? 0) >= minQuality);
  if (good.length >= 2) pool = good;                     // s'il n'y a presque rien, mieux vaut du moyen que rien
  const bestPerYear = new Map();
  for (const c of pool) {
    const cur = bestPerYear.get(c.year);
    if (!cur || (c.quality ?? 0) > (cur.quality ?? 0)) bestPerYear.set(c.year, c);
  }
  let picks = [...bestPerYear.values()].sort((a, b) => a.takenDate - b.takenDate);
  if (picks.length > maxFrames) {
    const keep = new Set([0, picks.length - 1]);
    const steps = maxFrames - 1;
    for (let i = 1; i < steps; i++) keep.add(Math.round((i * (picks.length - 1)) / steps));
    picks = picks.filter((_, i) => keep.has(i)).slice(0, maxFrames);
  }
  const gaps = [];
  for (let i = 1; i < picks.length; i++) if (picks[i].year - picks[i - 1].year > 10) gaps.push({ fromYear: picks[i - 1].year, toYear: picks[i].year });
  return { frames: picks.map((p) => p.faceId), gaps };
}

module.exports = { selectFrames };
