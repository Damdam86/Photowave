// Deux fiches côte à côte : ce qui concorde, ce qui diffère, les indices pour et contre. On garde la bonne valeur, ligne par ligne, puis on fusionne.
import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PhotoThumb } from '@/components/PhotoThumb';
import { invoke, years, type Mini, type PersonCard } from './types';

type Side = 'a' | 'b';
type Field = 'name' | 'gender' | 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'profession';
interface Result { a: PersonCard; b: PersonCard; why: { ok: boolean; text: string }[]; level: 'likely' | 'possible' | 'unlikely'; blocked: boolean; keep: Side; parentsAfter: number }

export const LEVEL: Record<Result['level'], { label: string; tone: string }> = {
  likely: { label: tr("Sans doute la même personne"), tone: 'bg-green-500/15 text-green-600 dark:text-green-400' },
  possible: { label: tr("À vérifier"), tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  unlikely: { label: tr("Sans doute deux personnes"), tone: 'bg-muted text-muted-foreground' },
};
const FIELDS: [Field, string][] = [['name', tr("Nom")], ['gender', tr("Sexe")], ['birth_date', tr("Naissance")], ['birth_place', tr("Lieu de naissance")], ['death_date', tr("Décès")], ['death_place', tr("Lieu de décès")], ['profession', tr("Profession")]];
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** @param onDone  la paire est réglée (fusionnée ou écartée) ; @param onSkip  la suivante, sans décider */
export function ComparePeople({ pair, rest, onClose, onDone, onSkip, onOpen }: { pair: { a: string; b: string } | null; rest: number; onClose: () => void; onDone: (merged: boolean) => void; onSkip?: () => void; onOpen: (id: string) => void }) {
  const [r, setR] = useState<Result | null>(null);
  const [pick, setPick] = useState<Partial<Record<Field, Side>>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setR(null); setPick({});
    if (!pair) return;
    let off = false;
    invoke('genealogy:compare', { a: pair.a, b: pair.b }).then((x) => { if (off) return; if (x?.success) setR(x); else { toast.error(x?.error || tr("Personne introuvable")); onClose(); } });
    return () => { off = true; };
  }, [pair?.a, pair?.b]);

  const chosen = (f: Field): Side => pick[f] ?? (r!.a[f] && !r!.b[f] ? 'a' : r!.b[f] && !r!.a[f] ? 'b' : r!.keep);
  const merge = async () => {
    if (!r) return;
    setBusy(true);
    try {
      const keep = r[r.keep], drop = r[r.keep === 'a' ? 'b' : 'a'];
      const res = await invoke('genealogy:merge', { keepId: keep.id, dropId: drop.id, take: FIELDS.map(([f]) => f).filter((f) => chosen(f) !== r.keep) });
      if (!res?.success) { toast.error(res?.error || tr("Fusion impossible")); return; }
      toast.success(tr("Fiches fusionnées : photos, parents, enfants et événements sont réunis"));
      onDone(true);
    } finally { setBusy(false); }
  };
  const different = async () => {
    if (!pair) return;
    const { a, b } = pair, res = await invoke('genealogy:review', { kind: 'duplicate', a, b });
    if (!res?.success) { toast.error(res?.error || tr("Action impossible")); return; }
    toast.success(tr("Noté : ce sont deux personnes différentes. Cette paire ne sera plus proposée."));
    onDone(false);
  };

  const people = (list: Mini[], other: Mini[]) => {
    const ids = new Set(other.map((m) => m.id)), names = new Set(other.map((m) => plain(m.name)));
    return list.length ? <ul className="space-y-0.5">{list.map((m) => <li key={m.id} className={ids.has(m.id) || names.has(plain(m.name)) ? 'font-medium text-green-600 dark:text-green-400' : ''}>{m.name}<span className="font-normal text-muted-foreground">{years(m)}</span></li>)}</ul> : <span className="text-muted-foreground">—</span>;
  };
  const row = (label: string, a: React.ReactNode, b: React.ReactNode, key = label) => (
    <tr key={key} className="border-t border-border align-top"><th scope="row" className="w-36 py-2 pr-3 text-left text-xs font-normal text-muted-foreground">{label}</th><td className="py-1.5 pr-2">{a}</td><td className="py-1.5">{b}</td></tr>
  );
  const show = (f: Field, v: string | null) => (f === 'gender' ? (v === 'M' ? tr("Homme") : v === 'F' ? tr("Femme") : '') : v || '');

  return (
    <Dialog open={!!pair} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="grid max-h-[92vh] max-w-[min(1000px,96vw)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-3 overflow-hidden">
        <DialogHeader><DialogTitle>{tr("Est-ce la même personne ?")}</DialogTitle></DialogHeader>
        <DialogDescription className="sr-only">{tr("Comparez les deux fiches, puis fusionnez-les ou indiquez que ce sont deux personnes différentes.")}</DialogDescription>
        {!r ? <p className="py-12 text-center text-sm text-muted-foreground">{tr("Chargement…")}</p> : (
          <div className="min-h-0 overflow-y-auto pr-1">
            <div className="mb-3 rounded-lg border border-border p-3 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${LEVEL[r.level].tone}`}>{LEVEL[r.level].label}</span>
              {r.why.length ? <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">{r.why.map((w) => <li key={w.text} className="flex items-start gap-1.5">{w.ok ? <Plus size={12} className="mt-0.5 shrink-0 text-green-500" /> : <Minus size={12} className="mt-0.5 shrink-0 text-red-500" />}{w.text}</li>)}</ul>
                : <p className="mt-2 text-xs text-muted-foreground">{tr("Même nom, mais rien d'autre dans les fiches ne permet de trancher : cherchez un acte avant de fusionner.")}</p>}
            </div>
            <table className="w-full table-fixed text-sm">
              <thead><tr><th className="w-36" aria-hidden />{([r.a, r.b]).map((p) => <th key={p.id} scope="col" className="pb-2 pr-2 text-left font-medium"><button type="button" className="inline-flex max-w-full items-center gap-1.5 hover:underline" onClick={() => onOpen(p.id)} title={tr("Ouvrir cette fiche")}><span className="truncate">{p.name}</span><ExternalLink size={12} className="shrink-0 text-muted-foreground" /></button></th>)}</tr></thead>
              <tbody>
                {FIELDS.map(([f, label]) => {
                  const va = show(f, r.a[f]), vb = show(f, r.b[f]);
                  if (!va && !vb) return null;
                  const same = plain(va) === plain(vb), cell = (side: Side, v: string) => {
                    if (!v) return <span className="block px-2 py-0.5 text-muted-foreground">—</span>;
                    if (same || !va || !vb) return <span className="flex items-center gap-1.5 px-2 py-0.5">{v}{same && <Check size={12} className="text-green-500" />}</span>;
                    const on = chosen(f) === side;
                    return (
                      <label className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-0.5 ${on ? 'border-brand bg-brand/10' : 'border-border hover:bg-muted/50'}`}>
                        <input type="radio" name={`cmp-${f}`} className="accent-[hsl(var(--brand))]" checked={on} onChange={() => setPick((p) => ({ ...p, [f]: side }))} />{v}
                      </label>
                    );
                  };
                  return row(label, cell('a', va), cell('b', vb), f);
                })}
                {([['parents', tr("Parents")], ['siblings', tr("Frères et sœurs")], ['children', tr("Enfants")]] as const).map(([k, label]) => (r.a[k].length || r.b[k].length ? row(label, <div className="px-2">{people(r.a[k], r.b[k])}</div>, <div className="px-2">{people(r.b[k], r.a[k])}</div>) : null))}
                {(r.a.unions.length > 0 || r.b.unions.length > 0) && row(tr("Unions"), ...(([r.a, r.b] as const).map((p, i) => {
                  const o = i ? r.a : r.b;
                  return <div key={p.id} className="px-2">{p.unions.length ? p.unions.map((u) => <div key={u.id}>{u.partner && people([u.partner], o.unions.flatMap((x) => (x.partner ? [x.partner] : [])))}{(u.date || u.place) && <span className="text-xs text-muted-foreground">{[u.date, u.place].filter(Boolean).join(' · ')}</span>}</div>) : <span className="text-muted-foreground">—</span>}</div>;
                }) as [React.ReactNode, React.ReactNode]))}
                {(r.a.photos > 0 || r.b.photos > 0) && row(tr("Photos"), ...([r.a, r.b].map((p) => <div key={p.id} className="flex items-center gap-1 px-2">{p.files.map((id) => <PhotoThumb key={id} fileId={id} alt="" className="h-12 w-12 rounded object-cover" />)}<span className="ml-1 text-xs text-muted-foreground">{p.photos || '—'}</span></div>) as [React.ReactNode, React.ReactNode]))}
                {(r.a.events + r.a.sources + r.b.events + r.b.sources > 0) && row(tr("Événements et sources"), ...([r.a, r.b].map((p) => <span key={p.id} className="px-2 text-xs text-muted-foreground">{tr("{0} {0|événement|événements} · {1} {1|source|sources}", p.events, p.sources)}</span>) as [React.ReactNode, React.ReactNode]))}
                {(r.a.notes || r.b.notes) && row(tr("Notes"), <p className="max-h-32 overflow-y-auto whitespace-pre-wrap px-2 text-xs">{r.a.notes || '—'}</p>, <p className="max-h-32 overflow-y-auto whitespace-pre-wrap px-2 text-xs">{r.b.notes || '—'}</p>)}
              </tbody>
            </table>
          </div>
        )}
        {r && <div className="space-y-2 border-t border-border pt-3">
          {r.blocked ? <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{tr("Fusion impossible : l'une de ces personnes descend de l'autre. Ce sont sans doute deux homonymes de générations différentes.")}</p>
            : r.parentsAfter > 2 ? <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{tr("La fiche réunie aurait {0} parents. S'il s'agit des mêmes personnes en double, fusionnez ensuite les parents.", r.parentsAfter)}</p>
              : <p className="text-xs text-muted-foreground">{tr("La fiche réunie garde les photos, proches, événements et notes des deux. « Annuler », dans l'arbre, défait la fusion ; les photos et les mentions dans les actes restent alors sur la fiche gardée.")}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={busy || r.blocked} onClick={merge}>{tr("C'est la même : fusionner")}</Button>
            <Button variant="outline" disabled={busy} onClick={different}>{tr("Deux personnes différentes")}</Button>
            {onSkip && <Button variant="ghost" disabled={busy} className="ml-auto" onClick={onSkip}>{tr("Je ne sais pas, suivante ({0})", rest)}</Button>}
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
