// Préparer le livre « Les générations » : sens, nombre de générations, photos, couverture, titres ; en PDF illustré ou en Word à compléter.

import { tr } from "@/lib/i18n";
import { useIncludePrivate } from "@/components/family/Private";
import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { BookPhotos, type Photo } from '@/components/family/BookPhotos';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const fieldClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
interface Plan { name: string; coverId: number | null; maxPhotos: number; people: number; truncated: boolean; without: number; photos: Photo[]; chapters: { key: string; name: string }[] }

export function GenerationsBookForm({ personId, options, onPerson }: { personId: string; options: React.ReactNode; onPerson: (id: string) => void }) {
  const [mode, setMode] = useState('ascendants');
  const [generations, setGenerations] = useState('4');
  const [format, setFormat] = useState<'pdf' | 'docx'>('pdf');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [kept, setKept] = useState<Set<number>>(new Set());
  const [coverId, setCoverId] = useState<number | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [photos, setPhotos] = useState(true);
  const [hideLiving, setHideLiving] = useState(false);
  const [includePrivate, privateOption] = useIncludePrivate();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const word = format === 'docx';

  useEffect(() => { setTitles({}); setTitle(''); }, [personId, mode]);
  useEffect(() => {
    if (!personId) return;
    let off = false;
    setPlan(null); setError(''); setInfo('');
    invoke('book:generations-prepare', { personId, mode, generations: Number(generations), hideLiving, includePrivate }).then((r) => {
      if (off) return;
      if (!r?.success) { setError(r?.error || tr("Livre impossible")); return; }
      setPlan(r); setCoverId(r.coverId); setKept(new Set(r.photos.filter((p: Photo) => p.selected).map((p: Photo) => p.id)));
    }).catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    return () => { off = true; };
  }, [personId, mode, generations, hideLiving, includePrivate]);

  const create = async () => {
    setBusy(true); setInfo('');
    try {
      const common = { personId, mode, generations: Number(generations), title, author, hideLiving, includePrivate };
      const r = word ? await invoke('book:generate', { ...common, photos }) : await invoke('book:generations-generate', { ...common, photoIds: [...kept], coverId, titles });
      if (r?.success) {
        const s = r.stats;
        setInfo([tr("{0} personne{1}, {2} génération{3}{4} · {5} Mo{6}", s.people, s.people > 1 ? 's' : '', s.generations, s.generations > 1 ? 's' : '', s.photos ? tr(", {0} photo{1}", s.photos, s.photos > 1 ? 's' : '') : '', (r.bytes / 1048576).toFixed(1), ''),
          s.pages ? tr("{0} page{1}.", s.pages, s.pages > 1 ? 's' : '') : '', s.treeAt ? tr("Arbre pages {0} et {1}.", s.treeAt, s.treeAt + 1) : '',
          s.missing ? tr("{0} image{1} introuvable{1} ou illisible{1}, laissée{1} de côté.", s.missing, s.missing > 1 ? 's' : '') : ''].filter(Boolean).join(' '));
        toast.success(tr("Livre enregistré : {0}", r.filePath));
      } else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Livre impossible"));
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-[1.3fr_1.3fr_.6fr] gap-2">
        <label className="text-xs space-y-1 block">{tr("Personne de départ")}
          <select className={fieldClass} value={personId} onChange={(e) => onPerson(e.target.value)} aria-label={tr("Personne de départ du livre")}>{options}</select>
        </label>
        <label className="text-xs space-y-1 block">{tr("Sens du livre")}
          <select className={fieldClass} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="ascendants">{tr("Remonter vers ses ancêtres")}</option><option value="descendants">{tr("Descendre vers ses descendants")}</option>
          </select>
        </label>
        <label className="text-xs space-y-1 block">{tr("Générations")}
          <select className={fieldClass} value={generations} onChange={(e) => setGenerations(e.target.value)} aria-label={tr("Générations du livre")}>{[2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
      </div>
      <label className="text-xs space-y-1 block">{tr("Format")}
        <select className={fieldClass} value={format} onChange={(e) => setFormat(e.target.value === 'docx' ? 'docx' : 'pdf')} aria-label={tr("Format du livre")}>
          <option value="pdf">{tr("PDF : le livre illustré, prêt à imprimer")}</option>
          <option value="docx">{tr("Word (.docx) : plus simple, à compléter vous-même")}</option>
        </select>
      </label>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {plan && (
        <>
          <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{tr("{0} personne{1} dans ce livre.", plan.people, plan.people > 1 ? 's' : '')}{' '}
            {plan.truncated ? tr("Il est limité à 800 personnes : choisissez moins de générations pour tout y retrouver.") : plan.without > 0 ? tr("Sans photo : {0}.", plan.without) : ''}</p>
          {!word && <BookPhotos photos={plan.photos} kept={kept} setKept={setKept} coverId={coverId} setCoverId={setCoverId} max={plan.maxPhotos} />}
          {!word && (
            <section>
              <h3 className="text-sm font-semibold mb-1.5">{tr("Titres des chapitres (facultatif)")}</h3>
              <div className="grid sm:grid-cols-2 gap-2">
                {plan.chapters.map((c) => <label key={c.key} className="text-xs space-y-1 block">{c.name}<input className={fieldClass} maxLength={80} value={titles[c.key] ?? ''} placeholder={c.name} onChange={(e) => setTitles((t) => ({ ...t, [c.key]: e.target.value }))} /></label>)}
              </div>
            </section>
          )}
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="text-xs space-y-1 block">{tr("Titre (facultatif)")}<input className={fieldClass} value={title} maxLength={120} placeholder={mode === 'descendants' ? tr("Les descendants de {0}", plan.name) : tr("Livre de famille de {0}", plan.name)} onChange={(e) => setTitle(e.target.value)} aria-label={tr("Titre du livre")} /></label>
            <label className="text-xs space-y-1 block">{tr("Auteur (facultatif)")}<input className={fieldClass} value={author} maxLength={120} placeholder={tr("Votre nom")} onChange={(e) => setAuthor(e.target.value)} aria-label={tr("Auteur du livre")} /></label>
          </div>
        </>
      )}
      {word && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} />{tr("Inclure les portraits et les photos (jusqu'à 3 par personne)")}</label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Masquer les personnes vivantes (et les photos où elles sont reconnues)")}</label>
      {privateOption}
      {info && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{info}</p>}
      <div className="flex items-center gap-3 justify-end">
        <span className="text-[11px] text-muted-foreground">{word ? tr("Le fichier Word garde les titres structurés (volet de navigation).") : tr("PDF au format A4. Pour voir l'arbre entier à l'écran, choisissez l'affichage sur deux pages avec couverture.")}</span>
        <Button onClick={create} disabled={busy || !plan || (!word && kept.size > plan.maxPhotos)} className="gap-1.5 shrink-0"><BookOpen size={14} />{busy ? tr("Création du livre…") : tr("Créer le livre ({0})", word ? 'Word' : 'PDF')}</Button>
      </div>
    </div>
  );
}
