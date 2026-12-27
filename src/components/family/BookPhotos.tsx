// Choix des photos d'un livre et de sa couverture (commun à tous les livres).

import { tr } from "@/lib/i18n";
import React, { useEffect, useRef, useState } from 'react';
import { Check, Star } from 'lucide-react';
import { api } from '@/lib/api';

export interface Photo { id: number; name: string; year: number | null; date: string; age: number | null; favorite: boolean; odd: boolean; selected: boolean }
// eslint-disable-next-line react-refresh/only-export-components
export const flip = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

function Thumb({ photo, kept, cover, onToggle, onCover }: { photo: Photo; kept: boolean; cover: boolean; onToggle: () => void; onCover: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    let off = false;
    const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { seen.disconnect(); api.getThumbnail(photo.id).then((s) => { if (!off && s) setSrc(`data:image/jpeg;base64,${s}`); }).catch(() => {}); } }, { rootMargin: '200px' });
    seen.observe(el);
    return () => { off = true; seen.disconnect(); };
  }, [photo.id]);
  const when = photo.date || tr("Sans date");
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-pressed={kept} aria-label={tr("Mettre dans le livre : {0}, {1}", photo.name, when)} onClick={onToggle} className={`relative block w-full aspect-square overflow-hidden rounded-md bg-muted ${kept ? 'ring-2 ring-brand' : 'opacity-50 hover:opacity-80'}`}>
        {src && <img src={src} alt="" className="h-full w-full object-contain" />}
        {kept && <span className="absolute left-1 top-1 rounded-full bg-brand p-0.5 text-white"><Check size={11} aria-hidden /></span>}
      </button>
      <button type="button" aria-pressed={cover} title={tr("Choisir pour la couverture")} aria-label={tr("Choisir pour la couverture : {0}", photo.name)} onClick={onCover} className={`absolute right-1 top-1 rounded-full p-1 ${cover ? 'bg-brand text-white' : 'bg-black/50 text-white/80 hover:text-white'}`}><Star size={11} fill={cover ? 'currentColor' : 'none'} aria-hidden /></button>
      <span className={`block truncate text-[11px] mt-0.5 ${photo.odd ? 'text-destructive' : 'text-muted-foreground'}`} title={photo.odd ? tr("Cette date est en dehors de sa vie : à vérifier.") : undefined}>{when}</span>
    </div>
  );
}

export function BookPhotos({ photos, kept, setKept, coverId, setCoverId, max }: { photos: Photo[]; kept: Set<number>; setKept: React.Dispatch<React.SetStateAction<Set<number>>>; coverId: number | null; setCoverId: React.Dispatch<React.SetStateAction<number | null>>; max: number }) {
  if (!photos.length) return null;
  const tooMany = kept.size > max;
  return (
    <section>
      <div className="flex items-baseline gap-3 mb-1.5">
        <h3 className="text-sm font-semibold">{tr("Photos")}</h3>
        <span className={`text-xs ${tooMany ? 'text-destructive' : 'text-muted-foreground'}`} role="status">{tooMany ? tr("{0} choisies : {1} au maximum", kept.size, max) : tr("{0} sur {1} dans le livre", kept.size, photos.length)}</span>
        <button type="button" className="ml-auto text-xs hover:text-brand" onClick={() => setKept(new Set(photos.map((p) => p.id)))}>{tr("Toutes")}</button>
        <button type="button" className="text-xs hover:text-brand" onClick={() => setKept(new Set())}>{tr("Aucune")}</button>
      </div>
      <div className="grid grid-cols-6 gap-2 max-h-64 overflow-y-auto p-1">
        {photos.map((p) => <Thumb key={p.id} photo={p} kept={kept.has(p.id)} cover={coverId === p.id} onToggle={() => setKept((s) => flip(s, p.id))} onCover={() => setCoverId((c) => (c === p.id ? null : p.id))} />)}
      </div>
      <p className="text-[11px] text-muted-foreground mt-1">{tr("Cliquez sur une photo pour la garder ou l'enlever. L'étoile choisit la couverture.")}</p>
    </section>
  );
}
