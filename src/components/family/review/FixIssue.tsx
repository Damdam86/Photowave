// Une incohérence, les personnes en cause, et les façons de la régler : corriger une date, retirer ou remplacer un lien, ou dire que c'est normal.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Copy, Unlink, UserRoundCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ConsistencyIssue } from '@/lib/api';
import { PersonQuickEdit, type Patch } from './PersonQuickEdit';
import { invoke, years, type Mini, type PersonCard } from './types';

interface Help { people: PersonCard[]; link: { parentId: string; childId: string } | null; instead: (Mini & { partnerOf: string })[] }
const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');

export function FixIssue({ issue, onClose, onChanged, onOpen, onCompare }: { issue: ConsistencyIssue | null; onClose: () => void; onChanged: () => Promise<void> | void; onOpen: (id: string) => void; onCompare: (a: string, b: string) => void }) {
  const [help, setHelp] = useState<Help | null>(null);
  const [patches, setPatches] = useState<Record<string, Patch>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setHelp(null); setPatches({});
    if (!issue) return;
    const r = await invoke('genealogy:issue-help', { personId: issue.personId, otherId: issue.otherId ?? null });
    if (r?.success) setHelp(r); else { toast.error(r?.error || tr("Personne introuvable")); onClose(); }
  }, [issue?.ref]);
  useEffect(() => { void load(); }, [load]);

  /** Fait l'action, puis regarde si l'alerte a vraiment disparu : c'est le contrôle qui le dit, pas nous. */
  const act = async (work: () => Promise<any>, done?: string) => {
    if (!issue) return;
    setBusy(true);
    try {
      const r = await work();
      if (r && r.success === false) { toast.error(r.error || tr("Action impossible")); return; }
      const check = await invoke('genealogy:check'), left = check?.issues?.some((i: ConsistencyIssue) => i.ref === issue.ref);
      await onChanged();
      if (left) { toast.warning(tr("Enregistré, mais l'incohérence est toujours là.")); await load(); return; }
      toast.success(done ?? tr("Réglé : l'incohérence a disparu"));
      onClose();
    } finally { setBusy(false); }
  };
  const saveDates = () => act(async () => { for (const [id, patch] of Object.entries(patches)) { const r = await invoke('genealogy:update-person', { id, patch }); if (!r?.success) return r; } return { success: true }; });
  const remove = (parentId: string, childId: string) => act(() => invoke('genealogy:remove-relationship', { a: { id: parentId }, b: { id: childId }, type: 'parent' }));
  const nameOf = (id?: string) => help?.people.find((p) => p.id === id)?.name ?? '';
  const link = help?.link, child = help?.people.find((p) => p.id === (link?.childId ?? issue?.personId)), parent = nameOf(link?.parentId), many = issue?.code === 'too-many-parents';
  const twins = many && child ? child.parents.flatMap((p, i) => child.parents.slice(i + 1).filter((q) => key(q.name) === key(p.name)).map((q) => [p, q] as const)) : [];
  const enough = !!child && child.parents.length > 2;                              // le parent en trop peut partir sans être remplacé

  return (
    <Dialog open={!!issue} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-[min(900px,96vw)] overflow-y-auto">
        <DialogHeader><DialogTitle>{tr("Régler cette incohérence")}</DialogTitle></DialogHeader>
        <DialogDescription className="text-sm text-foreground">{issue?.message}</DialogDescription>
        {!help ? <p className="py-8 text-center text-sm text-muted-foreground">{tr("Chargement…")}</p> : (
          <div className="space-y-4" key={issue?.ref}>
            {(link || many) && (
              <section className="space-y-2">
                <h3 className="text-sm font-medium">{tr("Si le lien de parenté est faux")}</h3>
                {link && help.instead.map((m) => (
                  <Button key={m.id} variant="outline" disabled={busy} className="h-auto w-full justify-start gap-2 whitespace-normal py-2 text-left" onClick={() => act(() => invoke('genealogy:replace-parent', { childId: link.childId, oldId: link.parentId, newId: m.id }))}>
                    <UserRoundCheck size={15} className="shrink-0 text-brand" /><span>{tr("Remplacer {0} par {1}", parent, m.name + years(m))}<span className="block text-xs text-muted-foreground">{tr("en couple avec {0}, l'autre parent, et d'un âge possible", m.partnerOf)}</span></span>
                  </Button>))}
                {link && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" disabled={busy} className="h-auto gap-2 whitespace-normal py-2 text-left" onClick={() => remove(link.parentId, link.childId)}><Unlink size={14} className="shrink-0" />{tr("{0} n'est pas un parent de {1} : retirer ce lien", parent, nameOf(link.childId))}</Button>
                    <Button variant="outline" disabled={busy} className="h-auto gap-2 whitespace-normal py-2 text-left" onClick={() => act(() => invoke('genealogy:reverse-relationship', { a: { id: link.parentId }, b: { id: link.childId }, type: 'parent' }))}><ArrowLeftRight size={14} className="shrink-0" />{tr("C'est l'inverse : {0} est l'enfant", parent)}</Button>
                  </div>)}
                {link && enough && <p className="text-xs text-muted-foreground">{tr("{0} a déjà deux autres parents : {1}.", child!.name, child!.parents.filter((p) => p.id !== link.parentId).map((p) => p.name).join(', '))}</p>}
                {twins.map(([p, q]) => <Button key={p.id + q.id} variant="outline" disabled={busy} className="h-auto w-full justify-start gap-2 whitespace-normal py-2 text-left" onClick={() => onCompare(p.id, q.id)}><Copy size={14} className="shrink-0 text-brand" />{tr("{0} est peut-être là deux fois : comparer les deux fiches", p.name)}</Button>)}
                {many && child && <ul className="divide-y divide-border rounded-lg border border-border">{child.parents.map((p) => <li key={p.id} className="flex items-center gap-2 px-3 py-1.5 text-sm"><span className="min-w-0 flex-1 truncate">{p.name}<span className="text-muted-foreground">{years(p)}</span></span><Button size="sm" variant="ghost" onClick={() => onOpen(p.id)}>{tr("Voir")}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(p.id, child.id)}>{tr("Retirer ce lien")}</Button></li>)}</ul>}
              </section>
            )}
            <section className="space-y-2">
              <h3 className="text-sm font-medium">{link || many ? tr("Si c'est une date qui est fausse") : tr("Corriger la fiche")}</h3>
              <div className={`grid gap-3 ${help.people.length > 1 ? 'md:grid-cols-2' : ''}`}>{help.people.map((p) => <PersonQuickEdit key={p.id} card={p} onOpen={onOpen} onPatch={(x) => setPatches((all) => ({ ...all, [p.id]: { ...all[p.id], ...x } }))} />)}</div>
              <Button disabled={busy || !Object.keys(patches).length} onClick={saveDates}>{tr("Enregistrer les corrections")}</Button>
            </section>
            <section className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <Button variant="ghost" disabled={busy} onClick={() => act(() => invoke('genealogy:review', { kind: 'issue', ref: issue!.ref }), tr("Cette alerte ne sera plus affichée"))}>{tr("C'est normal, ne plus le signaler")}</Button>
              <p className="text-xs text-muted-foreground">{tr("Chaque correction peut être annulée depuis « Annuler », dans l'arbre.")}</p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
