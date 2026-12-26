// Lien de parenté entre deux personnes, mariages entre apparentés (« liens cachés ») et implexe d'une personne.
import { NBSP, LOCALE, tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Opt { id: string; label: string }
interface Step { id: string; name: string; via: string | null }
interface Kin { related: boolean; text: string; path: Step[]; byMarriage?: boolean; blood: { id: string; name: string; da: number; db: number }[] }
interface Hidden { a: { id: string; name: string }; b: { id: string; name: string }; ancestors: { name: string }[]; term: string }
interface Implexe { rows: { generation: number; theoretical: number; known: number; distinct: number; repeated: number }[]; totalSlots: number; distinctAncestors: number; implexe: number }
const VIA: Record<string, string> = { parent: tr("a pour parent"), enfant: tr("a pour enfant"), conjoint: tr("est uni(e) à") };
type Tab = 'kin' | 'hidden' | 'implexe';

export function KinshipDialog({ open, onOpenChange, initialA, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; initialA?: string; onOpenPerson?: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>('kin');
  const [options, setOptions] = useState<Opt[]>([]);
  const [a, setA] = useState(''), [b, setB] = useState('');
  const [kin, setKin] = useState<Kin | null>(null);
  const [hidden, setHidden] = useState<Hidden[] | null>(null);
  const [imp, setImp] = useState<Implexe | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setKin(null); setError(''); setB('');
    invoke('pg:persons:list').then((rows: { id: string; first_name: string; last_name: string; birth_date: string | null }[]) => {
      const seen = new Map<string, number>();
      const opts = (rows || []).map((p) => {
        const base = `${p.first_name} ${p.last_name}`.trim() + (p.birth_date ? ` (${String(p.birth_date).match(/\d{4}/)?.[0] ?? p.birth_date})` : '');
        const n = (seen.get(base) || 0) + 1; seen.set(base, n);
        return { id: p.id, label: n > 1 ? `${base} #${n}` : base };
      }).sort((x, y) => x.label.localeCompare(y.label, 'fr'));
      setOptions(opts);
      const first = opts.find((o) => o.id === initialA);
      setA(first ? first.label : '');
    }).catch(() => {});
  }, [open, initialA]);
  const idOf = (label: string) => options.find((o) => o.label === label)?.id ?? null;
  const aId = idOf(a), bId = idOf(b);

  useEffect(() => {
    if (!open || tab !== 'kin' || !aId || !bId) { setKin(null); return; }
    let off = false;
    invoke('genealogy:kinship', { a: aId, b: bId }).then((r) => { if (off) return; if (r?.success) { setKin(r); setError(''); } else setError(r?.error || tr("Calcul impossible")); });
    return () => { off = true; };
  }, [open, tab, aId, bId]);
  useEffect(() => { if (open && tab === 'hidden' && hidden === null) invoke('genealogy:hidden-links').then((r) => setHidden(r?.success ? r.links : [])); }, [open, tab, hidden]);
  useEffect(() => { if (!open) setHidden(null); }, [open]);
  useEffect(() => {
    if (!open || tab !== 'implexe' || !aId) { setImp(null); return; }
    invoke('genealogy:implexe', aId).then((r) => setImp(r?.success ? r : null));
  }, [open, tab, aId]);

  const tabs: [Tab, string][] = [['kin', tr("Lien de parenté")], ['hidden', tr("Liens cachés")], ['implexe', tr("Implexe")]];
  const listId = 'kinship-people';
  const pick = useMemo(() => (
    <datalist id={listId}>{options.map((o) => <option key={o.id} value={o.label} />)}</datalist>
  ), [options]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><GitCompareArrows size={16} />{tr("Parenté et liens cachés")}</DialogTitle>
          <DialogDescription>{tr("Calculé à partir des seuls liens de votre arbre : si un lien n'y est pas, il n'apparaît pas.")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 flex-wrap" role="tablist" aria-label={tr("Analyses")}>
          {tabs.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} className={`text-xs px-2.5 py-1 rounded-full border ${tab === id ? 'border-brand bg-brand/15 text-brand' : 'border-border'}`}>{l}</button>)}
        </div>
        {pick}
        {tab !== 'hidden' && (
          <div className={`grid gap-2 ${tab === 'kin' ? 'sm:grid-cols-2' : ''}`}>
            <label className="text-xs space-y-1 block">{tab === 'kin' ? tr("Première personne") : tr("Personne")}<Input list={listId} value={a} onChange={(e) => setA(e.target.value)} placeholder={tr("Tapez un nom…")} aria-label={tr("Première personne")} /></label>
            {tab === 'kin' && <label className="text-xs space-y-1 block">{tr("Deuxième personne")}<Input list={listId} value={b} onChange={(e) => setB(e.target.value)} placeholder={tr("Tapez un nom…")} aria-label={tr("Deuxième personne")} /></label>}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {tab === 'kin' && kin && (
          <div className="space-y-2" aria-live="polite">
            <p className="text-sm font-medium rounded-md bg-muted/50 px-3 py-2">{kin.text}</p>
            {kin.blood.length > 0 && <p className="text-xs text-muted-foreground">{tr("Ancêtre{0} commun{1} le{2} plus proche{3} : {4}", kin.blood.length > 1 ? 's' : '', kin.blood.length > 1 ? 's' : '', kin.blood.length > 1 ? 's' : '', kin.blood.length > 1 ? 's' : '', kin.blood.map((c) => tr("{0} (à {1} et {2} génération{3})", c.name, c.da, c.db, c.da + c.db > 2 ? 's' : '')).join(' ; '))}</p>}
            {kin.path.length > 1 && (
              <ol className="text-xs space-y-0.5 border-l-2 border-border pl-3" aria-label={tr("Chemin le plus court")}>
                {kin.path.map((s, i) => <li key={`${s.id}-${i}`}>{s.via ? <span className="text-muted-foreground">{VIA[s.via]} </span> : null}{onOpenPerson ? <button type="button" className="hover:text-brand underline-offset-2 hover:underline" onClick={() => { onOpenPerson(s.id); onOpenChange(false); }}>{s.name}</button> : s.name}</li>)}
              </ol>
            )}
          </div>
        )}
        {tab === 'hidden' && (
          <div>
            {hidden === null && <p className="text-sm text-muted-foreground">{tr("Calcul…")}</p>}
            {hidden?.length === 0 && <p className="text-sm text-muted-foreground">{tr("Aucune union entre personnes apparentées dans votre arbre.")}</p>}
            <ul className="max-h-72 overflow-y-auto divide-y divide-border">
              {hidden?.map((h, i) => (
                <li key={i} className="py-1.5 text-sm"><Link2 size={12} className="inline mr-1 text-brand" />{tr("{0} et {1}", h.a.name, h.b.name)}<span className="text-muted-foreground">{NBSP}{tr(": {0}, ancêtre commun {1}", h.term, h.ancestors.map((x) => x.name).join(tr(" ou ")))}</span></li>
              ))}
            </ul>
          </div>
        )}
        {tab === 'implexe' && imp && (
          <div className="space-y-2">
            <p className="text-sm rounded-md bg-muted/50 px-3 py-2">{imp.totalSlots === 0 ? tr("Aucun ancêtre connu.") : tr("{0} ancêtres distincts pour {1} places occupées : implexe de {2} %.", imp.distinctAncestors, imp.totalSlots, imp.implexe.toLocaleString(LOCALE))}</p>
            <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>{tr("Génération")}</th><th>{tr("Possible")}</th><th>{tr("Connus")}</th><th>{tr("Distincts")}</th><th>{tr("Répétés")}</th></tr></thead>
              <tbody>{imp.rows.map((r) => <tr key={r.generation} className="border-t border-border"><td>{r.generation}</td><td>{r.theoretical}</td><td>{r.known}</td><td>{r.distinct}</td><td>{r.repeated || ''}</td></tr>)}</tbody></table>
            <p className="text-[11px] text-muted-foreground">{tr("L'implexe mesure les ancêtres qui apparaissent plusieurs fois dans une même ascendance (cousins qui se marient).")}</p>
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Fermer")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
