// « Évolution de {prénom} » : les visages confirmés d'une personne, alignés et fondus du plus ancien au plus récent.
// Tout est calculé sur cet ordinateur ; aucune image ne le quitte.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { Download, Film, Pause, Play, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, type EvolutionCandidate } from '@/lib/api';
import { drawEvolution, totalSeconds, type EvolutionFrame } from '@/lib/evolutionRender';

const SIZE = 480;
const SPEEDS = [{ label: tr("Rapide"), period: 1.0 }, { label: tr("Normal"), period: 1.8 }, { label: tr("Lent"), period: 3 }];

interface Props { personId: string; personName: string; open: boolean; onOpenChange: (o: boolean) => void }

const loadImage = (b64: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(tr("Image illisible")));
  img.src = `data:image/jpeg;base64,${b64}`;
});

export function FaceEvolution({ personId, personName, open, onOpenChange }: Props) {
  const [candidates, setCandidates] = useState<EvolutionCandidate[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [gaps, setGaps] = useState<{ fromYear: number; toYear: number }[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const [frames, setFrames] = useState<EvolutionFrame[]>([]);
  const [building, setBuilding] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [fade, setFade] = useState(0.55);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cache = useRef(new Map<string, HTMLImageElement>());
  const period = SPEEDS[speed].period;
  const total = totalSeconds(frames.length, period);

  // Candidats et sélection automatique
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCandidates(null); setFrames([]); setPlaying(false); setT(0);
    api.faceEvolution(personId, uncertain).then((r) => {
      if (cancelled) return;
      if (!r.success) { toast.error(r.error || tr("Chargement impossible")); setCandidates([]); return; }
      setCandidates(r.candidates);
      setSelected(new Set(r.selected));
      setGaps(r.gaps);
    }).catch(() => setCandidates([]));
    return () => { cancelled = true; };
  }, [open, personId, uncertain]);

  // Portraits alignés des visages choisis (récupérés un par un, gardés en mémoire)
  useEffect(() => {
    if (!candidates) return;
    const chosen = candidates.filter((c) => selected.has(c.faceId)).sort((a, b) => a.takenDate - b.takenDate);
    let cancelled = false;
    setBuilding(true);
    (async () => {
      const out: EvolutionFrame[] = [];
      for (const c of chosen) {
        let img = cache.current.get(c.faceId);
        if (!img) {
          const r = await api.faceEvolutionFrame(c.faceId, SIZE);
          if (cancelled) return;
          if (!r.success || !r.jpeg) continue;
          img = await loadImage(r.jpeg);
          cache.current.set(c.faceId, img);
        }
        out.push({ image: img, year: c.year, age: c.age });
      }
      if (!cancelled) { setFrames(out); setBuilding(false); }
    })().catch(() => { if (!cancelled) setBuilding(false); });
    return () => { cancelled = true; };
  }, [candidates, selected]);

  const paint = useCallback((time: number) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) drawEvolution(ctx, SIZE, frames, time, period, fade);
  }, [frames, period, fade]);
  useEffect(() => { paint(t); }, [paint, t, open]);

  // Lecture en boucle
  useEffect(() => {
    if (!playing || frames.length < 2) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      setT((cur) => { const n = cur + dt; return n >= total ? 0 : n; });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, frames.length, total]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const fileBase = tr("Evolution de {0}", personName);

  const exportWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || frames.length < 2 || typeof MediaRecorder === 'undefined') { toast.error(tr("Export vidéo indisponible ici")); return; }
    setPlaying(false); setBusy(tr("Enregistrement de la vidéo…"));
    try {
      const stream = canvas.captureStream(30);
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise<void>((resolve) => { rec.onstop = () => resolve(); });
      rec.start(250);
      const ctx = canvas.getContext('2d')!;
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          const time = (now - start) / 1000;
          drawEvolution(ctx, SIZE, frames, Math.min(time, total - 1e-6), period, fade);
          if (time < total + 0.3) requestAnimationFrame(step); else resolve();
        };
        requestAnimationFrame(step);
      });
      rec.stop(); await done;
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
      const res = await api.saveBlob(bytes, 'webm', fileBase);
      if (res.success) toast.success(tr("Vidéo enregistrée")); else if (!res.canceled) toast.error(res.error || tr("Enregistrement impossible"));
    } catch (e: any) { toast.error(e?.message || tr("Export impossible")); }
    finally { setBusy(null); paint(t); }
  };

  const exportGif = async () => {
    if (frames.length < 2) return;
    setPlaying(false); setBusy(tr("Création du GIF…"));
    try {
      const S = 320, fps = 12;
      const off = document.createElement('canvas'); off.width = S; off.height = S;
      const ctx = off.getContext('2d', { willReadFrequently: true })!;
      const enc = GIFEncoder();
      const count = Math.max(2, Math.round(total * fps));
      for (let k = 0; k < count; k++) {
        drawEvolution(ctx, S, frames, (k / count) * total, period, fade);
        const rgba = ctx.getImageData(0, 0, S, S).data;
        const palette = quantize(rgba, 256);
        enc.writeFrame(applyPalette(rgba, palette), S, S, { palette, delay: Math.round(1000 / fps), repeat: 0 });
        if (k % 20 === 0) await new Promise((r) => setTimeout(r, 0));   // laisse l'écran respirer
      }
      enc.finish();
      const res = await api.saveBlob(enc.bytes(), 'gif', fileBase);
      if (res.success) toast.success(tr("GIF enregistré")); else if (!res.canceled) toast.error(res.error || tr("Enregistrement impossible"));
    } catch (e: any) { toast.error(e?.message || tr("Export impossible")); }
    finally { setBusy(null); }
  };

  const usable = (candidates ?? []).length;
  const enough = frames.length >= 2;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Film size={16} />{tr("Évolution de {0}", personName.split(' ')[0])}</DialogTitle></DialogHeader>
        <DialogDescription className="flex items-start gap-1.5">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-green-500" />
          {tr("Les visages que vous avez confirmés, alignés sur les yeux et enchaînés du plus ancien au plus récent. Tout est calculé sur votre ordinateur.")}
        </DialogDescription>

        {candidates === null ? <p className="text-sm text-muted-foreground py-8 text-center">{tr("Chargement…")}</p>
        : usable < 2 ? (
          <div className="rounded-lg border border-border p-6 text-sm text-muted-foreground space-y-2">
            <p><strong className="text-foreground">{tr("Pas encore assez de matière.")}</strong>{" "}{tr("Il faut au moins deux visages de {0} que vous avez confirmés, sur des photos datées avec fiabilité.", personName.split(' ')[0])}</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>{tr("Dans « Qui est-ce ? », confirmez ses visages (l'analyse des visages doit être activée dans les Préférences).")}</li>
              <li>{tr("Datez les photos scannées (bouton « À dater » de la bibliothèque).")}</li>
            </ul>
            {!uncertain && <label className="flex items-center gap-2 pt-2 text-foreground"><input type="checkbox" checked={uncertain} onChange={(e) => setUncertain(e.target.checked)} />{tr("Inclure aussi les photos dont la date est incertaine")}</label>}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
            <div className="space-y-3">
              <div className="rounded-xl overflow-hidden bg-black mx-auto" style={{ width: '100%', maxWidth: SIZE, aspectRatio: '1 / 1' }}>
                <canvas ref={canvasRef} width={SIZE} height={SIZE} className="w-full h-full block" aria-label={tr("Évolution du visage de {0}", personName)} />
              </div>
              {enough ? (
                <>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { if (!playing && t >= total - 0.01) setT(0); setPlaying((p) => !p); }} aria-label={playing ? tr("Pause") : tr("Lecture")}>
                      {playing ? <Pause size={14} /> : <Play size={14} />}{playing ? tr("Pause") : tr("Lecture")}
                    </Button>
                    <input type="range" min={0} max={Math.max(0.01, total)} step={0.02} value={t} onChange={(e) => { setPlaying(false); setT(Number(e.target.value)); }} className="flex-1" aria-label={tr("Position dans la vidéo")} />
                    <span className="text-xs tabular-nums text-muted-foreground w-20 text-right">{t.toFixed(1)} / {total.toFixed(1)} s</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-muted-foreground">{tr("Rythme")}</span>
                    {SPEEDS.map((s, i) => (
                      <button key={s.label} type="button" aria-pressed={speed === i} onClick={() => setSpeed(i)} className="px-2 py-1 rounded border" style={{ borderColor: speed === i ? 'hsl(var(--brand))' : 'hsl(var(--border))', background: speed === i ? 'hsl(var(--brand) / 0.15)' : 'transparent' }}>{s.label}</button>
                    ))}
                    <label className="flex items-center gap-1.5 ml-2">{tr("Fondu")}
                      <input type="range" min={0} max={0.9} step={0.05} value={fade} onChange={(e) => setFade(Number(e.target.value))} aria-label={tr("Durée du fondu")} className="w-24" />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" className="gap-1.5" disabled={!!busy || building} onClick={exportWebm}><Download size={14} />{tr("Enregistrer la vidéo (WebM)")}</Button>
                    <Button size="sm" variant="outline" className="gap-1.5" disabled={!!busy || building} onClick={exportGif}><Download size={14} />{tr("Enregistrer en GIF")}</Button>
                  </div>
                  {busy && <p className="text-xs text-brand" role="status">{busy}</p>}
                  {gaps.length > 0 && <p className="text-xs text-amber-400">{tr("Il manque des photos entre {0} : le visage « saute » à cet endroit.", gaps.map((g) => tr("{0} et {1}", g.fromYear, g.toYear)).join(', '))}</p>}
                </>
              ) : <p className="text-sm text-muted-foreground">{building ? tr("Préparation des portraits…") : tr("Choisissez au moins deux visages dans la liste.")}</p>}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between"><h4 className="text-xs font-medium">{tr("Photos retenues")}</h4><span className="text-xs text-muted-foreground">{selected.size} / {usable}</span></div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={uncertain} onChange={(e) => setUncertain(e.target.checked)} />{tr("Inclure les dates incertaines")}</label>
              <ul className="max-h-[52vh] overflow-auto space-y-1 pr-1">
                {candidates.map((c) => (
                  <li key={c.faceId}>
                    <label className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted cursor-pointer">
                      <input type="checkbox" checked={selected.has(c.faceId)} onChange={() => toggle(c.faceId)} aria-label={tr("Photo de {0}", c.year)} />
                      <span className="w-9 h-9 rounded bg-muted overflow-hidden shrink-0">{c.thumb && <img src={c.thumb} alt="" className="w-full h-full object-cover" />}</span>
                      <span className="text-xs leading-tight">
                        <span className="font-medium">{c.age != null ? tr("{0} ans · ", c.age) : ''}{c.year}</span>{!c.reliable && <span className="text-amber-400"> ?</span>}
                        <span className="block text-muted-foreground truncate max-w-[150px]">{c.fileName}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-muted-foreground">{tr("Une seule photo par année est choisie d'office (la plus nette). Cochez ou décochez pour ajuster.")}</p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
