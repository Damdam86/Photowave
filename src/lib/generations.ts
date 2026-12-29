// Numéro de génération de chaque personne, compté À PARTIR DE LA PERSONNE DE DÉPART (comme Heredis : « Sosa n° 1, G 1 »).
// L'ancien calcul prenait le chemin le plus long de tout l'arbre en resynchronisant les conjoints à chaque tour : sur un grand arbre
// où les lignées se croisent, il dérivait jusqu'à plus de 100 générations (« 98 générations avant »). Ici, un parcours en largeur depuis
// la racine : un parent = une génération de moins, un enfant = une de plus, un conjoint = la même ; la première découverte l'emporte,
// donc le résultat est stable et jamais plus profond que la chaîne familiale réelle. La génération la plus ancienne de chaque groupe vaut 0.

export interface GenNode { parents: string[]; children: string[]; spouse?: string; generation: number }

export function assignGenerations(people: Record<string, GenNode>, rootName?: string): void {
  const names = Object.keys(people);
  const level = new Map<string, number>();
  const component = new Map<string, number>();
  let comp = 0;

  const bfs = (start: string) => {
    const queue = [start];
    level.set(start, 0); component.set(start, comp);
    for (let i = 0; i < queue.length; i++) {
      const name = queue[i], p = people[name], lv = level.get(name)!;
      const visit = (other: string | undefined, l: number) => {
        if (!other || !people[other] || level.has(other)) return;
        level.set(other, l); component.set(other, comp); queue.push(other);
      };
      for (const par of p.parents) visit(par, lv - 1);
      for (const c of p.children) visit(c, lv + 1);
      visit(p.spouse, lv);
    }
  };

  if (rootName && people[rootName]) { bfs(rootName); comp++; }
  for (const n of names) if (!level.has(n)) { bfs(n); comp++; }

  // Chaque groupe relié est ramené pour que sa génération la plus ancienne vaille 0.
  const minOf = new Map<number, number>();
  for (const [n, l] of level) { const c = component.get(n)!; minOf.set(c, Math.min(minOf.get(c) ?? Infinity, l)); }
  for (const n of names) people[n].generation = level.get(n)! - minOf.get(component.get(n)!)!;
}

/** [père, mère] : d'après le sexe noté sur les fiches (père 2n, mère 2n+1), sinon dans l'ordre d'enregistrement. */
export function fatherMother(parents: string[], people: Record<string, { gender?: string | null }>): [string | undefined, string | undefined] {
  const [a, b] = parents.filter((n) => people[n]), g = (n?: string) => (n ? people[n].gender : undefined);
  return (g(a) === 'F' && g(b) !== 'F') || (g(b) === 'M' && g(a) !== 'M') ? [b, a] : [a, b];
}

/**
 * Numéros Sosa depuis la personne racine. Un ancêtre présent plusieurs fois (implexe) garde son plus petit numéro,
 * et une boucle dans la filiation ne fait pas tourner le calcul sans fin.
 */
export function assignSosa(people: Record<string, { parents: string[]; gender?: string | null; sosaTafel?: number }>, root: string): void {
  for (const p of Object.values(people)) p.sosaTafel = undefined;
  if (!root || !people[root]) return;
  people[root].sosaTafel = 1;
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    const { parents, sosaTafel } = people[queue[i]];
    fatherMother(parents, people).forEach((name, k) => {
      const p = name ? people[name] : undefined;
      if (name && p && p.sosaTafel === undefined) { p.sosaTafel = sosaTafel! * 2 + k; queue.push(name); }
    });
  }
}
