// « À vérifier et relier » : ce qui concerne TOUT l'arbre (incohérences, doublons, personnes à relier, ancêtres à rechercher, fiches à compléter).
// On signale, on ne corrige jamais tout seul : seul le généalogiste sait qui a raison.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Cake, CheckCircle2, Flower2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, type Birthday, type ConsistencyIssue, type DuplicatePair } from '@/lib/api';
import { useFamilyData } from '@/hooks/useFamilyData';
import { useFamilyStats } from '@/hooks/useFamilyStats';
import { UnlinkedStrip } from '@/components/family/UnlinkedStrip';
import { LifeBars } from '@/components/family/LifeBars';
import { ComparePeople, LEVEL } from '@/components/family/review/ComparePeople';
import { CompleteProfile } from '@/components/family/review/CompleteProfile';
import { FixIssue } from '@/components/family/review/FixIssue';
import { NEEDS, needLabel, type Need } from '@/lib/profile';
import { yearOfPerson } from '@/lib/fuzzyDate';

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
const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? 'border-brand bg-brand/15 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`;
const ROW = 'flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted/50';

const soon = (days: number) => (days === 0 ? tr("aujourd'hui") : days === 1 ? tr("demain") : tr("dans {0} j", days));

export default function FamilyTodo() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { familyPeople, loadFamilyData, getLabelOf, getPersonId } = useFamilyData();
  const { stats, unlinked, loadDbPersons } = useFamilyStats(familyPeople, getLabelOf);
  const [data, setData] = useState<{ issues: ConsistencyIssue[]; dups: DuplicatePair[]; birthdays: Birthday[]; targets: Target[] } | null>(null);
  const [comparing, setComparing] = useState<{ a: string; b: string } | null>(null);
  const [fixing, setFixing] = useState<ConsistencyIssue | null>(null);
  const [filling, setFilling] = useState<string | null>(null);                    // libellé de la fiche qu'on complète
  const [level, setLevel] = useState<DuplicatePair['level'] | null>(null);
  const [need, setNeed] = useState<Need | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [hidden, setHidden] = useState({ duplicate: 0, issue: 0 });

  const load = useCallback(async () => {
    if (!window.electronAPI) { setData({ issues: [], dups: [], birthdays: [], targets: [] }); return; }
    window.electronAPI.invoke('genealogy:review-counts').then((n) => { if (n?.success) setHidden({ duplicate: n.duplicate, issue: n.issue }); }).catch(() => {});
    const [c, d, b, t] = await Promise.all([api.checkTree(), api.findDuplicatePeople(), api.upcomingBirthdays(45), window.electronAPI.invoke('genealogy:research-targets')]);
    setData({ issues: c?.issues ?? [], dups: d?.duplicates ?? [], birthdays: b?.birthdays ?? [], targets: t?.targets ?? [] });
  }, []);
  useEffect(() => { document.title = tr("PhotoWave — À vérifier et relier"); load().catch(() => setData({ issues: [], dups: [], birthdays: [], targets: [] })); }, [load]);

  // Arrivée depuis une fiche (« Régler », « Comparer ») : la bonne fenêtre s'ouvre tout de suite, une seule fois.
  useEffect(() => {
    if (!data) return;
    const fix = params.get('fix'), a = params.get('a'), b = params.get('b');
    if (fix) setFixing(data.issues.find((i) => i.ref === fix) ?? null);
    if (a && b) setComparing({ a, b });
    if (fix || a) setParams({ tab: params.get('tab') ?? 'issues' }, { replace: true });
  }, [data, params, setParams]);

  const nameOf = (id: string) => getLabelOf(id) ?? '';
  const openPerson = (id: string) => navigate(`/family?person=${encodeURIComponent(id)}`);
  const refresh = () => Promise.all([load(), loadFamilyData(), loadDbPersons()]).then(() => {});
  const showAgain = async (kind: 'duplicate' | 'issue') => {
    const r = await window.electronAPI?.invoke('genealogy:review-clear', kind);
    if (!r?.success) { toast.error(r?.error || tr("Action impossible")); return; }
    await load();
  };

  if (!data) return <p className="p-8 text-sm text-muted-foreground">{tr("Chargement…")}</p>;
  const { issues, dups, birthdays, targets } = data;
  const labels = Object.keys(familyPeople);
  const alive = birthdays.filter((b) => !b.dead), gone = birthdays.filter((b) => b.dead);
  // Fiches à compléter : les ancêtres directs d'abord (par numéro Sosa), car c'est par eux qu'on remonte.
  const sosa = (l: string) => familyPeople[l]?.sosaTafel ?? Infinity, hasRoot = labels.some((l) => sosa(l) === 1);
  const incomplete = labels.filter((l) => (stats[l]?.profile?.missing.length ?? 0) > 0);
  const scope = hasRoot && !everyone ? incomplete.filter((l) => sosa(l) < Infinity) : incomplete;
  const weak = (need ? scope.filter((l) => stats[l].profile!.missing.includes(need)) : scope).sort((a, b) => (sosa(a) === sosa(b) ? 0 : sosa(a) - sosa(b)) || (stats[a].completeness ?? 0) - (stats[b].completeness ?? 0) || a.localeCompare(b));
  const lacking = (n: Need) => scope.filter((l) => stats[l].profile!.missing.includes(n)).length;
  const pairs = level ? dups.filter((d) => d.level === level) : dups;
  const after = comparing ? pairs.slice(pairs.findIndex((d) => d.a === comparing.a && d.b === comparing.b) + 1) : [];
  /** Une paire réglée : on passe à la suivante sans attendre que tout soit recalculé. */
  const settled = (merged: boolean) => {
    const c = comparing;
    if (!c) return;
    const next = after.find((d) => !merged || ![d.a, d.b].some((id) => id === c.a || id === c.b)) ?? null;
    setData((d) => d && { ...d, dups: d.dups.filter((x) => !(x.a === c.a && x.b === c.b)) });
    setComparing(next); void refresh();
  };
  const nextProfile = filling ? weak[weak.indexOf(filling) + 1] ?? null : null;
  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: 'issues', label: tr("Incohérences"), count: issues.length }, { id: 'duplicates', label: tr("Doublons"), count: dups.length },
    { id: 'link', label: tr("À relier"), count: unlinked.length }, { id: 'ancestors', label: tr("Ancêtres à rechercher"), count: targets.length },
    { id: 'profiles', label: tr("Fiches à compléter"), count: incomplete.length }, { id: 'birthdays', label: tr("Anniversaires"), count: alive.length },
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
        {tab === 'issues' && (<>
          <Long items={issues} empty={tr("Dates de naissance, de décès, parents, unions et photos : tout se tient.")}>{(i, n) => (
            <li key={`${i.ref}-${n}`} className="flex items-center gap-3 px-2 py-2 text-sm"><span className={`h-2 w-2 shrink-0 rounded-full ${DOT[i.severity]}`} aria-hidden /><span className="min-w-0 flex-1">{i.message}</span>
              <Button size="sm" variant="ghost" onClick={() => openPerson(i.personId)}>{tr("Voir")}</Button><Button size="sm" variant="outline" onClick={() => setFixing(i)}>{tr("Régler…")}</Button></li>)}</Long>
          {hidden.issue > 0 && <p className="mt-4 text-xs text-muted-foreground">{tr("{0} {0|alerte marquée|alertes marquées} « c'est normal ».", hidden.issue)} <button type="button" className="text-brand hover:underline" onClick={() => showAgain('issue')}>{tr("Les revoir")}</button></p>}
        </>)}

        {tab === 'duplicates' && (<>
          {dups.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("Filtrer les doublons")}>
            <button type="button" aria-pressed={!level} className={chip(!level)} onClick={() => setLevel(null)}>{tr("Tous")} {dups.length}</button>
            {(['likely', 'possible', 'unlikely'] as const).map((l) => <button key={l} type="button" aria-pressed={level === l} className={chip(level === l)} onClick={() => setLevel(l)}>{LEVEL[l].label} {dups.filter((d) => d.level === l).length}</button>)}
          </div>}
          <Long items={pairs} empty={tr("Aucune fiche ne ressemble à une autre.")}>{(d) => (
            <li key={`${d.a}-${d.b}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><strong className="font-medium">{nameOf(d.a) || d.names[0]}</strong> · <strong className="font-medium">{nameOf(d.b) || d.names[1]}</strong>
                <div className="text-xs text-muted-foreground">{d.why.length ? d.why.slice(0, 2).map((w) => w.text).join(' · ') : d.reason}</div></div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${LEVEL[d.level].tone}`}>{LEVEL[d.level].label}</span>
              <Button size="sm" variant="outline" onClick={() => setComparing({ a: d.a, b: d.b })}>{tr("Comparer")}</Button>
            </li>)}</Long>
          {hidden.duplicate > 0 && <p className="mt-4 text-xs text-muted-foreground">{tr("{0} {0|paire écartée|paires écartées} : deux personnes différentes.", hidden.duplicate)} <button type="button" className="text-brand hover:underline" onClick={() => showAgain('duplicate')}>{tr("Les revoir")}</button></p>}
        </>)}

        {tab === 'link' && <UnlinkedStrip onLink={(n) => navigate(`/family?link=${encodeURIComponent(n)}`)} unlinked={unlinked.map((p) => ({ id: p.id, name: p.name, gender: p.gender, photos: p.photoCount }))} />}

        {tab === 'ancestors' && (<>
          <p className="mb-2 text-xs text-muted-foreground">{tr("Parents inconnus. Marquez une personne « branche close » quand il n'y a plus rien à trouver.")}</p>
          <Long items={targets} empty={tr("Toutes les lignées sont poursuivies ou closes.")}>{(t) => (
            <li key={t.id}><button type="button" className={`${ROW} justify-between`} onClick={() => openPerson(t.id)}><span>{nameOf(t.id) || t.name}</span><span className="text-xs text-muted-foreground">{t.birth_date ?? ''}</span></button></li>)}</Long>
        </>)}

        {tab === 'profiles' && (<>
          <p className="mb-3 text-xs text-muted-foreground">{tr("Le pourcentage compte ce qui est connu parmi ce qu'on attend d'une fiche : sexe, naissance, parents, union, décès, avec leurs dates et lieux, et une photo. Rien n'est demandé sans raison : pas de décès pour un vivant, pas de photo avant 1850.")}</p>
          {hasRoot && <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label={tr("Personnes affichées")}>
            <button type="button" aria-pressed={!everyone} className={chip(!everyone)} onClick={() => setEveryone(false)}>{tr("Mes ancêtres directs")}</button>
            <button type="button" aria-pressed={everyone} className={chip(everyone)} onClick={() => setEveryone(true)}>{tr("Tout l'arbre")}</button>
          </div>}
          <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={tr("Ce qui manque")}>
            <button type="button" aria-pressed={!need} className={chip(!need)} onClick={() => setNeed(null)}>{tr("Tout ce qui manque")} {scope.length}</button>
            {NEEDS.map((n) => ({ ...n, count: lacking(n.id) })).filter((n) => n.count > 0 || need === n.id).map((n) => <button key={n.id} type="button" aria-pressed={need === n.id} className={chip(need === n.id)} onClick={() => setNeed(need === n.id ? null : n.id)}>{n.label} {n.count}</button>)}
          </div>
          <Long key={`${need}-${everyone}`} items={weak} empty={tr("Toutes les fiches sont complètes.")}>{(l) => {
            const p = familyPeople[l], f = stats[l].profile!, b = yearOfPerson(p, 'birth'), d = yearOfPerson(p, 'death');
            return (
              <li key={l} className="flex items-center gap-3 px-2 py-2 text-sm">
                <LifeBars profile={f} />
                <div className="min-w-0 flex-1"><button type="button" className="font-medium hover:underline" onClick={() => navigate(`/family?label=${encodeURIComponent(l)}`)}>{l}</button><span className="text-xs text-muted-foreground">{b || d ? ` ${b ?? '?'}${d ? `–${d}` : ''}` : ''}{p.sosaTafel !== undefined ? ` · ${tr("Sosa {0}", p.sosaTafel)}` : ''}</span>
                  <div className="text-xs text-muted-foreground">{tr("Il manque : {0}.", f.missing.map((n) => needLabel(n).toLowerCase()).join(', '))}</div></div>
                <span className="text-xs tabular-nums text-muted-foreground">{f.value} %</span>
                <Button size="sm" variant="outline" onClick={() => setFilling(l)}>{tr("Compléter")}</Button>
              </li>);
          }}</Long>
        </>)}

        {tab === 'birthdays' && (<>
          <h2 className="mb-1 flex items-center gap-2 text-sm font-medium"><Cake size={15} className="text-brand" />{tr("À souhaiter")} <span className="font-normal text-muted-foreground">{alive.length}</span></h2>
          <Long items={alive} empty={tr("Aucun dans les 45 prochains jours (seules les dates précises comptent).")}>{(b) => (
            <li key={b.personId}><button type="button" className={`${ROW} justify-between`} onClick={() => openPerson(b.personId)}><span>{b.name}</span><span className="text-xs text-muted-foreground">{tr("{0} · {1} ans", soon(b.inDays), b.age)}</span></button></li>)}</Long>
          {gone.length > 0 && <details className="mt-6 border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-medium"><Flower2 size={15} className="mr-2 inline text-muted-foreground" />{tr("En souvenir")} <span className="font-normal text-muted-foreground">{gone.length}</span></summary>
            <p className="mb-1 mt-1 text-xs text-muted-foreground">{tr("Personnes décédées, ou nées il y a plus de 105 ans sans décès noté.")}</p>
            <Long items={gone} empty="">{(b) => (
              <li key={b.personId}><button type="button" className={`${ROW} justify-between text-muted-foreground`} onClick={() => openPerson(b.personId)}><span>{b.name} †</span><span className="text-xs">{tr("{0} · né(e) il y a {1} ans", soon(b.inDays), b.age)}</span></button></li>)}</Long>
          </details>}
        </>)}
      </div>

      <ComparePeople pair={comparing} rest={after.length} onClose={() => setComparing(null)} onDone={settled} onSkip={after.length ? () => setComparing({ a: after[0].a, b: after[0].b }) : undefined} onOpen={openPerson} />
      <FixIssue issue={fixing} onClose={() => setFixing(null)} onChanged={refresh} onOpen={openPerson} onCompare={(a, b) => { setFixing(null); setComparing({ a, b }); }} />
      <CompleteProfile person={filling && familyPeople[filling] ? { id: getPersonId(filling) ?? '', missing: stats[filling]?.profile?.missing ?? [] } : null} onClose={() => setFilling(null)} onSaved={refresh} onNext={nextProfile ? () => setFilling(nextProfile) : null} onOpen={openPerson} />
    </div>
  );
}
