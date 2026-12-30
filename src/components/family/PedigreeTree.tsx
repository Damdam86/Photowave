// Ascendance horizontale : la personne à gauche, ses parents à droite, puis leurs parents… Le graphique classique des généalogistes,
// avec nom, dates, profession et lieu de chaque ancêtre. Un clic sur une carte la met au centre ; la flèche › déroule les ancêtres au-delà.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { FamilyPerson } from './utils';
import { layoutPedigree } from '@/lib/pedigree';
import { splitName } from './Roster';
import { LifeBars } from './LifeBars';
import { Chip, Print, desktop, invoke, town, usePortraits, years, type ViewProps } from './views/shared';

interface Props { familyPeople: Record<string, FamilyPerson>; focusName: string; onFocus: (name: string) => void; stats: ViewProps['stats']; idOf: ViewProps['idOf']; onAdd?: ViewProps['onAdd']; onWhere: (name: string) => void }
const KEY = 'pw-pedigree';
const saved = () => { try { return { gens: 5, slots: true, proofs: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { gens: 5, slots: true, proofs: false }; } };

const CW = 214, CH = 84, GX = 46, GY = 12, FOCUS_H = 132;       // largeur et hauteur d'une carte, écarts ; la personne au centre est plus grande

export function PedigreeTree({ familyPeople, focusName, onFocus, stats, idOf, onAdd, onWhere }: Props) {
  const [prefs, setPrefs] = useState<{ gens: number; slots: boolean; proofs: boolean }>(saved), { gens, slots } = prefs;
  const pref = (patch: Partial<typeof prefs>) => setPrefs((p) => { const n = { ...p, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* préférence non conservée */ } return n; });
  const [proven, setProven] = useState<{ birth: Set<string>; death: Set<string> } | null>(null);
  useEffect(() => { let off = false; if (prefs.proofs && desktop()) invoke('genealogy:proofs').then((r) => { if (!off && r?.success) setProven({ birth: new Set(r.birth), death: new Set(r.death) }); }).catch(() => {}); return () => { off = true; }; }, [prefs.proofs, familyPeople]);
  const portrait = usePortraits([focusName], idOf, stats)[focusName];
  const [manualZoom, setManualZoom] = useState<number | null>(null);        // null = ajusté à la largeur disponible
  const [boxW, setBoxW] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutPedigree(familyPeople, focusName, gens, { slots }), [familyPeople, focusName, gens, slots]);
  const { nodes, edges, rows, depth } = layout;
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const x = (d: number) => d * (CW + GX);
  const lift = Math.max(0, (FOCUS_H - (rows * (CH + GY) - GY)) / 2), y = (row: number) => row * (CH + GY) + lift;
  const width = depth * (CW + GX) - GX, height = Math.max(FOCUS_H, rows * (CH + GY) - GY);
  const fitZoom = boxW > 0 ? Math.min(1, Math.max(0.35, (boxW - 40) / width)) : 1;
  const zoom = manualZoom ?? fitZoom;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setBoxW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [nodes.length]);

  if (!familyPeople[focusName] || nodes.length === 0) {
    return <div className="flex items-center justify-center text-sm text-muted-foreground text-center px-8" style={{ minHeight: 320 }}>{tr("Aucune personne sélectionnée.")}</div>;
  }

  return (
    <div className="flex h-full flex-col" data-testid="view-pedigree">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
        <span className="mr-1 text-xs text-muted-foreground">{tr("Générations :")}</span>
        {[3, 4, 5, 6, 7].map((g) => <Chip key={g} on={gens === g} onClick={() => pref({ gens: g })}>{g}</Chip>)}
        <span className="ml-3 mr-1 text-xs text-muted-foreground">{tr("Montrer :")}</span>
        <Chip on={slots} onClick={() => pref({ slots: !slots })}>{tr("Ancêtres à trouver")}</Chip>
        {desktop() && <Chip on={prefs.proofs} onClick={() => pref({ proofs: !prefs.proofs })}>{tr("Preuves")}</Chip>}
      </div>
      <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} style={{ overflow: 'auto', width: '100%', height: '100%', paddingBottom: 48 }}>
        <div style={{ position: 'relative', width: width * zoom, height: height * zoom, margin: '12px' }} role="tree" aria-label={tr("Ascendance de la personne sélectionnée")}>
          <div style={{ position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
            <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }} aria-hidden>
              {edges.map((e, i) => {
                const a = byKey.get(e.from), b = byKey.get(e.to);
                if (!a || !b) return null;
                const x1 = x(a.depth) + CW, y1 = y(a.y - 0.5) + CH / 2, x2 = x(b.depth), y2 = y(b.y - 0.5) + CH / 2, mid = x1 + GX / 2;
                return <path key={i} d={`M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`} stroke={/^1?0*$/.test(b.sosa.toString(2)) ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground) / 0.45)'} strokeWidth={/^1?0*$/.test(b.sosa.toString(2)) ? 2 : 1.4} fill="none" />;
              })}
            </svg>
            {nodes.map((n) => {
              if (n.slot) return (
                <div key={n.key} className="flex items-center justify-between gap-1 rounded-md border border-dashed border-border px-2.5 text-[13px]" style={{ position: 'absolute', left: x(n.depth), top: y(n.y - 0.5) + 14, width: CW, height: CH - 28 }}>
                  <button type="button" disabled={!onAdd} title={tr("Ajouter à {0}", n.name)} onClick={() => onAdd?.(n.name, n.slot!)} className="text-muted-foreground enabled:hover:text-foreground">+ {n.slot === 'father' ? tr("Son père") : tr("Sa mère")}</button>
                  {desktop() && <button type="button" title={tr("L'acte de naissance de {0} nomme ses parents.", n.name)} onClick={() => onWhere(n.name)} className="text-brand hover:underline">{tr("où chercher ?")}</button>}
                </div>);
              const p = familyPeople[n.name], { surname, given } = splitName(n.name), isFocus = n.depth === 0, h = isFocus ? FOCUS_H : CH, dates = years(p), profile = stats[n.name]?.profile, id = idOf(n.name);
              const proof = prefs.proofs && proven && id ? ([['birth', tr("Naissance"), '✦'], ['death', tr("Décès"), '†']] as const).filter(([k]) => k === 'birth' || p.deathDate || p.deathYear || p.deathPlace) : [];
              return (
                <div key={n.key} role="treeitem" aria-label={`${n.name} ${dates}`} style={{ position: 'absolute', left: x(n.depth), top: y(n.y - 0.5) - (h - CH) / 2, width: CW, height: h }}>
                  <button type="button" onClick={() => onFocus(n.name)} title={isFocus ? n.name : tr("Mettre {0} au centre", n.name)}
                    className={`relative h-full w-full overflow-hidden rounded-md border px-2.5 py-1.5 text-left text-[12px] leading-[1.35] ${isFocus ? 'border-2 border-brand bg-brand/10' : 'border-border bg-card hover:border-brand/60'}`}>
                    <span className="absolute right-2 top-1.5 font-mono text-[10px] text-muted-foreground" title={tr("Numéro Sosa")}>{p.sosaTafel ?? n.sosa}</span>
                    <span className={isFocus ? 'flex items-center gap-2.5' : ''}>
                      {isFocus && <Print name={n.name} src={portrait} size={60} />}
                      <span className="block min-w-0"><b className="block truncate pr-8 text-[14px] font-semibold leading-tight">{surname}</b><span className="block truncate text-[14px] leading-tight">{given}</span></span>
                    </span>
                    {isFocus ? <>
                      {(p.birthDate || p.birthPlace) && <span className="mt-1.5 block truncate">✦ {[p.birthDate, town(p.birthPlace)].filter(Boolean).join(' · ')}</span>}
                      {(p.deathDate || p.deathPlace) && <span className="block truncate">† {[p.deathDate, town(p.deathPlace)].filter(Boolean).join(' · ')}</span>}
                    </> : <><span className="block tabular-nums text-muted-foreground">{dates}</span><span className="block truncate pr-7 text-muted-foreground">{p.profession || town(p.birthPlace)}</span></>}
                    <span className="absolute bottom-1.5 right-2 flex items-center gap-1.5">
                      {proof.map(([k, label, sign]) => { const ok = proven![k].has(id!); return <span key={k} title={ok ? tr("{0} : prouvée par un acte ou une source", label) : tr("{0} : sans preuve", label)} className={`rounded px-1 text-[11px] font-semibold ${ok ? 'bg-brand-success/20 text-brand-success' : 'bg-amber-500/15 pw-warn'}`}>{sign}{ok ? '✓' : '?'}</span>; })}
                      {!proof.length && profile && <LifeBars profile={profile} />}
                    </span>
                  </button>
                  {n.hasMore && (
                    <button type="button" aria-label={tr("Voir les ancêtres de {0}", n.name)} title={tr("Dérouler ses ancêtres")} onClick={() => onFocus(n.name)}
                      className="absolute -right-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full border border-border bg-card grid place-items-center hover:bg-muted"><ChevronRight size={14} /></button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ position: 'absolute', right: 8, bottom: 8, display: 'flex', gap: 2, background: 'hsl(var(--card) / 0.9)', borderRadius: 8, padding: 2, border: '1px solid hsl(var(--border))' }}>
        <button type="button" aria-label={tr("Réduire l'arbre")} title={tr("Réduire")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(Math.max(0.3, +(zoom / 1.25).toFixed(2)))}><ZoomOut size={14} /></button>
        <button type="button" aria-label={tr("Ajuster à la largeur")} title={tr("Ajuster à la largeur")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(null)}><Maximize2 size={13} /></button>
        <button type="button" aria-label={tr("Agrandir l'arbre")} title={tr("Agrandir")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(Math.min(2, +(zoom * 1.25).toFixed(2)))}><ZoomIn size={14} /></button>
      </div>
      </div>
    </div>
  );
}
