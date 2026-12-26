// Mise en page des arbres de descendants et du « sablier » (ascendants au-dessus, descendants en dessous).
// Calcul pur : on lui donne les liens, il rend des positions. Les colonnes se partagent sans chevauchement.

export interface LinkMap { [name: string]: { parents?: string[]; children?: string[]; spouse?: string | null } | undefined }

export interface LineageNode {
  key: string;
  name: string;
  /** Colonne (peut être fractionnaire : un parent est centré au-dessus de ses enfants). */
  x: number;
  /** Rangée : 0 = personne choisie, négatif = ascendants, positif = descendants. */
  row: number;
  spouse: string | null;
}
export interface LineageEdge { from: string; to: string }
export interface LineageLayout { nodes: LineageNode[]; edges: LineageEdge[]; minRow: number; maxRow: number; minX: number; maxX: number }

type Kids = (name: string) => string[];

interface Raw { name: string; kids: Raw[]; x: number; depth: number }

/** Arbre « tidy » : les feuilles se suivent, chaque parent est centré sur ses enfants. */
function place(root: string, kidsOf: Kids, maxDepth: number, startLeaf: { n: number }): Raw {
  const build = (name: string, depth: number, path: Set<string>): Raw => {
    const kids = depth < maxDepth ? kidsOf(name).filter((k, i, a) => !path.has(k) && a.indexOf(k) === i) : [];
    const next = new Set(path).add(name);
    const node: Raw = { name, kids: kids.map((k) => build(k, depth + 1, next)), x: 0, depth };
    if (!node.kids.length) node.x = startLeaf.n++;
    else node.x = (node.kids[0].x + node.kids[node.kids.length - 1].x) / 2;
    return node;
  };
  return build(root, 0, new Set());
}

function flatten(root: Raw, rowOf: (depth: number) => number, prefix: string, spouseOf: (n: string) => string | null, nodes: LineageNode[], edges: LineageEdge[], dx: number) {
  const walk = (n: Raw, key: string) => {
    nodes.push({ key, name: n.name, x: n.x + dx, row: rowOf(n.depth), spouse: spouseOf(n.name) });
    n.kids.forEach((k, i) => { const ck = `${key}.${i}`; edges.push({ from: key, to: ck }); walk(k, ck); });
  };
  walk(root, prefix);
}

/**
 * mode « descendants » : la personne en haut, ses enfants, petits-enfants… en dessous.
 * mode « hourglass »   : ses ascendants au-dessus, ses descendants en dessous, centrés sur elle.
 */
export function layoutLineage(map: LinkMap, focus: string, mode: 'descendants' | 'hourglass', opts: { down?: number; up?: number } = {}): LineageLayout {
  const down = Math.max(1, opts.down ?? 4), up = Math.max(1, opts.up ?? 3);
  const kidsOf: Kids = (n) => map[n]?.children ?? [];
  const parentsOf: Kids = (n) => (map[n]?.parents ?? []).slice(0, 2);
  const spouseOf = (n: string) => map[n]?.spouse ?? null;
  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];

  const desc = place(focus, kidsOf, down, { n: 0 });
  if (mode === 'descendants') {
    flatten(desc, (d) => d, 'd', spouseOf, nodes, edges, 0);
  } else {
    const anc = place(focus, parentsOf, up, { n: 0 });
    const dx = anc.x - desc.x;                       // les deux moitiés se rejoignent sur la personne choisie
    flatten(desc, (d) => d, 'd', spouseOf, nodes, edges, dx);
    // Ascendants : on ne répète pas la personne choisie ; ses parents sont reliés à elle.
    const ancNodes: LineageNode[] = [], ancEdges: LineageEdge[] = [];
    flatten(anc, (d) => -d, 'a', spouseOf, ancNodes, ancEdges, 0);
    for (const n of ancNodes) if (n.key !== 'a') nodes.push(n);
    for (const e of ancEdges) edges.push({ from: e.from === 'a' ? 'd' : e.from, to: e.to });
    // Après décalage, la racine descendante est à x = anc.x : on recale les descendants pour qu'ils soient bien alignés.
    const rootD = nodes.find((n) => n.key === 'd')!;
    const rootA = anc.x;
    if (Math.abs(rootD.x - rootA) > 1e-9) for (const n of nodes) if (n.key.startsWith('d')) n.x += rootA - rootD.x;
  }
  const xs = nodes.map((n) => n.x), rows = nodes.map((n) => n.row);
  return { nodes, edges, minRow: Math.min(...rows), maxRow: Math.max(...rows), minX: Math.min(...xs), maxX: Math.max(...xs) };
}
