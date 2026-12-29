// Ascendance horizontale : la personne à gauche, ses parents à droite, puis leurs parents… Le graphique classique des généalogistes,
// avec nom, dates, profession et lieu de chaque ancêtre. Un clic sur une carte la met au centre ; la flèche › déroule les ancêtres au-delà.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { FamilyPerson } from './utils';
import { layoutPedigree } from '@/lib/pedigree';
import { yearOfPerson } from '@/lib/fuzzyDate';

interface Props { familyPeople: Record<string, FamilyPerson>; focusName: string; onFocus: (name: string) => void }

const CW = 214, CH = 74, GX = 46, GY = 12;       // largeur et hauteur d'une carte, écarts

export function PedigreeTree({ familyPeople, focusName, onFocus }: Props) {
  const [gens, setGens] = useState(4);
  const [manualZoom, setManualZoom] = useState<number | null>(null);        // null = ajusté à la largeur disponible
  const [boxW, setBoxW] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutPedigree(familyPeople, focusName, gens), [familyPeople, focusName, gens]);
  const { nodes, edges, rows, depth } = layout;
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const x = (d: number) => d * (CW + GX);
  const y = (row: number) => row * (CH + GY);
  const width = depth * (CW + GX) - GX, height = rows * (CH + GY) - GY;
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
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {nodes.length === 1 && <p className="text-xs text-muted-foreground px-4 pt-3">{tr("Aucun parent enregistré pour cette personne : ajoutez-en depuis l'onglet « Proches », ou revenez avec la flèche « Précédent ».")}</p>}
      <div ref={scrollRef} style={{ overflow: 'auto', width: '100%', height: '100%', paddingBottom: 48 }}>
        <div style={{ position: 'relative', width: width * zoom, height: height * zoom, margin: '12px' }} role="tree" aria-label={tr("Ascendance de la personne sélectionnée")}>
          <div style={{ position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
            <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }} aria-hidden>
              {edges.map((e, i) => {
                const a = byKey.get(e.from), b = byKey.get(e.to);
                if (!a || !b) return null;
                const x1 = x(a.depth) + CW, y1 = y(a.y - 0.5) + CH / 2, x2 = x(b.depth), y2 = y(b.y - 0.5) + CH / 2, mid = x1 + GX / 2;
                return <path key={i} d={`M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`} stroke="hsl(var(--border))" strokeWidth={1.4} fill="none" />;
              })}
            </svg>
            {nodes.map((n) => {
              const p = familyPeople[n.name] as FamilyPerson & { profession?: string; birthPlace?: string };
              const by = yearOfPerson(p, 'birth'), dy = yearOfPerson(p, 'death');
              const dates = by || dy ? `(${by ?? '?'}${dy ? ` – ${dy}` : p?.isAlive ? tr(" – vivant(e)") : ' –'})` : '';
              const isFocus = n.depth === 0;
              return (
                <div key={n.key} role="treeitem" aria-label={`${n.name} ${dates}`} style={{ position: 'absolute', left: x(n.depth), top: y(n.y - 0.5), width: CW, height: CH }}>
                  <button type="button" onClick={() => onFocus(n.name)} title={tr("Mettre {0} au centre", n.name)}
                    className="w-full h-full text-left rounded-md border px-2.5 py-1.5 overflow-hidden hover:brightness-125"
                    style={{ background: isFocus ? 'hsl(var(--brand) / 0.15)' : 'hsl(var(--card))', borderColor: isFocus ? 'hsl(var(--brand))' : 'hsl(var(--border))' }}>
                    <div className="flex items-start gap-1">
                      <span className="text-[13px] font-semibold leading-tight truncate flex-1">{n.name}</span>
                      <span className="text-[9px] text-muted-foreground tabular-nums shrink-0" title={tr("Numéro Sosa")}>{n.sosa}</span>
                    </div>
                    {dates && <div className="text-[11px] text-muted-foreground leading-tight">{dates}</div>}
                    {p?.profession && <div className="text-[11px] leading-tight truncate">{p.profession}</div>}
                    {p?.birthPlace && !p?.profession && <div className="text-[10px] text-muted-foreground leading-tight truncate">{p.birthPlace}</div>}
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
      <div style={{ position: 'absolute', left: 8, bottom: 8, display: 'flex', alignItems: 'center', gap: 4, background: 'hsl(var(--card) / 0.9)', borderRadius: 8, padding: '2px 6px', border: '1px solid hsl(var(--border))' }}>
        <span className="text-[10px] text-muted-foreground mr-1">{tr("Générations")}</span>
        {[2, 3, 4, 5, 6, 7].map((g) => (
          <button key={g} type="button" aria-pressed={gens === g} onClick={() => setGens(g)} className="h-6 w-6 text-[11px] rounded" style={{ background: gens === g ? 'hsl(var(--muted))' : 'transparent', fontWeight: gens === g ? 700 : 400 }}>{g}</button>
        ))}
      </div>
      <div style={{ position: 'absolute', right: 8, bottom: 8, display: 'flex', gap: 2, background: 'hsl(var(--card) / 0.9)', borderRadius: 8, padding: 2, border: '1px solid hsl(var(--border))' }}>
        <button type="button" aria-label={tr("Réduire l'arbre")} title={tr("Réduire")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(Math.max(0.3, +(zoom / 1.25).toFixed(2)))}><ZoomOut size={14} /></button>
        <button type="button" aria-label={tr("Ajuster à la largeur")} title={tr("Ajuster à la largeur")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(null)}><Maximize2 size={13} /></button>
        <button type="button" aria-label={tr("Agrandir l'arbre")} title={tr("Agrandir")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setManualZoom(Math.min(2, +(zoom * 1.25).toFixed(2)))}><ZoomIn size={14} /></button>
      </div>
    </div>
  );
}
