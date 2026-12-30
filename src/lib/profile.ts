// Ce qu'on attend d'une fiche, et ce qui y manque. Un seul calcul pour toute l'application : le pourcentage s'explique toujours.
// On ne demande que ce qui a un sens : pas de décès pour un vivant, pas de mariage sans conjoint, pas de photo avant la photographie.
import { tr } from '@/lib/i18n';
import { yearOfPerson } from '@/lib/fuzzyDate';
import type { FamilyPerson } from '@/lib/storage';

export type Need = 'gender' | 'birthDate' | 'birthPlace' | 'parents' | 'unionDate' | 'unionPlace' | 'status' | 'deathDate' | 'deathPlace' | 'photo';
export const NEEDS: { id: Need; label: string }[] = [
  { id: 'birthDate', label: tr("Date de naissance") }, { id: 'birthPlace', label: tr("Lieu de naissance") }, { id: 'parents', label: tr("Parents") },
  { id: 'unionDate', label: tr("Date d'union") }, { id: 'unionPlace', label: tr("Lieu d'union") }, { id: 'status', label: tr("Vivant ou décédé") },
  { id: 'deathDate', label: tr("Date de décès") }, { id: 'deathPlace', label: tr("Lieu de décès") }, { id: 'gender', label: tr("Sexe") }, { id: 'photo', label: tr("Photo") },
];
export const needLabel = (n: Need) => NEEDS.find((x) => x.id === n)!.label;
/** 2 : date et lieu ; 1 : l'un des deux ; 0 : rien ; null : sans objet. */
export type Level = 0 | 1 | 2 | null;
export interface Profile { value: number; missing: Need[]; birth: Level; union: Level; death: Level }

const LONGEST_LIFE = 105, FIRST_PHOTOS = 1850;
export function isDeceased(p: FamilyPerson, now = new Date().getFullYear()): boolean | null {
  if (p.deathDate || p.deathYear || p.deathPlace || p.isAlive === false) return true;
  if (p.isAlive === true) return false;
  const born = yearOfPerson(p, 'birth');
  return born != null && now - born > LONGEST_LIFE ? true : null;
}

export function profileOf(p: FamilyPerson, known: { gender?: string | null; photos?: number } = {}): Profile {
  const missing: Need[] = [];
  let asked = 0;
  const ask = (need: Need, ok: unknown) => { asked++; if (!ok) missing.push(need); };
  const dead = isDeceased(p), born = yearOfPerson(p, 'birth'), died = yearOfPerson(p, 'death'), union = p.unions?.[0];
  ask('gender', known.gender ?? p.gender);
  ask('birthDate', p.birthDate); ask('birthPlace', p.birthPlace);
  if (!p.deadEnd) ask('parents', p.parents.length >= 2);
  if (union) { ask('unionDate', union.date); ask('unionPlace', union.place); }
  if (dead) { ask('deathDate', p.deathDate); ask('deathPlace', p.deathPlace); } else if (dead === null) ask('status', false);
  if (dead === false || (born ?? 0) >= FIRST_PHOTOS || (died ?? 0) >= FIRST_PHOTOS + 20) ask('photo', (known.photos ?? 0) > 0);
  const level = (a: unknown, b: unknown) => ((a ? 1 : 0) + (b ? 1 : 0)) as Level;
  return {
    value: Math.round((100 * (asked - missing.length)) / asked), missing,
    birth: level(p.birthDate, p.birthPlace), union: union ? level(union.date, union.place) : null, death: dead ? level(p.deathDate, p.deathPlace) : null,
  };
}
