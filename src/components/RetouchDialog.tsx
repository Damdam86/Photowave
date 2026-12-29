// Retoucher une photo : redresser, recadrer, raviver, régler. L'aperçu est calculé par le même code que l'enregistrement (photoEdit.cjs),
// et le fichier d'origine n'est jamais modifié. La version retouchée prend sa place dans la bibliothèque ; la reprendre repart des mêmes réglages.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, RotateCcw, Undo2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cropToRatio, dragCrop, FULL, type Crop, type Handle } from '@/lib/crop';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const TONES = { fade: 0, cast: 0, light: 0, contrast: 0, color: 0, warmth: 0, sharp: 0, bw: false };
type Edits = typeof TONES & { angle: number };
const NONE: Edits = { ...TONES, angle: 0 };
const RATIOS = [['free', 0], ['same', -1], ['1:1', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9]] as const;

function Range({ label, hint, value, min, max, step = 1, unit = '', onChange }: { label: string; hint?: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="block text-xs" title={hint}>
      <span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-muted-foreground">{value > 0 && min < 0 ? '+' : ''}{value.toLocaleString(undefined, { maximumFractionDigits: 1 })}{unit}</span></span>
      <input type="range" className="w-full accent-[hsl(var(--brand))]" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => onChange(0)} />
    </label>
  );
}

export function RetouchDialog({ file, onClose, onSaved, onRevert }: { file: { id: number; name: string } | null; onClose: () => void; onSaved: (id: number) => void; onRevert: () => void }) {
  const [edits, setEdits] = useState<Edits>(NONE);
  const [crop, setCrop] = useState<Crop>(FULL);
  const [ratio, setRatio] = useState<(typeof RATIOS)[number][0]>('free');
  const [image, setImage] = useState<{ src: string; width: number; height: number } | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [start0, setStart0] = useState<{ edits: Edits; crop: Crop; copy: boolean } | null>(null);      // réglages à l'ouverture
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; x: number; y: number; from: Crop } | null>(null);
  const flight = useRef({ running: false, next: null as null | object, open: 0 });
  const id = file?.id ?? null;
  const set = (patch: Partial<Edits>) => setEdits((e) => ({ ...e, ...patch }));

  // Un seul calcul à la fois : pendant qu'un curseur bouge, seul le dernier réglage compte.
  const render = useCallback((input: object) => {
    const f = flight.current, open = f.open;
    f.next = input;
    if (f.running) return;
    f.running = true;
    (async () => {
      while (f.next) {
        const now = f.next; f.next = null;
        const r = await invoke('retouch:preview', now).catch((e) => ({ success: false, error: String(e?.message ?? e) }));
        if (f.open !== open) continue;
        if (r.success) { setImage(r); setError(''); } else setError(r.error);
      }
      f.running = false;
    })();
  }, []);

  useEffect(() => { flight.current.open++; setEdits(NONE); setCrop(FULL); setRatio('free'); setImage(null); setBefore(null); setError(''); setStart0(null);
    if (id == null) return;
    let off = false;
    invoke('retouch:open', id).then((r) => {
      if (off) return;
      if (!r?.success) { setError(r?.error || tr("Photo introuvable")); return; }
      const { crop: c, ...e } = r.edits ?? { crop: FULL, ...NONE }, first = { edits: { ...NONE, ...e }, crop: c.w > 0.998 && c.h > 0.998 ? FULL : c };
      setEdits(first.edits); setCrop(first.crop); setStart0({ ...first, copy: r.copy });
    }).catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    return () => { off = true; };
  }, [id]);
  useEffect(() => { if (id != null && start0) render({ fileId: id, edits: { ...edits, crop } }); }, [id, edits, crop, render, start0]);

  const aspect = image ? image.width / image.height : 1;
  const wanted = (r: (typeof RATIOS)[number][0], c: Crop) => {
    const v = RATIOS.find(([k]) => k === r)![1];
    if (!v) return null;
    if (v === -1) return 1;                                            // même forme que la photo
    const tall = c.w * aspect < c.h;                                   // le format suit le sens du cadre
    return (tall ? 1 / v : v) / aspect;
  };
  const chooseRatio = (r: (typeof RATIOS)[number][0]) => { setRatio(r); const k = wanted(r, crop); if (k) setCrop(cropToRatio(crop, k)); };
  const start = (handle: Handle) => (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); frame.current?.setPointerCapture(e.pointerId); drag.current = { handle, x: e.clientX, y: e.clientY, from: crop }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, box = frame.current?.getBoundingClientRect();
    if (d && box) setCrop(dragCrop(d.from, d.handle, (e.clientX - d.x) / box.width, (e.clientY - d.y) / box.height, wanted(ratio, d.from)));
  };
  const keys = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    setCrop((c) => dragCrop(c, e.shiftKey ? 'se' : 'move', d[0], d[1], e.shiftKey ? wanted(ratio, c) : null));
  };
  const compare = async (on: boolean) => {
    if (!on || id == null) { setBefore(null); return; }
    const r = await invoke('retouch:preview', { fileId: id, edits: { angle: edits.angle, crop } });
    if (r?.success) setBefore(r.src);
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), order = (e: Edits) => Object.keys(NONE).map((k) => e[k as keyof Edits]);
  const plain = same([order(edits), crop], [order(NONE), FULL]);                                        // comme l'original
  const changed = !!start0 && !same([order(edits), crop], [order(start0.edits), start0.crop]);
  const save = async (asNew = false) => {
    setBusy(true);
    try {
      const r = await invoke('retouch:save', { fileId: id, edits: { ...edits, crop }, asNew });
      if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return; }
      toast.success(asNew ? tr("Nouvelle photo : {0}", r.name) : tr("Retouche enregistrée"), { description: asNew ? undefined : r.both ? tr("L'original reste visible aussi : une personne au moins n'est plus dans le cadre.") : tr("Elle remplace l'original dans la bibliothèque. Le fichier d'origine est intact.") });
      onSaved(r.fileId);
    } finally { setBusy(false); }
  };
  const pct = (v: number) => `${v * 100}%`;

  return (
    <Dialog open={!!file} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-[min(1240px,96vw)] w-full h-[92vh] p-0 gap-0 overflow-hidden grid grid-rows-[minmax(0,1fr)_auto] md:grid-rows-1 md:grid-cols-[minmax(0,1fr)_300px]" onKeyDown={(e) => e.stopPropagation()}>
        <div className="relative flex items-center justify-center bg-black/90 p-6 min-h-0 min-w-0" onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          {error ? <p className="text-sm text-white" role="alert">{error}</p> : !image ? <p className="text-sm text-white/70">{tr("Chargement…")}</p> : (
            <div ref={frame} className="relative select-none touch-none overflow-hidden" style={{ aspectRatio: `${image.width} / ${image.height}`, width: `min(100%, calc((92vh - 48px) * ${aspect}))` }}>
              <img src={before ?? image.src} alt={file?.name ?? ''} draggable={false} className="block w-full h-full" />
              {edits.angle !== 0 && !before && <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'linear-gradient(to right, rgba(255,255,255,.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.28) 1px, transparent 1px)', backgroundSize: '12.5% 12.5%' }} />}
              <div role="group" tabIndex={0} aria-label={tr("Cadre de recadrage : flèches pour déplacer, Maj + flèches pour agrandir ou réduire")} onKeyDown={keys} onPointerDown={start('move')} className="absolute cursor-move outline-none focus-visible:ring-2 focus-visible:ring-brand" style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), border: '1px solid rgba(255,255,255,.9)', boxShadow: '0 0 0 9999px rgba(0,0,0,.55)' }}>
                {(['nw', 'ne', 'sw', 'se'] as const).map((h) => <span key={h} onPointerDown={start(h)} className="absolute w-5 h-5" style={{ [h[0] === 'n' ? 'top' : 'bottom']: -3, [h[1] === 'w' ? 'left' : 'right']: -3, cursor: h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize', [h[0] === 'n' ? 'borderTop' : 'borderBottom']: '4px solid white', [h[1] === 'w' ? 'borderLeft' : 'borderRight']: '4px solid white' }} />)}
              </div>
            </div>
          )}
        </div>
        <div className="flex flex-col min-h-0 border-t md:border-t-0 md:border-l border-border max-h-[45vh] md:max-h-none">
          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            <div>
              <DialogTitle className="text-base">{tr("Retoucher")}</DialogTitle>
              <DialogDescription className="text-xs truncate" title={file?.name}>{file?.name}</DialogDescription>
            </div>
            <Button className="w-full gap-1.5" variant="outline" disabled={!image} onClick={() => set({ fade: 85, cast: 50, sharp: 25 })}><Wand2 size={14} />{tr("Raviver la photo")}</Button>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{tr("Cadre")}</h3>
              <Range label={tr("Redresser")} value={edits.angle} min={-15} max={15} step={0.1} unit="°" onChange={(v) => set({ angle: v })} />
              <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label={tr("Format du cadre")}>
                {RATIOS.map(([k]) => <button key={k} type="button" role="radio" aria-checked={ratio === k} onClick={() => chooseRatio(k)} className={`h-7 rounded border text-xs ${ratio === k ? 'border-brand bg-muted' : 'border-border hover:bg-muted/40'}`}>{k === 'free' ? tr("Libre") : k === 'same' ? tr("D'origine") : k}</button>)}
              </div>
            </section>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{tr("Photo ancienne")}</h3>
              <Range label={tr("Raviver le contraste")} hint={tr("Rend du noir et du blanc à une photo pâlie")} value={edits.fade} min={0} max={100} onChange={(v) => set({ fade: v })} />
              <Range label={tr("Corriger la teinte")} hint={tr("Atténue un voile jaune, rouge ou bleu. Laissez à 0 pour garder un sépia.")} value={edits.cast} min={0} max={100} onChange={(v) => set({ cast: v })} />
              <Range label={tr("Netteté")} value={edits.sharp} min={0} max={100} onChange={(v) => set({ sharp: v })} />
            </section>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{tr("Réglages")}</h3>
              <Range label={tr("Lumière")} value={edits.light} min={-100} max={100} onChange={(v) => set({ light: v })} />
              <Range label={tr("Contraste")} value={edits.contrast} min={-100} max={100} onChange={(v) => set({ contrast: v })} />
              <Range label={tr("Couleurs")} value={edits.color} min={-100} max={100} onChange={(v) => set({ color: v })} />
              <Range label={tr("Chaleur")} value={edits.warmth} min={-100} max={100} onChange={(v) => set({ warmth: v })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edits.bw} onChange={(e) => set({ bw: e.target.checked })} />{tr("Noir et blanc")}</label>
            </section>
          </div>
          <div className="p-4 border-t border-border space-y-2">
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="flex-1 gap-1.5 select-none" disabled={plain} aria-pressed={!!before} onPointerDown={() => compare(true)} onPointerUp={() => compare(false)} onPointerLeave={() => before && compare(false)}
                onKeyDown={(e) => { if (e.key === ' ' && !e.repeat) compare(true); }} onKeyUp={(e) => { if (e.key === ' ') compare(false); }} title={tr("Gardez appuyé pour revoir la photo d'avant")}><Eye size={14} />{tr("Avant")}</Button>
              <Button size="sm" variant="ghost" className="flex-1 gap-1.5" disabled={plain} onClick={() => { setEdits(NONE); setCrop(FULL); setRatio('free'); }}><RotateCcw size={14} />{tr("Tout annuler")}</Button>
            </div>
            {plain && start0?.copy && changed
              ? <Button className="w-full gap-1.5" disabled={busy} onClick={onRevert}><Undo2 size={14} />{tr("Revenir à l'original")}</Button>
              : <Button className="w-full gap-1.5" disabled={!changed || plain || !image || busy} onClick={() => save()}><Check size={14} />{busy ? tr("Enregistrement…") : tr("Enregistrer")}</Button>}
            <Button size="sm" variant="ghost" className="w-full" disabled={plain || !image || busy} onClick={() => save(true)}>{tr("Enregistrer comme une nouvelle photo")}</Button>
            <p className="text-[11px] text-muted-foreground">{tr("Une seule photo reste dans la bibliothèque, et vous pourrez reprendre ces réglages ou revenir à l'original. Le fichier d'origine n'est jamais modifié.")}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
