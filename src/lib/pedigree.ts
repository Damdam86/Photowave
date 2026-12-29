// Mise en page d'un arbre d'ascendance HORIZONTAL (la personne à gauche, ses parents à droite, puis leurs parents…), comme le graphique
// classique des logiciels de généalogie. Le père en haut, la mère en bas (voir fatherMother ; même convention que la
// numérotation Sosa : père 2n, mère 2n+1). Chaque ancêtre est centré entre ses deux parents ; un parent inconnu ne prend qu'une ligne.

import { fatherMother } from './generations';

export interface PedigreeSource { parents: string[]; gender?: string | null }
export interface PedigreeNode { key: string; name: string; depth: number; sosa: number; y: number; hasMore: boolean }
export interface PedigreeLayout { nodes: PedigreeNode[]; edges: { from: string; to: string }[]; rows: number; depth: number }

export function layoutPedigree(people: Record<string, PedigreeSource>, rootName: string, generations: number, maxNodes = 1100): PedigreeLayout {
  const G = Math.max(1, Math.min(8, Math.trunc(generations) || 4));
  const nodes: PedigreeNode[] = [], edges: { from: string; to: string }[] = [];
  if (!people[rootName]) return { nodes, edges, rows: 0, depth: 0 };
  let deepest = 0;

  /** Place le sous-arbre de `name` à partir de la ligne `top` ; renvoie { height, y } (y = centre de la carte). */
  const place = (name: string, depth: number, sosa: number, top: number, trail: Set<string>): { height: number; y: number; key: string } => {
    const key = `${sosa}`;
    const p = people[name];
    const [fa, mo] = fatherMother(p.parents, people);
    const hasFa = !!fa && !!people[fa] && !trail.has(fa), hasMo = !!mo && !!people[mo] && !trail.has(mo);
    const canGo = depth + 1 < G && nodes.length < maxNodes;
    if (!canGo || (!hasFa && !hasMo)) {
      nodes.push({ key, name, depth, sosa, y: top + 0.5, hasMore: (hasFa || hasMo) && !canGo });
      deepest = Math.max(deepest, depth);
      return { height: 1, y: top + 0.5, key };
    }
    const next = new Set(trail).add(name);
    const f = hasFa ? place(fa, depth + 1, sosa * 2, top, next) : null;
    const m = hasMo ? place(mo, depth + 1, sosa * 2 + 1, top + (f ? f.height : 1), next) : null;
    const height = (f ? f.height : 1) + (m ? m.height : 1);
    const ys = [f?.y, m?.y].filter((v): v is number => v != null);
    const y = ys.reduce((a, b) => a + b, 0) / ys.length;
    nodes.push({ key, name, depth, sosa, y, hasMore: false });
    deepest = Math.max(deepest, depth);
    if (f) edges.push({ from: key, to: f.key });
    if (m) edges.push({ from: key, to: m.key });
    return { height, y, key };
  };

  const r = place(rootName, 0, 1, 0, new Set());
  return { nodes, edges, rows: r.height, depth: deepest + 1 };
}
