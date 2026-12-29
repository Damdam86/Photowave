// FamilyTimeline — horizontal Gantt-style lifespan chart.

import { tr } from "@/lib/i18n";
import React, { useMemo } from 'react';
import { toneFor, type FamilyPerson } from './utils';
import { yearOf, yearOfPerson } from '@/lib/fuzzyDate';

interface FamilyTimelineProps {
  familyPeople: Record<string, FamilyPerson>;
  focusName: string;
  onFocus: (name: string) => void;
}

const ROW_H = 24;
const ROW_GAP = 4;
const LABEL_W = 130;
const AXIS_H = 28;
const PAD = 16;
const TODAY = new Date().getFullYear();

const parseYear = (d?: string): number | null => yearOf(d);

export function FamilyTimeline({ familyPeople, focusName, onFocus }: FamilyTimelineProps) {
  const rows = useMemo(() => {
    const all = Object.values(familyPeople);
    return all
      .map((p) => {
        const born = yearOfPerson(p, 'birth');
        const died = p.isAlive ? TODAY : yearOfPerson(p, 'death');
        if (!born) return null;
        return { ...p, born, died: died ?? TODAY, isLiving: p.isAlive ?? !p.deathDate };
      })
      .filter(Boolean)
      .sort((a, b) => a!.generation - b!.generation || a!.born - b!.born) as Array<
        FamilyPerson & { born: number; died: number; isLiving: boolean }
      >;
  }, [familyPeople]);

  if (rows.length === 0) {
    return (
      <div className="flex items-center justify-center h-full" style={{ minHeight: 400 }}>
        <div className="text-sm text-muted-foreground text-center p-8">
          {tr("Aucune date de naissance renseignée.")}<br />
          <span className="text-xs opacity-60">{tr("Ajoutez des dates dans la fiche personne pour voir la chronologie.")}</span>
        </div>
      </div>
    );
  }

  const minYear = Math.min(...rows.map((r) => r.born)) - 5;
  const maxYear = Math.max(...rows.map((r) => r.died)) + 5;
  const span = maxYear - minYear;

  // Group by generation for separator lines
  const genChanges = new Set<number>();
  rows.forEach((r, i) => {
    if (i > 0 && rows[i - 1].generation !== r.generation) genChanges.add(i);
  });

  const totalH = rows.length * (ROW_H + ROW_GAP) + AXIS_H + PAD * 2;
  const svgW = 900; // will be stretched via viewBox
  const chartW = svgW - LABEL_W - PAD;

  const xOf = (year: number) => LABEL_W + ((year - minYear) / span) * chartW;

  // Decade ticks
  const firstDecade = Math.ceil(minYear / 10) * 10;
  const ticks: number[] = [];
  for (let y = firstDecade; y <= maxYear; y += 10) ticks.push(y);

  return (
    <div style={{ overflowX: 'auto', overflowY: 'auto', height: '100%' }}>
      <svg
        viewBox={`0 0 ${svgW} ${totalH}`}
        style={{ width: '100%', minWidth: 600, display: 'block' }}
        aria-label={tr("Chronologie familiale")}
      >
        {/* Background */}
        <rect x="0" y="0" width={svgW} height={totalH} fill="transparent" />

        {/* Decade grid lines */}
        {ticks.map((y) => (
          <g key={y}>
            <line
              x1={xOf(y)} y1={PAD} x2={xOf(y)} y2={totalH - AXIS_H}
              stroke="hsl(var(--border))" strokeWidth="0.5" strokeDasharray="3 4"
            />
            <text
              x={xOf(y)} y={totalH - AXIS_H + 14}
              textAnchor="middle" fontSize="9"
              fill="hsl(var(--muted-foreground))" fontFamily="monospace"
            >
              {y}
            </text>
          </g>
        ))}

        {/* Today line */}
        {TODAY <= maxYear && TODAY >= minYear && (
          <g>
            <line
              x1={xOf(TODAY)} y1={PAD} x2={xOf(TODAY)} y2={totalH - AXIS_H}
              stroke="hsl(var(--brand))" strokeWidth="1" opacity="0.5"
            />
            <text x={xOf(TODAY) + 3} y={PAD + 10} fontSize="8" fill="hsl(var(--brand))" opacity="0.7">
              {tr("aujourd'hui")}
            </text>
          </g>
        )}

        {/* Generation separators */}
        {[...genChanges].map((i) => {
          const y = PAD + i * (ROW_H + ROW_GAP) - ROW_GAP / 2;
          return (
            <line
              key={i} x1={0} y1={y} x2={svgW} y2={y}
              stroke="hsl(var(--border))" strokeWidth="0.5" strokeDasharray="6 3" opacity="0.6"
            />
          );
        })}

        {/* Rows */}
        {rows.map((r, i) => {
          const y = PAD + i * (ROW_H + ROW_GAP);
          const barX = xOf(r.born);
          const barW = Math.max(2, xOf(r.died) - xOf(r.born));
          const isFocus = r.name === focusName;
          const color = toneFor(r.name);
          const label = r.name.split(' ')[0];
          const years = r.isLiving ? `${r.born}–` : `${r.born}–${r.died}`;

          return (
            <g
              key={r.name}
              onClick={() => onFocus(r.name)}
              style={{ cursor: 'pointer' }}
              role="button"
              aria-label={r.name}
            >
              {/* Row hover highlight */}
              <rect
                x={0} y={y - 1} width={svgW} height={ROW_H + 2}
                fill={isFocus ? 'hsl(var(--brand) / 0.08)' : 'transparent'}
                className="transition-colors"
              />

              {/* Label */}
              <text
                x={LABEL_W - 6} y={y + ROW_H / 2 + 4}
                textAnchor="end" fontSize="10"
                fill={isFocus ? 'hsl(var(--brand))' : 'hsl(var(--foreground))'}
                fontWeight={isFocus ? '600' : '400'}
                fontFamily="system-ui, sans-serif"
              >
                {label}
              </text>
              <text
                x={LABEL_W - 6} y={y + ROW_H / 2 + 4}
                textAnchor="end" fontSize="9"
                fill="hsl(var(--muted-foreground))"
                dy="10" fontFamily="monospace"
              >
                {years}
              </text>

              {/* Lifespan bar */}
              <rect
                x={barX} y={y + 3}
                width={barW} height={ROW_H - 6}
                rx={3}
                fill={color}
                opacity={isFocus ? 1 : 0.7}
              />

              {/* Living indicator dot */}
              {r.isLiving && (
                <circle
                  cx={barX + barW} cy={y + ROW_H / 2}
                  r={3.5}
                  fill="hsl(142 60% 50%)"
                />
              )}

              {/* Sosa badge */}
              {r.sosaTafel !== undefined && r.sosaTafel <= 31 && (
                <text
                  x={barX + 4} y={y + ROW_H / 2 + 3.5}
                  fontSize="8" fill="rgba(255,255,255,0.85)"
                  fontFamily="monospace" fontWeight="600"
                >
                  {r.sosaTafel}
                </text>
              )}
            </g>
          );
        })}

        {/* Axis baseline */}
        <line
          x1={LABEL_W} y1={totalH - AXIS_H}
          x2={svgW - PAD} y2={totalH - AXIS_H}
          stroke="hsl(var(--border))" strokeWidth="1"
        />
      </svg>
    </div>
  );
}
