// « À vérifier et relier » : de quoi décider. Comparer deux fiches qui se ressemblent, comprendre une incohérence et la régler,
// et se souvenir de ce que l'utilisateur a déjà examiné (« deux personnes différentes », « c'est normal »).
const { tr } = require('./i18n.cjs');
const { REPLACED } = require('./acts.cjs');

const yearOf = (v) => (v == null ? null : Math.floor(v / 10000));
const nameKey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

function createReview(db, gen, { tx }) {
  // ─── Ce qui a déjà été examiné ──────────────────────────────────────────────
  const KINDS = new Set(['duplicate', 'issue']);
  const need = (kind) => { if (!KINDS.has(kind)) throw new Error(tr("Demande invalide")); return kind; };
  const reviewed = (kind) => new Set(db.prepare('SELECT ref FROM reviewed WHERE kind = ?').pluck().all(need(kind)));
  const setReviewed = (kind, ref, on) => {
    if (typeof ref !== 'string' || !ref || ref.length > 300) throw new Error(tr("Demande invalide"));
    if (on) db.prepare('INSERT OR IGNORE INTO reviewed (kind, ref) VALUES (?, ?)').run(need(kind), ref);
    else db.prepare('DELETE FROM reviewed WHERE kind = ? AND ref = ?').run(need(kind), ref);
  };
  const clearReviewed = (kind) => db.prepare('DELETE FROM reviewed WHERE kind = ?').run(need(kind)).changes;
  const issueRef = (i) => `${i.code}:${i.personId}:${i.otherId || ''}`;

  // ─── Indices : ces deux fiches sont-elles la même personne ? ────────────────
  /** Toute la famille en mémoire, une fois : comparer 10 000 paires ne doit pas lancer 100 000 requêtes. */
  function familyIndex() {
    const people = new Map(db.prepare('SELECT id, name, gender, birth_from, birth_to, birth_place_id, death_from, death_to FROM people').all().map((p) => [p.id, p]));
    const parents = new Map(), children = new Map(), mates = new Map();
    const put = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
    for (const r of db.prepare('SELECT parent_id, child_id FROM parent_child').all()) { put(parents, r.child_id, r.parent_id); put(children, r.parent_id, r.child_id); }
    for (const u of db.prepare('SELECT a_id, b_id FROM unions').all()) { put(mates, u.a_id, u.b_id); put(mates, u.b_id, u.a_id); }
    return { people, parents, children, mates };
  }
  /** @returns { level : 'likely' | 'possible' | 'unlikely', score, why : [{ ok, text }] } — des règles simples, toutes expliquées. */
  function evidence(ix, aId, bId) {
    const a = ix.people.get(aId), b = ix.people.get(bId), why = [];
    let score = 0;
    const say = (points, text) => { score += points; why.push({ ok: points > 0, text }); };
    const role = (map, shared, sameName, differ) => {
      const x = [...(map.get(aId) || [])], y = [...(map.get(bId) || [])];
      const both = x.filter((id) => y.includes(id));
      if (both.length) { say(4, shared(both.map((id) => ix.people.get(id)?.name).join(', '))); return; }
      const keys = new Set(y.map((id) => nameKey(ix.people.get(id)?.name))), alike = x.filter((id) => keys.has(nameKey(ix.people.get(id)?.name)));
      if (alike.length) say(3, sameName(alike.map((id) => ix.people.get(id)?.name).join(', ')));
      else if (differ && x.length && y.length) differ(x.length, y.length);
    };
    role(ix.parents, (n) => tr("Le même parent : {0}", n), (n) => tr("Un parent du même nom : {0}", n), (n, m) => { if (n > 1 && m > 1) say(-4, tr("Leurs parents ne portent pas les mêmes noms")); else say(-1, tr("Le parent connu n'est pas le même")); });
    role(ix.mates, (n) => tr("Le même conjoint : {0}", n), (n) => tr("Un conjoint du même nom : {0}", n), () => say(-2, tr("Leurs conjoints ne portent pas le même nom")));
    role(ix.children, (n) => tr("Un enfant en commun : {0}", n), (n) => tr("Un enfant du même nom : {0}", n), null);
    const by = (p) => yearOf(p.birth_from ?? p.birth_to), dy = (p) => yearOf(p.death_to ?? p.death_from), ya = by(a), yb = by(b), da = dy(a), dd = dy(b);
    if (ya != null && yb != null) say(ya === yb ? 2 : -1, ya === yb ? tr("Même année de naissance : {0}", ya) : tr("Naissances à un an d'écart"));
    if (da != null && dd != null) say(da === dd ? 3 : -4, da === dd ? tr("Même année de décès : {0}", da) : tr("Décès à des dates différentes ({0} et {1})", da, dd));
    if (a.birth_place_id && b.birth_place_id) { if (a.birth_place_id === b.birth_place_id) say(1, tr("Même lieu de naissance")); }
    // La fiche sans date de naissance : ses enfants, eux, sont peut-être datés.
    for (const [p, q] of [[a, b], [b, a]]) {
      const born = by(p), dead = dy(p);
      if (born == null || by(q) != null) continue;
      const kids = [...(ix.children.get(q.id) || [])].map((id) => by(ix.people.get(id) || {})).filter((y) => y != null);
      if (kids.some((y) => y - born < 13 || y - born > 80 || (dead != null && y > dead + 1))) say(-4, tr("{0}, né(e) en {1}, ne peut pas être parent des enfants de l'autre fiche", p.name, born));
    }
    return { score, why, level: score >= 3 ? 'likely' : score <= -2 ? 'unlikely' : 'possible' };
  }
  /** Classe les doublons : les plus probables d'abord ; ceux déjà jugés différents disparaissent. */
  function rankDuplicates(list) {
    const ix = familyIndex(), done = reviewed('duplicate');
    return list.filter((d) => !done.has(pairKey(d.a, d.b))).map((d) => { const e = evidence(ix, d.a, d.b); return { ...d, level: e.level, score: e.score, why: e.why }; })
      .sort((x, y) => y.score - x.score || x.names[0].localeCompare(y.names[0], 'fr'));
  }

  // ─── Une fiche en résumé ────────────────────────────────────────────────────
  const mini = (id) => { const p = db.prepare('SELECT id, name, gender, birth_date, death_date, COALESCE(birth_from, birth_to) / 10000 AS born, COALESCE(death_from, death_to) / 10000 AS died FROM people WHERE id = ?').get(id); return p || null; };
  const byBirth = (x, y) => (x.born ?? 9999) - (y.born ?? 9999);
  function card(id) {
    const p = gen.getPerson(id);
    if (!p) throw new Error(tr("Personne introuvable"));
    const parents = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').pluck().all(id);
    const siblings = new Set(parents.flatMap((x) => db.prepare('SELECT child_id FROM parent_child WHERE parent_id = ? AND child_id <> ?').pluck().all(x, id)));
    const files = db.prepare(`SELECT mp.file_id FROM media_people mp WHERE mp.person_id = ? AND mp.status = 'confirmed' AND mp.file_id NOT IN (${REPLACED}) ORDER BY mp.file_id`).pluck().all(id);
    const list = (ids) => [...ids].map(mini).filter(Boolean).sort(byBirth);
    return {
      id, name: p.name, gender: p.gender ?? null, birth_date: p.birth_date || '', birth_place: p.birth_place || '', death_date: p.death_date || '', death_place: p.death_place || '',
      profession: p.profession || '', notes: p.notes || '', living: p.living ?? null,
      parents: list(parents).sort((x, y) => (x.gender === 'F') - (y.gender === 'F')), siblings: list(siblings),
      children: list(db.prepare('SELECT child_id FROM parent_child WHERE parent_id = ?').pluck().all(id)),
      unions: gen.listUnionsFor(id).map((u) => ({ id: u.id, partner: mini(u.partner_id), date: u.start_date || '', place: u.place || '' })),
      photos: files.length, files: files.slice(0, 4),
      events: db.prepare('SELECT COUNT(*) FROM events WHERE person_id = ?').pluck().get(id),
      sources: db.prepare("SELECT COUNT(*) FROM citations WHERE target_type = 'person' AND target_id = ?").pluck().get(id),
    };
  }
  const filled = (c) => ['gender', 'birth_date', 'birth_place', 'death_date', 'death_place', 'profession', 'notes'].filter((k) => c[k]).length + c.parents.length + c.children.length + c.unions.length + c.events + c.sources + Math.min(3, c.photos);

  function comparePeople(aId, bId) {
    if (aId === bId) throw new Error(tr("Choisissez deux personnes différentes"));
    const a = card(aId), b = card(bId), blocked = gen.isAncestor(aId, bId) || gen.isAncestor(bId, aId);
    const parents = new Set([...a.parents, ...b.parents].map((p) => p.id)).size;
    return { a, b, ...evidence(familyIndex(), aId, bId), blocked, keep: filled(b) > filled(a) ? 'b' : 'a', parentsAfter: parents };
  }

  // ─── Régler une incohérence ─────────────────────────────────────────────────
  /** Les personnes en cause, leurs liens de parenté, et un parent plus vraisemblable quand l'arbre en contient un. */
  function issueHelp(personId, otherId = null) {
    const people = [card(personId), ...(otherId && otherId !== personId ? [card(otherId)] : [])];
    const isParent = (p, c) => !!db.prepare('SELECT 1 FROM parent_child WHERE parent_id = ? AND child_id = ?').get(p, c);
    const link = !otherId ? null : isParent(otherId, personId) ? { parentId: otherId, childId: personId } : isParent(personId, otherId) ? { parentId: personId, childId: otherId } : null;
    let instead = [];
    if (link) {
      const child = people.find((p) => p.id === link.childId), wrong = people.find((p) => p.id === link.parentId), born = mini(child.id).born, own = new Set(child.parents.map((p) => p.id));
      const seen = new Set();
      for (const other of child.parents) {
        if (other.id === wrong.id) continue;
        const near = [...gen.listUnionsFor(other.id).map((u) => u.partner_id), ...db.prepare('SELECT DISTINCT q.parent_id FROM parent_child p JOIN parent_child q ON q.child_id = p.child_id WHERE p.parent_id = ? AND q.parent_id <> ?').pluck().all(other.id, other.id)];
        for (const id of near) {
          const m = mini(id);
          if (!m || seen.has(id) || own.has(id) || id === child.id || (wrong.gender && m.gender && m.gender !== wrong.gender)) continue;
          if (born != null && m.born != null && (born - m.born < 13 || born - m.born > 80)) continue;
          if (gen.isAncestor(child.id, id)) continue;
          seen.add(id); instead.push({ ...m, partnerOf: other.name });
        }
      }
    }
    return { people, link, instead: instead.slice(0, 5) };
  }
  /** Remplace un parent par un autre, d'un seul geste (et d'une seule annulation). */
  function replaceParent({ childId, oldId, newId }) {
    return tx(() => {
      const row = db.prepare('SELECT kind FROM parent_child WHERE parent_id = ? AND child_id = ?').get(oldId, childId);
      if (!row) throw new Error(tr("Ce lien n'existe pas (ou plus)."));
      db.prepare('DELETE FROM parent_child WHERE parent_id = ? AND child_id = ?').run(oldId, childId);
      gen.addParent(newId, childId, row.kind);
    })();
  }

  return { reviewed, setReviewed, clearReviewed, issueRef, pairKey, rankDuplicates, comparePeople, issueHelp, replaceParent };
}

module.exports = createReview;
