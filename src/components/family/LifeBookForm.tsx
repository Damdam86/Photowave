// Préparer le livre « Une vie » : photo de couverture, photos à garder, moments de la frise, titres des chapitres.

import { tr } from "@/lib/i18n";
import { useIncludePrivate } from "@/components/family/Private";
import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { BookPhotos, flip, type Photo } from '@/components/family/BookPhotos';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const fieldClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

interface Moment { key: string; label: string; year: number; age: number | null; selected: boolean }
interface Plan { name: string; coverId: number | null; maxPhotos: number; friezeMax: number; photos: Photo[]; moments: Moment[]; chapters: { key: string; years: string }[]; acts: number; undated: number; missing: string[] }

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
  const [includePrivate, privateOption] = useIncludePrivate();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  useEffect(() => { setTitles({}); setTitle(''); }, [personId]);
  useEffect(() => {
    if (!personId) return;
    let off = false;
    setPlan(null); setError(''); setInfo('');
    invoke('book:life-prepare', { personId, hideLiving, includePrivate }).then((r) => {
      if (off) return;
      if (!r?.success) { setError(r?.error || tr("Livre impossible")); return; }
      setPlan(r); setCoverId(r.coverId);
      setKept(new Set(r.photos.filter((p: Photo) => p.selected).map((p: Photo) => p.id)));
      setFrieze(new Set(r.moments.filter((m: Moment) => m.selected).map((m: Moment) => m.key)));
    }).catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    return () => { off = true; };
  }, [personId, hideLiving, includePrivate]);

  const create = async () => {
    setBusy(true); setInfo('');
    try {
      const r = await invoke('book:life-generate', { personId, photoIds: [...kept], friezeKeys: [...frieze], coverId, titles, title, author, hideLiving, includePrivate });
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
          <BookPhotos photos={plan.photos} kept={kept} setKept={setKept} coverId={coverId} setCoverId={setCoverId} max={plan.maxPhotos} />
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
      {privateOption}
      {info && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{info}</p>}
      <div className="flex items-center gap-3 justify-end">
        <span className="text-[11px] text-muted-foreground">{tr("PDF au format A4. Pour voir la frise entière à l'écran, choisissez l'affichage sur deux pages avec couverture.")}</span>
        <Button onClick={create} disabled={busy || !plan || tooMany} className="gap-1.5 shrink-0"><BookOpen size={14} />{busy ? tr("Création du livre…") : tr("Créer le livre ({0})", 'PDF')}</Button>
      </div>
    </div>
  );
}
