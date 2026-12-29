// Boucles dans la filiation (« la grand-mère est aussi la petite-fille ») : elles viennent d'une fusion ou d'un import à tort.
// Un arbre ne peut pas les dessiner : on ignore le lien le moins vraisemblable et on le signale. Rien n'est effacé.

/**
 * @param rows  [{ parent_id, child_id, … }]
 * @param year  id → année de naissance, ou null
 * @returns { rows : liens sans boucle, dans le même ordre ; cut : liens ignorés }
 */
function withoutLoops(rows, year) {
  // On retire tour à tour ceux qui n'ont plus de parent ou plus d'enfant : il ne reste que les boucles et ce qui les relie.
  const up = new Map(), down = new Map(), put = (m, k, r) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(r); };
  for (const r of rows) { put(up, r.child_id, r); put(down, r.parent_id, r); }
  const left = new Set(rows), todo = [...new Set([...up.keys(), ...down.keys()])];
  while (todo.length) {
    const id = todo.pop(), a = up.get(id), b = down.get(id);
    if (a?.size && b?.size) continue;
    for (const r of [...(a || []), ...(b || [])]) { left.delete(r); up.get(r.child_id)?.delete(r); down.get(r.parent_id)?.delete(r); todo.push(r.child_id === id ? r.parent_id : r.child_id); }
  }
  if (!left.size) return { rows, cut: [] };
  const doubt = (r) => { const p = year(r.parent_id), c = year(r.child_id); return p == null || c == null ? 1 : c - p < 12 ? 2 + (p - c) / 1000 : 0; };
  const kids = new Map(), cut = new Set();
  const reaches = (from, to) => { const seen = new Set([from]), stack = [from]; while (stack.length) { const x = stack.pop(); if (x === to) return true; for (const n of kids.get(x) || []) if (!seen.has(n)) { seen.add(n); stack.push(n); } } return false; };
  for (const r of [...left].sort((a, b) => doubt(a) - doubt(b))) {
    if (reaches(r.child_id, r.parent_id)) { cut.add(r); continue; }
    if (!kids.has(r.parent_id)) kids.set(r.parent_id, []);
    kids.get(r.parent_id).push(r.child_id);
  }
  return { rows: rows.filter((r) => !cut.has(r)), cut: [...cut] };
}

module.exports = { withoutLoops };
