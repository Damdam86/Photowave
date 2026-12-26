// « À vérifier » : incohérences probables, doublons à fusionner et anniversaires proches.
// On signale, on ne corrige jamais tout seul : seul le généalogiste sait qui a raison.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cake, Copy, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, type Birthday, type ConsistencyIssue, type DuplicatePair } from '@/lib/api';

type Target = { id: string; name: string; birth_date: string | null };

interface Props {
  /** Change quand l'arbre change : on relit les contrôles. */
  refreshKey: number;
  /** Ouvre la fiche d'une personne (identifiant) dans l'arbre. */
  onOpenPerson: (personId: string) => void;
  /** Appelé après une fusion pour recharger l'arbre. */
  onChanged: () => void;
  nameOf: (personId: string) => string;
}

const SEVERITY_STYLE: Record<ConsistencyIssue['severity'], string> = {
  error: 'text-red-400 border-red-500/30 bg-red-500/10',
  warning: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
  info: 'text-muted-foreground border-border bg-muted/40',
};

export function FamilyChecks({ refreshKey, onOpenPerson, onChanged, nameOf }: Props) {
  const [issues, setIssues] = useState<ConsistencyIssue[]>([]);
  const [dups, setDups] = useState<DuplicatePair[]>([]);
  const [birthdays, setBirthdays] = useState<Birthday[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(true);
  const [merging, setMerging] = useState<DuplicatePair | null>(null);

  const load = useCallback(async () => {
    const [c, d, b, t] = await Promise.all([api.checkTree(), api.findDuplicatePeople(), api.upcomingBirthdays(45), window.electronAPI!.invoke('genealogy:research-targets')]);
    setTargets(t?.targets ?? []);
    setIssues(c?.issues ?? []);
    setDups(d?.duplicates ?? []);
    setBirthdays(b?.birthdays ?? []);
    setLoaded(true);
  }, []);
  useEffect(() => { load().catch(() => setLoaded(true)); }, [load, refreshKey]);

  const merge = async (keepId: string, dropId: string) => {
    const res = await api.mergePeople(keepId, dropId);
    if (!res.success) { toast.error(res.error || tr("Fusion impossible")); return; }
    toast.success(tr("Fiches fusionnées : photos, parents, enfants et événements sont réunis"));
    setMerging(null);
    onChanged();
  };

  if (!loaded) return null;
  const total = issues.length + dups.length;
  const upcoming = birthdays.slice(0, 6);

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <button type="button" className="w-full flex items-center justify-between gap-2" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="flex items-center gap-2">
          {total === 0 ? <CheckCircle2 size={14} className="text-green-500" /> : <AlertTriangle size={14} className="text-amber-400" />}
          <span className="eyebrow">{tr("À vérifier")}</span>
          <span className="text-xs text-muted-foreground">
            {total === 0 ? tr("Rien d’anormal détecté") : tr("{0} incohérence{1} · {2} doublon{3} possible{4}", issues.length, issues.length > 1 ? 's' : '', dups.length, dups.length > 1 ? 's' : '', dups.length > 1 ? 's' : '')}
          </span>
        </span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {open && (
        <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <section aria-label={tr("Incohérences")}>
            <h4 className="text-xs font-medium mb-1.5">{tr("Incohérences probables")}</h4>
            {issues.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Dates de naissance, de décès, parents, unions et photos : tout se tient.")}</p> : (
              <ul className="space-y-1.5 max-h-56 overflow-auto pr-1">
                {issues.map((i, n) => (
                  <li key={`${i.code}-${i.personId}-${n}`}>
                    <button type="button" onClick={() => onOpenPerson(i.personId)} className={`w-full text-left text-xs rounded-md border px-2 py-1.5 hover:brightness-125 ${SEVERITY_STYLE[i.severity]}`}>
                      {i.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={tr("Doublons")}>
            <h4 className="text-xs font-medium mb-1.5">{tr("Doublons possibles")}</h4>
            {dups.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Aucune fiche ne ressemble à une autre.")}</p> : (
              <ul className="space-y-1.5 max-h-56 overflow-auto pr-1">
                {dups.map((d) => (
                  <li key={`${d.a}-${d.b}`} className="text-xs rounded-md border border-border px-2 py-1.5">
                    <div className="flex items-center gap-1.5"><Copy size={11} className="text-muted-foreground" /><strong className="truncate">{d.names[0]}</strong></div>
                    <div className="text-muted-foreground mt-0.5">{d.reason}</div>
                    <div className="flex gap-1 mt-1">
                      <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => setMerging(d)}>{tr("Fusionner…")}</Button>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => onOpenPerson(d.a)}>{tr("Voir")}</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={tr("Ancêtres à rechercher")}>
            <h4 className="text-xs font-medium mb-1.5">{tr("Ancêtres à rechercher")}</h4>
            {targets.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Toutes les lignées sont poursuivies ou closes.")}</p> : (
              <>
                <p className="text-[11px] text-muted-foreground mb-1">{tr("Parents inconnus. Marquez une personne « branche close » quand il n'y a plus rien à trouver.")}</p>
                <ul className="space-y-0.5 max-h-48 overflow-auto pr-1">
                  {targets.slice(0, 50).map((t) => (
                    <li key={t.id}>
                      <button type="button" className="w-full flex justify-between gap-2 text-xs rounded-md px-2 py-1 hover:bg-muted text-left" onClick={() => onOpenPerson(t.id)}>
                        <span className="truncate">{t.name}</span><span className="text-muted-foreground shrink-0">{t.birth_date ?? ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {targets.length > 50 && <p className="text-[11px] text-muted-foreground mt-1">{tr("… et {0} autres.", targets.length - 50)}</p>}
              </>
            )}
          </section>

          <section aria-label={tr("Anniversaires")}>
            <h4 className="text-xs font-medium mb-1.5 flex items-center gap-1"><Cake size={12} />{tr("Prochains anniversaires")}</h4>
            {upcoming.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Aucun dans les 45 prochains jours (seules les dates précises comptent).")}</p> : (
              <ul className="space-y-1">
                {upcoming.map((b) => (
                  <li key={b.personId}>
                    <button type="button" className="w-full flex justify-between gap-2 text-xs rounded-md px-2 py-1 hover:bg-muted" onClick={() => onOpenPerson(b.personId)}>
                      <span className="truncate">{b.name}{b.dead ? ' †' : ''}</span>
                      <span className="text-muted-foreground shrink-0">
                        {tr("{0} · {1} ans", b.inDays === 0 ? tr("aujourd'hui") : b.inDays === 1 ? tr("demain") : tr("dans {0} j", b.inDays), b.age)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <Dialog open={!!merging} onOpenChange={(o) => { if (!o) setMerging(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Fusionner deux fiches")}</DialogTitle></DialogHeader>
          <DialogDescription>
            {tr("Une seule fiche sera conservée. Les photos, les visages, les parents, les enfants, les unions et les événements de l'autre fiche lui sont rattachés ; rien n'est perdu. Cette opération ne peut pas être annulée.")}
          </DialogDescription>
          {merging && (
            <div className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">{merging.reason}</p>
              <Button className="w-full justify-start" variant="outline" onClick={() => merge(merging.a, merging.b)}>
                {tr("Garder la fiche « {0} » (la première)", nameOf(merging.a) || merging.names[0])}
              </Button>
              <Button className="w-full justify-start" variant="outline" onClick={() => merge(merging.b, merging.a)}>
                {tr("Garder la fiche « {0} » (la seconde)", nameOf(merging.b) || merging.names[1])}
              </Button>
            </div>
          )}
          <DialogFooter><Button variant="ghost" onClick={() => setMerging(null)}>{tr("Annuler")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
