interface Box { width: number; height: number }
const MARGIN = 8, GAP = 6, TOOLBAR = 60;                         // la barre d'outils de la visionneuse occupe le bas

/** Où poser une petite fenêtre près d'un cadre : dessous, dessus, à droite ou à gauche selon la place ; toujours entière dans la zone, quitte à recouvrir le cadre. */
export function placeBeside(face: Box & { left: number; top: number }, box: Box, area: Box): { left: number; top: number } {
  const maxLeft = Math.max(MARGIN, area.width - box.width - MARGIN), maxTop = Math.max(MARGIN, area.height - box.height - TOOLBAR);
  const clampX = (x: number) => Math.min(maxLeft, Math.max(MARGIN, x)), clampY = (y: number) => Math.min(maxTop, Math.max(MARGIN, y));
  const below = face.top + face.height + GAP, above = face.top - box.height - GAP, right = face.left + face.width + GAP, left = face.left - box.width - GAP;
  if (below >= MARGIN && below <= maxTop) return { left: clampX(face.left), top: below };
  if (above >= MARGIN && above <= maxTop) return { left: clampX(face.left), top: above };
  if (right >= MARGIN && right <= maxLeft) return { left: right, top: clampY(face.top) };
  if (left >= MARGIN && left <= maxLeft) return { left, top: clampY(face.top) };
  return { left: clampX(face.left), top: clampY(below) };
}
