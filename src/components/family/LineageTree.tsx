// Arbres de descendants et sablier : la lignée d'une personne, lisible et zoomable.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { initialsFor, toneFor, type FamilyPerson } from './utils';
import { layoutLineage } from './lineage';
import { yearOfPerson } from '@/lib/fuzzyDate';

interface Props {
  familyPeople: Record<string, FamilyPerson>;
  focusName: string;
  rootName?: string;
  mode: 'descendants' | 'hourglass';
  onFocus: (name: string) => void;
  hoverName?: string | null;
  onHover?: (name: string | null) => void;
}

const NW = 156, NH = 66, GAPX = 22, GAPY = 52;

export function LineageTree({ familyPeople, focusName, rootName, mode, onFocus, hoverName, onHover }: Props) {
  const [gens, setGens] = useState(mode === 'hourglass' ? 3 : 4);
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(
    () => layoutLineage(familyPeople as any, focusName, mode, { down: gens, up: gens }),
    [familyPeople, focusName, mode, gens],
  );
  const { nodes, edges, minRow, maxRow, minX, maxX } = layout;
  const px = (x: number) => (x - minX) * (NW + GAPX) + NW / 2 + 16;
  const py = (row: number) => (row - minRow) * (NH + GAPY) + NH / 2 + 16;
  const width = (maxX - minX) * (NW + GAPX) + NW + 32;
  const height = (maxRow - minRow) * (NH + GAPY) + NH + 32;
  const byKey = new Map(nodes.map((n) => [n.key, n]));

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const center = () => {
      const f = nodes.find((n) => n.name === focusName && n.row === 0);
      const target = f ? (px(f.x) / width) * el.scrollWidth - el.clientWidth / 2 : (el.scrollWidth - el.clientWidth) / 2;
      el.scrollLeft = Math.max(0, target);
    };
    center();
    const raf = requestAnimationFrame(center);
    const t = setTimeout(center, 120);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [focusName, mode, gens, zoom, nodes.length]);

  const elbow = (a: { x: number; row: number }, b: { x: number; row: number }) => {
    const x1 = px(a.x), x2 = px(b.x);
    const down = b.row > a.row;
    const y1 = py(a.row) + (down ? NH / 2 : -NH / 2), y2 = py(b.row) + (down ? -NH / 2 : NH / 2);
    const mid = (y1 + y2) / 2;
    return x1 === x2 ? `M ${x1} ${y1} V ${y2}` : `M ${x1} ${y1} V ${mid} H ${x2} V ${y2}`;
  };

  if (nodes.length <= 1) {
    return (
      <div className="flex items-center justify-center text-sm text-muted-foreground text-center px-8" style={{ minHeight: 320 }}>
        {mode === 'descendants' ? tr("Aucun enfant enregistré pour cette personne.") : tr("Aucun parent ni enfant enregistré pour cette personne.")}
        <br />{tr("Ajoutez-en depuis l'onglet « Proches ».")}
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={scrollRef} style={{ overflow: 'auto', width: '100%', height: '100%', paddingBottom: 44 }}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={mode === 'descendants' ? tr("Descendants de la personne sélectionnée") : tr("Ascendants et descendants de la personne sélectionnée")}
             style={{ display: 'block', margin: '0 auto', width: `max(${zoom * 100}%, ${Math.round(width * 0.9 * zoom)}px)`, maxWidth: width * 1.4 * zoom, height: 'auto' }}>
          {edges.map((e, i) => {
            const a = byKey.get(e.from), b = byKey.get(e.to);
            return a && b ? <path key={i} d={elbow(a, b)} stroke="hsl(var(--border))" strokeWidth={1.2} fill="none" /> : null;
          })}
          {nodes.map((n) => {
            const p = familyPeople[n.name] as any;
            const isFocus = n.name === focusName && n.row === 0;
            const by = yearOfPerson(p, 'birth'), dy = yearOfPerson(p, 'death');
            const dates = by ? (dy ? `${by} – ${dy}` : p?.isAlive ? tr("{0} · vivant(e)", by) : `${by}`) : '';
            const short = n.name.length > 16 ? `${n.name.slice(0, 15)}…` : n.name;
            return (
              <g key={n.key} transform={`translate(${px(n.x) - NW / 2}, ${py(n.row) - NH / 2})`} style={{ cursor: 'pointer' }}
                 role="button" aria-label={`${n.name}${dates ? ', ' + dates : ''}`} tabIndex={0}
                 onClick={() => onFocus(n.name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFocus(n.name); } }}
                 onMouseEnter={() => onHover?.(n.name)} onMouseLeave={() => onHover?.(null)}>
                <rect width={NW} height={NH} rx={10}
                  fill={isFocus ? 'hsl(var(--brand) / 0.15)' : 'hsl(var(--card))'}
                  stroke={isFocus ? 'hsl(var(--brand))' : hoverName === n.name ? 'hsl(var(--brand) / 0.4)' : 'hsl(var(--border))'}
                  strokeWidth={isFocus ? 2 : 1} />
                <circle cx={24} cy={NH / 2} r={16} fill={toneFor(n.name)} />
                <text x={24} y={NH / 2 + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="white">{initialsFor(n.name)}</text>
                <text x={48} y={n.spouse ? 24 : 29} fontSize={12} fontWeight={600} fill="hsl(var(--foreground))">{short}</text>
                {dates && <text x={48} y={n.spouse ? 39 : 45} fontSize={10} fill="hsl(var(--muted-foreground))">{dates}</text>}
                {n.spouse && <text x={48} y={54} fontSize={10} fill="hsl(var(--brand-boost, var(--muted-foreground)))">⚭ {n.spouse.length > 17 ? `${n.spouse.slice(0, 16)}…` : n.spouse}</text>}
                {mode === 'descendants' && n.key.startsWith('d') && (
                  <text x={NW - 6} y={NH - 6} textAnchor="end" fontSize={8} fill="hsl(var(--muted-foreground))" aria-label={tr("numéro d'Aboville {0}", ['1', ...n.key.split('.').slice(1).map((x) => String(Number(x) + 1))].join('.'))}>
                    {['1', ...n.key.split('.').slice(1).map((x) => String(Number(x) + 1))].join('.')}
                  </text>
                )}
                {rootName === n.name && <g transform="translate(138, 4)"><Crown size={11} color="hsl(var(--brand-accent))" /></g>}
              </g>
            );
          })}
        </svg>
      </div>
      <div style={{ position: 'absolute', left: 8, bottom: 8, display: 'flex', alignItems: 'center', gap: 4, background: 'hsl(var(--card) / 0.85)', borderRadius: 8, padding: '2px 6px', border: '1px solid hsl(var(--border))' }}>
        <span className="text-[10px] text-muted-foreground mr-1">{tr("Générations")}</span>
        {[2, 3, 4, 5, 6].map((g) => (
          <button key={g} type="button" aria-pressed={gens === g} onClick={() => setGens(g)}
            className="h-6 w-6 text-[11px] rounded" style={{ background: gens === g ? 'hsl(var(--muted))' : 'transparent', fontWeight: gens === g ? 700 : 400 }}>{g}</button>
        ))}
      </div>
      <div style={{ position: 'absolute', right: 8, bottom: 8, display: 'flex', gap: 2, background: 'hsl(var(--card) / 0.85)', borderRadius: 8, padding: 2, border: '1px solid hsl(var(--border))' }}>
        <button type="button" title={tr("Réduire")} aria-label={tr("Réduire l'arbre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom((z) => Math.max(0.5, +(z / 1.25).toFixed(2)))}><ZoomOut size={14} /></button>
        <button type="button" title={tr("Ajuster à la fenêtre")} aria-label={tr("Ajuster l'arbre à la fenêtre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom(1)}><Maximize2 size={13} /></button>
        <button type="button" title={tr("Agrandir")} aria-label={tr("Agrandir l'arbre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom((z) => Math.min(3, +(z * 1.25).toFixed(2)))}><ZoomIn size={14} /></button>
      </div>
    </div>
  );
}
