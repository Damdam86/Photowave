// Préparer un grand arbre à imprimer : forme, taille du papier, portraits. L'aperçu est le vrai dessin (initiales à la place des photos).

import { LOCALE, tr } from "@/lib/i18n";
import { useIncludePrivate } from "@/components/family/Private";
import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PanZoom } from '@/components/PanZoom';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const fieldClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
interface Stats { people: number; generations: number; width: number; height: number; whole: [number, number]; textPt: number; sheets: { x: number; y: number; n: number } | null; loops?: { parent: string; child: string }[] }
interface Preview { svg: string; title: string; stats: Stats; portraits: number }
const cm = (mm: number) => (mm / 10).toLocaleString(LOCALE, { maximumFractionDigits: mm < 1000 ? 1 : 0 });

export function TreeChartForm({ personId, options, onPerson }: { personId: string; options: React.ReactNode; onPerson: (id: string) => void }) {
  const [type, setType] = useState('ancestors');
  const [generations, setGenerations] = useState('5');
  const [horizontal, setHorizontal] = useState(false);
  const [paper, setPaper] = useState('free');
  const [photos, setPhotos] = useState(true);
  const [hideLiving, setHideLiving] = useState(false);
  const [includePrivate, privateOption] = useIncludePrivate();
  const [title, setTitle] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choices = { personId, type, generations: Number(generations), horizontal: horizontal && type !== 'fan', paper, photos, hideLiving, includePrivate, title };
  const key = JSON.stringify(choices);

  useEffect(() => {
    if (!personId) return;
    let off = false;
    const t = setTimeout(() => {
      invoke('chart:preview', JSON.parse(key)).then((r) => {
        if (off) return;
        if (r?.success) { setPreview(r); setError(''); } else { setPreview(null); setError(r?.error || tr("Arbre impossible")); }
      }).catch((e) => { if (!off) { setPreview(null); setError(String(e?.message ?? e)); } });
    }, 200);
    return () => { off = true; clearTimeout(t); };
  }, [personId, key]);

  const src = useMemo(() => (preview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : ''), [preview]);
  const create = async () => {
    setBusy(true);
    try {
      const r = await invoke('chart:generate', choices);
      if (r?.success) toast.success(tr("Arbre enregistré : {0}", r.filePath));
      else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Arbre impossible"));
    } finally { setBusy(false); }
  };
  const s = preview?.stats;
  return (
    <div className="grid min-h-0 min-w-0 gap-4 lg:h-full lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="flex min-h-0 min-w-0 flex-col gap-3">
      <div className="min-h-0 space-y-4 lg:flex-1 lg:overflow-y-auto lg:pr-2">
      <div role="radiogroup" aria-label={tr("Forme de l'arbre")} className="grid grid-cols-2 gap-2">
        {([['ancestors', tr("Ancêtres"), tr("On remonte.")], ['descendants', tr("Descendants"), tr("On descend, avec les conjoints.")], ['hourglass', tr("Sablier"), tr("Les deux à la fois.")], ['fan', tr("Éventail"), tr("Les ancêtres en demi-cercle.")], ['whole', tr("Toute la famille"), tr("Tout ce qui est relié.")]] as const).map(([k, name, what]) => (
          <button key={k} type="button" role="radio" aria-checked={type === k} onClick={() => setType(k)} className={`rounded-lg border p-2.5 text-left ${type === k ? 'border-brand bg-muted/50' : 'border-border hover:bg-muted/30'}`}>
            <span className="block text-sm font-semibold">{name}</span><span className="block text-[11px] text-muted-foreground mt-0.5">{what}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        <label className="text-xs space-y-1 block">{tr("Personne de départ")}
          <select className={fieldClass} value={personId} onChange={(e) => onPerson(e.target.value)} aria-label={tr("Personne de départ de l'arbre")}>{options}</select>
        </label>
        <label className="text-xs space-y-1 block">{tr("Titre (facultatif)")}<input className={fieldClass} value={title} maxLength={120} placeholder={preview && !title ? preview.title : ''} onChange={(e) => setTitle(e.target.value)} aria-label={tr("Titre de l'arbre")} /></label>
        <label className="text-xs space-y-1 block">{tr("Papier")}
          <select className={fieldClass} value={paper} onChange={(e) => setPaper(e.target.value)} aria-label={tr("Taille du papier")}>
            <option value="free">{tr("Une seule page, à la taille de l'arbre")}</option>
            <option value="tiles">{tr("Feuilles A4 à assembler, chez soi")}</option>
            {['A4', 'A3', 'A2', 'A1', 'A0'].map((p) => <option key={p} value={p.toLowerCase()}>{tr("Une page {0}", p)}</option>)}
          </select>
        </label>
        {type !== 'whole' && (
          <label className="text-xs space-y-1 block">{type === 'hourglass' ? tr("Générations de chaque côté") : tr("Générations")}
            <select className={fieldClass} value={generations} onChange={(e) => setGenerations(e.target.value)} aria-label={tr("Générations de l'arbre")}>{[2, 3, 4, 5, 6, 7, 8, 10, 12].filter((n) => type !== 'fan' || n <= 8).map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} />{tr("Avec les portraits")}</label>
        {type !== 'fan' && <label className="flex items-center gap-2"><input type="checkbox" checked={horizontal} onChange={(e) => setHorizontal(e.target.checked)} />{tr("Arbre couché (plus compact quand la famille est grande)")}</label>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Masquer les personnes vivantes")}</label>
      </div>
      {privateOption}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {preview && s && (
          <div className="rounded-md bg-muted/50 px-3 py-2 text-sm space-y-0.5" role="status">
            <p>{tr("{0} personne{1} sur {2} génération{3}", s.people.toLocaleString(LOCALE), s.people > 1 ? 's' : '', s.generations, s.generations > 1 ? 's' : '')}{' · '}
              {s.sheets ? tr("{0} feuille{1} A4 ({2} × {3}), arbre de {4} × {5} cm", s.sheets.n, s.sheets.n > 1 ? 's' : '', s.sheets.x, s.sheets.y, cm(s.whole[0]), cm(s.whole[1])) : tr("page de {0} × {1} cm", cm(s.width), cm(s.height))}</p>
            {photos && <p className="text-xs text-muted-foreground">{tr("Avec un portrait : {0}. Les autres gardent leurs initiales.", preview.portraits.toLocaleString(LOCALE))}</p>}
            {s.textPt < 5 && <p className="text-xs text-amber-600 dark:text-amber-400">{tr("Les noms feraient {0} points de haut : trop petit pour être lu. Prenez une page plus grande, moins de générations ou l'arbre couché sans portraits.", s.textPt.toLocaleString(LOCALE))}</p>}
            {!!s.loops?.length && <p className="text-xs text-amber-600 dark:text-amber-400">{tr("Lien ignoré : {0} est à la fois parent et descendant(e) de {1}. Corrigez-le dans « À vérifier et relier ».", s.loops[0].parent, s.loops[0].child)}</p>}
            {s.sheets && <p className="text-xs text-muted-foreground">{tr("Imprimez à 100 % (« taille réelle »). Les feuilles se recouvrent d'un centimètre : coupez sur les pointillés, puis collez.")}</p>}
          </div>
      )}
      </div>
      <div className="space-y-2">
        <Button onClick={create} disabled={busy || !preview} className="w-full gap-1.5"><Printer size={14} />{busy ? tr("Création…") : tr("Créer le PDF")}</Button>
        <p className="text-[11px] text-muted-foreground">{tr("Pour une grande page, donnez le PDF à un imprimeur ou à un magasin de reprographie.")}</p>
      </div>
      </div>
      {preview && s && <PanZoom src={src} alt={tr("Aperçu de l'arbre")} width={s.whole[0]} height={s.whole[1]} max={7} className="h-[60vh] lg:h-full" />}
    </div>
  );
}
