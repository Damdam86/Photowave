// Regarder un grand dessin : molette pour zoomer là où est la souris, glisser pour se déplacer, plein écran. Clavier : flèches, +, −, 0.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Expand, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { clampView, fitView, zoomAt, type View } from '@/lib/panZoom';

/** @param width, height  taille du dessin (peu importe l'unité) ; @param max  pixels par unité au plus fort zoom */
export function PanZoom({ src, alt, width, height, max = 6, className = '' }: { src: string; alt: string; width: number; height: number; max?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; y: number; from: View } | null>(null), touched = useRef(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const [grabbing, setGrabbing] = useState(false);
  const fit = fitView(size, { width, height }), top = Math.max(max, fit.k * 1.5);
  const zoom = useCallback((f: number, at?: { x: number; y: number }) => { touched.current = true; setView((v) => zoomAt(v, f, at ?? { x: size.w / 2, y: size.h / 2 }, size, { width, height }, max)); }, [size, width, height, max]);
  const whole = () => { touched.current = false; setView(fitView(size, { width, height })); };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  // Un autre arbre : on le montre en entier. Une fenêtre redimensionnée : on garde l'endroit regardé.
  useEffect(() => { touched.current = false; }, [width, height]);
  useEffect(() => { if (size.w) setView((v) => (touched.current ? clampView(v, size, { width, height }) : fitView(size, { width, height }))); }, [size, width, height]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) / 400), { x: e.clientX - r.left, y: e.clientY - r.top }); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoom]);

  const pan = (dx: number, dy: number, from?: View) => { touched.current = true; setView((v) => { const o = from ?? v; return clampView({ k: o.k, x: o.x + dx, y: o.y + dy }, size, { width, height }); }); };
  const keys = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
    if (step) pan(step[0], step[1]); else if (e.key === '+' || e.key === '=') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4); else if (e.key === '0') whole(); else return;
    e.preventDefault(); e.stopPropagation();
  };
  const button = 'grid h-8 w-8 place-items-center rounded hover:bg-muted disabled:opacity-40';
  return (
    <div className={`relative min-w-0 ${className}`} data-testid="pan-zoom">
      <div ref={box} tabIndex={0} role="group" aria-label={tr("{0} : molette pour zoomer, glisser pour se déplacer", alt)} onKeyDown={keys}
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from: view }; setGrabbing(true); }}
        onPointerMove={(e) => { const d = drag.current; if (d) pan(e.clientX - d.x, e.clientY - d.y, d.from); }}
        onPointerUp={() => { drag.current = null; setGrabbing(false); }} onPointerCancel={() => { drag.current = null; setGrabbing(false); }}
        onDoubleClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); zoom(2.5, { x: e.clientX - r.left, y: e.clientY - r.top }); }}
        className="absolute inset-0 touch-none select-none overflow-hidden rounded-lg border border-border bg-[#fffdf8] outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ cursor: grabbing ? 'grabbing' : 'grab' }}>
        {size.w > 0 && <img src={src} alt={alt} draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: view.x, top: view.y, width: width * view.k, height: height * view.k }} />}
      </div>
      <div className="absolute bottom-2 right-2 flex gap-0.5 rounded-lg border border-border bg-card p-0.5 text-foreground" role="toolbar" aria-label={tr("Zoom de l'aperçu")}>
        <button type="button" className={button} title={tr("Zoom arrière")} aria-label={tr("Zoom arrière")} disabled={view.k <= fit.k * 1.001} onClick={() => zoom(1 / 1.4)}><ZoomOut size={15} /></button>
        <button type="button" className={button} title={tr("Voir l'arbre entier")} aria-label={tr("Voir l'arbre entier")} onClick={whole}><Maximize2 size={14} /></button>
        <button type="button" className={button} title={tr("Zoom avant")} aria-label={tr("Zoom avant")} disabled={view.k >= top * 0.999} onClick={() => zoom(1.4)}><ZoomIn size={15} /></button>
        <button type="button" className={button} title={tr("Plein écran")} aria-label={tr("Plein écran")} onClick={() => { const el = box.current?.parentElement; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else el?.requestFullscreen().catch(() => {}); }}><Expand size={14} /></button>
      </div>
    </div>
  );
}
