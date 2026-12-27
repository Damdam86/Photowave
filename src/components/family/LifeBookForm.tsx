// Préparer le livre « Une vie » : photo de couverture, photos à garder, moments de la frise, titres des chapitres.

import { tr } from "@/lib/i18n";
import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Star } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const fieldClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

interface Photo { id: number; name: string; year: number | null; date: string; age: number | null; favorite: boolean; odd: boolean; selected: boolean }
interface Moment { key: string; label: string; year: number; age: number | null; selected: boolean }
interface Plan { name: string; coverId: number | null; maxPhotos: number; friezeMax: number; photos: Photo[]; moments: Moment[]; chapters: { key: string; years: string }[]; acts: number; undated: number; missing: string[] }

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

export function LifeBookForm({ personId, options, onPerson }: { personId: string; options: React.ReactNode; onPerson: (id: string) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [kept, setKept] = useState<Set<number>>(new Set());
  const [frieze, setFrieze] = useState<Set<string>>(new Set());
  const [coverId, setCoverId] = useState<number | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [hideLiving, setHideLiving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  useEffect(() => { setTitles({}); setTitle(''); }, [personId]);
  useEffect(() => {
    if (!personId) return;
    let off = false;
    setPlan(null); setError(''); setInfo('');
    invoke('book:life-prepare', { personId, hideLiving }).then((r) => {
      if (off) return;
      if (!r?.success) { setError(r?.error || tr("Livre impossible")); return; }
      setPlan(r); setCoverId(r.coverId);
      setKept(new Set(r.photos.filter((p: Photo) => p.selected).map((p: Photo) => p.id)));
      setFrieze(new Set(r.moments.filter((m: Moment) => m.selected).map((m: Moment) => m.key)));
    }).catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    return () => { off = true; };
  }, [personId, hideLiving]);

  const flip = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };
  const create = async () => {
    setBusy(true); setInfo('');
    try {
      const r = await invoke('book:life-generate', { personId, photoIds: [...kept], friezeKeys: [...frieze], coverId, titles, title, author, hideLiving });
      if (r?.success) {
        const s = r.stats;
        setInfo([tr("{0} page{1}, {2} photo{3} · {4} Mo", s.pages, s.pages > 1 ? 's' : '', s.photos, s.photos > 1 ? 's' : '', (r.bytes / 1048576).toFixed(1)),
          s.friezeAt ? tr("Frise pages {0} et {1}.", s.friezeAt, s.friezeAt + 1) : tr("Pas de frise : il faut au moins trois moments datés."),
          s.friezeDropped ? tr("Hors de la frise, faute de place : {0} moment{1}. À retrouver dans les chapitres.", s.friezeDropped, s.friezeDropped > 1 ? 's' : '') : '',
          s.missing ? tr("{0} image{1} introuvable{1} ou illisible{1}, laissée{1} de côté.", s.missing, s.missing > 1 ? 's' : '') : ''].filter(Boolean).join(' '));
        toast.success(tr("Livre enregistré : {0}", r.filePath));
      } else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Livre impossible"));
    } finally { setBusy(false); }
  };
  const tooMany = !!plan && kept.size > plan.maxPhotos;

  return (
    <div className="space-y-4">
      <label className="text-xs space-y-1 block">{tr("Personne")}
        <select className={fieldClass} value={personId} onChange={(e) => onPerson(e.target.value)} aria-label={tr("Personne du livre")}>{options}</select>
      </label>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {plan && (
        <>
          {(plan.undated > 0 || plan.missing.length > 0) && (
            <ul className="rounded-md bg-muted/50 px-3 py-2 text-sm space-y-0.5">
              {plan.undated > 0 && <li>{tr("{0} photo{1} sans date : elles iront à la fin du livre.", plan.undated, plan.undated > 1 ? 's' : '')}</li>}
              {plan.missing.includes('photos') && <li>{tr("Aucune photo n'est reliée à cette personne.")}</li>}
              {plan.missing.includes('birth') && <li>{tr("Sa date de naissance manque : les âges ne seront pas indiqués.")}</li>}
              {plan.missing.includes('moments') && <li>{tr("Peu de moments datés sur sa fiche : ajoutez-en pour une frise plus riche.")}</li>}
            </ul>
          )}
          {plan.photos.length > 0 && (
            <section>
              <div className="flex items-baseline gap-3 mb-1.5">
                <h3 className="text-sm font-semibold">{tr("Photos")}</h3>
                <span className={`text-xs ${tooMany ? 'text-destructive' : 'text-muted-foreground'}`} role="status">{tooMany ? tr("{0} choisies : {1} au maximum", kept.size, plan.maxPhotos) : tr("{0} sur {1} dans le livre", kept.size, plan.photos.length)}</span>
                <button type="button" className="ml-auto text-xs hover:text-brand" onClick={() => setKept(new Set(plan.photos.map((p) => p.id)))}>{tr("Toutes")}</button>
                <button type="button" className="text-xs hover:text-brand" onClick={() => setKept(new Set())}>{tr("Aucune")}</button>
              </div>
              <div className="grid grid-cols-6 gap-2 max-h-64 overflow-y-auto p-1">
                {plan.photos.map((p) => <Thumb key={p.id} photo={p} kept={kept.has(p.id)} cover={coverId === p.id} onToggle={() => setKept((s) => flip(s, p.id))} onCover={() => setCoverId((c) => (c === p.id ? null : p.id))} />)}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">{tr("Cliquez sur une photo pour la garder ou l'enlever. L'étoile choisit la couverture.")}</p>
            </section>
          )}
          {plan.moments.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold mb-1.5">{tr("Sur la frise")}</h3>
              <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 max-h-40 overflow-y-auto">
                {plan.moments.map((m) => (
                  <label key={m.key} className="flex items-baseline gap-2 text-sm min-w-0"><input type="checkbox" checked={frieze.has(m.key)} onChange={() => setFrieze((s) => flip(s, m.key))} /><span className="tabular-nums text-muted-foreground">{m.year}</span><span className="truncate" title={m.label}>{m.label}</span></label>
                ))}
              </div>
              {frieze.size > plan.friezeMax && <p className="text-[11px] text-muted-foreground mt-1">{tr("Au-delà de {0} moments, les moins importants risquent de ne pas tenir.", plan.friezeMax)}</p>}
            </section>
          )}
          {plan.chapters.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold mb-1.5">{tr("Titres des chapitres (facultatif)")}</h3>
              <div className="grid sm:grid-cols-2 gap-2">
                {plan.chapters.map((c) => <label key={c.key} className="text-xs space-y-1 block">{c.years}<input className={fieldClass} maxLength={80} value={titles[c.key] ?? ''} placeholder={c.years} onChange={(e) => setTitles((t) => ({ ...t, [c.key]: e.target.value }))} /></label>)}
              </div>
            </section>
          )}
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="text-xs space-y-1 block">{tr("Titre (facultatif)")}<input className={fieldClass} value={title} maxLength={120} placeholder={plan.name} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="text-xs space-y-1 block">{tr("Auteur (facultatif)")}<input className={fieldClass} value={author} maxLength={120} placeholder={tr("Votre nom")} onChange={(e) => setAuthor(e.target.value)} /></label>
          </div>
        </>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Masquer les autres personnes vivantes (et les photos où elles sont reconnues)")}</label>
      {info && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{info}</p>}
      <div className="flex items-center gap-3 justify-end">
        <span className="text-[11px] text-muted-foreground">{tr("PDF au format A4. Pour voir la frise entière à l'écran, choisissez l'affichage sur deux pages avec couverture.")}</span>
        <Button onClick={create} disabled={busy || !plan || tooMany} className="gap-1.5 shrink-0"><BookOpen size={14} />{busy ? tr("Création du livre…") : tr("Créer le livre ({0})", 'PDF')}</Button>
      </div>
    </div>
  );
}
