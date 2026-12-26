// CompletenessStrip — distribution of profile completeness across the tree.

import { tr } from "@/lib/i18n";
import React from 'react';

interface Props {
  completenessValues: number[];
}

const BUCKETS: { label: string; min: number; max: number; color: string }[] = [
  { label: '100%',   min: 100, max: 101, color: 'hsl(142 60% 50%)' },
  { label: '75–99%', min: 75,  max: 100, color: 'hsl(var(--brand))' },
  { label: '50–74%', min: 50,  max: 75,  color: 'hsl(45 90% 52%)' },
  { label: '<50%',   min: 0,   max: 50,  color: 'hsl(0 70% 55%)' },
];

export function CompletenessStrip({ completenessValues }: Props) {
  const total = completenessValues.length || 1;
  const counts = BUCKETS.map((b) => completenessValues.filter((v) => v >= b.min && v < b.max).length);

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="flex justify-between items-center mb-3">
        <div>
          <div className="eyebrow">{tr("Complétude")}</div>
          <h3 className="text-sm font-medium mt-1">{tr("État des profils")}</h3>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {tr("{0}/{1} complets", counts[0], total)}
        </span>
      </div>

      <div className="flex h-2 rounded-full overflow-hidden bg-muted/50 mb-3">
        {BUCKETS.map((b, i) => (
          <div key={b.label}
               style={{ width: `${(counts[i] / total) * 100}%`, background: b.color }}
               title={`${b.label}: ${counts[i]}`} />
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {BUCKETS.map((b, i) => (
          <div key={b.label} className="p-2 rounded-lg border border-border bg-muted/30">
            <div className="flex items-center gap-1.5 mb-1">
              <span style={{ width: 7, height: 7, borderRadius: 999, background: b.color, display: 'inline-block' }} />
              <span className="eyebrow" style={{ fontSize: 9 }}>{b.label}</span>
            </div>
            <div className="text-base font-mono tabular-nums">{counts[i]}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
