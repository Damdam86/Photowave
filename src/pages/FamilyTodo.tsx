// « À vérifier et relier » : ce qui concerne TOUT l'arbre (incohérences, doublons, personnes à relier, ancêtres à rechercher, fiches à compléter).
// On signale, on ne corrige jamais tout seul : seul le généalogiste sait qui a raison.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Cake, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, type Birthday, type ConsistencyIssue, type DuplicatePair } from '@/lib/api';
import { useFamilyData } from '@/hooks/useFamilyData';
import { useFamilyStats } from '@/hooks/useFamilyStats';
import { UnlinkedStrip } from '@/components/family/UnlinkedStrip';
import { CompletenessStrip } from '@/components/family/CompletenessStrip';

type Target = { id: string; name: string; birth_date: string | null };
type Tab = 'issues' | 'duplicates' | 'link' | 'ancestors' | 'profiles' | 'birthdays';
const PAGE = 60;
const DOT: Record<ConsistencyIssue['severity'], string> = { error: 'bg-red-500', warning: 'bg-amber-500', info: 'bg-muted-foreground' };

/** Une longue liste, montrée par morceaux : 2 000 lignes d'un coup figent l'écran. */
function Long<T>({ items, empty, children }: { items: T[]; empty: string; children: (item: T, index: number) => React.ReactNode }) {
  const [shown, setShown] = useState(PAGE);
  if (!items.length) return <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><CheckCircle2 size={16} className="text-green-500" />{empty}</p>;
  return (<>
    <ul className="divide-y divide-border">{items.slice(0, shown).map(children)}</ul>
    {items.length > shown && <Button variant="ghost" size="sm" className="mt-3" onClick={() => setShown((n) => n + PAGE * 2)}>{tr("Afficher la suite ({0})", items.length - shown)}</Button>}
  </>);
}
const ROW = 'flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted/50';

export default function FamilyTodo() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { familyPeople, loadFamilyData, getLabelOf } = useFamilyData();
  const { stats, unlinked, loadDbPersons } = useFamilyStats(familyPeople, getLabelOf);
  const [data, setData] = useState<{ issues: ConsistencyIssue[]; dups: DuplicatePair[]; birthdays: Birthday[]; targets: Target[] } | null>(null);
  const [merging, setMerging] = useState<DuplicatePair | null>(null);

  const load = useCallback(async () => {
    if (!window.electronAPI) { setData({ issues: [], dups: [], birthdays: [], targets: [] }); return; }
    const [c, d, b, t] = await Promise.all([api.checkTree(), api.findDuplicatePeople(), api.upcomingBirthdays(45), window.electronAPI.invoke('genealogy:research-targets')]);
    setData({ issues: c?.issues ?? [], dups: d?.duplicates ?? [], birthdays: b?.birthdays ?? [], targets: t?.targets ?? [] });
  }, []);
  useEffect(() => { document.title = tr("PhotoWave — À vérifier et relier"); load().catch(() => setData({ issues: [], dups: [], birthdays: [], targets: [] })); }, [load]);

  const nameOf = (id: string) => getLabelOf(id) ?? '';
  const openPerson = (id: string) => navigate(`/family?person=${encodeURIComponent(id)}`);
  const merge = async (keepId: string, dropId: string) => {
    const res = await api.mergePeople(keepId, dropId);
    if (!res.success) { toast.error(res.error || tr("Fusion impossible")); return; }
    toast.success(tr("Fiches fusionnées : photos, parents, enfants et événements sont réunis"));
    setMerging(null);
    await Promise.all([load(), loadFamilyData(), loadDbPersons()]);
  };

  if (!data) return <p className="p-8 text-sm text-muted-foreground">{tr("Chargement…")}</p>;
  const { issues, dups, birthdays, targets } = data;
  const labels = Object.keys(familyPeople);
  const weak = labels.map((l) => ({ label: l, value: stats[l]?.completeness ?? 0 })).filter((p) => p.value < 100).sort((a, b) => a.value - b.value || a.label.localeCompare(b.label));
  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: 'issues', label: tr("Incohérences"), count: issues.length }, { id: 'duplicates', label: tr("Doublons"), count: dups.length },
    { id: 'link', label: tr("À relier"), count: unlinked.length }, { id: 'ancestors', label: tr("Ancêtres à rechercher"), count: targets.length },
    { id: 'profiles', label: tr("Fiches à compléter"), count: weak.length }, { id: 'birthdays', label: tr("Anniversaires"), count: birthdays.length },
  ];
  const wanted = params.get('tab') as Tab | null;
  const tab: Tab = TABS.some((t) => t.id === wanted) ? wanted! : TABS.find((t) => t.count > 0)?.id ?? 'issues';

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <h1 className="text-2xl font-medium tracking-tight">{tr("À vérifier et relier")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{tr("Ce qui mérite un coup d'œil dans tout l'arbre. Rien n'est corrigé sans vous.")}</p>

      <div role="tablist" aria-label={tr("À vérifier et relier")} className="mt-5 flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${tab === t.id ? 'border-brand font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {t.label} <span className="ml-1 text-xs tabular-nums text-muted-foreground">{t.count}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" className="pt-4" key={tab}>
        {tab === 'issues' && <Long items={issues} empty={tr("Dates de naissance, de décès, parents, unions et photos : tout se tient.")}>{(i, n) => (
          <li key={`${i.code}-${i.personId}-${n}`}><button type="button" className={ROW} onClick={() => openPerson(i.personId)}><span className={`h-2 w-2 shrink-0 rounded-full ${DOT[i.severity]}`} aria-hidden />{i.message}</button></li>)}</Long>}

        {tab === 'duplicates' && <Long items={dups} empty={tr("Aucune fiche ne ressemble à une autre.")}>{(d) => (
          <li key={`${d.a}-${d.b}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 py-2.5 text-sm">
            <div className="min-w-0 flex-1"><strong className="font-medium">{nameOf(d.a) || d.names[0]}</strong> · <strong className="font-medium">{nameOf(d.b) || d.names[1]}</strong><div className="text-xs text-muted-foreground">{d.reason}</div></div>
            <Button size="sm" variant="ghost" onClick={() => openPerson(d.a)}>{tr("Voir")}</Button>
            <Button size="sm" variant="outline" onClick={() => setMerging(d)}>{tr("Fusionner…")}</Button>
          </li>)}</Long>}

        {tab === 'link' && <UnlinkedStrip onLink={(n) => navigate(`/family?link=${encodeURIComponent(n)}`)} unlinked={unlinked.map((p) => ({ id: p.id, name: p.name, gender: p.gender, photos: p.photoCount }))} />}

        {tab === 'ancestors' && (<>
          <p className="mb-2 text-xs text-muted-foreground">{tr("Parents inconnus. Marquez une personne « branche close » quand il n'y a plus rien à trouver.")}</p>
          <Long items={targets} empty={tr("Toutes les lignées sont poursuivies ou closes.")}>{(t) => (
            <li key={t.id}><button type="button" className={`${ROW} justify-between`} onClick={() => openPerson(t.id)}><span>{nameOf(t.id) || t.name}</span><span className="text-xs text-muted-foreground">{t.birth_date ?? ''}</span></button></li>)}</Long>
        </>)}

        {tab === 'profiles' && (<>
          <CompletenessStrip completenessValues={labels.map((l) => stats[l]?.completeness ?? 0)} />
          <div className="mt-4"><Long items={weak} empty={tr("Toutes les fiches sont complètes.")}>{(p) => (
            <li key={p.label}><button type="button" className={`${ROW} justify-between`} onClick={() => navigate(`/family?label=${encodeURIComponent(p.label)}`)}><span>{p.label}</span><span className="text-xs tabular-nums text-muted-foreground">{p.value} %</span></button></li>)}</Long></div>
        </>)}

        {tab === 'birthdays' && <Long items={birthdays} empty={tr("Aucun dans les 45 prochains jours (seules les dates précises comptent).")}>{(b) => (
          <li key={b.personId}><button type="button" className={`${ROW} justify-between`} onClick={() => openPerson(b.personId)}><span className="flex items-center gap-2"><Cake size={14} className="text-muted-foreground" />{b.name}{b.dead ? ' †' : ''}</span>
            <span className="text-xs text-muted-foreground">{tr("{0} · {1} ans", b.inDays === 0 ? tr("aujourd'hui") : b.inDays === 1 ? tr("demain") : tr("dans {0} j", b.inDays), b.age)}</span></button></li>)}</Long>}
      </div>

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
