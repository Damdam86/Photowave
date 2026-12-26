import { LOCALE, tr } from "@/lib/i18n";
// PhotoWave — Family helpers

export type Gender = 'M' | 'F' | null | undefined;

export interface PersonStat {
  name: string;
  gender?: Gender;
  photos?: number;
}

// Type unique pour toute l'application (voir lib/storage.ts)
export type { FamilyPerson } from '@/lib/storage';

// Tons de remplacement quand il n'y a pas de photo : une seule famille de gris chauds (le rouge est réservé à l'action).
const PALETTE = [
  'hsl(40 7% 34%)',
  'hsl(36 8% 30%)',
  'hsl(30 9% 37%)',
  'hsl(44 6% 32%)',
  'hsl(24 8% 33%)',
  'hsl(40 5% 28%)',
];

export function toneFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}

export function completenessFor(
  name: string,
  opts: {
    isInTree: boolean;
    gender?: Gender;
    photos?: number;
    hasRelations?: boolean;
    hasBirthDate?: boolean;
    hasNotes?: boolean;
    hasLifeStatus?: boolean;
    researchDone?: boolean;
  }
): number {
  let n = 0;
  if (opts.gender) n += 20;
  if (opts.isInTree) n += 20;
  if ((opts.photos ?? 0) > 5) n += 20;
  if (opts.hasRelations) n += 15;
  if (opts.hasBirthDate) n += 10;
  if (opts.hasLifeStatus) n += 10;
  if (opts.hasNotes) n += 4;
  if (opts.researchDone) n += 1;
  return Math.min(100, n);
}

export function completenessColor(c: number): string {
  if (c >= 100) return 'hsl(var(--brand-success))';
  if (c >= 75) return 'hsl(var(--foreground) / 0.8)';
  if (c >= 50) return 'hsl(38 75% 50%)';
  return 'hsl(var(--destructive))';
}

export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return Number(n).toLocaleString(LOCALE).replace(/\u202f/g, ' ');
}

export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/**
 * Libellé d'une génération RELATIVEMENT à la personne de départ (delta = génération − génération de la racine).
 * -1 : parents, -2 : grands-parents… +1 : enfants, +2 : petits-enfants.
 */
export function generationLabel(delta: number, rootName?: string): string {
  if (delta === 0) return rootName ? tr("Génération de {0}", rootName.split(' ')[0]) : tr("Même génération");
  const up = [tr("Parents"), tr("Grands-parents"), tr("Arrière-grands-parents"), tr("Arrière-arrière-grands-parents")];
  const down = [tr("Enfants"), tr("Petits-enfants"), tr("Arrière-petits-enfants"), tr("Arrière-arrière-petits-enfants")];
  if (delta < 0) return up[-delta - 1] ?? tr("{0} générations avant", -delta);
  return down[delta - 1] ?? tr("{0} générations après", delta);
}
