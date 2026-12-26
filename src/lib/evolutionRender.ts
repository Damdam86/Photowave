import { tr } from "@/lib/i18n";
// Dessin de la vidéo d'évolution : fondu enchaîné entre des portraits alignés, avec l'âge et l'année en légende.

export interface EvolutionFrame { image: CanvasImageSource; year: number; age: number | null }

export interface Timeline { i: number; j: number | null; alpha: number }

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/**
 * Quelle image montrer à l'instant t (secondes) ? `period` : durée d'une photo, `fade` : part de cette durée passée à fondre
 * vers la suivante (0 = coupure franche, 0.6 = fondu long). La dernière image est tenue une période entière.
 */
export function timelineAt(t: number, n: number, period: number, fade: number): Timeline {
  if (n <= 0) return { i: 0, j: null, alpha: 0 };
  const total = n * period;
  const tt = Math.min(Math.max(t, 0), total - 1e-9);
  const i = Math.min(n - 1, Math.floor(tt / period));
  if (i >= n - 1 || fade <= 0) return { i, j: null, alpha: 0 };
  const local = tt - i * period;
  const start = period * (1 - fade);
  if (local <= start) return { i, j: null, alpha: 0 };
  return { i, j: i + 1, alpha: smooth((local - start) / (period * fade)) };
}

export const totalSeconds = (n: number, period: number) => n * period;

export const captionOf = (f: EvolutionFrame) => (f.age != null ? tr("{0} an{1} · {2}", f.age, f.age > 1 ? 's' : '', f.year) : `${f.year}`);

/** Dessine l'image à l'instant t sur un canvas carré de `size` pixels. */
export function drawEvolution(ctx: CanvasRenderingContext2D, size: number, frames: EvolutionFrame[], t: number, period: number, fade: number, opts: { caption?: boolean } = {}) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  if (!frames.length) return;
  const { i, j, alpha } = timelineAt(t, frames.length, period, fade);
  ctx.globalAlpha = 1;
  ctx.drawImage(frames[i].image, 0, 0, size, size);
  if (j !== null && alpha > 0) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(frames[j].image, 0, 0, size, size);
    ctx.globalAlpha = 1;
  }
  if (opts.caption !== false) {
    const f = frames[j !== null && alpha > 0.5 ? j : i];
    const h = Math.round(size * 0.12);
    const grad = ctx.createLinearGradient(0, size - h * 1.6, 0, size);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, size - h * 1.6, size, h * 1.6);
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${Math.round(size * 0.065)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(captionOf(f), size / 2, size - h * 0.55);
  }
}
