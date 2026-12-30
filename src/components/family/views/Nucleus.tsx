// Le noyau : grands-parents, parents, la personne en grand, puis ses unions, ses enfants et sa fratrie. Un clic met quelqu'un au centre.
import { tr } from "@/lib/i18n";
import React, { useMemo } from 'react';
import { fatherMother } from '@/lib/generations';
import { Name, Print, ProofTag, addLink, box, spousesOf, town, useContext, useFacts, usePortraits, useThumb, wedding, years, type Photo, type ViewProps } from './shared';

const Sosa = ({ n }: { n?: number }) => (n === undefined ? null : <span className="font-mono text-[11px] text-muted-foreground" title={tr("Numéro Sosa")}>{n}</span>);

function PhotoThumb({ photo, onOpen }: { photo: Photo; onOpen: () => void }) {
  const src = useThumb(photo.id);
  return (
    <button type="button" onClick={onOpen} title={photo.name} className="group w-[84px] text-center">
      <span className="block h-[84px] w-[84px] overflow-hidden border-[3px] border-[#ece7dc] bg-muted transition-transform group-hover:scale-[1.03]">{src && <img src={src} alt={photo.name} className="h-full w-full object-cover" />}</span>
      <span className="font-mono text-[11px] text-muted-foreground">{photo.year}</span>
    </button>
  );
}

/** Le trait qui réunit un couple et descend vers son enfant, avec la date et le lieu du mariage. */
function Join({ label, strong, both }: { label: string; strong?: boolean; both: boolean }) {
  const line = strong ? 'border-brand' : 'border-muted-foreground/50';
  return (
    <div className="relative h-10" aria-hidden={!label}>
      {both && <span className={`absolute left-1/4 right-1/4 top-0 h-5 border-x border-b ${line}`} />}
      <span className={`absolute left-1/2 border-l ${line} ${both ? 'top-5 h-5' : 'top-0 h-10'}`} />
      {label && <span className="absolute left-1/2 top-5 max-w-[86%] -translate-x-1/2 -translate-y-1/2 truncate bg-[hsl(var(--background))] px-2 text-xs text-muted-foreground"><span aria-label={tr("Mariage")}>⚭</span> {label}</span>}
    </div>
  );
}

export function Nucleus({ people, focus, stats, idOf, onPick, onAdd, onSheet, onPhotos, refresh }: ViewProps & { onSheet: (key?: string) => void; onPhotos: (name: string, year?: number) => void; refresh: unknown }) {
  const p = people[focus], id = idOf(focus), [facts] = useFacts(id, refresh), context = useContext(id, refresh);
  const [father, mother] = fatherMother(p.parents, people), pair = (x?: string) => (x && people[x] ? fatherMother(people[x].parents, people) : [undefined, undefined]) as [string | undefined, string | undefined];
  const grand = [pair(father), pair(mother)], mates = spousesOf(people, focus);
  const siblings = useMemo(() => [...new Set(p.parents.flatMap((x) => people[x]?.children ?? []))].filter((x) => x !== focus && people[x]), [people, focus]);
  const portraits = usePortraits([focus, father, mother, ...mates, ...siblings.slice(0, 40)].filter((x): x is string => !!x), idOf, stats);
  const kids = p.children.filter((c) => people[c]), groups = mates.map((m) => ({ mate: m as string | null, kids: kids.filter((k) => people[k].parents.includes(m)) }));
  const alone = kids.filter((k) => !groups.some((g) => g.kids.includes(k)));
  if (alone.length || !groups.length) groups.push({ mate: null, kids: alone });
  const count = stats[focus]?.photos ?? 0, dated = context?.photos ?? [], shown = dated.length <= 3 ? dated : [dated[0], dated[Math.floor(dated.length / 2)], dated[dated.length - 1]];
  const birth = facts?.rows.find((r) => r.kind === 'birth'), death = facts?.rows.find((r) => r.kind === 'death');

  const empty = (child: string | undefined, kind: 'father' | 'mother', tall = false) => (
    <button type="button" disabled={!child || !onAdd} onClick={() => child && onAdd?.(child, kind)} className={`w-full rounded-md border border-dashed border-border px-4 text-left text-sm text-muted-foreground enabled:hover:border-brand enabled:hover:text-foreground disabled:opacity-40 ${tall ? 'h-[104px]' : 'h-[68px]'}`}>
      {child ? `+ ${kind === 'father' ? tr("Son père") : tr("Sa mère")}` : ''}</button>
  );
  const small = (x: string | undefined, child: string | undefined, kind: 'father' | 'mother') => (!x || !people[x] ? empty(child, kind) : (
    <button type="button" onClick={() => onPick(x)} className={`${box} h-[68px] w-full min-w-0 px-4 text-left hover:border-brand/60`}>
      <span className="flex items-baseline justify-between gap-2"><Name name={x} className="truncate text-[15px]" /><Sosa n={people[x].sosaTafel} /></span>
      <span className="block truncate text-[13px] text-muted-foreground">{[years(people[x]), people[x].profession].filter(Boolean).join(' · ') || tr("dates inconnues")}</span>
    </button>
  ));
  const life = (x: string, kind: 'birth' | 'death') => { const q = people[x], y = q[`${kind}Date`] ?? q[`${kind}Year`], at = town(q[`${kind}Place`]); return y || at ? [y ?? tr("date à trouver"), at || tr("lieu à trouver")].join(' · ') : ''; };
  const parent = (x: string | undefined, kind: 'father' | 'mother') => (!x || !people[x] ? empty(focus, kind, true) : (
    <button type="button" onClick={() => onPick(x)} className={`${box} flex h-[104px] w-full min-w-0 items-center gap-3.5 px-4 text-left hover:border-brand/60`}>
      <Print name={x} src={portraits[x]} size={72} />
      <span className="min-w-0 flex-1 text-[13px] leading-snug">
        <span className="flex items-baseline justify-between gap-2"><Name name={x} className="truncate text-base" /><Sosa n={people[x].sosaTafel} /></span>
        {people[x].profession && <span className="block truncate text-muted-foreground">{people[x].profession}</span>}
        {(['birth', 'death'] as const).map((k) => life(x, k) && <span key={k} className="block truncate">{k === 'birth' ? '✦' : '†'} {life(x, k)}</span>)}
      </span>
    </button>
  ));

  return (
    <div className="h-full overflow-auto p-5" data-testid="view-nucleus">
      <div className="mx-auto min-w-[640px] max-w-[1280px]">
        <div className="grid grid-cols-2 gap-x-3">
          {[father, mother].map((x, i) => (
            <div key={i}>
              <div className="grid grid-cols-2 gap-3">{small(grand[i][0], x, 'father')}{small(grand[i][1], x, 'mother')}</div>
              <Join both={!!(grand[i][0] && grand[i][1])} label={wedding(people, grand[i][0], grand[i][1])} />
            </div>
          ))}
          {parent(father, 'father')}{parent(mother, 'mother')}
        </div>
        <Join strong both={!!(father && mother)} label={wedding(people, father, mother)} />

        <section aria-label={focus} className="relative flex items-stretch gap-6 rounded-md border-2 border-brand bg-brand/5 p-4">
          <Print name={focus} src={portraits[focus]} size={148} />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-2xl leading-tight"><Name name={focus} /></h2>
            <p className="text-muted-foreground">{p.profession || ' '}</p>
            <p className="flex flex-wrap items-center gap-x-2">✦ {life(focus, 'birth') || tr("naissance à trouver")} {birth && <ProofTag proof={birth.proof} />}</p>
            {(death || life(focus, 'death')) && <p className="flex flex-wrap items-center gap-x-2">† {life(focus, 'death') || tr("décès à trouver")} {death && <ProofTag proof={death.proof} />}</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              <button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:border-brand" onClick={() => onSheet()}>{tr("Ouvrir la fiche")}</button>
              {onAdd && <button type="button" className="rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:border-brand" onClick={() => onSheet('new')}>{tr("+ Événement")}</button>}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end justify-between gap-2">
            {p.sosaTafel !== undefined && <span className="font-mono text-xs text-muted-foreground">{tr("Sosa {0}", p.sosaTafel)}</span>}
            {count > 0 && <div><button type="button" onClick={() => onPhotos(focus)} className="eyebrow mb-1 hover:text-foreground">{tr("{0} {0|photo|photos}", count)}</button>
              <div className="flex gap-2">{shown.map((f) => <PhotoThumb key={f.id} photo={f} onOpen={() => onPhotos(focus, f.year)} />)}</div></div>}
          </div>
        </section>

        <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,2.5fr)_minmax(0,1fr)]">
          <section>
            <h3 className="eyebrow mb-2">{tr("Conjoint et enfants")}</h3>
            <div className={`${box} divide-y divide-border px-4`}>
              {groups.map((g) => (
                <div key={g.mate ?? '-'} className="py-3">
                  {g.mate ? (
                    <button type="button" onClick={() => onPick(g.mate!)} className="flex w-full items-center gap-3 text-left hover:text-brand">
                      <Print name={g.mate} src={portraits[g.mate]} size={48} />
                      <span className="min-w-0 flex-1"><Name name={g.mate} className="block truncate text-[15px]" /><span className="block truncate text-[13px] text-muted-foreground">{[years(people[g.mate]), people[g.mate].profession].filter(Boolean).join(' · ')}</span></span>
                      <span className="shrink-0 text-[13px] text-muted-foreground">⚭ {wedding(people, focus, g.mate) || tr("date à trouver")}</span>
                    </button>
                  ) : <p className="text-[13px] text-muted-foreground">{g.kids.length ? tr("Autre parent inconnu") : tr("Aucun conjoint, aucun enfant connus.")}</p>}
                  {g.kids.length > 0 && <ul className="mt-2">
                    {g.kids.map((k) => {
                      const with_ = spousesOf(people, k), n = people[k].children.length;
                      return <li key={k}><button type="button" onClick={() => onPick(k)} className="grid w-full grid-cols-[minmax(0,1.3fr)_7rem_minmax(0,1.5fr)] items-baseline gap-3 rounded px-1 py-1 text-left text-[15px] hover:bg-muted/60">
                        <span className="truncate"><Name name={k} /> <Sosa n={people[k].sosaTafel} /></span><span className="text-[13px] tabular-nums text-muted-foreground">{years(people[k])}</span>
                        <span className="truncate text-[13px] text-muted-foreground">{[with_.length ? `⚭ ${with_.join(', ')}` : '', n ? tr("{0} {0|enfant|enfants}", n) : ''].filter(Boolean).join(' · ')}</span></button></li>;
                    })}
                  </ul>}
                </div>
              ))}
              {onAdd && <p className="flex gap-4 py-3"><button type="button" className={addLink} onClick={() => onAdd(focus, 'child')}>{tr("+ Un enfant")}</button><button type="button" className={addLink} onClick={() => onAdd(focus, 'spouse')}>{mates.length ? tr("+ Une autre union") : tr("+ Un conjoint")}</button></p>}
            </div>
          </section>
          <section>
            <h3 className="eyebrow mb-2">{tr("Frères et sœurs")}</h3>
            <div className={`${box} space-y-2 p-4`}>
              {siblings.map((x) => <button key={x} type="button" onClick={() => onPick(x)} className="flex w-full items-center gap-3 text-left hover:text-brand"><Print name={x} src={portraits[x]} size={38} />
                <span className="min-w-0"><Name name={x} className="block truncate text-[15px]" /><span className="block truncate text-[13px] text-muted-foreground">{[years(people[x]), people[x].profession].filter(Boolean).join(' · ') || tr("dates inconnues")}</span></span></button>)}
              {siblings.length === 0 && <p className="text-[13px] text-muted-foreground">{tr("Aucun connu.")}</p>}
              {onAdd && <button type="button" className={addLink} onClick={() => onAdd(focus, 'sibling')}>{tr("+ Un frère, une sœur")}</button>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
