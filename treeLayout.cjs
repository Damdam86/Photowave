// Placement d'un arbre généalogique quelconque (ascendance, descendance ou arbre entier), sans dessin ni base de données.
// Chaque personne n'apparaît qu'une fois, même avec des remariages ou des mariages entre cousins. Les conjoints sont côte à côte (un « bloc »),
// chaque génération est une rangée, et l'ordre des blocs est cherché pour croiser le moins de traits possible.
// Coordonnées : `x` le long d'une génération, `y` d'une génération à la suivante. treeChart.cjs les tourne pour un arbre horizontal.

/** Régression isotone : positions les plus proches de celles souhaitées, en gardant l'ordre et les écarts minimaux. */
function spread(wish, gaps, weight) {
  const n = wish.length, cum = new Array(n).fill(0);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + gaps[i];
  const stack = [];
  for (let i = 0; i < n; i++) {
    let b = { s: (wish[i] - cum[i]) * weight[i], w: weight[i], n: 1 };
    while (stack.length && stack[stack.length - 1].s / stack[stack.length - 1].w > b.s / b.w) { const a = stack.pop(); b = { s: a.s + b.s, w: a.w + b.w, n: a.n + b.n }; }
    stack.push(b);
  }
  const out = [];
  for (const b of stack) for (let k = 0; k < b.n; k++) out.push(b.s / b.w + cum[out.length]);
  return out;
}

/** Nombre de croisements entre deux rangées : paires [haut, bas] en désordre (arbre de Fenwick). */
function crossings(pairs) {
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const rank = new Map([...new Set(pairs.map((p) => p[1]))].sort((a, b) => a - b).map((v, i) => [v, i + 1])), size = rank.size, tree = new Array(size + 1).fill(0);
  let total = 0, seen = 0;
  for (let i = 0; i < pairs.length;) {
    let j = i;
    for (; j < pairs.length && pairs[j][0] === pairs[i][0]; j++) { let s = 0; for (let k = rank.get(pairs[j][1]); k > 0; k -= k & -k) s += tree[k]; total += seen - s; }
    for (; i < j; i++, seen++) for (let k = rank.get(pairs[i][1]); k <= size; k += k & -k) tree[k]++;
  }
  return total;
}

/**
 * @param people   [{ id, sex, order }] ; `order` classe les frères et sœurs
 * @param unions   [[a, b]]
 * @param families [{ parents:[id] (1 ou 2), children:[id] }]
 * @returns { cards:[{id,x,y}], couples:[…], links:[…], width, height, rows, crossings, tangled }
 */
function layoutTree({ people, unions, families, rootId, cardW, cardH, gapSpouse = 4, gapSibling = 5, gapFamily = 11, gapRow = 13, track = 2.2 }) {
  const P = new Map(people.map((p) => [p.id, p]));
  families = families.map((f) => ({ parents: f.parents.filter((x) => P.has(x)), children: f.children.filter((x) => P.has(x)) })).filter((f) => f.parents.length && f.children.length);
  const pairs = new Map();
  for (const [a, b] of [...unions, ...families.filter((f) => f.parents.length === 2).map((f) => f.parents)]) if (P.has(a) && P.has(b) && a !== b) pairs.set([a, b].sort().join('|'), [a, b]);

  // ─── Blocs de conjoints ─────────────────────────────────────────────────────
  const block = new Map(people.map((p) => [p.id, { ids: [p.id], down: new Set(), up: new Set() }]));
  for (const f of families) for (const a of f.parents) for (const c of f.children) { block.get(a).down.add(block.get(c)); block.get(c).up.add(block.get(a)); }
  const reaches = (from, to) => { const seen = new Set([from]), todo = [from]; while (todo.length) { const b = todo.pop(); if (b === to) return true; for (const n of b.down) if (!seen.has(n)) { seen.add(n); todo.push(n); } } return false; };
  const apart = [];                                    // conjoints impossibles à mettre côte à côte (l'un descend de l'autre)
  for (const [a, b] of pairs.values()) {
    const u = block.get(a), v = block.get(b);
    if (u === v) continue;
    if (reaches(u, v) || reaches(v, u)) { apart.push([a, b]); continue; }
    for (const id of v.ids) { u.ids.push(id); block.set(id, u); }
    for (const n of v.down) { n.up.delete(v); n.up.add(u); u.down.add(n); }
    for (const n of v.up) { n.down.delete(v); n.down.add(u); u.up.add(n); }
  }
  const mates = new Map(people.map((p) => [p.id, []]));
  for (const [a, b] of pairs.values()) if (block.get(a) === block.get(b)) { mates.get(a).push(b); mates.get(b).push(a); }
  const byOrder = (a, b) => (P.get(a).order ?? 0) - (P.get(b).order ?? 0);
  const blocks = [...new Set(block.values())];
  for (const b of blocks) {
    if (b.ids.length < 2) continue;
    // On part de la personne qui a eu le plus de conjoints ; les autres se placent à droite puis à gauche, de proche en proche.
    const first = [...b.ids].sort((x, y) => mates.get(y).length - mates.get(x).length || (P.get(x).sex === 'M' ? 0 : 1) - (P.get(y).sex === 'M' ? 0 : 1) || byOrder(x, y))[0];
    const row = [first], seen = new Set(row), todo = [first];
    while (todo.length) {
      const at = todo.shift();
      for (const m of mates.get(at)) if (!seen.has(m)) {
        seen.add(m); todo.push(m);
        const i = row.indexOf(at), right = row.length - 1 - i, left = i;
        if (right <= left) row.push(m); else row.unshift(m);
      }
    }
    b.ids = row;
    if (row.length === 2 && P.get(row[0]).sex === 'F' && P.get(row[1]).sex === 'M') b.ids.reverse();
  }

  // ─── Générations ────────────────────────────────────────────────────────────
  const start = block.get(rootId) || blocks[0];
  start.row = 0;
  for (const todo = [start]; todo.length;) { const b = todo.shift(); for (const n of b.down) if (n.row == null) { n.row = b.row + 1; todo.push(n); } for (const n of b.up) if (n.row == null) { n.row = b.row - 1; todo.push(n); } }
  for (const b of blocks) if (b.row == null) b.row = 0;
  for (let again = true, guard = blocks.length + 5; again && guard--;) { again = false; for (const b of blocks) for (const n of b.down) if (n.row <= b.row) { n.row = b.row + 1; again = true; } }
  const top = Math.min(...blocks.map((b) => b.row));
  for (const b of blocks) { b.row -= top; b.w = b.ids.length * cardW + (b.ids.length - 1) * gapSpouse; }

  // ─── Familles : un point de départ, des enfants, et des relais quand une génération est sautée ──────────────
  const rows = Array.from({ length: Math.max(...blocks.map((b) => b.row)) + 1 }, () => []);
  const segs = [];                                      // { row, from:{node,off}, to:[{node,off}], fam }
  const offset = (b, id) => b.ids.indexOf(id) * (cardW + gapSpouse) + cardW / 2 - b.w / 2;
  const relays = [];
  families.forEach((f, fam) => {
    const b = block.get(f.parents[0]), same = f.parents.length === 2 && block.get(f.parents[1]) === b;
    const at = f.parents.map((x) => b.ids.indexOf(x)), near = same && Math.abs(at[0] - at[1]) === 1;
    const far = same && !near;
    // Conjoints voisins : le trait part d'entre eux. Sinon il part sous celui qui est le plus loin du centre, au bout de l'accolade.
    const pick = far ? f.parents[Math.abs(at[0] - (b.ids.length - 1) / 2) >= Math.abs(at[1] - (b.ids.length - 1) / 2) ? 0 : 1] : f.parents[0];
    let from = { node: b, off: () => (near ? (offset(b, f.parents[0]) + offset(b, f.parents[1])) / 2 : offset(b, pick)) };
    from.kind = near ? 'couple' : far ? 'far' : 'one';
    const last = Math.max(...f.children.map((c) => block.get(c).row));
    for (let r = b.row; r < last; r++) {
      const to = f.children.filter((c) => block.get(c).row === r + 1).map((c) => ({ node: block.get(c), off: () => offset(block.get(c), c) }));
      let relay = null;
      if (r + 1 < last) { relay = { relay: true, row: r + 1, w: 3, ids: [], fam }; relays.push(relay); to.push({ node: relay, off: () => 0 }); }
      segs.push({ row: r, from, to, fam });
      from = { node: relay, off: () => 0, kind: 'relay' };
    }
  });

  // ─── Ordre de départ : on parcourt l'arbre comme on le lirait, ce qui suffit quand il est simple ──────────────
  const famOf = new Map(), parentsAt = new Map();
  for (const f of families) { for (const x of f.parents) { if (!famOf.has(x)) famOf.set(x, []); famOf.get(x).push(f); } for (const c of f.children) { if (!parentsAt.has(c)) parentsAt.set(c, []); parentsAt.get(c).push(f); } f.children.sort(byOrder); }
  const placed = new Set(), relayFor = new Map();
  for (const r of relays) { if (!relayFor.has(r.fam)) relayFor.set(r.fam, []); relayFor.get(r.fam).push(r); }
  // Pile explicite : un arbre très profond ne doit pas dépasser la pile d'appels.
  const visit = (b) => {
    const stack = [{ b, step: 0, next: null }];
    placed.add(b);
    while (stack.length) {
      const s = stack[stack.length - 1];
      if (s.step === 0) {
        s.step = 1;
        s.next = [];
        for (const id of s.b.ids) for (const f of parentsAt.get(id) || []) for (const x of f.parents) s.next.push(block.get(x));
      } else if (s.step === 1) {
        const n = s.next.shift();
        if (n && !placed.has(n)) { placed.add(n); stack.push({ b: n, step: 0 }); }
        else if (!n) {
          rows[s.b.row].push(s.b); s.step = 2; s.next = [];
          for (const id of s.b.ids) for (const f of famOf.get(id) || []) { for (const r of relayFor.get(families.indexOf(f)) || []) if (!placed.has(r)) { placed.add(r); rows[r.row].push(r); } for (const c of f.children) s.next.push(block.get(c)); }
        }
      } else {
        const n = s.next.shift();
        if (n && !placed.has(n)) { placed.add(n); stack.push({ b: n, step: 0 }); }
        else if (!n) stack.pop();
      }
    }
  };
  visit(start);
  for (const b of blocks) if (!placed.has(b)) visit(b);

  // ─── Moins de croisements : chaque bloc se rapproche de ses voisins, on garde le meilleur ordre rencontré ────
  const ups = new Map(), downs = new Map(), link = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const s of segs) for (const t of s.to) { link(downs, s.from.node, { off: s.from.off, node: t.node, noff: t.off }); link(ups, t.node, { off: t.off, node: s.from.node, noff: s.from.off }); }
  const segsAt = rows.map((_, r) => segs.filter((s) => s.row === r));
  const pack = (row) => { let x = 0; for (const b of row) { b.x = x + b.w / 2; x += b.w + gapSibling; } };
  const count = () => segsAt.reduce((n, list) => n + crossings(list.flatMap((s) => s.to.map((t) => [Math.round((s.from.node.x + s.from.off()) * 100), Math.round((t.node.x + t.off()) * 100)]))), 0);
  const save = () => rows.map((r) => r.map((b) => [b, [...b.ids]]));
  rows.forEach(pack);
  let best = save(), least = count();
  const mean = (list) => list.reduce((n, l) => n + l.node.x + l.noff(), 0) / list.length;
  const flip = (b, map) => {                              // conjoints à échanger si leurs familles se croisent
    if (b.relay || b.ids.length !== 2) return;
    const list = map.get(b) || [], side = (s) => list.filter((l) => Math.sign(l.off()) === s), l = side(-1), r = side(1);
    if (l.length && r.length && mean(l) > mean(r)) b.ids.reverse();
  };
  const sweep = (map, order) => {
    for (const r of order) {
      const row = rows[r], width = row.length;
      row.forEach((b, i) => { const l = map.get(b); b.key = l ? mean(l) - l.reduce((n, e) => n + e.off(), 0) / l.length : b.x; b.i = i; });
      row.sort((a, b) => a.key - b.key || a.i - b.i);
      if (width) pack(row);
      row.forEach((b) => flip(b, map));
    }
  };
  const down = rows.map((_, i) => i).slice(1), up = rows.map((_, i) => i).slice(0, -1).reverse();
  const tries = blocks.length > 3000 ? 8 : 24;
  for (let k = 0; k < tries && least > 0; k++) {
    if (k % 2) sweep(downs, up); else sweep(ups, down);
    const n = count();
    if (n < least) { least = n; best = save(); }
  }
  best.forEach((r, i) => { rows[i] = r.map(([b, ids]) => { b.ids = ids; return b; }); pack(rows[i]); });

  // ─── Positions : parents centrés sur leurs enfants, sans chevauchement ──────────────────────────────────────
  const kin = (a, b) => (ups.get(a) || []).some((l) => (ups.get(b) || []).some((m) => m.node === l.node && m.noff() === l.noff()));
  const gaps = rows.map((row) => row.map((b, i) => (i ? (row[i - 1].w + b.w) / 2 + (b.relay || row[i - 1].relay ? 3 : kin(row[i - 1], b) ? gapSibling : gapFamily) : 0)));
  const settle = (r, maps) => {
    const row = rows[r];
    const wish = row.map((b) => { let s = 0, n = 0; for (const m of maps) { const l = m.get(b); if (l) { s += mean(l) - l.reduce((k, e) => k + e.off(), 0) / l.length; n++; } } return n ? s / n : b.x; });
    const weight = row.map((b) => (maps.some((m) => m.has(b)) ? 1 : 0.05) * (b.relay ? 0.5 : 1));
    spread(wish, gaps[r], weight).forEach((x, i) => { row[i].x = x; });
  };
  for (let k = 0; k < 14; k++) { for (const r of up) settle(r, [downs]); for (const r of down) settle(r, [ups]); }
  for (let k = 0; k < 20; k++) for (const r of [...up, ...down]) settle(r, [ups, downs]);
  for (const r of up) settle(r, [downs]);

  // ─── Traits : chaque famille a sa barre, sur un niveau à elle quand deux barres se gêneraient ────────────────
  const left = Math.min(...rows.flat().map((b) => b.x - b.w / 2));
  for (const b of rows.flat()) b.x -= left;
  const reach = (s) => { const xs = [s.from.node.x + s.from.off(), ...s.to.map((t) => t.node.x + t.off())]; return [Math.min(...xs), Math.max(...xs)]; };
  const levels = segsAt.map((list) => {
    const ends = [];
    for (const s of [...list].sort((a, b) => reach(a)[0] - reach(b)[0])) {
      const [a, b] = reach(s);
      s.straight = b - a < 0.2;
      if (s.straight) { s.level = 0; continue; }
      let i = ends.findIndex((e) => e < a - 1);
      if (i < 0) { i = ends.length; ends.push(0); }
      ends[i] = b; s.level = i;
    }
    return ends.length;
  });
  // Conjoints non voisins : une accolade sous les cartes.
  const braces = [];
  for (const [a, b] of pairs.values()) {
    const u = block.get(a);
    if (u !== block.get(b)) continue;
    const i = u.ids.indexOf(a), j = u.ids.indexOf(b);
    if (Math.abs(i - j) > 1) braces.push({ a, b, u, d: 0 });
  }
  const depth = rows.map((_, r) => { const n = new Map(); let most = 0; for (const c of braces.filter((x) => x.u.row === r)) { const k = (n.get(c.u) || 0) + 1; n.set(c.u, k); c.d = 1 + k * 1.8; most = Math.max(most, c.d); } return most; });
  const y = [0];
  for (let r = 1; r < rows.length; r++) y[r] = y[r - 1] + cardH + depth[r - 1] + gapRow + Math.max(0, levels[r - 1] - 1) * track;
  const X = (id) => { const b = block.get(id); return b.x + offset(b, id); };
  const cards = people.map((p) => ({ id: p.id, x: X(p.id) - cardW / 2, y: y[block.get(p.id).row], row: block.get(p.id).row }));
  const couples = [...pairs.values()].map(([a, b]) => {
    const brace = braces.find((c) => c.a === a && c.b === b), ya = y[block.get(a).row], yb = y[block.get(b).row];
    if (block.get(a) !== block.get(b)) return { kind: 'apart', points: [[X(a), ya + cardH / 2], [X(b), yb + cardH / 2]] };
    if (brace) return { kind: 'brace', points: [[X(a), ya + cardH], [X(a), ya + cardH + brace.d], [X(b), ya + cardH + brace.d], [X(b), ya + cardH]] };
    const [l, r] = [X(a), X(b)].sort((m, n) => m - n);
    return { kind: 'side', points: [[l + cardW / 2, ya + cardH / 2], [r - cardW / 2, ya + cardH / 2]] };
  });
  const links = segs.map((s) => {
    const x0 = s.from.node.x + s.from.off(), base = y[s.row] + cardH;
    const pair = families[s.fam].parents, brace = s.from.kind === 'far' ? braces.find((c) => c.u === s.from.node && pair.includes(c.a) && pair.includes(c.b)) : null;
    const y0 = s.from.kind === 'couple' ? y[s.row] + cardH / 2 : s.from.kind === 'relay' ? y[s.row] : base + (brace ? brace.d : 0);
    const bar = base + depth[s.row] + gapRow / 2 + s.level * track;
    return { fam: s.fam, x0, y0, bar, straight: s.straight, to: s.to.map((t) => ({ x: t.node.x + t.off(), y: y[s.row + 1] })) };
  });
  return { cards, couples, links, width: Math.max(...rows.flat().map((b) => b.x + b.w / 2)), height: y[y.length - 1] + cardH, rows: rows.length, crossings: least, tangled: apart.length };
}

module.exports = { layoutTree, spread, crossings };
