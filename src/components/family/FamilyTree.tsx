// FamilyTree — radial SVG visualization with layout variants.

import { tr } from "@/lib/i18n";
import React from 'react';
import { Crown } from 'lucide-react';
import { polar, type FamilyPerson } from './utils';
import { initialsFor, toneFor } from './utils';

export type TreeStyle = 'orbital' | 'solar' | 'sunburst' | 'constellation';

export interface FamilyTreeProps {
  familyPeople: Record<string, FamilyPerson>;
  focusName: string;
  rootName?: string;
  stats?: Record<string, { photos?: number; gender?: 'M' | 'F' | null; completeness?: number }>;
  hoverName?: string | null;
  onHover?: (name: string | null) => void;
  onFocus: (name: string) => void;
  treeStyle?: TreeStyle;
  showRings?: boolean;
  showLabels?: 'all' | 'name' | 'none';
  thumbnails?: Record<string, string>;
}

function getPerson(map: Record<string, FamilyPerson>, name: string): FamilyPerson | null {
  return map[name] ?? null;
}
function parentsOf(map: Record<string, FamilyPerson>, name: string): string[] {
  return map[name]?.parents ?? [];
}
function childrenOf(map: Record<string, FamilyPerson>, name: string): string[] {
  return map[name]?.children ?? [];
}
function spouseOf(map: Record<string, FamilyPerson>, name: string): string | null {
  return map[name]?.spouse ?? null;
}
function siblingsOfName(map: Record<string, FamilyPerson>, name: string): string[] {
  const set = new Set<string>();
  for (const p of parentsOf(map, name)) {
    for (const sib of childrenOf(map, p)) {
      if (sib !== name) set.add(sib);
    }
  }
  return [...set];
}

function SvgDefs() {
  return (
    <defs>
      <radialGradient id="avShade" cx="0.3" cy="0.25">
        <stop offset="0%" stopColor="rgba(255,255,255,0.25)" />
        <stop offset="60%" stopColor="rgba(0,0,0,0)" />
        <stop offset="100%" stopColor="rgba(0,0,0,0.25)" />
      </radialGradient>
      <radialGradient id="centerGlow" cx="0.5" cy="0.5">
        <stop offset="0%" stopColor="hsl(var(--brand) / 0.14)" />
        <stop offset="60%" stopColor="hsl(var(--brand) / 0.03)" />
        <stop offset="100%" stopColor="hsl(var(--brand) / 0)" />
      </radialGradient>
    </defs>
  );
}

interface NodeProps {
  x: number; y: number;
  name: string;
  focused: boolean;
  hovered: boolean;
  isRoot?: boolean;
  gender?: 'M' | 'F' | null;
  photos?: number;
  completeness: number;
  label: 'all' | 'name' | 'none';
  thumbnail?: string;
  onFocus: (name: string) => void;
  onHover?: (name: string | null) => void;
}

function TreeNode({
  x, y, name, focused, hovered, isRoot, gender, photos, completeness, label, thumbnail,
  onFocus, onHover,
}: NodeProps) {
  const size = focused ? 56 : 40;
  const r = size / 2;
  const tone = toneFor(name);
  const initials = initialsFor(name);
  const cid = `tncp-${name.replace(/[^a-z0-9]/gi, '_')}`;

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={{ cursor: 'pointer', transition: 'opacity .25s' }}
      onClick={() => onFocus(name)}
      onMouseEnter={() => onHover?.(name)}
      onMouseLeave={() => onHover?.(null)}
    >
      {focused && <circle r={r + 8} fill="none" stroke="hsl(var(--brand-accent))" strokeWidth="1" strokeDasharray="2 3" opacity="0.6" />}
      {hovered && !focused && <circle r={r + 5} fill="none" stroke="hsl(var(--foreground) / 0.72)" strokeWidth="0.8" opacity="0.5" />}

      <defs>
        <clipPath id={cid}><circle r={r} /></clipPath>
      </defs>

      {thumbnail ? (
        <>
          <circle r={r} fill={tone} />
          <image
            href={`data:image/jpeg;base64,${thumbnail}`}
            x={-r} y={-r} width={size} height={size}
            clipPath={`url(#${cid})`}
            preserveAspectRatio="xMidYMid slice"
          />
        </>
      ) : (
        <>
          <circle r={r} fill={tone} stroke={focused ? 'hsl(var(--brand-accent))' : 'rgba(255,255,255,0.12)'} strokeWidth={focused ? 1.5 : 1} />
          <circle r={r - 0.5} fill="url(#avShade)" />
          <text textAnchor="middle" dy="4" fill="hsl(var(--foreground))" fontSize={Math.max(10, size * 0.32)} fontWeight="500" style={{ pointerEvents: 'none' }}>
            {initials}
          </text>
        </>
      )}

      {/* Border ring over photo */}
      <circle r={r} fill="none"
        stroke={focused ? 'hsl(var(--brand-accent))' : 'rgba(255,255,255,0.18)'}
        strokeWidth={focused ? 1.5 : 1}
      />

      {completeness < 100 && (
        <circle
          r={r + 2.5} fill="none" stroke="hsl(45 90% 52%)" strokeWidth="1.5"
          strokeDasharray={`${(completeness / 100) * 2 * Math.PI * (r + 2.5)} ${2 * Math.PI * (r + 2.5)}`}
          strokeLinecap="round" transform="rotate(-90)" opacity="0.85"
        />
      )}

      {gender && (
        <g transform={`translate(${r - 5}, ${r - 5})`}>
          <circle r="6" fill={gender === 'F' ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground))'} stroke="hsl(var(--background))" strokeWidth="1.5" />
          <text textAnchor="middle" dy="2" fontSize="7.5" fill="white" fontWeight="700" style={{ pointerEvents: 'none' }}>
            {gender === 'F' ? '♀' : '♂'}
          </text>
        </g>
      )}

      {isRoot && (
        <g transform={`translate(-6, ${-r - 12})`}>
          <Crown size={12} color="hsl(var(--brand-accent))" />
        </g>
      )}

      {label !== 'none' && (
        <g transform={`translate(0, ${r + 14})`}>
          <text textAnchor="middle" fontSize={focused ? 12 : 11} fill={focused ? 'hsl(var(--foreground))' : 'hsl(var(--foreground) / 0.72)'} style={{ pointerEvents: 'none' }}>
            {name.split(' ')[0]}
          </text>
          {label === 'all' && photos != null && (
            <text textAnchor="middle" y="13" fontSize="9.5" fill="hsl(var(--muted-foreground))" className="mono tabular" style={{ pointerEvents: 'none' }}>
              {tr("{0} ph", photos)}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

export function FamilyTree(props: FamilyTreeProps) {
  const {
    familyPeople, focusName, rootName, stats = {},
    hoverName, onHover, onFocus,
    treeStyle = 'orbital', showRings = true, showLabels = 'name',
  } = props;

  const map = familyPeople;
  const focus = getPerson(map, focusName);
  if (!focus) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'hsl(var(--muted-foreground))', fontSize: 13 }}>
        {tr("Aucune personne sélectionnée")}
      </div>
    );
  }

  const parents = parentsOf(map, focusName).map((n) => getPerson(map, n)).filter(Boolean) as FamilyPerson[];
  const childrenL = childrenOf(map, focusName).map((n) => getPerson(map, n)).filter(Boolean) as FamilyPerson[];
  const spouseName = spouseOf(map, focusName);
  const spouse = spouseName ? getPerson(map, spouseName) : null;
  const siblings = siblingsOfName(map, focusName).map((n) => getPerson(map, n)).filter(Boolean) as FamilyPerson[];
  const grandparents = parents.flatMap((p) => parentsOf(map, p.name).map((n) => getPerson(map, n))).filter(Boolean) as FamilyPerson[];
  const grandchildren = childrenL.flatMap((c) => childrenOf(map, c.name).map((n) => getPerson(map, n))).filter(Boolean) as FamilyPerson[];

  const w = 760, h = 640;
  const cx = w / 2, cy = h / 2;
  const completenessOf = (n: string) => stats[n]?.completeness ?? 100;
  const photosOf = (n: string) => stats[n]?.photos;
  const genderOf = (n: string) => stats[n]?.gender ?? null;

  const connLine = { stroke: 'hsl(var(--input))', strokeWidth: 1, fill: 'none' };
  const connActive = { stroke: 'hsl(var(--brand-accent) / 0.6)', strokeWidth: 1.3, fill: 'none' };

  const renderNode = (x: number, y: number, p: FamilyPerson, key?: React.Key) => (
    <TreeNode
      key={key ?? p.name}
      x={x} y={y} name={p.name}
      focused={p.name === focusName}
      hovered={p.name === hoverName}
      isRoot={p.name === rootName}
      gender={genderOf(p.name)} photos={photosOf(p.name)}
      completeness={completenessOf(p.name)}
      label={showLabels}
      thumbnail={props.thumbnails?.[p.name]}
      onFocus={onFocus} onHover={onHover}
    />
  );

  // ─── ORBITAL ───────────────────────────────────────────────
  if (treeStyle === 'orbital') {
    const r1 = 110, r2 = 200, r3 = 285;
    const spread = (items: unknown[], a: number, b: number) =>
      items.length === 0 ? []
      : items.length === 1 ? [(a + b) / 2]
      : items.map((_, i) => a + ((b - a) / (items.length - 1)) * i);

    const pA = spread(parents, -50, 50);
    const cA = spread(childrenL, 130, 230);
    const gpA = spread(grandparents, -80, 80);
    const gcA = spread(grandchildren, 110, 250);
    const half = Math.ceil(siblings.length / 2);
    const sibLA = spread(siblings.slice(0, half), 250, 290);
    const sibRA = spread(siblings.slice(half), 70, 110);
    const sibAll = [...sibLA, ...sibRA];

    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', width: '100%', height: '100%' }}>
        <SvgDefs />
        <circle cx={cx} cy={cy} r="180" fill="url(#centerGlow)" />
        {showRings && [r1, r2, r3].map((r, i) => (
          <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke="hsl(var(--border))" strokeDasharray="2 4" />
        ))}

        {parents.map((p, i) => { const [x, y] = polar(cx, cy, r2, pA[i]); return <line key={`pl-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connActive} opacity={0.6} />; })}
        {childrenL.map((p, i) => { const [x, y] = polar(cx, cy, r2, cA[i]); return <line key={`cl-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connActive} opacity={0.6} />; })}
        {parents.map((p, pi) => {
          const [px, py] = polar(cx, cy, r2, pA[pi]);
          return parentsOf(map, p.name).map((gpN) => {
            const idx = grandparents.findIndex((g) => g.name === gpN);
            if (idx < 0) return null;
            const [gx, gy] = polar(cx, cy, r3, gpA[idx]);
            return <line key={`gpl-${pi}-${gpN}`} x1={px} y1={py} x2={gx} y2={gy} {...connLine} />;
          });
        })}
        {childrenL.map((c, ci) => {
          const [cxn, cyn] = polar(cx, cy, r2, cA[ci]);
          return childrenOf(map, c.name).map((gcN) => {
            const idx = grandchildren.findIndex((g) => g.name === gcN);
            if (idx < 0) return null;
            const [gx, gy] = polar(cx, cy, r3, gcA[idx]);
            return <line key={`gcl-${ci}-${gcN}`} x1={cxn} y1={cyn} x2={gx} y2={gy} {...connLine} />;
          });
        })}
        {spouse && (() => { const [x, y] = polar(cx, cy, r1, 90); return <line x1={cx} y1={cy} x2={x} y2={y} stroke="hsl(var(--brand-boost))" strokeWidth="1.5" strokeDasharray="3 3" />; })()}
        {siblings.map((_, i) => { const [x, y] = polar(cx, cy, r1 + 40, sibAll[i]); return <line key={`sl-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connLine} opacity={0.4} />; })}

        {grandparents.map((p, i) => renderNode(...polar(cx, cy, r3, gpA[i]), p, `gp-${p.name}`))}
        {parents.map((p, i) => renderNode(...polar(cx, cy, r2, pA[i]), p, `p-${p.name}`))}
        {childrenL.map((p, i) => renderNode(...polar(cx, cy, r2, cA[i]), p, `c-${p.name}`))}
        {grandchildren.map((p, i) => renderNode(...polar(cx, cy, r3, gcA[i]), p, `gc-${p.name}`))}
        {siblings.map((p, i) => renderNode(...polar(cx, cy, r1 + 40, sibAll[i]), p, `sib-${p.name}`))}
        {spouse && (() => { const [x, y] = polar(cx, cy, r1, 90); return renderNode(x, y, spouse, `sp-${spouse.name}`); })()}
        {renderNode(cx, cy, focus, 'focus')}

        {showRings && (
          <g style={{ pointerEvents: 'none' }}>
            <text x={cx + r1 + 6} y={cy - 6} fontSize="10" fill="hsl(var(--muted-foreground))" className="eyebrow">{tr("Gen ±0")}</text>
            <text x={cx + r2 + 6} y={cy - 6} fontSize="10" fill="hsl(var(--muted-foreground))" className="eyebrow">±1</text>
            <text x={cx + r3 + 6} y={cy - 6} fontSize="10" fill="hsl(var(--muted-foreground))" className="eyebrow">±2</text>
          </g>
        )}
      </svg>
    );
  }

  // ─── SOLAR ─────────────────────────────────────────────────
  if (treeStyle === 'solar') {
    const orbits = [
      { r: 110, items: [...siblings, ...(spouse ? [spouse] : [])] },
      { r: 200, items: [...parents, ...childrenL] },
      { r: 285, items: [...grandparents, ...grandchildren] },
    ];
    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', width: '100%', height: '100%' }}>
        <SvgDefs />
        <circle cx={cx} cy={cy} r="180" fill="url(#centerGlow)" />
        {orbits.map((o, oi) => <circle key={oi} cx={cx} cy={cy} r={o.r} fill="none" stroke="hsl(var(--border))" strokeWidth="1.1" />)}
        {orbits.flatMap((o, oi) => o.items.map((p, i) => {
          const total = Math.max(o.items.length, 4);
          const a = (360 / total) * i;
          const [x, y] = polar(cx, cy, o.r, a);
          return <line key={`l-${oi}-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connLine} opacity={0.5} />;
        }))}
        {orbits.flatMap((o, oi) => o.items.map((p, i) => {
          const total = Math.max(o.items.length, 4);
          const a = (360 / total) * i;
          const [x, y] = polar(cx, cy, o.r, a);
          return renderNode(x, y, p, `s-${oi}-${i}`);
        }))}
        {renderNode(cx, cy, focus, 'focus')}
      </svg>
    );
  }

  // ─── SUNBURST ──────────────────────────────────────────────
  if (treeStyle === 'sunburst') {
    const r1 = 100, r2 = 175, r3 = 260;
    const arc = (items: FamilyPerson[], a: number, b: number, r: number): [number, number, number][] =>
      items.length === 0 ? []
      : items.length === 1 ? [[...polar(cx, cy, r, (a + b) / 2), (a + b) / 2] as [number, number, number]]
      : items.map((_, i) => {
          const ang = a + ((b - a) / items.length) * (i + 0.5);
          return [...polar(cx, cy, r, ang), ang] as [number, number, number];
        });

    const pPos = arc(parents, -85, 85, r2);
    const gpPos = arc(grandparents, -85, 85, r3);
    const cPos = arc(childrenL, 95, 265, r2);
    const gcPos = arc(grandchildren, 95, 265, r3);

    const sector = (a1: number, a2: number, R1: number, R2: number) => {
      const [x1, y1] = polar(cx, cy, R1, a1);
      const [x2, y2] = polar(cx, cy, R2, a1);
      const [x3, y3] = polar(cx, cy, R2, a2);
      const [x4, y4] = polar(cx, cy, R1, a2);
      const large = Math.abs(a2 - a1) > 180 ? 1 : 0;
      return `M ${x1} ${y1} L ${x2} ${y2} A ${R2} ${R2} 0 ${large} 1 ${x3} ${y3} L ${x4} ${y4} A ${R1} ${R1} 0 ${large} 0 ${x1} ${y1} Z`;
    };

    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', width: '100%', height: '100%' }}>
        <SvgDefs />
        <circle cx={cx} cy={cy} r="170" fill="url(#centerGlow)" />
        <path d={sector(-90, 90, r1, r3 + 30)} fill="hsl(38 20% 15% / 0.15)" />
        <path d={sector(90, 270, r1, r3 + 30)} fill="hsl(var(--foreground) / 0.05)" />
        <text x={cx} y={cy - r3 - 14} fontSize="10" fill="hsl(var(--brand-accent))" textAnchor="middle" className="eyebrow">{tr("Ascendants")}</text>
        <text x={cx} y={cy + r3 + 24} fontSize="10" fill="hsl(var(--brand))" textAnchor="middle" className="eyebrow">{tr("Descendants")}</text>
        <line x1={cx - r3 - 30} y1={cy} x2={cx + r3 + 30} y2={cy} stroke="hsl(var(--border))" strokeDasharray="3 4" />

        {pPos.map(([x, y], i) => <line key={`pl-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connActive} />)}
        {cPos.map(([x, y], i) => <line key={`cl-${i}`} x1={cx} y1={cy} x2={x} y2={y} {...connActive} />)}
        {parents.map((p, pi) => {
          const [px, py] = pPos[pi];
          return parentsOf(map, p.name).map((gpN) => {
            const idx = grandparents.findIndex((g) => g.name === gpN);
            if (idx < 0) return null;
            const [gx, gy] = gpPos[idx];
            return <line key={`gpl-${pi}-${gpN}`} x1={px} y1={py} x2={gx} y2={gy} {...connLine} />;
          });
        })}
        {childrenL.map((c, ci) => {
          const [cxn, cyn] = cPos[ci];
          return childrenOf(map, c.name).map((gcN) => {
            const idx = grandchildren.findIndex((g) => g.name === gcN);
            if (idx < 0) return null;
            const [gx, gy] = gcPos[idx];
            return <line key={`gcl-${ci}-${gcN}`} x1={cxn} y1={cyn} x2={gx} y2={gy} {...connLine} />;
          });
        })}

        {parents.map((p, i) => renderNode(pPos[i][0], pPos[i][1], p, `p-${p.name}`))}
        {grandparents.map((p, i) => renderNode(gpPos[i][0], gpPos[i][1], p, `gp-${p.name}`))}
        {childrenL.map((p, i) => renderNode(cPos[i][0], cPos[i][1], p, `c-${p.name}`))}
        {grandchildren.map((p, i) => renderNode(gcPos[i][0], gcPos[i][1], p, `gc-${p.name}`))}
        {renderNode(cx, cy, focus, 'focus')}
      </svg>
    );
  }

  // ─── CONSTELLATION ─────────────────────────────────────────
  const ppos = parents.map((_, i, arr) => [cx + (i - (arr.length - 1) / 2) * 180, cy - 200] as [number, number]);
  const cpos = childrenL.map((_, i, arr) => [cx + (i - (arr.length - 1) / 2) * 130, cy + 200] as [number, number]);
  const sibPos = siblings.map((_, i) => [cx + 200 + (i % 2) * 70, cy - 60 + i * 60] as [number, number]);
  const sppos: [number, number] | null = spouse ? [cx - 170, cy + 20] : null;

  const gppos: Record<number, [number, number]> = {};
  parents.forEach((p, pi) => {
    parentsOf(map, p.name).forEach((gpN, gi, arr) => {
      const idx = grandparents.findIndex((g) => g.name === gpN);
      if (idx < 0) return;
      const off = (gi - (arr.length - 1) / 2) * 90;
      gppos[idx] = [ppos[pi][0] + off, ppos[pi][1] - 130];
    });
  });
  const gcpos: Record<number, [number, number]> = {};
  childrenL.forEach((c, ci) => {
    childrenOf(map, c.name).forEach((gcN, gi, arr) => {
      const idx = grandchildren.findIndex((g) => g.name === gcN);
      if (idx < 0) return;
      const off = (gi - (arr.length - 1) / 2) * 80;
      gcpos[idx] = [cpos[ci][0] + off, cpos[ci][1] + 110];
    });
  });

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    return `M ${x1} ${y1} Q ${mx + dy * 0.15} ${my - dx * 0.15} ${x2} ${y2}`;
  };

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', width: '100%', height: '100%' }}>
      <SvgDefs />
      <circle cx={cx} cy={cy} r="190" fill="url(#centerGlow)" />

      {parents.map((p, i) => <path key={`pl-${i}`} d={curve(cx, cy, ppos[i][0], ppos[i][1])} {...connActive} />)}
      {childrenL.map((c, i) => <path key={`cl-${i}`} d={curve(cx, cy, cpos[i][0], cpos[i][1])} {...connActive} />)}
      {Object.entries(gppos).map(([idx, [x, y]]) => {
        const p = grandparents[Number(idx)];
        const parent = parents.find((pa) => parentsOf(map, pa.name).includes(p.name));
        const pi = parents.indexOf(parent!);
        if (pi < 0) return null;
        return <path key={`gpl-${idx}`} d={curve(ppos[pi][0], ppos[pi][1], x, y)} {...connLine} />;
      })}
      {Object.entries(gcpos).map(([idx, [x, y]]) => {
        const g = grandchildren[Number(idx)];
        const child = childrenL.find((c) => childrenOf(map, c.name).includes(g.name));
        const ci = childrenL.indexOf(child!);
        if (ci < 0) return null;
        return <path key={`gcl-${idx}`} d={curve(cpos[ci][0], cpos[ci][1], x, y)} {...connLine} />;
      })}
      {siblings.map((s, i) => <path key={`sl-${i}`} d={curve(cx, cy, sibPos[i][0], sibPos[i][1])} {...connLine} />)}
      {spouse && sppos && <path d={curve(cx, cy, sppos[0], sppos[1])} stroke="hsl(var(--brand-boost))" strokeWidth="1.4" strokeDasharray="3 3" fill="none" />}

      {parents.map((p, i) => renderNode(ppos[i][0], ppos[i][1], p, `p-${p.name}`))}
      {Object.entries(gppos).map(([idx, [x, y]]) => renderNode(x, y, grandparents[Number(idx)], `gp-${idx}`))}
      {childrenL.map((p, i) => renderNode(cpos[i][0], cpos[i][1], p, `c-${p.name}`))}
      {Object.entries(gcpos).map(([idx, [x, y]]) => renderNode(x, y, grandchildren[Number(idx)], `gc-${idx}`))}
      {siblings.map((p, i) => renderNode(sibPos[i][0], sibPos[i][1], p, `sib-${p.name}`))}
      {spouse && sppos && renderNode(sppos[0], sppos[1], spouse, `sp-${spouse.name}`)}
      {renderNode(cx, cy, focus, 'focus')}
    </svg>
  );
}
