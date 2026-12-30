// Couche généalogie : personnes (UUID), relations, événements, liens photo, exports.
// Toutes les fonctions travaillent sur la base SQLite passée à createGenealogy(db).
const { tr } = require('./i18n.cjs');
const { REPLACED } = require('./acts.cjs');
const crypto = require('crypto');
const { parseDate, yearOf, toGedcom } = require('./fuzzyDate.cjs');

/** Filiations, enfants du plus âgé au plus jeune (ceux sans date ensuite, dans l'ordre de saisie). */
const CHILD_ORDER = 'SELECT pc.parent_id, pc.child_id FROM parent_child pc JOIN people c ON c.id = pc.child_id ORDER BY c.birth_from IS NULL, c.birth_from, pc.rowid';
const uuid = () => crypto.randomUUID();
const clean = (v) => (v == null ? null : String(v).trim() || null);

const PARTICLES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'd', 'von', 'van', 'der', 'den', 'di', 'da', 'del', 'della', 'el', 'ben', 'saint', 'sainte']);
const isParticle = (w) => PARTICLES.has(w.toLowerCase()) || /^d['’]/i.test(w);
const isCaps = (w) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
/**
 * « Rose Jeanne Marguerite MOREAU » → prénoms « Rose Jeanne Marguerite », nom « MOREAU ». Le nom est la fin écrite en capitales (avec sa particule) ;
 * sans capitales, il commence à la particule, sinon c'est le dernier mot.
 */
function splitName(name) {
  const t = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (t.length < 2) return { given: t[0] || null, surname: null };
  let at = t.length;
  while (at > 1 && isCaps(t[at - 1])) at--;
  if (at === t.length || at === 1) { const p = t.findIndex((w, i) => i > 0 && i < t.length - 1 && isParticle(w)); at = at === 1 && !isCaps(t[0]) ? 1 : p > 0 ? p : t.length - 1; }
  while (at > 1 && isParticle(t[at - 1])) at--;
  return { given: t.slice(0, at).join(' '), surname: t.slice(at).join(' ') };
}
const composeName = (given, surname) => [given, surname].filter(Boolean).join(' ').trim();

/** Normalise les valeurs de genre rencontrées (M/F/homme/femme/male/female…). */
function normalizeSex(v) {
  const s = String(v || '').trim().toLowerCase();
  if (['m', 'h', 'male', 'homme', 'masculin'].includes(s)) return 'M';
  if (['f', 'female', 'femme', 'feminin', 'féminin'].includes(s)) return 'F';
  return 'U';
}

// Types d'événements exportés avec leur étiquette GEDCOM native (les autres passent par EVEN + TYPE).
const NATIVE_EVENT_TAG = {
  christening: 'CHR', baptism: 'BAPM', burial: 'BURI', cremation: 'CREM', residence: 'RESI', emigration: 'EMIG',
  immigration: 'IMMI', naturalization: 'NATU', census: 'CENS', probate: 'PROB', will: 'WILL', graduation: 'GRAD',
  retirement: 'RETI', adoption: 'ADOP', confirmation: 'CONF', ordination: 'ORDN',
};

// Champs d'une fiche qui peuvent être privés un par un.
const PRIVATE_FIELDS = ['birth', 'death', 'profession', 'notes'];

function createGenealogy(db) {
  const tx = (fn) => db.transaction(fn);
  const meta = {
    get: (k) => db.prepare('SELECT value FROM meta WHERE key = ?').get(k)?.value ?? null,
    set: (k, v) => db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v),
    del: (k) => db.prepare('DELETE FROM meta WHERE key = ?').run(k),
  };

  // ─── Lieux ──────────────────────────────────────────────────────────────────
  function placeId(label, { lat, lon } = {}) {
    const name = clean(label);
    if (!name) return null;
    let row = db.prepare('SELECT id, lat, lon FROM places WHERE name = ?').get(name);
    if (!row) {
      row = { id: uuid(), lat: null, lon: null };
      db.prepare('INSERT INTO places (id, name) VALUES (?, ?)').run(row.id, name);
    }
    const hasLat = Number.isFinite(lat), hasLon = Number.isFinite(lon);
    if ((hasLat || hasLon) && row.lat == null && row.lon == null) {
      db.prepare('UPDATE places SET lat = ?, lon = ? WHERE id = ?').run(hasLat ? lat : null, hasLon ? lon : null, row.id);
    }
    return row.id;
  }

  // ─── Personnes ──────────────────────────────────────────────────────────────
  const PERSON_SELECT = `
    SELECT p.*, bp.name AS birth_place, bp.lat AS birth_lat, bp.lon AS birth_lon,
           dp.name AS death_place, dp.lat AS death_lat, dp.lon AS death_lon
    FROM people p
    LEFT JOIN places bp ON bp.id = p.birth_place_id
    LEFT JOIN places dp ON dp.id = p.death_place_id`;

  const getPerson = (id) => db.prepare(`${PERSON_SELECT} WHERE p.id = ?`).get(id) || null;
  const mustPerson = (id) => {
    const p = getPerson(id);
    if (!p) throw new Error(tr("Personne introuvable"));
    return p;
  };

  /** Applique un patch (clés snake_case) sur la ligne `people`. Seules les clés présentes sont modifiées. */
  function applyPatch(id, patch) {
    const sets = [], vals = [];
    const set = (col, v) => { sets.push(`${col} = ?`); vals.push(v); };
    const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);

    if (has('given') || has('surname')) {
      const cur = db.prepare('SELECT given, surname FROM people WHERE id = ?').get(id);
      const given = has('given') ? clean(patch.given) : cur.given;
      const surname = has('surname') ? clean(patch.surname) : cur.surname;
      set('given', given); set('surname', surname);
      if (!has('name')) {
        const n = composeName(given, surname);
        if (n) set('name', n);
      }
    }
    if (has('name')) {
      const n = clean(patch.name);
      if (!n) throw new Error(tr("Le nom ne peut pas être vide"));
      set('name', n);
      if (!has('given') && !has('surname')) {
        const s = splitName(n);
        set('given', s.given); set('surname', s.surname);
      }
    }
    if (has('gender')) set('gender', clean(patch.gender));
    for (const kind of ['birth', 'death']) {
      if (has(`${kind}_note`)) set(`${kind}_note`, clean(patch[`${kind}_note`]));
      if (has(`${kind}_date`)) {
        const d = parseDate(patch[`${kind}_date`]);
        set(`${kind}_date`, d.text || null); set(`${kind}_from`, d.from); set(`${kind}_to`, d.to);
      }
      if (has(`${kind}_place`)) {
        set(`${kind}_place_id`, placeId(patch[`${kind}_place`], { lat: patch[`${kind}_lat`], lon: patch[`${kind}_lon`] }));
      } else if (has(`${kind}_lat`) || has(`${kind}_lon`)) {
        const cur = db.prepare(`SELECT ${kind}_place_id AS pid FROM people WHERE id = ?`).get(id);
        if (cur?.pid && Number.isFinite(patch[`${kind}_lat`]) && Number.isFinite(patch[`${kind}_lon`])) {
          db.prepare('UPDATE places SET lat = ?, lon = ? WHERE id = ?').run(patch[`${kind}_lat`], patch[`${kind}_lon`], cur.pid);
        }
      }
    }
    if (has('living')) set('living', patch.living == null ? null : patch.living ? 1 : 0);
    if (has('profession')) set('profession', clean(patch.profession));
    if (has('notes')) set('notes', clean(patch.notes));
    if (has('research_done')) set('research_done', patch.research_done ? 1 : 0);
    if (has('dead_end')) set('dead_end', patch.dead_end ? 1 : 0);
    if (has('private')) set('private', patch.private ? 1 : 0);
    if (has('private_fields')) set('private_fields', PRIVATE_FIELDS.filter((f) => (patch.private_fields || []).includes(f)).join(',') || null);

    if (sets.length) {
      db.prepare(`UPDATE people SET ${sets.join(', ')}, updated_at = unixepoch() WHERE id = ?`).run(...vals, id);
    }
  }

  /** Crée TOUJOURS une nouvelle personne (les homonymes sont autorisés). */
  function createPerson(input = {}) {
    const patch = { ...input };
    let name = clean(patch.name);
    if (!name) name = composeName(clean(patch.given ?? patch.first_name), clean(patch.surname ?? patch.last_name));
    if (!name) throw new Error(tr("Le nom de la personne est obligatoire"));
    if ('first_name' in patch && !('given' in patch)) patch.given = patch.first_name;
    if ('last_name' in patch && !('surname' in patch)) patch.surname = patch.last_name;
    const id = uuid();
    tx(() => {
      db.prepare('INSERT INTO people (id, name) VALUES (?, ?)').run(id, name);
      const rest = { ...patch, name };
      delete rest.first_name; delete rest.last_name;
      applyPatch(id, rest);
    })();
    return getPerson(id);
  }

  function updatePerson(id, patch = {}) {
    mustPerson(id);
    tx(() => applyPatch(id, patch))();
    return getPerson(id);
  }

  const findByName = (name) =>
    db.prepare('SELECT id FROM people WHERE name = ? COLLATE NOCASE ORDER BY created_at, rowid').all(clean(name) || '').map((r) => r.id);

  /** Pour les anciens écrans qui manipulent des noms : réutilise la 1re personne portant ce nom, sinon en crée une. */
  function findOrCreateByName(name) {
    const n = clean(name);
    if (!n) throw new Error(tr("Le nom ne peut pas être vide"));
    const ids = findByName(n);
    return ids.length ? getPerson(ids[0]) : createPerson({ name: n });
  }

  function listPeople() {
    return db.prepare(`
      SELECT p.id, p.name, p.given AS first_name, p.surname AS last_name, p.gender,
             p.birth_date, p.death_date, p.notes, COALESCE(p.birth_from, p.birth_to) / 10000 AS birth_year, COALESCE(p.death_from, p.death_to) / 10000 AS death_year,
             (SELECT COUNT(*) FROM media_people mp WHERE mp.person_id = p.id AND mp.status = 'confirmed' AND mp.file_id NOT IN (${REPLACED})) AS photo_count
      FROM people p
      ORDER BY COALESCE(p.surname, p.name) COLLATE NOCASE, COALESCE(p.given, '') COLLATE NOCASE`).all();
  }

  const isInTree = (id) => !!db.prepare(`
    SELECT 1 WHERE EXISTS (SELECT 1 FROM parent_child WHERE parent_id = @id OR child_id = @id)
       OR EXISTS (SELECT 1 FROM unions WHERE a_id = @id OR b_id = @id)
       OR EXISTS (SELECT 1 FROM associations WHERE a_id = @id OR b_id = @id)`).get({ id });

  function deletePerson(id) {
    mustPerson(id);
    tx(() => {
      if (meta.get('root_person_id') === id) meta.del('root_person_id');
      db.prepare('DELETE FROM people WHERE id = ?').run(id);
    })();
  }

  // ─── Autres noms ────────────────────────────────────────────────────────────
  function addName(personId, { kind = 'alias', given, surname }) {
    mustPerson(personId);
    if (!clean(given) && !clean(surname)) throw new Error(tr("Nom vide"));
    const id = uuid();
    db.prepare('INSERT INTO person_names (id, person_id, kind, given, surname) VALUES (?,?,?,?,?)').run(id, personId, kind, clean(given), clean(surname));
    return id;
  }
  const listNames = (personId) => db.prepare('SELECT * FROM person_names WHERE person_id = ? ORDER BY rowid').all(personId);
  const removeName = (id) => db.prepare('DELETE FROM person_names WHERE id = ?').run(id);

  // ─── Relations ──────────────────────────────────────────────────────────────
  /** Vrai si `maybeAncestor` est un ancêtre (direct) de `person`. */
  function isAncestor(maybeAncestor, person) {
    return !!db.prepare(`
      WITH RECURSIVE anc(id) AS (
        SELECT parent_id FROM parent_child WHERE child_id = ?
        UNION
        SELECT pc.parent_id FROM parent_child pc JOIN anc ON pc.child_id = anc.id
      ) SELECT 1 FROM anc WHERE id = ? LIMIT 1`).get(person, maybeAncestor);
  }

  function addParent(parentId, childId, kind = 'biological') {
    if (parentId === childId) throw new Error(tr("Une personne ne peut pas être son propre parent"));
    mustPerson(parentId); mustPerson(childId);
    if (isAncestor(childId, parentId)) {
      throw new Error(tr("Relation impossible : une personne deviendrait son propre ancêtre"));
    }
    db.prepare('INSERT OR IGNORE INTO parent_child (parent_id, child_id, kind) VALUES (?,?,?)').run(parentId, childId, kind);
  }

  const ordered = (a, b) => (a < b ? [a, b] : [b, a]);

  function addUnion(aId, bId, { kind = 'marriage', start_date, end_date, place } = {}) {
    if (aId === bId) throw new Error(tr("Une personne ne peut pas être son propre conjoint"));
    mustPerson(aId); mustPerson(bId);
    const [a, b] = ordered(aId, bId);
    const existing = db.prepare('SELECT id FROM unions WHERE a_id = ? AND b_id = ?').get(a, b);
    if (existing) return existing.id;
    const id = uuid();
    const s = parseDate(start_date), e = parseDate(end_date);
    db.prepare(`INSERT INTO unions (id, a_id, b_id, kind, start_date, start_from, start_to, end_date, end_from, end_to, place_id)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, a, b, kind, s.text || null, s.from, s.to, e.text || null, e.from, e.to, placeId(place));
    return id;
  }

  function addSibling(aId, bId) {
    if (aId === bId) throw new Error(tr("Une personne ne peut pas être son propre frère/sa propre sœur"));
    mustPerson(aId); mustPerson(bId);
    const [a, b] = ordered(aId, bId);
    db.prepare("INSERT OR IGNORE INTO associations (a_id, b_id, kind) VALUES (?,?,'sibling')").run(a, b);
  }

  /** ref = { id } ou { name } (réutilise la personne du même nom, sinon la crée). */
  function resolveRef(ref) {
    if (ref && ref.id) return mustPerson(ref.id);
    return findOrCreateByName(ref && ref.name);
  }

  /** type : 'parent' (A est parent de B), 'child' (A est enfant de B), 'spouse', 'sibling'. */
  function addRelationship({ a, b, type }) {
    return tx(() => {
      const A = resolveRef(a), B = resolveRef(b);
      switch (type) {
        case 'parent': addParent(A.id, B.id); break;
        case 'child': addParent(B.id, A.id); break;
        case 'spouse': addUnion(A.id, B.id); break;
        case 'sibling': addSibling(A.id, B.id); break;
        default: throw new Error(tr("Type de relation inconnu : {0}", type));
      }
      return { a: A.id, b: B.id };
    })();
  }

  /**
   * Retire un lien. Mêmes types que addRelationship : 'parent' (A est parent de B), 'child' (A est enfant de B), 'spouse', 'sibling'.
   * Les personnes elles-mêmes ne sont jamais supprimées.
   */
  function removeRelationship({ a, b, type }) {
    const A = mustPerson(a.id), B = mustPerson(b.id);
    return tx(() => {
      let n = 0;
      switch (type) {
        case 'parent': n = db.prepare('DELETE FROM parent_child WHERE parent_id = ? AND child_id = ?').run(A.id, B.id).changes; break;
        case 'child': n = db.prepare('DELETE FROM parent_child WHERE parent_id = ? AND child_id = ?').run(B.id, A.id).changes; break;
        case 'spouse': { const [x, y] = ordered(A.id, B.id); n = db.prepare('DELETE FROM unions WHERE a_id = ? AND b_id = ?').run(x, y).changes; break; }
        case 'sibling': {
          const [x, y] = ordered(A.id, B.id);
          n = db.prepare("DELETE FROM associations WHERE a_id = ? AND b_id = ? AND kind = 'sibling'").run(x, y).changes;
          if (!n && db.prepare('SELECT 1 FROM parent_child p JOIN parent_child q ON q.parent_id = p.parent_id WHERE p.child_id = ? AND q.child_id = ?').get(A.id, B.id)) {
            throw new Error(tr("Ils sont frères et sœurs parce qu'ils ont un parent commun : retirez plutôt le lien avec ce parent."));
          }
          break;
        }
        default: throw new Error(tr("Type de relation inconnu : {0}", type));
      }
      if (!n) throw new Error(tr("Ce lien n'existe pas (ou plus)."));
      return { removed: n };
    })();
  }

  /** Inverse un lien de parenté (« A est le parent de B » devient « A est l'enfant de B ») ; impossible si cela crée un cycle. */
  function reverseRelationship({ a, b, type }) {
    if (type !== 'parent' && type !== 'child') throw new Error(tr("Seul un lien parent / enfant peut être inversé."));
    const A = mustPerson(a.id), B = mustPerson(b.id);
    return tx(() => {
      const [parent, child] = type === 'parent' ? [A.id, B.id] : [B.id, A.id];
      const row = db.prepare('SELECT kind FROM parent_child WHERE parent_id = ? AND child_id = ?').get(parent, child);
      if (!row) throw new Error(tr("Ce lien n'existe pas (ou plus)."));
      db.prepare('DELETE FROM parent_child WHERE parent_id = ? AND child_id = ?').run(parent, child);
      addParent(child, parent, row.kind);                // l'ancien enfant devient parent ; refuse un cycle (la transaction est alors annulée)
      return { parent: child, child: parent };
    })();
  }

  /** Retire une personne de l'arbre SANS la supprimer (ses photos et sa fiche restent). */
  function detachFromTree(id) {
    tx(() => {
      db.prepare('DELETE FROM parent_child WHERE parent_id = @id OR child_id = @id').run({ id });
      db.prepare('DELETE FROM unions WHERE a_id = @id OR b_id = @id').run({ id });
      db.prepare('DELETE FROM associations WHERE a_id = @id OR b_id = @id').run({ id });
      if (meta.get('root_person_id') === id) meta.del('root_person_id');
    })();
  }

  const setRoot = (id) => (id ? (mustPerson(id), meta.set('root_person_id', id)) : meta.del('root_person_id'));
  const getRoot = () => meta.get('root_person_id');

  // ─── Modèle d'arbre pour l'interface ───────────────────────────────────────
  /** Libellés uniques pour l'interface (qui désigne encore les gens par un texte). */
  function buildLabels(rows) {
    const byName = new Map();
    for (const r of rows) {
      const k = r.name.toLowerCase();
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(r);
    }
    const labels = new Map(), used = new Set();
    for (const group of byName.values()) {
      group.sort((x, y) => x.created_at - y.created_at || x.id.localeCompare(y.id));
      group.forEach((r, i) => {
        let label = r.name;
        if (group.length > 1) {
          const y = yearOf({ from: r.birth_from, to: r.birth_to });
          label = `${r.name} (${y ?? `n°${i + 1}`})`;
        }
        let candidate = label, n = 2;
        while (used.has(candidate)) candidate = `${label} #${n++}`;
        used.add(candidate);
        labels.set(r.id, candidate);
      });
    }
    return labels;
  }

  function loadTreeModel() {
    const pcs = db.prepare(CHILD_ORDER).all();
    const uns = db.prepare('SELECT id, a_id, b_id FROM unions').all();
    const sibs = db.prepare("SELECT a_id, b_id FROM associations WHERE kind = 'sibling'").all();
    const root = getRoot();
    const ids = new Set();
    pcs.forEach((r) => { ids.add(r.parent_id); ids.add(r.child_id); });
    uns.forEach((r) => { ids.add(r.a_id); ids.add(r.b_id); });
    sibs.forEach((r) => { ids.add(r.a_id); ids.add(r.b_id); });
    if (root) ids.add(root);

    // Les libellés se calculent sur TOUTES les personnes pour rester stables quand l'arbre change.
    const all = db.prepare('SELECT id, name, created_at, birth_from, birth_to FROM people').all();
    const labels = buildLabels(all);

    const details = {}, idByLabel = {};
    for (const id of ids) {
      const p = getPerson(id);
      if (!p) continue;
      const label = labels.get(id);
      idByLabel[label] = id;
      const d = { id, name: p.name };
      if (p.gender) d.gender = p.gender;
      if (p.birth_date) d.birthDate = p.birth_date;
      if (p.death_date) d.deathDate = p.death_date;
      // Année grégorienne calculée (une date républicaine ou hébraïque n'a pas son année en clair dans le texte saisi).
      if (p.birth_from != null || p.birth_to != null) d.birthYear = Math.floor((p.birth_from ?? p.birth_to) / 10000);
      if (p.death_from != null || p.death_to != null) d.deathYear = Math.floor((p.death_to ?? p.death_from) / 10000);
      if (p.birth_place) d.birthPlace = p.birth_place;
      if (p.death_place) d.deathPlace = p.death_place;
      if (p.notes) d.notes = p.notes;
      if (p.living != null) d.isAlive = !!p.living;
      if (p.profession) d.profession = p.profession;
      if (p.research_done) d.researchDone = true;
      if (p.dead_end) d.deadEnd = true;
      if (p.private) d.private = true;
      if (p.private_fields) d.privateFields = p.private_fields.split(',');
      if (p.birth_lat != null) d.birthLat = p.birth_lat;
      if (p.birth_lon != null) d.birthLon = p.birth_lon;
      if (p.death_lat != null) d.deathLat = p.death_lat;
      if (p.death_lon != null) d.deathLon = p.death_lon;
      details[label] = d;
    }
    const L = (id) => labels.get(id);
    for (const u of db.prepare('SELECT u.a_id, u.b_id, u.start_date, pl.name AS place FROM unions u LEFT JOIN places pl ON pl.id = u.place_id ORDER BY u.start_from IS NULL, u.start_from, u.rowid').all()) {
      for (const [me, other] of [[u.a_id, u.b_id], [u.b_id, u.a_id]]) { const d = details[L(me)]; if (d) (d.unions ||= []).push({ with: L(other), ...(u.start_date ? { date: u.start_date } : {}), ...(u.place ? { place: u.place } : {}) }); }
    }
    const relationships = [
      ...pcs.map((r) => ({ id: `pc:${r.parent_id}:${r.child_id}`, personA: L(r.parent_id), personB: L(r.child_id), relationshipType: 'parent', created: 0 })),
      ...uns.map((r) => ({ id: `un:${r.id}`, personA: L(r.a_id), personB: L(r.b_id), relationshipType: 'spouse', created: 0 })),
      ...sibs.map((r) => ({ id: `sb:${r.a_id}:${r.b_id}`, personA: L(r.a_id), personB: L(r.b_id), relationshipType: 'sibling', created: 0 })),
    ];
    return { details, idByLabel, relationships, rootPerson: root && labels.get(root) ? labels.get(root) : '' };
  }

  // ─── Reprise de l'ancien arbre (IndexedDB) ──────────────────────────────────
  const legacyStatus = () => ({ imported: meta.get('legacy_tree_imported') != null, at: meta.get('legacy_tree_imported') });

  /**
   * @param settings anciens réglages { familyRelationships, familyPeople, rootPerson }
   * Idempotent : ne fait rien si l'import a déjà eu lieu.
   */
  function importLegacyTree(settings = {}) {
    if (legacyStatus().imported) return { skipped: 'already-imported' };
    const report = { people: 0, relationships: 0, skipped: [] };
    tx(() => {
      const rels = Array.isArray(settings.familyRelationships) ? settings.familyRelationships : [];
      const people = settings.familyPeople && typeof settings.familyPeople === 'object' ? settings.familyPeople : {};
      const names = new Set();
      rels.forEach((r) => { if (clean(r.personA)) names.add(clean(r.personA)); if (clean(r.personB)) names.add(clean(r.personB)); });
      Object.keys(people).forEach((n) => clean(n) && names.add(clean(n)));

      const before = db.prepare('SELECT COUNT(*) AS n FROM people').get().n;
      const byName = new Map();
      for (const n of names) {
        const p = findOrCreateByName(n);
        byName.set(n, p.id);
        const d = people[n];
        if (d) {
          const patch = {};
          if (d.birthDate) patch.birth_date = d.birthDate;
          if (d.deathDate) patch.death_date = d.deathDate;
          if (d.birthPlace) { patch.birth_place = d.birthPlace; patch.birth_lat = d.birthLat; patch.birth_lon = d.birthLon; }
          if (d.deathPlace) { patch.death_place = d.deathPlace; patch.death_lat = d.deathLat; patch.death_lon = d.deathLon; }
          if (d.notes) patch.notes = d.notes;
          if (typeof d.isAlive === 'boolean') patch.living = d.isAlive;
          if (d.profession) patch.profession = d.profession;
          if (d.researchDone) patch.research_done = true;
          if (Object.keys(patch).length) applyPatch(p.id, patch);
        }
      }
      report.people = db.prepare('SELECT COUNT(*) AS n FROM people').get().n - before;

      for (const r of rels) {
        const a = byName.get(clean(r.personA)), b = byName.get(clean(r.personB));
        if (!a || !b) { report.skipped.push({ rel: r, reason: 'personne manquante' }); continue; }
        try {
          addRelationship({ a: { id: a }, b: { id: b }, type: r.relationshipType });
          report.relationships++;
        } catch (e) {
          report.skipped.push({ rel: { personA: r.personA, personB: r.personB, type: r.relationshipType }, reason: e.message });
        }
      }
      const root = clean(settings.rootPerson);
      if (root && byName.has(root)) meta.set('root_person_id', byName.get(root));
      meta.set('legacy_tree_imported', new Date().toISOString());
    })();
    return report;
  }

  // ─── Événements de vie ──────────────────────────────────────────────────────
  function listEvents(personId) {
    return db.prepare(`
      SELECT e.id, e.person_id, e.type AS event_type, e.date_text AS event_date, pl.name AS place_label, e.description, e.private
      FROM events e LEFT JOIN places pl ON pl.id = e.place_id
      WHERE e.person_id = ?
      ORDER BY e.date_from IS NULL, e.date_from, e.created_at, e.rowid`).all(personId);
  }

  function createEvent({ person_id, event_type, event_date, place_label, description, private: priv }) {
    mustPerson(person_id);
    const type = clean(event_type);
    if (!type) throw new Error(tr("Le type d'événement est obligatoire"));
    const d = parseDate(event_date), id = uuid();
    db.prepare(`INSERT INTO events (id, person_id, type, date_text, date_from, date_to, place_id, description, private)
                VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(id, person_id, type, d.text || null, d.from, d.to, placeId(place_label), clean(description), priv ? 1 : 0);
    return getEvent(id);
  }

  const getEvent = (id) => db.prepare(`
    SELECT e.id, e.person_id, e.type AS event_type, e.date_text AS event_date, pl.name AS place_label, e.description, e.private
    FROM events e LEFT JOIN places pl ON pl.id = e.place_id WHERE e.id = ?`).get(id) || null;

  function updateEvent(id, patch = {}) {
    if (!getEvent(id)) throw new Error(tr("Événement introuvable"));
    const sets = [], vals = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
    if (has('event_type')) {
      const t = clean(patch.event_type);
      if (!t) throw new Error(tr("Le type d'événement est obligatoire"));
      sets.push('type = ?'); vals.push(t);
    }
    if (has('event_date')) {
      const d = parseDate(patch.event_date);
      sets.push('date_text = ?', 'date_from = ?', 'date_to = ?'); vals.push(d.text || null, d.from, d.to);
    }
    if (has('place_label')) { sets.push('place_id = ?'); vals.push(placeId(patch.place_label)); }
    if (has('description')) { sets.push('description = ?'); vals.push(clean(patch.description)); }
    if (has('private')) { sets.push('private = ?'); vals.push(patch.private ? 1 : 0); }
    if (sets.length) db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    return getEvent(id);
  }

  const deleteEvent = (id) => db.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0;

  // ─── Unions d'une personne ──────────────────────────────────────────────────
  function listUnionsFor(personId) {
    return db.prepare(`
      SELECT u.id, u.kind, u.start_date, u.end_date, pl.name AS place, u.private,
             CASE WHEN u.a_id = @id THEN u.b_id ELSE u.a_id END AS partner_id,
             p.name AS partner_name
      FROM unions u
      JOIN people p ON p.id = CASE WHEN u.a_id = @id THEN u.b_id ELSE u.a_id END
      LEFT JOIN places pl ON pl.id = u.place_id
      WHERE u.a_id = @id OR u.b_id = @id
      ORDER BY u.start_from IS NULL, u.start_from, u.rowid`).all({ id: personId });
  }

  function updateUnion(id, patch = {}) {
    if (!db.prepare('SELECT 1 FROM unions WHERE id = ?').get(id)) throw new Error(tr("Union introuvable"));
    const sets = [], vals = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
    if (has('kind')) {
      const k = clean(patch.kind) || 'marriage';
      sets.push('kind = ?'); vals.push(k);
    }
    for (const w of ['start', 'end']) {
      if (has(`${w}_date`)) {
        const d = parseDate(patch[`${w}_date`]);
        sets.push(`${w}_date = ?`, `${w}_from = ?`, `${w}_to = ?`); vals.push(d.text || null, d.from, d.to);
      }
    }
    if (has('place')) { sets.push('place_id = ?'); vals.push(placeId(patch.place)); }
    if (has('note')) { sets.push('note = ?'); vals.push(clean(patch.note)); }
    if (has('private')) { sets.push('private = ?'); vals.push(patch.private ? 1 : 0); }
    if (sets.length) db.prepare(`UPDATE unions SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  }

  const removeUnion = (id) => db.prepare('DELETE FROM unions WHERE id = ?').run(id).changes > 0;

  // ─── Liens photo ↔ personne ─────────────────────────────────────────────────
  /** Remplace les personnes CONFIRMÉES d'une photo (ancien comportement par noms). */
  function setFilePeople(fileId, names) {
    const wanted = [...new Set((names || []).map(clean).filter(Boolean))];
    tx(() => {
      // Homonymes : celui qui est déjà sur la photo le reste ; le nom seul ne suffirait pas à le distinguer.
      const here = db.prepare("SELECT p.id FROM media_people mp JOIN people p ON p.id = mp.person_id WHERE mp.file_id = ? AND mp.status = 'confirmed' AND p.name = ? COLLATE NOCASE");
      const ids = wanted.flatMap((n) => { const linked = here.all(fileId, n).map((r) => r.id); return linked.length ? linked : [findOrCreateByName(n).id]; });
      const keep = new Set(ids);
      for (const r of db.prepare("SELECT person_id FROM media_people WHERE file_id = ? AND status = 'confirmed'").all(fileId)) {
        if (!keep.has(r.person_id)) db.prepare('DELETE FROM media_people WHERE file_id = ? AND person_id = ?').run(fileId, r.person_id);
      }
      for (const pid of ids) linkFile({ file_id: fileId, person_id: pid, status: 'confirmed' });
    })();
  }

  /** Action explicite de l'utilisateur : écrase l'état précédent du lien. */
  function linkFile({ file_id, person_id, status = 'confirmed', confidence = 100, reason = null, region = null }) {
    if (!['confirmed', 'suggested', 'rejected'].includes(status)) throw new Error(tr("Statut de lien invalide"));
    mustPerson(person_id);
    db.prepare(`INSERT INTO media_people (file_id, person_id, status, confidence, reason, region)
                VALUES (?,?,?,?,?,?)
                ON CONFLICT(file_id, person_id) DO UPDATE SET status = excluded.status, confidence = excluded.confidence,
                  reason = COALESCE(excluded.reason, reason), region = COALESCE(excluded.region, region)`)
      .run(file_id, person_id, status, confidence, reason, region ? JSON.stringify(region) : null);
  }

  /** Proposition automatique ou manuelle : ne rétrograde jamais un lien confirmé et ne ressuscite pas un rejet. */
  function suggest({ file_id, person_id, reason = null, score = 50 }) {
    mustPerson(person_id);
    db.prepare(`INSERT INTO media_people (file_id, person_id, status, confidence, reason) VALUES (?,?,'suggested',?,?)
                ON CONFLICT(file_id, person_id) DO UPDATE SET confidence = excluded.confidence, reason = excluded.reason
                WHERE media_people.status = 'suggested'`)
      .run(file_id, person_id, score, reason);
  }

  const suggestionKey = (fileId, personId) => `${fileId}:${personId}`;
  function parseKey(key) {
    const [f, ...rest] = String(key).split(':');
    const file = Number(f), person = rest.join(':');
    if (!Number.isSafeInteger(file) || !person) throw new Error(tr("Identifiant de suggestion invalide"));
    return { file, person };
  }

  function listSuggestions() {
    return db.prepare(`
      SELECT mp.file_id, mp.person_id, mp.reason, mp.confidence AS score, f.name AS file_name, p.name AS person_name
      FROM media_people mp JOIN afiles f ON f.id = mp.file_id JOIN people p ON p.id = mp.person_id
      WHERE mp.status = 'suggested' ORDER BY mp.confidence DESC, mp.created_at`).all()
      .map((r) => ({ id: suggestionKey(r.file_id, r.person_id), ...r, status: 'pending' }));
  }

  function reviewSuggestion(key, decision) {
    const { file, person } = parseKey(key);
    const res = decision === 'accepted'
      ? db.prepare("UPDATE media_people SET status = 'confirmed', confidence = 100 WHERE file_id = ? AND person_id = ? AND status = 'suggested'").run(file, person)
      : db.prepare("UPDATE media_people SET status = 'rejected' WHERE file_id = ? AND person_id = ? AND status = 'suggested'").run(file, person);
    if (!res.changes) throw new Error(tr("Suggestion introuvable ou déjà traitée"));
  }

  function listFilesWithLinks({ limit = 50, offset = 0 } = {}) {
    return db.prepare(`
      SELECT f.id, f.name, f.path, f.taken_date,
             (SELECT p.name FROM media_people mp JOIN people p ON p.id = mp.person_id
              WHERE mp.file_id = f.id AND mp.status = 'confirmed' ORDER BY mp.created_at LIMIT 1) AS linked_person_name
      FROM afiles f WHERE COALESCE(f.file_type, '') <> 'pdf' ORDER BY f.taken_date DESC LIMIT ? OFFSET ?`).all(limit, offset);
  }

  const countPeople = () => db.prepare('SELECT COUNT(*) AS n FROM people').get().n;

  // ─── Exports ────────────────────────────────────────────────────────────────
  /** Export complet et lisible (sauvegarde / interopérabilité). Les photos sont référencées par chemin. */
  function exportJson() {
    const all = (sql) => db.prepare(sql).all();
    return {
      format: 'photowave-genealogy',
      version: 1,
      exported_at: new Date().toISOString(),
      root_person_id: getRoot(),
      places: all('SELECT * FROM places'),
      people: all('SELECT * FROM people ORDER BY created_at, rowid'),
      names: all('SELECT * FROM person_names'),
      parent_child: all('SELECT * FROM parent_child'),
      unions: all('SELECT * FROM unions'),
      associations: all('SELECT * FROM associations'),
      events: all('SELECT * FROM events'),
      media_people: all(`SELECT f.path AS file_path, f.sha256 AS file_sha256, mp.person_id, mp.status, mp.confidence, mp.reason, mp.region
                         FROM media_people mp JOIN afiles f ON f.id = mp.file_id`),
    };
  }

  // ─── Export GEDCOM : portée (arbre entier ou branche), personnes vivantes, version ─────────────────
  const LIVING_YEARS = 110;
  /**
   * Une personne est « vivante » si elle est déclarée telle, ou si, sans date de décès, elle est née depuis moins de 110 ans.
   * Sans date de naissance ni de décès, on ne peut pas savoir : elle est comptée à part (« statut inconnu »).
   */
  function livingStatus(p, nowYear) {
    if (p.living === 1) return 'living';
    if (p.living === 0 || p.death_date || p.death_from != null || p.death_to != null) return 'dead';
    const by = p.birth_from != null ? Math.floor(p.birth_from / 10000) : p.birth_to != null ? Math.floor(p.birth_to / 10000) : null;
    if (by == null) return 'unknown';
    return nowYear - by < LIVING_YEARS ? 'living' : 'dead';
  }

  /** Identifiants retenus pour une branche : ascendants, descendants (avec leurs conjoints), ou les deux. */
  function branchIds(branch) {
    const { rootId, mode = 'both', generations = null } = branch;
    mustPerson(rootId);
    const limit = Number.isInteger(generations) && generations > 0 ? generations : Infinity;
    const parentsOf = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?');
    const childrenOf = db.prepare('SELECT child_id FROM parent_child WHERE parent_id = ?');
    const partnersOf = db.prepare('SELECT CASE WHEN a_id = ? THEN b_id ELSE a_id END AS id FROM unions WHERE a_id = ? OR b_id = ?');
    const coParents = db.prepare('SELECT DISTINCT other.parent_id AS id FROM parent_child mine JOIN parent_child other ON other.child_id = mine.child_id AND other.parent_id <> mine.parent_id WHERE mine.parent_id = ?');
    const ids = new Set([rootId]);
    const walk = (start, next) => {
      let layer = [start];
      for (let g = 0; g < limit && layer.length; g++) {
        const nextLayer = [];
        for (const id of layer) for (const r of next(id)) if (!ids.has(r)) { ids.add(r); nextLayer.push(r); }
        layer = nextLayer;
      }
    };
    if (mode === 'ancestors' || mode === 'both') walk(rootId, (id) => parentsOf.all(id).map((r) => r.parent_id));
    if (mode === 'descendants' || mode === 'both') {
      const desc = new Set([rootId]);
      let layer = [rootId];
      for (let g = 0; g < limit && layer.length; g++) {
        const nextLayer = [];
        for (const id of layer) for (const r of childrenOf.all(id)) if (!desc.has(r.child_id)) { desc.add(r.child_id); nextLayer.push(r.child_id); }
        layer = nextLayer;
      }
      desc.forEach((id) => ids.add(id));
      // Conjoints et autres parents des descendants : pour que les familles soient complètes (sans leurs propres ancêtres).
      for (const id of desc) { for (const r of partnersOf.all(id, id, id)) ids.add(r.id); for (const r of coParents.all(id)) ids.add(r.id); }
    }
    return ids;
  }

  /** Export GEDCOM (5.5.1 par défaut, ou 7.0) : lu par Geneanet, Heredis, Gramps, Ancestry… */
  function exportGedcom(opts = {}) { return exportGedcomReport(opts).text; }

  /**
   * @param opts.version  5 (GEDCOM 5.5.1, défaut) ou 7 (GEDCOM 7.0)
   * @param opts.branch   { rootId, mode:'ancestors'|'descendants'|'both', generations } ; absent = tout l'arbre
   * @param opts.living   'keep' (défaut) | 'mask' (nom « Privé », rien d'autre, marqué privé) | 'hide' (exclues du fichier)
   * @param opts.media    photos à joindre (gedcomMedia.exportList), déjà copiées à côté du fichier
   * @returns { text, stats:{ people, hiddenLiving, maskedLiving, unknownStatus }, shown, livingIds } ; `shown` = personnes exportées non masquées
   */
  function exportGedcomReport({ version = 5, branch = null, living = 'keep', media = [], now = new Date() } = {}) {
    if (!['keep', 'mask', 'hide'].includes(living)) throw new Error(tr("Option « personnes vivantes » inconnue"));
    const v7 = version === 7;
    const nowYear = now.getFullYear();
    const everyone = db.prepare(`${PERSON_SELECT} ORDER BY p.created_at, p.rowid`).all();
    const wanted = branch ? branchIds(branch) : null;
    const stats = { people: 0, hiddenLiving: 0, maskedLiving: 0, unknownStatus: 0, maskedPrivate: 0 };
    const masked = new Set(), livingIds = new Set();
    const people = [];
    for (const p of everyone) {
      const status = livingStatus(p, nowYear);
      if (status === 'living') livingIds.add(p.id);
      if (wanted && !wanted.has(p.id)) continue;
      if (status === 'unknown') stats.unknownStatus++;
      if (status === 'living' && living === 'hide') { stats.hiddenLiving++; continue; }
      if (status === 'living' && living === 'mask') { masked.add(p.id); stats.maskedLiving++; }
      else if (p.private === 2) { masked.add(p.id); stats.maskedPrivate++; }         // fiche privée, vue par publicDb.cjs
      people.push(p);
    }
    stats.people = people.length;
    const idx = new Map(people.map((p, i) => [p.id, i + 1]));
    const pcs = db.prepare(CHILD_ORDER).all().filter((r) => idx.has(r.parent_id) && idx.has(r.child_id));
    const uns = db.prepare('SELECT * FROM unions').all().filter((u) => idx.has(u.a_id) && idx.has(u.b_id));

    // Familles : chaque union, puis chaque ensemble de parents ayant des enfants.
    const fams = new Map();
    const famFor = (parents) => {
      const key = [...parents].sort().join('|');
      if (!fams.has(key)) fams.set(key, { parents: [...parents].sort(), children: [], union: null });
      return fams.get(key);
    };
    uns.forEach((u) => { famFor([u.a_id, u.b_id]).union = u; });
    const parentsOf = new Map();
    pcs.forEach((r) => { if (!parentsOf.has(r.child_id)) parentsOf.set(r.child_id, []); parentsOf.get(r.child_id).push(r.parent_id); });
    for (const [child, parents] of parentsOf) famFor(parents).children.push(child);
    const famList = [...fams.values()];
    const famIndex = new Map(famList.map((f, i) => [f, i + 1]));

    const out = [];
    // GEDCOM : lignes limitées en longueur (CONC) et sauts de ligne (CONT).
    const line = (level, tag, value) => {
      const v = value == null ? '' : String(value);
      const parts = v.split(/\r\n|\r|\n/);
      parts.forEach((part, i) => {
        const chunks = part.match(/[\s\S]{1,240}/g) || [''];
        chunks.forEach((chunk, j) => {
          if (i === 0 && j === 0) out.push(`${level} ${tag}${chunk ? ' ' + chunk : ''}`);
          else out.push(`${level + 1} ${j === 0 ? 'CONT' : 'CONC'}${chunk ? ' ' + chunk : ''}`);
        });
      });
    };
    const placeLines = (level, name, lat, lon) => {
      if (!name) return;
      line(level, 'PLAC', name);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        line(level + 1, 'MAP');
        line(level + 2, 'LATI', `${lat < 0 ? 'S' : 'N'}${Math.abs(lat)}`);
        line(level + 2, 'LONG', `${lon < 0 ? 'W' : 'E'}${Math.abs(lon)}`);
      }
    };
    const dateLines = (level, text) => {
      if (!text) return;
      const g = toGedcom(text, { version });
      line(level, 'DATE', g || `(${text})`);
    };

    line(0, 'HEAD'); line(1, 'GEDC');
    if (v7) line(2, 'VERS', '7.0'); else { line(2, 'VERS', '5.5.1'); line(2, 'FORM', 'LINEAGE-LINKED'); }
    line(1, 'SOUR', 'PhotoWave Nexus');
    if (!v7) line(1, 'CHAR', 'UTF-8');
    // Sources : enregistrements @S…@ puis citations (SOUR + PAGE + QUAY) sous la personne, l'événement ou l'union.
    const srcRows = api.listSources();
    const srcIdx = new Map(srcRows.map((s, i) => [s.id, i + 1]));
    const cite = (level, type, id) => {
      for (const c of api.listCitations(type, id)) {
        if (!srcIdx.has(c.source_id)) continue;
        line(level, 'SOUR', `@S${srcIdx.get(c.source_id)}@`);
        if (c.page) line(level + 1, 'PAGE', c.page);
        line(level + 1, 'QUAY', c.quality);
        if (c.note) line(level + 1, 'NOTE', c.note);
      }
    };
    const ROLE7 = { 'témoin': 'WITN', parrain: 'GODP', marraine: 'GODP', 'père': 'FATH', 'mère': 'MOTH', conjoint: 'SPOU', witness: 'WITN', godfather: 'GODP', godmother: 'GODP', father: 'FATH', mother: 'MOTH', spouse: 'SPOU' };
    // Base complète (« Inclure ce qui est privé ») : chaque information privée garde sa marque dans le fichier.
    const priv = (level, on) => { if (on) line(level, 'RESN', v7 ? 'CONFIDENTIAL' : 'confidential'); };
    for (const p of people) {
      line(0, `@I${idx.get(p.id)}@ INDI`);
      if (masked.has(p.id)) {                    // personne vivante masquée : structure familiale conservée, rien de personnel
        line(1, 'NAME', tr("Privé //"));
        const sx = normalizeSex(p.gender);
        if (sx !== 'U') line(1, 'SEX', sx);
        line(1, 'RESN', v7 ? 'PRIVACY' : 'privacy');
        famList.forEach((f) => {
          if (f.parents.includes(p.id)) line(1, 'FAMS', `@F${famIndex.get(f)}@`);
          if (f.children.includes(p.id)) line(1, 'FAMC', `@F${famIndex.get(f)}@`);
        });
        continue;
      }
      const secret = new Set((p.private_fields || '').split(','));
      line(1, 'NAME', `${p.given || p.name} /${p.surname || ''}/`);
      for (const n of listNames(p.id)) {
        line(1, 'NAME', `${n.given || ''} /${n.surname || ''}/`);
        if (n.kind) line(2, 'TYPE', n.kind);
      }
      const sex = normalizeSex(p.gender);
      if (sex !== 'U') line(1, 'SEX', sex);
      priv(1, p.private);
      cite(1, 'person', p.id);
      if (p.birth_date || p.birth_place || p.birth_note) { line(1, 'BIRT'); dateLines(2, p.birth_date); placeLines(2, p.birth_place, p.birth_lat, p.birth_lon); if (p.birth_note) line(2, 'NOTE', p.birth_note); priv(2, secret.has('birth')); }
      if (p.death_date || p.death_place || p.death_note) { line(1, 'DEAT'); dateLines(2, p.death_date); placeLines(2, p.death_place, p.death_lat, p.death_lon); if (p.death_note) line(2, 'NOTE', p.death_note); priv(2, secret.has('death')); }
      if (p.profession) { line(1, 'OCCU', p.profession); priv(2, secret.has('profession')); }
      for (const cf of api.listCustomFields(p.id)) { line(1, 'FACT', cf.value); line(2, 'TYPE', cf.label); priv(2, cf.private); }
      for (const e of listEvents(p.id)) {
        const native = NATIVE_EVENT_TAG[e.event_type];
        if (native) line(1, native); else { line(1, 'EVEN'); line(2, 'TYPE', e.event_type); }
        dateLines(2, e.event_date); if (e.place_label) line(2, 'PLAC', e.place_label);
        if (e.description) line(2, 'NOTE', e.description);
        priv(2, e.private);
        cite(2, 'event', e.id);
        for (const w of api.listEventPeople(e.id)) {
          if (!idx.has(w.person_id) || masked.has(w.person_id)) continue;
          line(2, 'ASSO', `@I${idx.get(w.person_id)}@`);
          if (v7) { const code = ROLE7[w.role.toLowerCase()]; line(3, 'ROLE', code || 'OTHER'); if (!code) line(4, 'PHRASE', w.role); } else line(3, 'RELA', w.role);
        }
      }
      if (p.notes) { line(1, 'NOTE', p.notes); if (secret.has('notes')) line(2, '_PRIV', 'Y'); }      // RESN n'est pas permis sous une note
      // La première photo sert de portrait dans la plupart des logiciels : on commence par celles où le visage est reconnu.
      media.map((m, i) => [m, i + 1]).filter(([m]) => m.people.has(p.id)).sort(([a], [b]) => (a.act - b.act) || (b.people.get(p.id) - a.people.get(p.id)))
        .forEach(([, n]) => line(1, 'OBJE', `@M${n}@`));
      famList.forEach((f) => {
        if (f.parents.includes(p.id)) line(1, 'FAMS', `@F${famIndex.get(f)}@`);
        if (f.children.includes(p.id)) line(1, 'FAMC', `@F${famIndex.get(f)}@`);
      });
    }
    famList.forEach((f) => {
      line(0, `@F${famIndex.get(f)}@ FAM`);
      const byId = new Map(people.map((p) => [p.id, p]));
      const ps = f.parents.map((id) => byId.get(id)).filter(Boolean);
      let husb = ps.find((p) => normalizeSex(p.gender) === 'M');
      let wife = ps.find((p) => normalizeSex(p.gender) === 'F' && p !== husb);
      const rest = ps.filter((p) => p !== husb && p !== wife);
      if (!husb) husb = rest.shift();
      if (!wife) wife = rest.shift();
      if (husb) line(1, 'HUSB', `@I${idx.get(husb.id)}@`);
      if (wife) line(1, 'WIFE', `@I${idx.get(wife.id)}@`);
      f.children.forEach((c) => line(1, 'CHIL', `@I${idx.get(c)}@`));
      const hasMasked = f.parents.some((id) => masked.has(id));     // l'union d'une personne vivante masquée ne dit rien d'elle
      if (f.union && f.union.kind === 'marriage' && !hasMasked) {
        line(1, 'MARR'); dateLines(2, f.union.start_date);
        const pl = f.union.place_id ? db.prepare('SELECT name FROM places WHERE id = ?').get(f.union.place_id) : null;
        if (pl) line(2, 'PLAC', pl.name);
        if (f.union.note) line(2, 'NOTE', f.union.note);
        priv(2, f.union.private);
        cite(2, 'union', f.union.id);
      }
      if (f.union && f.union.end_date && !hasMasked) { line(1, 'DIV'); dateLines(2, f.union.end_date); priv(2, f.union.private); }
    });
    srcRows.forEach((s) => {
      line(0, `@S${srcIdx.get(s.id)}@ SOUR`);
      line(1, 'TITL', s.title);
      if (s.author) line(1, 'AUTH', s.author);
      if (s.reference) line(1, 'PUBL', s.reference);
      if (s.notes) line(1, 'NOTE', s.notes);
    });
    media.forEach((m, i) => {
      line(0, `@M${i + 1}@ OBJE`);
      out.push(`1 FILE ${v7 ? encodeURI(m.rel) : m.rel}`);          // jamais coupé en plusieurs lignes : c'est un chemin
      line(2, 'FORM', v7 ? m.mime : m.ext.replace('jpeg', 'jpg').replace('tiff', 'tif'));
      if (m.act) line(3, v7 ? 'MEDI' : 'TYPE', v7 ? 'MANUSCRIPT' : 'manuscript');
      line(2, 'TITL', m.title);
      if (m.date) line(1, '_DATE', toGedcom(m.date, { version }) || `(${m.date})`);
      if (m.note) line(1, 'NOTE', m.note);
    });
    line(0, 'TRLR');
    return { text: out.join('\n') + '\n', stats, shown: new Set(people.filter((p) => !masked.has(p.id)).map((p) => p.id)), livingIds };
  }

  const importGedcom = (buffer, opts) => require('./gedcomImport.cjs').importGedcom(api, db, buffer, opts);
  const previewGedcom = (buffer) => require('./gedcomImport.cjs').previewGedcom(db, buffer);
  const importedPeople = (buffer) => require('./gedcomImport.cjs').importedPeople(db, buffer);

  const api = {
    meta, placeId,
    getPerson, createPerson, updatePerson, deletePerson, listPeople, findByName, findOrCreateByName, isInTree, countPeople,
    addName, listNames, removeName,
    addParent, addUnion, addSibling, addRelationship, removeRelationship, reverseRelationship, detachFromTree, isAncestor,
    setRoot, getRoot, loadTreeModel,
    legacyStatus, importLegacyTree,
    listEvents, createEvent, updateEvent, deleteEvent, listUnionsFor, updateUnion, removeUnion,
    setFilePeople, linkFile, suggest, listSuggestions, reviewSuggestion, listFilesWithLinks,
    exportJson, exportGedcom, exportGedcomReport, importGedcom, previewGedcom, importedPeople, livingStatus, branchIds,
  };
  Object.assign(api, require('./genealogyReview.cjs')(db, api, { tx }));
  Object.assign(api, require('./genealogyTools.cjs')(db, api, { tx }));
  Object.assign(api, require('./genealogySources.cjs')(db, api, { tx }));
  Object.assign(api, require('./genealogyExtras.cjs')(db, api, { tx }));
  Object.assign(api, require('./genealogyAdvanced.cjs')(db, api, { tx }));
  Object.assign(api, require('./genealogyDocuments.cjs')(db, api, {}));
  Object.assign(api, require('./genealogyFacts.cjs')(db, api, { tx }));
  api.listEvents = api.listEventsShared;      // les événements d'une personne comprennent ceux où elle est témoin
  return api;
}

module.exports = createGenealogy;
module.exports.normalizeSex = normalizeSex;
module.exports.splitName = splitName;
