// À droite des vues de famille : se déplacer d'un clic, ses proches rangés par lien de parenté, et ce qui manque à sa fiche.
import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { fatherMother } from '@/lib/generations';
import { needLabel } from '@/lib/profile';
import { pathTo } from '@/lib/extended';
import { splitName } from '../Roster';
import { Name, Print, desktop, invoke, spousesOf, usePortraits, years, type ViewProps } from './shared';

type Far = 'grandparents' | 'greatGrandparents' | 'auntsUncles' | 'cousins' | 'nephewsNieces' | 'grandchildren' | 'inLaws';
const first = (label: string) => splitName(label).given.split(' ')[0] || label;

export function Navigator({ people, focus, root, stats, idOf, onPick, labelOf, onSheet, alerts }: ViewProps & { labelOf: (id: string) => string | null; onSheet: () => void; alerts?: React.ReactNode }) {
  const p = people[focus], [father, mother] = fatherMother(p.parents, people), mates = spousesOf(people, focus), kids = p.children.filter((c) => people[c]);
  const siblings = [...new Set(p.parents.flatMap((x) => people[x]?.children ?? []))].filter((x) => x !== focus && people[x]);
  const [far, setFar] = useState<Partial<Record<Far, string[]>>>({}), [open, setOpen] = useState<string[]>([]);
  useEffect(() => {
    let off = false; const id = idOf(focus);
    setFar({});
    if (id && desktop()) invoke('genealogy:relatives', id).then((r) => { if (!off && r?.success) setFar(Object.fromEntries(Object.entries(r).filter(([, l]) => Array.isArray(l)).map(([k, l]) => [k, (l as { id: string }[]).map((x) => labelOf(x.id)).filter(Boolean)]))); }).catch(() => {});
    return () => { off = true; };
  }, [focus, people]);
  const way = useMemo(() => (root && root !== focus ? pathTo(people, focus, root) : []), [people, focus, root]);
  const portrait = usePortraits([focus], idOf, stats)[focus], missing = stats[focus]?.profile?.missing ?? [];
  const groups: [string, string, string[]][] = [
    ['parents', tr("Parents"), p.parents.filter((x) => people[x])], ['grandparents', tr("Grands-parents"), far.grandparents ?? []], ['great', tr("Arrière-grands-parents"), far.greatGrandparents ?? []], ['siblings', tr("Frères et sœurs"), siblings],
    ['aunts', tr("Oncles et tantes"), far.auntsUncles ?? []], ['cousins', tr("Cousins et cousines"), far.cousins ?? []], ['mates', tr("Conjoints"), mates], ['kids', tr("Enfants"), kids],
    ['grandkids', tr("Petits-enfants"), far.grandchildren ?? []], ['nephews', tr("Neveux et nièces"), far.nephewsNieces ?? []], ['inlaws', tr("Beaux-parents"), far.inLaws ?? []],
  ];
  const step = 'truncate rounded-md border border-border bg-background px-3 py-1.5 text-left text-sm enabled:hover:border-brand disabled:opacity-40';
  const flip = (k: string) => setOpen((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]));
  return (
    <div className="space-y-5 rounded-xl border border-border bg-card p-4" data-testid="navigator">
      <div className="flex items-center gap-3">
        <Print name={focus} src={portrait} size={60} />
        <div className="min-w-0"><h3 className="text-base leading-snug"><Name name={focus} /></h3><p className="text-[13px] text-muted-foreground">{years(p) || tr("dates inconnues")}</p>
          {p.sosaTafel !== undefined && <p className="font-mono text-[11px] text-muted-foreground">{tr("Sosa {0}", p.sosaTafel)}</p>}</div>
      </div>
      {alerts}
      <section><h4 className="eyebrow mb-2">{tr("Se déplacer")}</h4>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={step} disabled={!father} title={father} onClick={() => father && onPick(father)}>↑ {tr("Père")}</button><button type="button" className={step} disabled={!mother} title={mother} onClick={() => mother && onPick(mother)}>↑ {tr("Mère")}</button>
          <button type="button" className={step} disabled={!mates.length} title={mates[0]} onClick={() => (mates.length === 1 ? onPick(mates[0]) : flip('mates'))}>↔ {mates.length > 1 ? `${tr("Conjoints")} ${mates.length}` : tr("Conjoint")}</button><button type="button" className={step} disabled={!kids.length} title={kids[0]} onClick={() => (kids.length === 1 ? onPick(kids[0]) : flip('kids'))}>↓ {tr("Enfants")}{kids.length > 1 ? ` ${kids.length}` : ''}</button>
        </div>
        {way.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{tr("Vers {0} :", first(root!))}{" "}
          {(way.length > 5 ? [...way.slice(0, 3), null, way[way.length - 1]] : way).map((x, i) => <React.Fragment key={i}>{i > 0 && ' › '}{x ? <button type="button" title={x} className="text-brand hover:underline" onClick={() => onPick(x)}>{first(x)}</button> : '…'}</React.Fragment>)}</p>}
      </section>
      <section><h4 className="eyebrow mb-1">{tr("Ses proches")}</h4>
        <ul className="divide-y divide-border">
          {groups.filter(([, , l]) => l.length > 0).map(([k, label, list]) => (
            <li key={k}><button type="button" aria-expanded={open.includes(k)} onClick={() => flip(k)} className="flex w-full items-center gap-1.5 py-1.5 text-sm hover:text-brand"><ChevronRight size={13} className={`transition-transform duration-150 ${open.includes(k) ? 'rotate-90' : ''}`} />{label}<span className="ml-auto text-xs tabular-nums text-muted-foreground">{list.length}</span></button>
              {open.includes(k) && <ul className="max-h-60 overflow-auto pb-2 pl-5">{list.map((x) => <li key={x}><button type="button" onClick={() => onPick(x)} className="w-full truncate py-0.5 text-left text-[13px] hover:text-brand"><Name name={x} /> <span className="text-muted-foreground">{years(people[x])}</span></button></li>)}</ul>}</li>
          ))}
          {groups.every(([, , l]) => !l.length) && <li className="py-1.5 text-[13px] text-muted-foreground">{tr("Personne n'est encore relié à cette fiche.")}</li>}
        </ul>
      </section>
      <section><h4 className="eyebrow mb-1">{tr("Ce qui manque")}</h4>
        <p className="text-sm">{missing.length ? missing.map(needLabel).join(' · ') : tr("Rien : la fiche est complète.")}</p>
        {missing.length > 0 && desktop() && <button type="button" onClick={onSheet} className="mt-2 rounded-md border border-border bg-background px-3 py-1.5 text-sm hover:border-brand">{tr("Compléter")}</button>}
      </section>
    </div>
  );
}
