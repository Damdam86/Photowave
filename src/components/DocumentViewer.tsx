import { tr } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "@/lib/api";
import { closePdf, pdfPage, PdfSource } from "@/lib/pdf";
import { Button } from "@/components/ui/button";

const imageOf = async (s: PdfSource) => ("file" in s ? api.getPreview(s.file) : (await api.documentPreview(s.document)).jpeg ?? null);
const START = { zoom: 1, x: 0, y: 0 };
const wide = (turn: number) => turn % 180 !== 0;

/** Lire un document (image ou PDF) : pages, zoom à la molette vers le pointeur, déplacement à la souris. */
export function DocumentViewer({ sources, className = "" }: { sources: PdfSource[]; className?: string }) {
  const [at, setAt] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState(START);
  const [turn, setTurn] = useState(0);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const key = JSON.stringify(sources[at] ?? null);

  useEffect(() => { setAt(0); setPage(1); }, [JSON.stringify(sources)]);
  useEffect(() => {
    const source: PdfSource | null = JSON.parse(key);
    if (!source) return;
    let off = false;
    setFailed(false); setView(START); setTurn(0);
    (async () => {
      const image = page === 1 ? await imageOf(source) : null;
      if (image) return { jpeg: image, pages: 0 };
      return pdfPage(source, page, 2400, true);
    })().then(p => { if (off) return; if (p) { setSrc(p.jpeg); setPages(p.pages); } else { setSrc(null); setFailed(true); } })
      .catch(() => { if (!off) { setSrc(null); setFailed(true); } });
    return () => { off = true; };
  }, [key, page]);
  useEffect(() => () => closePdf(), []);
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);

  const zoomBy = (factor: number, cx = 0, cy = 0) => setView(v => {
    const zoom = Math.min(8, Math.max(1, v.zoom * factor));
    if (zoom === 1) return START;
    const k = zoom / v.zoom;                 // le point sous le pointeur ne bouge pas
    return { zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
  });
  const goto = (i: number) => { setAt(i); setPage(1); setPages(0); };
  const tool = "h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white";

  return (
    <div ref={box} className={`relative flex items-center justify-center overflow-hidden bg-black select-none ${className}`}
      onWheel={e => { const r = box.current!.getBoundingClientRect(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); }}>
      {src ? (
        <img src={`data:image/jpeg;base64,${src}`} alt={tr("Document affiché")} draggable={false} className="max-h-full max-w-full object-contain"
          style={{ ...(wide(turn) ? { maxWidth: room.h, maxHeight: room.w } : {}), transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${turn}deg)`, cursor: view.zoom > 1 ? "grab" : "zoom-in" }}
          onDoubleClick={e => { if (view.zoom > 1) { setView(START); return; } const r = box.current!.getBoundingClientRect(); zoomBy(2.5, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); }}
          onPointerDown={e => { if (view.zoom > 1) { drag.current = { x: e.clientX, y: e.clientY, px: view.x, py: view.y }; e.currentTarget.setPointerCapture(e.pointerId); } }}
          onPointerMove={e => { const d = drag.current; if (d) setView(v => ({ ...v, x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y })); }}
          onPointerUp={() => { drag.current = null; }} />
      ) : <p className="px-6 text-center text-sm text-white/70">{failed ? tr("Ce document ne peut pas être affiché : il est protégé, abîmé ou introuvable.") : tr("Chargement…")}</p>}

      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-white" role="toolbar" aria-label={tr("Outils de lecture")}>
        {sources.length > 1 && (<>
          <Button type="button" variant="ghost" size="sm" className={tool} disabled={at === 0} aria-label={tr("Fichier précédent")} onClick={() => goto(at - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="whitespace-nowrap text-xs tabular-nums">{tr("Fichier {0} sur {1}", at + 1, sources.length)}</span>
          <Button type="button" variant="ghost" size="sm" className={tool} disabled={at >= sources.length - 1} aria-label={tr("Fichier suivant")} onClick={() => goto(at + 1)}><ChevronRight className="h-4 w-4" /></Button>
          <span className="mx-1 h-4 w-px bg-white/30" />
        </>)}
        {pages > 1 && (<>
          <Button type="button" variant="ghost" size="sm" className={tool} disabled={page <= 1} aria-label={tr("Page précédente")} onClick={() => setPage(p => p - 1)}><ChevronUp className="h-4 w-4" /></Button>
          <span className="whitespace-nowrap text-xs tabular-nums" aria-live="polite">{tr("Page {0} sur {1}", page, pages)}</span>
          <Button type="button" variant="ghost" size="sm" className={tool} disabled={page >= pages} aria-label={tr("Page suivante")} onClick={() => setPage(p => p + 1)}><ChevronDown className="h-4 w-4" /></Button>
          <span className="mx-1 h-4 w-px bg-white/30" />
        </>)}
        <Button type="button" variant="ghost" size="sm" className={tool} aria-label={tr("Zoom arrière")} onClick={() => zoomBy(1 / 1.4)}><ZoomOut className="h-4 w-4" /></Button>
        <span className="w-11 text-center text-xs tabular-nums">{Math.round(view.zoom * 100)} %</span>
        <Button type="button" variant="ghost" size="sm" className={tool} aria-label={tr("Zoom avant")} onClick={() => zoomBy(1.4)}><ZoomIn className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="sm" className={tool} aria-label={tr("Tourner l'affichage")} title={tr("Tourner l'affichage (le fichier n'est pas modifié)")} onClick={() => setTurn(t => (t + 90) % 360)}><RotateCw className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}
