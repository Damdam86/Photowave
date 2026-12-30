// La famille élargie en portraits : grands-parents, oncles et tantes, cousins, enfants, petits-enfants. La lignée directe ressort.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { layoutExtended } from '@/lib/extended';
import { splitName } from '../Roster';
import { Chip, Print, usePortraits, years, type ViewProps } from './shared';

const CW = 124, CH = 158, SX = 132, SY = 206, PAD = 28, MAP_W = 190, MAP_H = 96;
const KEY = 'pw-extended';
const saved = () => { try { return { line: true, sides: true, mates: true, photos: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { line: true, sides: true, mates: true, photos: false }; } };

export function Extended({ people, focus, stats, idOf, onPick }: ViewProps) {
  const [show, setShow] = useState<{ line: boolean; sides: boolean; mates: boolean; photos: boolean }>(saved);
  const toggle = (k: keyof typeof show) => setShow((s) => { const n = { ...s, [k]: !s[k] }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* préférence non conservée */ } return n; });
  const { nodes, edges, minX, maxX, minRow, maxRow, cut } = useMemo(() => layoutExtended(people, focus, show), [people, focus, show.sides, show.mates]);
  const portraits = usePortraits(useMemo(() => [...new Set(nodes.map((n) => n.name))].slice(0, 400), [nodes]), idOf, stats);
  const at = new Map(nodes.map((n) => [n.key, { x: (n.x - minX) * SX + PAD, y: (n.row - minRow) * SY + PAD }]));
  const couples = new Map<string, string[]>();
  for (const e of edges) { const l = couples.get(e.from[0]) ?? [], k = e.from.join(); if (!l.includes(k)) couples.set(e.from[0], [...l, k]); }
  const width = (maxX - minX) * SX + CW + 2 * PAD, height = (maxRow - minRow) * SY + CH + 2 * PAD;

  const ref = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null), moved = useRef(false);
  const [room, setRoom] = useState({ w: 0, h: 0 }), [zoom, setZoom] = useState(1), [view, setView] = useState({ x: 0, y: 0 }), wanted = useRef<{ x: number; y: number } | null>(null);
  const fit = room.w ? Math.min(1.2, room.w / width, room.h / height) : 1;
  const look = useCallback(() => { const el = ref.current; if (el) setView({ x: el.scrollLeft, y: el.scrollTop }); }, []);
  useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  /** Change le zoom en gardant au centre de la fenêtre le point (x, y) du dessin. */
  const go = (k: number, x: number, y: number) => {
    const next = Math.min(2, Math.max(Math.min(fit, 0.3), k)), el = ref.current;
    if (next === zoom && el) el.scrollTo(x * next - el.clientWidth / 2, y * next - el.clientHeight / 2); else { wanted.current = { x, y }; setZoom(next); }
  };
  const middle = () => { const el = ref.current!; return [(el.scrollLeft + el.clientWidth / 2) / zoom, (el.scrollTop + el.clientHeight / 2) / zoom] as const; };
  // À l'ouverture : tout l'arbre s'il reste lisible, sinon à taille lisible autour de la personne.
  useEffect(() => { const f = nodes.find((n) => n.name === focus && n.direct), c = f && at.get(f.key); if (room.w && c) go(Math.max(fit, 0.62), c.x + CW / 2, c.y + CH / 2); }, [nodes, room.w > 0]);
  useLayoutEffect(() => { const el = ref.current, w = wanted.current; if (!el || !w) return; el.scrollTo(w.x * zoom - el.clientWidth / 2, w.y * zoom - el.clientHeight / 2); wanted.current = null; look(); });

  if (!nodes.length) return null;
  const mapK = Math.min(MAP_W / width, MAP_H / height), left = Math.max(0, (room.w - width * zoom) / 2), all = width * zoom <= room.w + 1 && height * zoom <= room.h + 1;
  const button = 'h-8 min-w-8 rounded-md border border-border bg-card px-2.5 text-sm hover:bg-muted';
  return (
    <div className="flex h-full flex-col" data-testid="view-extended">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
        <span className="mr-1 text-xs text-muted-foreground">{tr("Montrer :")}</span>
        <Chip on={show.sides} onClick={() => toggle('sides')}>{tr("Oncles, tantes, cousins")}</Chip><Chip on={show.mates} onClick={() => toggle('mates')}>{tr("Conjoints")}</Chip>
        <span className="mx-1 text-xs text-muted-foreground">{tr("Faire ressortir :")}</span>
        <Chip on={show.line} onClick={() => toggle('line')}>{tr("Lignée directe")}</Chip><Chip on={show.photos} onClick={() => toggle('photos')}>{tr("Avec photo")}</Chip>
        {cut && <span className="text-xs text-muted-foreground">{tr("Famille très nombreuse : une partie des descendants n'est pas dessinée.")}</span>}
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={ref} onScroll={look} className="absolute inset-0 cursor-grab overflow-auto active:cursor-grabbing"
          onPointerDown={(e) => { if (e.button === 0) { const el = ref.current!; drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop }; moved.current = false; } }}
          onPointerMove={(e) => { const d = drag.current; if (!d || !(e.buttons & 1)) return; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5) moved.current = true; if (moved.current) ref.current!.scrollTo(d.l - e.clientX + d.x, d.t - e.clientY + d.y); }}
          onPointerUp={() => { drag.current = null; }}>
          <div style={{ position: 'relative', width: width * zoom, height: height * zoom, marginLeft: left }} role="group" aria-label={tr("Famille élargie de {0}", focus)}>
            <div style={{ position: 'absolute', width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
              <svg width={width} height={height} className="absolute inset-0" aria-hidden>
                {edges.map((e) => {
                  // Deux unions : chaque fratrie a son propre palier, pour que les enfants de l'une ne semblent pas être de l'autre.
                  const rank = couples.get(e.from[0])!.indexOf(e.from.join()), step = Math.min(rank, 3) * 7;
                  const a = e.from.map((k) => at.get(k)!), b = at.get(e.to)!, y = a[0].y + CH, bend = y + 18 + step + 4, mid = a.reduce((s, q) => s + q.x + CW / 2, 0) / a.length, x = b.x + CW / 2;
                  return <path key={e.to} fill="none" stroke="hsl(var(--muted-foreground) / 0.55)" strokeWidth={1.4} d={`${a.length > 1 ? a.map((q) => `M ${q.x + CW / 2} ${y} V ${y + 4 + step} H ${mid}`).join(' ') : ''} M ${mid} ${a.length > 1 ? y + 4 + step : y} V ${bend} H ${x} V ${b.y}`} />;
                })}
              </svg>
              {nodes.map((n) => {
                const q = at.get(n.key)!, me = n.name === focus && n.direct, { surname, given } = splitName(n.name), dim = !me && ((show.line && !n.direct) || (show.photos && !(stats[n.name]?.photos ?? 0)));
                return (
                  <button key={n.key} type="button" title={[n.name, years(people[n.name]), people[n.name].profession].filter(Boolean).join('\n')} aria-current={me || undefined} onClick={() => { if (!moved.current) onPick(n.name); }}
                    style={{ position: 'absolute', left: q.x, top: q.y, width: CW, height: CH, opacity: dim ? 0.55 : 1 }}
                    className={`flex flex-col items-center gap-px rounded-md border px-1.5 pt-2.5 text-center transition-colors hover:opacity-100 ${me ? 'border-2 border-brand bg-brand/10' : n.direct ? 'border-muted-foreground/50 bg-card hover:border-brand/60' : 'border-border bg-card hover:border-brand/60'}`}>
                    <Print name={n.name} src={portraits[n.name]} size={78} />
                    <span className="mt-1 w-full truncate text-[13px] font-semibold leading-tight">{surname}</span><span className="w-full truncate text-[13px] leading-tight">{given.split(' ')[0]}</span><span className="text-xs tabular-nums leading-tight text-muted-foreground">{years(people[n.name])}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="absolute bottom-3 left-3 flex gap-1" role="toolbar" aria-label={tr("Zoom")}>
          <button type="button" className={button} aria-label={tr("Réduire l'arbre")} onClick={() => go(zoom / 1.25, ...middle())}>−</button>
          <button type="button" className={button} onClick={() => go(fit, width / 2, height / 2)}>{tr("Ajuster")}</button>
          <button type="button" className={button} aria-label={tr("Agrandir l'arbre")} onClick={() => go(zoom * 1.25, ...middle())}>+</button>
        </div>
        {!all && <div className="absolute bottom-3 right-3 rounded-md border border-border bg-card/95 p-2">
          <div className="eyebrow mb-1">{tr("Vue d'ensemble")}</div>
          <svg width={width * mapK} height={height * mapK} className="block cursor-pointer" role="img" aria-label={tr("Vue d'ensemble : cliquer pour s'y rendre")}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(zoom, (e.clientX - r.left) / mapK, (e.clientY - r.top) / mapK); }}>
            {nodes.map((n) => { const q = at.get(n.key)!; return <rect key={n.key} x={q.x * mapK} y={q.y * mapK} width={CW * mapK} height={CH * mapK} fill={n.name === focus ? 'hsl(var(--brand))' : `hsl(var(--muted-foreground) / ${n.direct ? 0.8 : 0.4})`} />; })}
            <rect x={(view.x / zoom) * mapK} y={(view.y / zoom) * mapK} width={Math.min(width, room.w / zoom) * mapK} height={Math.min(height, room.h / zoom) * mapK} fill="none" stroke="hsl(var(--brand))" strokeWidth={1.5} />
          </svg>
        </div>}
      </div>
    </div>
  );
}
