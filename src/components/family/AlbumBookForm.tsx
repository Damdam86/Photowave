// Préparer le livre « L'album » : ce qu'il raconte (période, album, événement, branche), photos, couverture, titres des chapitres.

import { tr } from "@/lib/i18n";
import { useIncludePrivate } from "@/components/family/Private";
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { BookPhotos, type Photo } from '@/components/family/BookPhotos';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const fieldClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
type Kind = 'period' | 'album' | 'event' | 'branch';
interface Choice { id: number | string; name: string; count: number }
interface Sources { from: number | null; to: number | null; albums: Choice[]; events: Choice[] }
interface Plan { title: string; coverId: number | null; maxPhotos: number; total: number; undated: number; photos: Photo[] }

/** `albumId` : livre d'un album précis, ouvert depuis la page des albums. */
export function AlbumBookForm({ personId = '', options, onPerson, albumId }: { personId?: string; options?: React.ReactNode; onPerson?: (id: string) => void; albumId?: number }) {
  const [sources, setSources] = useState<Sources | null>(null);
  const [kind, setKind] = useState<Kind>(albumId != null ? 'album' : 'period');
  const [years, setYears] = useState({ from: '', to: '' });
  const [album, setAlbum] = useState<number | null>(albumId ?? null);
  const [event, setEvent] = useState<string | null>(null);
  const [mode, setMode] = useState('both');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [kept, setKept] = useState<Set<number>>(new Set());
  const [coverId, setCoverId] = useState<number | null>(null);
  const [chapters, setChapters] = useState<{ key: string; name: string; count: number }[]>([]);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [spreads, setSpreads] = useState(true);
  const [hideLiving, setHideLiving] = useState(false);
  const [includePrivate, privateOption] = useIncludePrivate();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  useEffect(() => {
    invoke('book:album-sources', { includePrivate }).then((r) => {
      if (!r?.success) { setError(r?.error || tr("Livre impossible")); return; }
      setSources(r); setAlbum((a) => a ?? r.albums[0]?.id ?? null); setEvent((x) => (r.events.some((v: { id: string }) => v.id === x) ? x : r.events[0]?.id ?? null));
    }).catch((e) => setError(String(e?.message ?? e)));
  }, [includePrivate]);

  const source = useMemo(() => {
    const year = (t: string) => (/^\d{4}$/.test(t) ? Number(t) : null);
    if (kind === 'album') return album == null ? null : { kind, albumId: album };
    if (kind === 'event') return event == null ? null : { kind, eventId: event };
    if (kind === 'branch') return personId ? { kind, personId, mode } : null;
    // Une année en cours de saisie ne relance rien.
    return (years.from && year(years.from) == null) || (years.to && year(years.to) == null) ? null : { kind, from: year(years.from), to: year(years.to) };
  }, [kind, album, event, personId, mode, years]);

  useEffect(() => { setTitles({}); setTitle(''); }, [kind, album, event, personId, mode]);
  useEffect(() => {
    setPlan(null); setError(''); setInfo(''); setChapters([]);
    if (!source) return;
    let off = false;
    invoke('book:album-prepare', { source, hideLiving, includePrivate }).then((r) => {
      if (off) return;
      if (!r?.success) { setError(r?.error || tr("Livre impossible")); return; }
      setPlan(r); setCoverId(r.coverId); setKept(new Set(r.photos.filter((p: Photo) => p.selected).map((p: Photo) => p.id)));
    }).catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    return () => { off = true; };
  }, [source, hideLiving, includePrivate]);
  // Les chapitres suivent les photos cochées.
  useEffect(() => {
    if (!plan || !source) return;
    let off = false;
    const t = setTimeout(() => { invoke('book:album-chapters', { source, hideLiving, includePrivate, photoIds: [...kept] }).then((r) => { if (!off && r?.success) setChapters(r.chapters); }).catch(() => {}); }, 250);
    return () => { off = true; clearTimeout(t); };
  }, [plan, source, hideLiving, includePrivate, kept]);

  const create = async () => {
    setBusy(true); setInfo('');
    try {
      const r = await invoke('book:album-generate', { source, proposed: plan?.title, photoIds: [...kept], coverId, titles, title, author, hideLiving, includePrivate, spreads });
      if (r?.success) {
        const s = r.stats;
        setInfo([tr("{0} page{1}, {2} photo{3} · {4} Mo", s.pages, s.pages > 1 ? 's' : '', s.photos, s.photos > 1 ? 's' : '', (r.bytes / 1048576).toFixed(1)),
          s.doubles ? tr("{0} photo{1} sur une double page.", s.doubles, s.doubles > 1 ? 's' : '') : '',
          s.missing ? tr("{0} image{1} introuvable{1} ou illisible{1}, laissée{1} de côté.", s.missing, s.missing > 1 ? 's' : '') : ''].filter(Boolean).join(' '));
        toast.success(tr("Livre enregistré : {0}", r.filePath));
      } else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Livre impossible"));
    } finally { setBusy(false); }
  };

  const kinds: [Kind, string, boolean][] = [['period', tr("Une période"), true], ['album', tr("Un de mes albums"), !!sources?.albums.length], ['event', tr("Un événement"), !!sources?.events.length], ['branch', tr("Une branche"), !!personId]];
  const optionOf = (c: Choice) => <option key={c.id} value={c.id}>{`${c.name} (${c.count})`}</option>;
  return (
    <div className="space-y-4">
      {albumId == null && (
        <div className="grid sm:grid-cols-2 gap-2">
          <label className="text-xs space-y-1 block">{tr("Ce que raconte l'album")}
            <select className={fieldClass} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{kinds.map(([k, name, ok]) => <option key={k} value={k} disabled={!ok}>{name}</option>)}</select>
          </label>
          {kind === 'period' && (
            <div className="grid grid-cols-2 gap-2">
              {(['from', 'to'] as const).map((k) => <label key={k} className="text-xs space-y-1 block">{k === 'from' ? tr("De l'année") : tr("À l'année")}<input className={fieldClass} inputMode="numeric" maxLength={4} value={years[k]} placeholder={String(sources?.[k] ?? '')} onChange={(e) => setYears((y) => ({ ...y, [k]: e.target.value.replace(/\D/g, '') }))} /></label>)}
            </div>
          )}
          {kind === 'album' && <label className="text-xs space-y-1 block">{tr("Album")}<select className={fieldClass} value={album ?? ''} onChange={(e) => setAlbum(Number(e.target.value))}>{sources?.albums.map(optionOf)}</select></label>}
          {kind === 'event' && <label className="text-xs space-y-1 block">{tr("Événement")}<select className={fieldClass} value={event ?? ''} onChange={(e) => setEvent(e.target.value)}>{sources?.events.map(optionOf)}</select></label>}
          {kind === 'branch' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs space-y-1 block">{tr("Personne")}<select className={fieldClass} value={personId} onChange={(e) => onPerson?.(e.target.value)}>{options}</select></label>
              <label className="text-xs space-y-1 block">{tr("Avec")}<select className={fieldClass} value={mode} onChange={(e) => setMode(e.target.value)}><option value="both">{tr("Ancêtres et descendants")}</option><option value="ancestors">{tr("Ses ancêtres")}</option><option value="descendants">{tr("Ses descendants")}</option></select></label>
            </div>
          )}
        </div>
      )}
      {kind === 'event' && <p className="text-[11px] text-muted-foreground">{tr("Seuls les événements reliés à au moins une photo sont proposés.")}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {plan && plan.total === 0 && <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{kind === 'period' && (years.from || years.to) ? tr("Aucune photo datée dans cette période.") : tr("Aucune photo pour ce choix.")}</p>}
      {plan && plan.total > 0 && (
        <>
          {(plan.photos.length < plan.total || plan.undated > 0) && <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">{[plan.photos.length < plan.total ? tr("{0} photos au total : les {1} mieux notées sont affichées.", plan.total, plan.photos.length) : '', plan.undated > 0 ? tr("{0} photo{1} sans date : elles iront à la fin du livre.", plan.undated, plan.undated > 1 ? 's' : '') : ''].filter(Boolean).join(' ')}</p>}
          <BookPhotos photos={plan.photos} kept={kept} setKept={setKept} coverId={coverId} setCoverId={setCoverId} max={plan.maxPhotos} />
          {chapters.length > 1 && (
            <section>
              <h3 className="text-sm font-semibold mb-1.5">{tr("Titres des chapitres (facultatif)")}</h3>
              <div className="grid sm:grid-cols-2 gap-2">
                {chapters.map((c) => <label key={c.key} className="text-xs space-y-1 block">{tr("{0} · {1} photo{2}", c.name, c.count, c.count > 1 ? 's' : '')}<input className={fieldClass} maxLength={80} value={titles[c.key] ?? ''} placeholder={c.name} onChange={(e) => setTitles((t) => ({ ...t, [c.key]: e.target.value }))} /></label>)}
              </div>
            </section>
          )}
          <div className="grid sm:grid-cols-2 gap-2">
            <label className="text-xs space-y-1 block">{tr("Titre (facultatif)")}<input className={fieldClass} value={title} maxLength={120} placeholder={plan.title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="text-xs space-y-1 block">{tr("Auteur (facultatif)")}<input className={fieldClass} value={author} maxLength={120} placeholder={tr("Votre nom")} onChange={(e) => setAuthor(e.target.value)} /></label>
          </div>
        </>
      )}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={spreads} onChange={(e) => setSpreads(e.target.checked)} /><span>{tr("Ouvrir une belle photo sur deux pages dans chaque chapitre")}<span className="block text-[11px] text-muted-foreground">{tr("Choisie parmi vos favorites et vos photos notées 4 ou 5, si elle est assez grande et si aucun visage ne tombe dans la pliure. La recherche des visages doit avoir été faite.")}</span></span></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Enlever les photos où des personnes vivantes sont reconnues")}</label>
      {privateOption}
      {info && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{info}</p>}
      <div className="flex items-center gap-3 justify-end">
        <span className="text-[11px] text-muted-foreground">{tr("PDF au format A4. À l'écran, choisissez l'affichage sur deux pages avec couverture.")}</span>
        <Button onClick={create} disabled={busy || !plan || !kept.size || kept.size > plan.maxPhotos} className="gap-1.5 shrink-0"><BookOpen size={14} />{busy ? tr("Création du livre…") : tr("Créer le livre ({0})", 'PDF')}</Button>
      </div>
    </div>
  );
}
