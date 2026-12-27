// Cadre de recadrage, en fractions de l'image (0 à 1). `k` = largeur / hauteur du cadre dans ces mêmes unités, ou null s'il est libre.
export interface Crop { x: number; y: number; w: number; h: number }
export type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
const MIN = 0.05;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Le plus grand cadre de cette forme, centré sur le cadre actuel. */
export function cropToRatio(c: Crop, k: number): Crop {
  const w = Math.min(1, k), h = w / k, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/** Déplace le cadre, ou tire un coin en gardant le coin opposé fixe ; ne sort jamais de l'image. */
export function dragCrop(c: Crop, handle: Handle, dx: number, dy: number, k: number | null): Crop {
  if (handle === 'move') return { ...c, x: clamp(c.x + dx, 0, 1 - c.w), y: clamp(c.y + dy, 0, 1 - c.h) };
  const west = handle[1] === 'w', north = handle[0] === 'n', maxW = west ? c.x + c.w : 1 - c.x, maxH = north ? c.y + c.h : 1 - c.y;
  let w = clamp(c.w + (west ? -dx : dx), MIN, maxW), h = clamp(c.h + (north ? -dy : dy), MIN, maxH);
  if (k) { w = Math.min(Math.abs(dx) >= Math.abs(dy) ? w : h * k, maxW, maxH * k); h = w / k; }
  return { x: west ? c.x + c.w - w : c.x, y: north ? c.y + c.h - h : c.y, w, h };
}
