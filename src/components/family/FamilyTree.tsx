// FamilyTree — radial SVG visualization with layout variants including vertical (Heredis-style).

import { tr } from "@/lib/i18n";
import React, { useEffect, useRef, useState } from 'react';
import { Crown, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { polar, type FamilyPerson } from './utils';
import { useFitWidth } from './useFitWidth';
import { initialsFor, toneFor } from './utils';
import { splitName } from './Roster';
import { yearOfPerson } from '@/lib/fuzzyDate';

export type TreeStyle = 'orbital' | 'solar' | 'sunburst' | 'constellation' | 'vertical';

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

// ─── VERTICAL TREE ────────────────────────────────────────────────────────────

function VerticalTree({ familyPeople: map, focusName, rootName, stats = {}, hoverName, onHover, onFocus, thumbnails = {} }: FamilyTreeProps) {
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fit = useFitWidth(scrollRef);
  // Quand l'arbre dépasse la place disponible, on le fait défiler jusqu'à la personne sélectionnée (au centre).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const center = () => { el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2); };
    center();
    const raf = requestAnimationFrame(center);   // une fois la mise en page terminée
    const t = setTimeout(center, 120);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [focusName, zoom]);
  const w = 860;
  const cx = w / 2;
  const NW = 200, NH = 84, NRX = 3, FW = 300;         // la personne au centre a une case plus large : dates et lieux entiers
  const SPACE = NW + 18;                               // d'une case à l'autre : les contours et les repères de sélection ne se touchent pas
  const ROW_Y = [64, 218, 372, 526, 680];

  const focus = getPerson(map, focusName);
  if (!focus) return null;

  const parents = parentsOf(map, focusName);
  const spouseName = spouseOf(map, focusName);
  const children = childrenOf(map, focusName);
  const fatherName = parents[0] ?? null;
  const motherName = parents[1] ?? null;
  const fatherParents = fatherName ? parentsOf(map, fatherName).slice(0, 2) : [];
  const motherParents = motherName ? parentsOf(map, motherName).slice(0, 2) : [];

  const focusX = spouseName ? cx - (NW + 24) / 2 : cx;
  const spouseX = cx + (FW + 24) / 2;
  const fatherX = cx - SPACE - 12;
  const motherX = cx + SPACE + 12;

  const gpItems: { name: string; x: number }[] = [
    ...fatherParents.map((n, i) => ({ name: n, x: fatherX + (fatherParents.length > 1 ? (i - 0.5) * SPACE : 0) })),
    ...motherParents.map((n, i) => ({ name: n, x: motherX + (motherParents.length > 1 ? (i - 0.5) * SPACE : 0) })),
  ];

  const childCount = children.length;
  const childX = (i: number) => childCount === 1 ? cx : cx + (i - (childCount - 1) / 2) * SPACE;

  const grandchildren: { name: string; parentIdx: number }[] = [];
  children.forEach((c, ci) => {
    childrenOf(map, c).slice(0, 2).forEach(gc => grandchildren.push({ name: gc, parentIdx: ci }));
  });
  const gcCount = grandchildren.length;
  const gcX = (i: number) => gcCount === 1 ? cx : cx + (i - (gcCount - 1) / 2) * SPACE;

  const genderOf = (n: string) => stats[n]?.gender ?? null;

  const wedding = (a: string, b: string, n: number) => {
    const u = map[a]?.unions?.find((x) => x.with === b), t = u ? [u.date, u.place?.split(',')[0].trim()].filter(Boolean).join(' · ') : '';
    return t ? `⚭ ${t.length > n ? `${t.slice(0, n - 1)}…` : t}` : '';
  };
  const elbow = (x1: number, y1: number, x2: number, y2: number) => {
    const y1b = y1 + NH / 2;
    const y2t = y2 - NH / 2;
    const midY = (y1b + y2t) / 2;
    if (Math.abs(x1 - x2) < 2) return `M ${x1} ${y1b} V ${y2t}`;
    return `M ${x1} ${y1b} V ${midY} H ${x2} V ${y2t}`;
  };

  // Safe ID for SVG clipPath (no spaces / special chars)
  const clipId = (key: string) => `vtcp-${key.replace(/[^a-z0-9]/gi, '_')}`;

  const renderRectNode = (x: number, y: number, name: string, keyStr?: string) => {
    const person = map[name];
    if (!person) return null;
    const isFocused = name === focusName;
    const isHovered = name === hoverName;
    const isRoot = name === rootName;
    const gdr = genderOf(name);
    const birthYear = yearOfPerson(person, 'birth');
    const deathYear = yearOfPerson(person, 'death');
    const W = isFocused && keyStr === 'focus' ? FW : NW, wide = W === FW;
    const sosa = person.sosaTafel;
    const thumb = thumbnails[name];
    const initials = initialsFor(name);
    const tone = toneFor(name);
    // Comme sur une fiche : NOM, prénoms, puis les dates (avec les lieux au centre) et la profession.
    const { surname, given } = splitName(name), room = Math.floor((W - 64) / 5.6), cut = (t: string, n = room) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
    const town = (p?: string) => (p ?? '').split(',')[0].trim();
    const life = birthYear || deathYear ? `${birthYear ?? '?'}${deathYear ? ` – ${deathYear}` : person.isAlive ? tr(" · vivant(e)") : ' –'}` : '';
    const lines = wide
      ? [[person.birthDate || birthYear, town(person.birthPlace), '✦'], [person.deathDate || deathYear, town(person.deathPlace), '†']].filter(([d, l]) => d || l).map(([d, l, sign]) => `${sign} ${[d, l].filter(Boolean).join(' · ')}`)
      : [life, person.profession || town(person.birthPlace)].filter(Boolean) as string[];
    if (wide && person.profession) lines.push(person.profession);
    const cid = clipId(keyStr ?? name);

    const avatarX = 10, avatarY = NH / 2 - 17, avatarR = 17;

    return (
      <g key={keyStr ?? name}
         transform={`translate(${x - W / 2}, ${y - NH / 2})`}
         style={{ cursor: 'pointer' }}
         onClick={() => onFocus(name)}
         onMouseEnter={() => onHover?.(name)}
         onMouseLeave={() => onHover?.(null)}>

        <title>{[name, life, person.profession, person.birthPlace].filter(Boolean).join('\n')}</title>
        {/* Node background */}
        <rect width={W} height={NH} rx={NRX}
          fill={isFocused ? 'hsl(var(--brand) / 0.10)' : 'hsl(var(--card))'}
          stroke={isFocused ? 'hsl(var(--brand))' : isHovered ? 'hsl(var(--brand) / 0.4)' : 'hsl(var(--border))'}
          strokeWidth={isFocused ? 2 : 1}
          style={{ transition: 'fill 150ms var(--ease-out), stroke 150ms var(--ease-out)' }}
        />

        {/* Avatar circle / photo */}
        <defs>
          <clipPath id={cid}><rect x={avatarX + 1} y={avatarY + 1} width={avatarR * 2 - 2} height={avatarR * 2 - 2} rx={1} /></clipPath>
        </defs>
        {thumb ? (
          <image
            href={`data:image/jpeg;base64,${thumb}`}
            x={avatarX} y={avatarY} width={avatarR * 2} height={avatarR * 2}
            clipPath={`url(#${cid})`}
            preserveAspectRatio="xMidYMid slice"
          />
        ) : (
          <>
            <rect x={avatarX} y={avatarY} width={avatarR * 2} height={avatarR * 2} rx={1} fill={tone} clipPath={`url(#${cid})`} />
            <text x={avatarX + avatarR} y={avatarY + avatarR + 4} textAnchor="middle"
                  fontSize={Math.max(9, avatarR * 0.58)} fontWeight="500"
                  fill="hsl(var(--foreground))" style={{ pointerEvents: 'none' }}>
              {initials}
            </text>
          </>
        )}
        {/* Avatar border ring */}
        <rect x={avatarX} y={avatarY} width={avatarR * 2} height={avatarR * 2} rx={1}
          fill="none"
          stroke={isFocused ? 'hsl(var(--brand))' : 'hsl(var(--foreground) / 0.55)'}
          strokeWidth="2"
        />
        {/* Repères de cadrage : la personne sélectionnée est « cadrée » comme sur une planche-contact */}
        {isFocused && (
          <g fill="none" stroke="hsl(var(--brand))" strokeWidth="2" pointerEvents="none">
            <path d="M-6 4V-6H4" /><path d={`M${W + 6} ${NH - 4}V${NH + 6}H${W - 4}`} />
          </g>
        )}

        {/* Gender badge */}
        {gdr && (
          <circle cx={avatarX + avatarR * 2 - 4} cy={avatarY + 3} r={5.5}
            fill={gdr === 'F' ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground))'}
            stroke="hsl(var(--card))" strokeWidth="1" />
        )}

        {/* Root crown */}
        {isRoot && <text x={avatarX + avatarR} y={avatarY - 4} textAnchor="middle" fontSize="10" fill="hsl(var(--brand-accent))">♛</text>}

        <g transform={`translate(${avatarX + avatarR * 2 + 10}, 0)`} style={{ pointerEvents: 'none' }}>
          <text y={19} fontSize={wide ? 12 : Math.max(8.5, Math.min(12, (W - 70) / (0.7 * Math.max(1, surname.length))))} fontWeight="700" fill={isFocused ? 'hsl(var(--brand))' : 'hsl(var(--foreground))'}>{wide ? <>{cut(surname, 26)}<tspan fontWeight="500"> {cut(given, Math.max(6, room - 4 - Math.min(26, surname.length)))}</tspan></> : surname}</text>
          {!wide && <text y={34} fontSize={11} fontWeight="500" fill="hsl(var(--foreground))">{cut(given)}</text>}
          {lines.map((t, i) => <text key={i} y={(wide ? 37 : 51) + i * 15} fontSize={10} fill="hsl(var(--muted-foreground))">{cut(t, Math.floor(room * 1.12))}</text>)}
        </g>

        {/* Sosa badge */}
        {sosa !== undefined && (
          <g>
            <text x={W - 8} y={NH - 7} textAnchor="end" fontSize="9" fill="hsl(var(--muted-foreground))" fontFamily="monospace">
              <title>{tr("Numéro Sosa")}</title>{sosa}
            </text>
          </g>
        )}
      </g>
    );
  };

  const lineS = { stroke: 'hsl(var(--border))', strokeWidth: 1, fill: 'none' } as React.SVGProps<SVGPathElement>;
  const activeS = { stroke: 'hsl(var(--brand) / 0.5)', strokeWidth: 1.5, fill: 'none' } as React.SVGProps<SVGPathElement>;

  // Cadrage sur le contenu : seules les rangées et colonnes réellement occupées comptent, l'arbre remplit donc la place disponible.
  const xs: number[] = [focusX, ...(spouseName ? [spouseX] : []), ...(fatherName ? [fatherX] : []), ...(motherName ? [motherX] : []),
    ...gpItems.map((g) => g.x), ...children.map((_, i) => childX(i)), ...grandchildren.map((_, i) => gcX(i))];
  const usedRows = [gpItems.length > 0, !!(fatherName || motherName), true, children.length > 0, grandchildren.length > 0];
  const firstRow = usedRows.findIndex(Boolean);
  const lastRow = usedRows.lastIndexOf(true);
  const PAD = 28;
  const left = Math.min(...xs.map((v) => v - NW / 2), focusX - FW / 2), right = Math.max(...xs.map((v) => v + NW / 2), focusX + FW / 2);
  const vx = left - PAD, vw = right + PAD - vx;
  const vy = ROW_Y[firstRow] - NH / 2 - PAD, vh = ROW_Y[lastRow] + NH / 2 + PAD - vy;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
    <div ref={scrollRef} style={{ overflow: 'auto', width: '100%', height: '100%', paddingBottom: 44 }}>
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} role="img" aria-label={tr("Arbre autour de la personne sélectionnée")}
         style={{ display: 'block', margin: '0 auto', width: `max(${fit ? `${Math.round(fit(vw / vh) * zoom)}px` : `${zoom * 100}%`}, ${Math.round(vw * 0.9 * zoom)}px)`, maxWidth: vw * 1.5 * zoom, height: 'auto' }}>
      <SvgDefs />

      {/* GP → Parent connectors */}
      {gpItems.map((gp, i) => {
        const parentX = i < fatherParents.length ? fatherX : motherX;
        const parentY = ROW_Y[1];
        return <path key={`gp-c${i}`} d={elbow(gp.x, ROW_Y[0], parentX, parentY)} {...lineS} />;
      })}
      {/* GP spouse lines */}
      {fatherParents.length === 2 && (
        <line x1={gpItems[0].x + NW / 2} y1={ROW_Y[0]} x2={gpItems[1].x - NW / 2} y2={ROW_Y[0]} stroke="hsl(var(--border))" strokeWidth="1" />
      )}
      {motherParents.length === 2 && (
        <line x1={gpItems[fatherParents.length].x + NW / 2} y1={ROW_Y[0]} x2={gpItems[fatherParents.length + 1].x - NW / 2} y2={ROW_Y[0]} stroke="hsl(var(--border))" strokeWidth="1" />
      )}

      {/* Parent → Focus */}
      {fatherName && <path d={elbow(fatherX, ROW_Y[1], focusX, ROW_Y[2])} {...activeS} />}
      {motherName && <path d={elbow(motherX, ROW_Y[1], focusX, ROW_Y[2])} {...activeS} />}
      {/* Parent spouse line */}
      {fatherName && motherName && (
        <line x1={fatherX + NW / 2} y1={ROW_Y[1]} x2={motherX - NW / 2} y2={ROW_Y[1]} stroke="hsl(var(--border))" strokeWidth="1" />
      )}

      {/* Focus ↔ Spouse */}
      {spouseName && (
        <line x1={focusX + FW / 2} y1={ROW_Y[2]} x2={spouseX - NW / 2} y2={ROW_Y[2]}
              stroke="hsl(var(--brand-boost) / 0.5)" strokeWidth="1.5" strokeDasharray="4 3" />
      )}

      {/* Focus → Children */}
      {children.map((_, i) => (
        <path key={`c-c${i}`} d={elbow(focusX, ROW_Y[2], childX(i), ROW_Y[3])} {...lineS} />
      ))}

      {/* Children → Grandchildren */}
      {grandchildren.map((gc, i) => (
        <path key={`gc-c${i}`} d={elbow(childX(gc.parentIdx), ROW_Y[3], gcX(i), ROW_Y[4])} {...lineS} />
      ))}

      {/* Mariages : la date et la commune, entre les conjoints */}
      {fatherName && motherName && <text x={cx} y={ROW_Y[1] - 6} textAnchor="middle" fontSize="10" fill="hsl(var(--muted-foreground))">{wedding(fatherName, motherName, 34)}</text>}
      {spouseName && <text x={spouseX - NW / 2} y={ROW_Y[2] - NH / 2 - 7} fontSize="10" fill="hsl(var(--muted-foreground))">{wedding(focusName, spouseName, 34)}</text>}

      {/* Nodes — back to front */}
      {gpItems.map((gp, i) => renderRectNode(gp.x, ROW_Y[0], gp.name, `gp${i}`))}
      {fatherName && renderRectNode(fatherX, ROW_Y[1], fatherName, 'father')}
      {motherName && renderRectNode(motherX, ROW_Y[1], motherName, 'mother')}
      {spouseName && renderRectNode(spouseX, ROW_Y[2], spouseName, 'spouse')}
      {renderRectNode(focusX, ROW_Y[2], focusName, 'focus')}
      {children.map((c, i) => renderRectNode(childX(i), ROW_Y[3], c, `ch${i}`))}
      {grandchildren.map((gc, i) => renderRectNode(gcX(i), ROW_Y[4], gc.name, `gc${i}`))}
    </svg>
    </div>
    <div style={{ position: 'absolute', right: 8, bottom: 8, display: 'flex', gap: 2, background: 'hsl(var(--card) / 0.85)', borderRadius: 8, padding: 2, border: '1px solid hsl(var(--border))' }}>
      <button type="button" title={tr("Réduire")} aria-label={tr("Réduire l'arbre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom((z) => Math.max(0.6, +(z / 1.25).toFixed(2)))}><ZoomOut size={14} /></button>
      <button type="button" title={tr("Ajuster à la fenêtre")} aria-label={tr("Ajuster l'arbre à la fenêtre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom(1)}><Maximize2 size={13} /></button>
      <button type="button" title={tr("Agrandir")} aria-label={tr("Agrandir l'arbre")} className="h-7 w-7 grid place-items-center rounded hover:bg-muted" onClick={() => setZoom((z) => Math.min(3, +(z * 1.25).toFixed(2)))}><ZoomIn size={14} /></button>
    </div>
    </div>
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

  if (treeStyle === 'vertical') {
    return <VerticalTree {...props} thumbnails={props.thumbnails ?? {}} />;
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
