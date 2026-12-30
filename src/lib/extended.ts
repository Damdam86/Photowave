// Mise en page de la famille élargie : grands-parents en haut, puis parents avec oncles et tantes, la personne avec sa fratrie et ses cousins,
// enfants, petits-enfants. Chaque branche est un bloc ; les blocs se rangent côte à côte sans chevauchement, rangée par rangée.
// Calcul pur : positions en « cases » (une carte = 1), la mise à l'échelle appartient à l'écran.
import { fatherMother } from './generations';

export interface Kin { parents: string[]; children: string[]; spouse?: string | null; gender?: string | null; unions?: { with: string }[] }
/** `direct` : ancêtres, descendants, la personne et ses conjoints ; `side` : oncles, tantes, cousins, neveux ; `mate` : conjoint de quelqu'un. */
export interface KinNode { key: string; name: string; x: number; row: number; direct: boolean; mate: boolean; side: boolean }
export interface KinEdge { from: string[]; to: string }
export interface KinLayout { nodes: KinNode[]; edges: KinEdge[]; minX: number; maxX: number; minRow: number; maxRow: number; cut: boolean }
interface Block { nodes: KinNode[]; edges: KinEdge[]; left: Map<number, number>; right: Map<number, number>; anchor: number; key: string }

const GAP = 0.25, MATE = 1.06;

export function layoutExtended(people: Record<string, Kin>, focus: string, opts: { sides?: boolean; mates?: boolean; max?: number } = {}): KinLayout {
  const { sides = true, mates = true, max = 500 } = opts, empty = { nodes: [], edges: [], minX: 0, maxX: 0, minRow: 0, maxRow: 0, cut: false };
  if (!people[focus]) return empty;
  let n = 0, made = 0, cut = false;
  const uniq = (l: string[]) => [...new Set(l)].filter((x) => people[x]);
  const matesOf = (x: string) => uniq([...(people[x].unions ?? []).map((u) => u.with), ...(people[x].spouse ? [people[x].spouse!] : []), ...people[x].children.flatMap((c) => people[c]?.parents ?? [])]).filter((m) => m !== x);
  const parentsOf = (x: string) => fatherMother(people[x].parents, people).filter((p): p is string => !!p && !!people[p]);

  const extend = (b: Pick<Block, 'left' | 'right'>, row: number, l: number, r: number) => { b.left.set(row, Math.min(b.left.get(row) ?? Infinity, l)); b.right.set(row, Math.max(b.right.get(row) ?? -Infinity, r)); };
  const shift = (b: Block, dx: number) => { for (const x of b.nodes) x.x += dx; for (const m of [b.left, b.right]) for (const [k, v] of m) m.set(k, v + dx); b.anchor += dx; };
  const absorb = (b: Pick<Block, 'nodes' | 'edges' | 'left' | 'right'>, o: Block) => { b.nodes.push(...o.nodes); b.edges.push(...o.edges); for (const [row, l] of o.left) extend(b, row, l, o.right.get(row)!); };
  /** Décalage minimal de `b` pour se placer à droite (ou à gauche) de `a`, sur toutes les rangées communes. */
  const beside = (a: Pick<Block, 'left' | 'right'>, b: Block, toRight: boolean) => {
    let d = -Infinity;
    for (const row of b.left.keys()) if (a.left.has(row)) d = Math.max(d, toRight ? a.right.get(row)! - b.left.get(row)! + GAP : b.right.get(row)! - a.left.get(row)! + GAP);
    return d === -Infinity ? 0 : toRight ? d : -d;
  };

  /** Un couple (ou une personne avec ses conjoints) et sa descendance ; l'ancre est la personne `heads[0]`, ou le milieu du couple. */
  const unit = (heads: string[], extra: string[], row: number, depth: number, direct: boolean, path: Set<string>): Block => {
    const cards = [...heads, ...extra], b: Block = { nodes: [], edges: [], left: new Map(), right: new Map(), anchor: 0, key: '' }, keys = new Map<string, string>();
    const next = new Set([...path, ...heads]), nextRow = row + 1;
    let kids = depth > 0 ? uniq(heads.flatMap((h) => people[h].children)).filter((k) => !next.has(k)) : [];
    if (extra.length > 1) { const rank = (k: string) => { const i = extra.findIndex((m) => people[k].parents.includes(m)); return i < 0 ? extra.length : i; }; kids = [...kids].sort((p, q) => rank(p) - rank(q)); }
    if (made > max) { cut = cut || kids.length > 0; kids = []; }
    const blocks: { kid: string; b: Block }[] = [];
    for (const kid of kids) {
      const own = direct && (heads.includes(focus) || path.has(focus)), isFocus = kid === focus;
      if (!sides && !own && !isFocus) continue;
      const k = unit([kid], mates ? matesOf(kid).filter((m) => !heads.includes(m)) : [], nextRow, isFocus ? 2 : depth - 1, own || isFocus, next);
      const dx = blocks.length ? beside(b, k, true) : 0;
      shift(k, dx); absorb(b, k); blocks.push({ kid, b: k });
    }
    const width = (cards.length - 1) * MATE, mid = blocks.length ? (blocks[0].b.anchor + blocks[blocks.length - 1].b.anchor) / 2 : 0, start = heads.length > 1 || cards.length > 1 ? mid - Math.min(width, MATE) / 2 : mid;
    cards.forEach((name, i) => {
      const key = `n${n++}`, mate = i >= heads.length;
      made++; keys.set(name, key);
      b.nodes.push({ key, name, x: start + i * MATE, row, direct: direct && (!mate || heads[0] === focus || path.has(focus)), mate: mate && !(direct && heads[0] === focus), side: !direct });
    });
    extend(b, row, start - 0.5, start + width + 0.5);
    for (const { kid, b: k } of blocks) b.edges.push({ from: cards.filter((c) => people[kid].parents.includes(c)).map((c) => keys.get(c)!), to: k.key });
    b.anchor = start; b.key = keys.get(heads[0])!;
    return b;
  };

  const parents = parentsOf(focus);
  if (!parents.length) { const b = unit([focus], mates ? matesOf(focus) : [], 0, 2, true, new Set()); return done(b); }

  // Au centre : les parents et leurs enfants. À gauche, les frères et sœurs du père ; à droite, ceux de la mère ; au-dessus, leurs parents.
  const center = unit(parents, [], -1, 2, true, new Set());
  const world: Block = { nodes: [], edges: [], left: new Map(), right: new Map(), anchor: 0, key: '' };
  absorb(world, center);
  const seen = new Set(center.nodes.map((x) => x.name));
  parents.forEach((p, i) => {
    const grand = parentsOf(p);
    if (!grand.length) return;
    const toRight = parents.length > 1 ? i === 1 : true, pk = center.nodes.find((x) => x.name === p && x.row === -1)!;
    const aunts = sides ? uniq(grand.flatMap((g) => people[g].children)).filter((x) => x !== p && !seen.has(x)) : [], placed: Block[] = [];
    for (const a of toRight ? aunts : [...aunts].reverse()) {
      const b = unit([a], mates ? matesOf(a).filter((m) => !seen.has(m)) : [], -1, 1, false, new Set([...grand, p]));
      shift(b, beside(world, b, toRight)); absorb(world, b); placed.push(b);
    }
    // Le couple de grands-parents se centre sur ses enfants, sans passer sur l'autre couple.
    const xs = [pk.x, ...placed.map((b) => b.anchor)], width = (grand.length - 1) * MATE;
    const g: Block = { nodes: [], edges: [], left: new Map(), right: new Map(), anchor: 0, key: '' };
    const at = (Math.min(...xs) + Math.max(...xs)) / 2 - width / 2, keys = grand.map((name, j) => { const key = `n${n++}`; made++; g.nodes.push({ key, name, x: at + j * MATE, row: -2, direct: true, mate: false, side: false }); return key; });
    extend(g, -2, at - 0.5, at + width + 0.5);
    const d = beside(world, g, toRight);
    if (toRight ? d > 0 : d < 0) shift(g, d);
    absorb(world, g);
    const from = (kid: string) => keys.filter((_, j) => people[kid].parents.includes(grand[j]));
    world.edges.push({ from: from(p), to: pk.key }, ...placed.map((b, j) => ({ from: from((toRight ? aunts : [...aunts].reverse())[j]), to: b.key })));
  });
  return done(world);

  function done(b: Pick<Block, 'nodes' | 'edges'>): KinLayout {
    const xs = b.nodes.map((x) => x.x), rows = b.nodes.map((x) => x.row);
    return { nodes: b.nodes, edges: b.edges.filter((e) => e.from.length), minX: Math.min(...xs), maxX: Math.max(...xs), minRow: Math.min(...rows), maxRow: Math.max(...rows), cut };
  }
}

/** Chemin le plus court d'une personne à une autre par les liens de famille (la personne de départ n'y figure pas) ; vide s'il n'y en a pas. */
export function pathTo(people: Record<string, Kin>, from: string, to: string): string[] {
  const back = new Map<string, string | null>([[from, null]]), queue = [from];
  for (let i = 0; i < queue.length && !back.has(to); i++) {
    const p = people[queue[i]];
    for (const x of [...p.children, ...p.parents, ...(p.unions ?? []).map((u) => u.with), ...(p.spouse ? [p.spouse] : [])]) if (people[x] && !back.has(x)) { back.set(x, queue[i]); queue.push(x); }
  }
  const out: string[] = [];
  for (let x: string | null | undefined = back.has(to) ? to : null; x && x !== from; x = back.get(x)) out.unshift(x);
  return out;
}
