// Avatar — initials over a tone disc, completeness arc, optional gender dot.

import React from 'react';
import type { Gender } from './utils';
import { completenessColor } from './utils';

interface AvatarProps {
  name: string;
  initials: string;
  tone: string;
  size?: number;
  complete?: number;
  active?: boolean;
  gender?: Gender;
  className?: string;
  onClick?: () => void;
}

export function Avatar({
  name, initials, tone,
  size = 36, complete = 100,
  active = false, gender = null,
  className, onClick,
}: AvatarProps) {
  const r = (size - 2) / 2;
  const circ = 2 * Math.PI * (r + 1);
  const dash = (complete / 100) * circ;
  const ringStroke = completenessColor(complete);

  return (
    <div
      className={className}
      title={name}
      onClick={onClick}
      style={{
        width: size, height: size,
        background: tone,
        borderRadius: 999,
        border: '1px solid',
        borderColor: active ? 'hsl(var(--brand-accent))' : 'rgba(255,255,255,0.07)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        color: 'hsl(var(--foreground))',
        fontWeight: 500, fontSize: Math.max(10, size * 0.32),
        backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.12), rgba(0,0,0,0.15))',
        position: 'relative',
        cursor: onClick ? 'pointer' : undefined,
        flexShrink: 0,
      }}
    >
      <span style={{ position: 'relative', zIndex: 2 }}>{initials}</span>

      {complete < 100 && (
        <svg
          style={{ position: 'absolute', inset: -2, transform: 'rotate(-90deg)' }}
          width={size + 4} height={size + 4}
          viewBox={`0 0 ${size + 4} ${size + 4}`}
        >
          <circle cx={(size + 4) / 2} cy={(size + 4) / 2} r={r + 1}
            fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.5" />
          <circle cx={(size + 4) / 2} cy={(size + 4) / 2} r={r + 1}
            fill="none" stroke={ringStroke} strokeWidth="1.5"
            strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" />
        </svg>
      )}

      {gender && size >= 36 && (
        <span style={{
          position: 'absolute', right: -2, bottom: -2,
          width: 14, height: 14, borderRadius: 999,
          background: gender === 'F' ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground))',
          color: 'white', fontSize: 9, fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: '1.5px solid hsl(var(--background))',
        }}>{gender === 'F' ? '♀' : '♂'}</span>
      )}
    </div>
  );
}
