// Calculs du zoom et du déplacement d'un dessin dans une fenêtre. k : pixels par unité du dessin ; x, y : coin du dessin dans la fenêtre.
export interface View { k: number; x: number; y: number }
interface Win { w: number; h: number }
interface Art { width: number; height: number }

export function fitView(win: Win, art: Art): View {
  const k = Math.max(1e-6, Math.min(win.w / art.width, win.h / art.height));
  return { k, x: (win.w - art.width * k) / 2, y: (win.h - art.height * k) / 2 };
}
/** Le dessin ne quitte jamais la fenêtre : centré s'il est plus petit qu'elle, sinon bord à bord au plus. */
export function clampView(v: View, win: Win, art: Art): View {
  const axis = (at: number, room: number, len: number) => (len <= room ? (room - len) / 2 : Math.min(0, Math.max(room - len, at)));
  const k = Math.max(v.k, fitView(win, art).k);
  return { k, x: axis(v.x, win.w, art.width * k), y: axis(v.y, win.h, art.height * k) };
}
/** Zoom autour d'un point : ce qui est sous la souris y reste. */
export function zoomAt(v: View, factor: number, at: { x: number; y: number }, win: Win, art: Art, max: number): View {
  const least = fitView(win, art).k, k = Math.min(Math.max(max, least * 1.5), Math.max(least, v.k * factor)), f = k / v.k;
  return clampView({ k, x: at.x - (at.x - v.x) * f, y: at.y - (at.y - v.y) * f }, win, art);
}
