// « Fusionner après un import » : après l'import d'un GEDCOM, les personnes créées avant (étiquettes de photos, saisies à la main) existent
// en double. On propose de rattacher chaque ancienne fiche à la personne importée qui lui correspond ; la fiche importée est conservée
// (dates, lieux, sources) et reçoit les photos, visages, notes et liens de l'ancienne. Rien n'est fusionné sans validation.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GitMerge, ArrowRight, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Cand { id: string; name: string; score: number; birth: string; death: number | null; links: number; parents: string[] }
interface Group { a: { id: string; name: string; photos: number; links: number; birth: string }; candidates: Cand[]; recommended: string | null; confidence: 'high' | 'medium' | 'ambiguous' }
interface Stats { imported: number; mine: number; tooShort: number; noMatch: number }
type Filter = 'high' | 'medium' | 'ambiguous';
const LABEL: Record<Filter, string> = { high: tr("Sûres"), medium: tr("À vérifier"), ambiguous: tr("Plusieurs choix") };

export function ImportMergeDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});          // ancienne fiche → fiche importée choisie
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('high');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await invoke('genealogy:import-matches');
    setLoading(false);
    if (!r?.success) { toast.error(r?.error || tr("Analyse impossible")); return; }
    const g: Group[] = r.groups;
    setGroups(g); setStats(r.stats);
    setChoice(Object.fromEntries(g.filter((x) => x.recommended).map((x) => [x.a.id, x.recommended as string])));
    setChecked(new Set(g.filter((x) => x.confidence === 'high').map((x) => x.a.id)));
    setFilter(g.some((x) => x.confidence === 'high') ? 'high' : g.some((x) => x.confidence === 'medium') ? 'medium' : 'ambiguous');
  }, []);
  useEffect(() => { if (open) load().catch(() => setLoading(false)); }, [open, load]);

  const shown = useMemo(() => groups.filter((g) => g.confidence === filter), [groups, filter]);
  const counts = useMemo(() => ({ high: groups.filter((g) => g.confidence === 'high').length, medium: groups.filter((g) => g.confidence === 'medium').length, ambiguous: groups.filter((g) => g.confidence === 'ambiguous').length }), [groups]);
  const pairs = [...checked].filter((id) => choice[id]).map((id) => ({ keepId: choice[id], dropId: id }));
  const toggle = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setAll = (on: boolean) => setChecked((s) => { const n = new Set(s); for (const g of shown) { if (on && choice[g.a.id]) n.add(g.a.id); else n.delete(g.a.id); } return n; });

  const merge = async () => {
    setBusy(true);
    const r = await invoke('genealogy:merge-many', { pairs });
    setBusy(false);
    if (!r?.success) { toast.error(r?.error || tr("Fusion impossible")); return; }
    toast.success(tr("{0} fiche{1} fusionnée{2}{3}. Copie de sécurité : {4}", r.merged, r.merged > 1 ? 's' : '', r.merged > 1 ? 's' : '', r.errors?.length ? tr(" · {0} impossible{1}", r.errors.length, r.errors.length > 1 ? 's' : '') : '', r.backup));
    onDone();
    await load();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><GitMerge size={16} />{tr("Fusionner avec les personnes importées")}</DialogTitle>
          <DialogDescription>
            {stats ? <>{tr("Vous aviez")}{" "}<strong>{stats.mine}</strong>{" "}{tr("fiche{0} avant l'import ;", stats.mine > 1 ? 's' : '', stats.mine)}{" "}<strong>{groups.length}</strong>{" "}{tr("ressemble{0} à une personne importée. La fiche importée est conservée ; elle reçoit les photos, visages, notes et liens de l'ancienne.", groups.length > 1 ? 'nt' : '', groups.length)}</> : tr("Analyse en cours…")}
          </DialogDescription>
        </DialogHeader>

        <div role="tablist" aria-label={tr("Niveau de certitude")} className="flex gap-1">
          {(['high', 'medium', 'ambiguous'] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`text-xs px-3 py-1.5 rounded-md border ${filter === f ? 'border-brand bg-brand/15 text-brand' : 'border-border'}`}>{LABEL[f]} ({counts[f]})</button>
          ))}
          <div className="ml-auto flex gap-1.5">
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAll(true)}>{tr("Tout cocher")}</Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAll(false)}>{tr("Tout décocher")}</Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground -mt-1">
          {filter === 'high' && tr("Même nom, une seule personne importée possible : cochées d’avance.")}
          {filter === 'medium' && tr("Nom proche (« Jean FABRE » et « Jean André FABRE »), ou prénom seul (« Éloi » et « Éloi MOREAU ») : vérifiez avant de cocher.")}
          {filter === 'ambiguous' && tr("Plusieurs personnes importées portent ce nom : choisissez la bonne (date de naissance, parents) ou laissez décoché.")}
        </p>

        <ul className="overflow-y-auto border border-border rounded-md divide-y divide-border min-h-[10rem]" aria-label={tr("Fusions proposées")}>
          {loading && <li className="p-4 text-sm text-muted-foreground">{tr("Analyse en cours…")}</li>}
          {!loading && shown.length === 0 && <li className="p-4 text-sm text-muted-foreground">{tr("Rien dans cette catégorie.")}</li>}
          {shown.map((g) => {
            const sel = g.candidates.find((c) => c.id === choice[g.a.id]);
            return (
              <li key={g.a.id} className="px-3 py-2 flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1" aria-label={tr("Fusionner {0}", g.a.name)} checked={checked.has(g.a.id)} disabled={!choice[g.a.id]} onChange={() => toggle(g.a.id)} />
                <div className="w-[38%] min-w-0">
                  <div className="font-medium truncate">{g.a.name}</div>
                  <div className="text-xs text-muted-foreground">{tr("Fiche d'avant · {0} photo{1}{2}", g.a.photos, g.a.photos > 1 ? 's' : '', g.a.links ? tr(" · {0} lien{1} familiaux", g.a.links, g.a.links > 1 ? 's' : '') : '')}</div>
                </div>
                <ArrowRight size={14} className="mt-1 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  {g.candidates.length > 1 ? (
                    <select aria-label={tr("Personne importée pour {0}", g.a.name)} className="h-8 w-full rounded-md border border-border bg-background px-1 text-sm" value={choice[g.a.id] ?? ''}
                      onChange={(e) => { setChoice((c) => ({ ...c, [g.a.id]: e.target.value })); if (e.target.value) setChecked((s) => new Set(s).add(g.a.id)); else setChecked((s) => { const n = new Set(s); n.delete(g.a.id); return n; }); }}>
                      <option value="">{tr("Choisir…")}</option>
                      {g.candidates.map((c) => <option key={c.id} value={c.id}>{c.name}{c.birth ? tr(" · né(e) {0}", c.birth) : ''}{c.death ? ` · † ${c.death}` : ''}{c.parents.length ? tr(" · fils/fille de {0}", c.parents.join(tr(" et "))) : ''}</option>)}
                    </select>
                  ) : (
                    <div className="font-medium truncate">{g.candidates[0].name}</div>
                  )}
                  {sel && <div className="text-xs text-muted-foreground truncate">{tr("Importée{0}{1}{2}", sel.birth ? tr(" · née {0}", sel.birth) : '', sel.death ? ` · † ${sel.death}` : '', sel.parents.length ? tr(" · parents : {0}", sel.parents.join(', ')) : '')}</div>}
                </div>
              </li>
            );
          })}
        </ul>

        {stats && (stats.tooShort > 0 || stats.noMatch > 0) && (
          <p className="text-xs text-muted-foreground">{tr("Restent telles quelles : {0} fiche{1} sans correspondance{2}.", stats.noMatch, stats.noMatch > 1 ? 's' : '', stats.tooShort ? tr(", {0} avec un prénom seul porté par trop de personnes importées pour deviner (utilisez « Doublons possibles » ou la fusion d'une fiche à la fois)", stats.tooShort) : '')}</p>
        )}
        <div className="flex items-start gap-2 text-xs text-amber-400"><TriangleAlert size={13} className="mt-0.5 shrink-0" />{tr("Une fusion est définitive. Une copie de sécurité de la bibliothèque est faite juste avant (dans le dossier de données).")}</div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Fermer")}</Button>
          <Button onClick={merge} disabled={busy || pairs.length === 0}>{busy ? tr("Fusion…") : tr("Fusionner {0} fiche{1}", pairs.length, pairs.length > 1 ? 's' : '')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
