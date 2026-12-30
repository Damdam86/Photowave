// Roster — left column listing all linked people grouped by generation.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, CheckCheck, ListOrdered, Layers, Network } from 'lucide-react';
import { Avatar } from './Avatar';
import { initialsFor, toneFor, generationLabel, type FamilyPerson, type Gender } from './utils';
import { matchesName } from '@/lib/nameMatch';
import { yearOfPerson } from '@/lib/fuzzyDate';
import type { Profile } from '@/lib/profile';
import { LifeBars } from './LifeBars';

interface RosterProps {
  familyPeople: Record<string, FamilyPerson>;
  focusName: string;
  rootName?: string;
  stats?: Record<string, { photos?: number; gender?: Gender; completeness?: number; profile?: Profile; born?: number; died?: number }>;
  onPick: (name: string) => void;
  onHover?: (name: string | null) => void;
  hoverName?: string | null;
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Nom de famille et prénoms d'un libellé : les mots tout en majuscules sont le nom (« Éloi MOREAU »), à défaut le dernier mot. */
export function splitName(label: string): { surname: string; given: string } {
  const words = label.replace(/\s*\((\d{3,4}|n°\d+)\)\s*$/, '').split(/\s+/).filter(Boolean);
  const isCaps = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
  const caps = words.filter(isCaps);
  if (caps.length && caps.length < words.length) return { surname: caps.join(' '), given: words.filter((w) => !isCaps(w)).join(' ') };
  if (words.length > 1 && !caps.length) return { surname: words[words.length - 1], given: words.slice(0, -1).join(' ') };
  return { surname: words.join(' '), given: '' };
}

const ROW_H = 34;

/** Répertoire alphabétique « NOM Prénoms (années) » avec recherche par nom, prénom et sexe ; liste fenêtrée pour rester fluide à 2 000 personnes. */
function AlphaList({ familyPeople, focusName, rootName, stats, onPick, onHover }: Pick<RosterProps, 'familyPeople' | 'focusName' | 'rootName' | 'stats' | 'onPick' | 'onHover'>) {
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [sexe, setSexe] = useState('');
  const [top, setTop] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    return Object.values(familyPeople)
      .map((p) => ({ p, ...splitName(p.name) }))
      .filter((r) => (!nom || plain(r.surname).includes(plain(nom))) && (!prenom || plain(r.given).includes(plain(prenom)))
        && (!sexe || (stats ?? {})[r.p.name]?.gender === sexe))
      .sort((a, b) => plain(a.surname).localeCompare(plain(b.surname), 'fr') || plain(a.given).localeCompare(plain(b.given), 'fr'));
  }, [familyPeople, nom, prenom, sexe, stats]);
  const [viewH, setViewH] = useState(560);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const o = new ResizeObserver(() => setViewH(box.clientHeight || 560));
    o.observe(box);
    return () => o.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(top / ROW_H) - 6), last = Math.min(rows.length, Math.ceil((top + viewH) / ROW_H) + 6);
  const input = 'h-7 w-full rounded-md border border-border bg-background px-1.5 text-xs';
  return (
    <div className="flex flex-col xl:flex-1 xl:min-h-0">
      <div className="grid grid-cols-[1fr_1fr_64px] gap-1.5 px-2 pt-2">
        <input className={input} placeholder={tr("Nom")} aria-label={tr("Rechercher par nom")} value={nom} onChange={(e) => { setNom(e.target.value); setTop(0); boxRef.current?.scrollTo({ top: 0 }); }} />
        <input className={input} placeholder={tr("Prénom")} aria-label={tr("Rechercher par prénom")} value={prenom} onChange={(e) => { setPrenom(e.target.value); setTop(0); boxRef.current?.scrollTo({ top: 0 }); }} />
        <select className={input} aria-label={tr("Sexe")} value={sexe} onChange={(e) => setSexe(e.target.value)}><option value="">{tr("Tous")}</option><option value="M">M</option><option value="F">F</option></select>
      </div>
      <div ref={boxRef} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className="relative h-[560px] overflow-y-auto xl:h-auto xl:min-h-0 xl:flex-1" role="list" aria-label={tr("Index alphabétique des personnes")}>
        <div style={{ height: rows.length * ROW_H, position: 'relative' }}>
          {rows.slice(first, last).map((r, i) => {
            const idx = first + i, p = r.p, s = stats?.[p.name];
            const by = yearOfPerson(p as any, 'birth'), dy = yearOfPerson(p as any, 'death');
            const years = by || dy ? ` (${by ?? '?'}${dy ? `–${dy}` : by && !p.isAlive ? '–' : ''})` : '';
            const active = p.name === focusName;
            return (
              <button key={p.name} role="listitem" onClick={() => onPick(p.name)} onMouseEnter={() => onHover?.(p.name)} onMouseLeave={() => onHover?.(null)}
                style={{ position: 'absolute', top: idx * ROW_H, height: ROW_H, left: 0, right: 0, background: active ? 'hsl(var(--muted))' : 'transparent' }}
                className="flex items-center gap-2 px-2 text-left hover:bg-muted/50" title={p.name}>
                <span className="shrink-0 text-[11px]" style={{ color: s?.gender === 'F' ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground))' }} aria-hidden>{s?.gender === 'F' ? '♀' : s?.gender === 'M' ? '♂' : '•'}</span>
                <span className="flex-1 min-w-0 truncate text-xs"><b className="font-semibold">{r.surname}</b>{r.given ? ` ${r.given}` : ''}<span className="text-muted-foreground">{years}</span></span>
                {p.name === rootName && <Crown size={9} className="text-brand-accent shrink-0" />}
                {s?.profile && <LifeBars profile={s.profile} />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="px-3 py-1.5 text-[11px] text-muted-foreground border-t border-border">{tr("{0} personne{1}", rows.length, rows.length > 1 ? 's' : '')}</div>
    </div>
  );
}

export function Roster({
  familyPeople, focusName, rootName, stats = {},
  onPick, onHover, hoverName,
}: RosterProps) {
  const [filter, setFilter] = useState('');
  const [mode, setMode] = useState<'gen' | 'alpha'>(() => { try { return localStorage.getItem('pw-roster-mode') === 'alpha' ? 'alpha' : 'gen'; } catch { return 'gen'; } });
  const switchMode = (m: 'gen' | 'alpha') => { setMode(m); try { localStorage.setItem('pw-roster-mode', m); } catch { /* préférence non conservée */ } };
  const all = Object.values(familyPeople);
  const [direct, setDirect] = useState(() => { try { return localStorage.getItem('pw-roster-direct') === '1'; } catch { return false; } });
  const switchDirect = () => { setDirect(!direct); try { localStorage.setItem('pw-roster-direct', direct ? '0' : '1'); } catch { /* préférence non conservée */ } };
  const branch = direct ? all.filter((p) => p.sosaTafel !== undefined) : all;                       // les ancêtres directs de la personne racine
  const filtered = branch.filter((p) => matchesName(p.name, filter));

  const byGen = new Map<number, FamilyPerson[]>();
  filtered.forEach((p) => {
    const list = byGen.get(p.generation) ?? [];
    list.push(p);
    byGen.set(p.generation, list);
  });
  const gens = [...byGen.keys()].sort((a, b) => a - b);
  // Les libellés suivent la personne de départ (ses parents sont « Parents », quelle que soit leur profondeur dans l'arbre).
  const rootGen = rootName ? familyPeople[rootName]?.generation : undefined;

  return (
    <div className="bg-card border border-border rounded-xl flex flex-col max-h-[700px] overflow-y-auto xl:h-full xl:max-h-none">
      <div className="flex justify-between items-center px-3 py-3 border-b border-border">
        <div className="eyebrow">{tr("Répertoire")}</div>
        <div className="flex items-center gap-1">
          <button type="button" aria-pressed={direct} title={tr("Seulement les ancêtres directs de {0}", rootName ?? '')} aria-label={tr("Seulement les ancêtres directs")} disabled={!rootName} onClick={switchDirect} className={`h-6 w-6 grid place-items-center rounded disabled:opacity-40 ${direct ? 'bg-brand/15 text-brand' : 'text-muted-foreground hover:bg-muted/50'}`}><Network size={13} /></button>
          <button type="button" aria-pressed={mode === 'gen'} title={tr("Par génération")} aria-label={tr("Répertoire par génération")} onClick={() => switchMode('gen')} className={`h-6 w-6 grid place-items-center rounded ${mode === 'gen' ? 'bg-muted' : ''}`}><Layers size={13} /></button>
          <button type="button" aria-pressed={mode === 'alpha'} title={tr("Index alphabétique (A → Z)")} aria-label={tr("Index alphabétique")} onClick={() => switchMode('alpha')} className={`h-6 w-6 grid place-items-center rounded ${mode === 'alpha' ? 'bg-muted' : ''}`}><ListOrdered size={13} /></button>
          <span className="text-xs text-muted-foreground tabular-nums ml-1">{branch.length}</span>
        </div>
      </div>
      {mode === 'alpha' ? (
        <AlphaList familyPeople={direct ? Object.fromEntries(branch.map((p) => [p.name, p])) : familyPeople} focusName={focusName} rootName={rootName} stats={stats} onPick={onPick} onHover={onHover} />
      ) : (
      <div className="flex flex-col gap-0.5 p-2">
        <input className="h-7 w-full rounded-md border border-border bg-background px-1.5 text-xs" placeholder={tr("Filtrer…")} aria-label={tr("Filtrer le répertoire")} value={filter} onChange={(e) => setFilter(e.target.value)} />
        {gens.map((g) => (
          <div key={g} className="mt-1">
            <div className="flex justify-between items-center px-1 py-1">
              <span className="eyebrow">{rootGen === undefined ? tr("Génération {0}", g + 1) : generationLabel(g - rootGen, rootName)}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums">{byGen.get(g)!.length}</span>
            </div>
            {byGen.get(g)!.map((p) => {
              const active = p.name === focusName;
              const hovering = p.name === hoverName;
              const s = stats[p.name];
              return (
                <button key={p.name}
                  onClick={() => onPick(p.name)}
                  onMouseEnter={() => onHover?.(p.name)}
                  onMouseLeave={() => onHover?.(null)}
                  className="flex items-center gap-2 px-2 py-1.5 w-full rounded-md text-left transition-colors"
                  style={{
                    border: `1px solid ${active ? 'hsl(var(--border))' : 'transparent'}`,
                    background: active ? 'hsl(var(--muted))' : hovering ? 'hsl(var(--muted) / 0.5)' : 'transparent',
                  }}>
                  <Avatar name={p.name} initials={initialsFor(p.name)} tone={toneFor(p.name)}
                          size={26} complete={s?.completeness ?? 100} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate flex items-center gap-1">
                      <span className="truncate" title={p.name}><b className="font-semibold">{splitName(p.name).surname}</b> {splitName(p.name).given}</span>
                      {p.name === rootName && <Crown size={9} className="text-brand-accent shrink-0" />}
                      {p.researchDone && <CheckCheck size={9} className="text-brand shrink-0" />}
                      {p.sosaTafel !== undefined && (
                        <span className="font-mono text-[9px] text-muted-foreground ml-auto pl-1" title={tr("Numéro Sosa")}>{p.sosaTafel}</span>
                      )}
                    </div>
                    <div className="text-[10px] text-muted-foreground tabular-nums truncate">
                      {[((b, d) => (b || d ? `${b ?? '?'}${d ? `–${d}` : ''}` : ''))(yearOfPerson(p, 'birth'), yearOfPerson(p, 'death')), s?.photos ? tr("{0} ph", s.photos) : ''].filter(Boolean).join(' · ') || tr("dates inconnues")}
                      {p.profession ? ` · ${p.profession}` : ''}
                    </div>
                  </div>
                  {s?.profile && <LifeBars profile={s.profile} />}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
