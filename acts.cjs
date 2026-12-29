// Actes et documents numérisés présents parmi les photos (acte de naissance, registre, livret de famille, capture d'écran d'archives…).
// Les classer comme actes les retire du fil de photos sans toucher au fichier, les joint à la fiche des personnes citées
// et leur donne un nom d'acte (voir photoRename.cjs). C'est toujours l'utilisateur qui décide ; PhotoWave se contente de proposer.
const { tr } = require('./i18n.cjs');
const { parseDate } = require('./fuzzyDate.cjs');

const actLabels = () => ({
  birth: tr("Acte de naissance"), baptism: tr("Acte de baptême"), marriage: tr("Acte de mariage"), contract: tr("Contrat de mariage"),
  death: tr("Acte de décès"), burial: tr("Acte d'inhumation"), census: tr("Recensement"), military: tr("Document militaire"),
  'family-book': tr("Livret de famille"), other: tr("Autre document"),
});
const TWO = new Set(['marriage', 'contract', 'family-book']);
const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const clean = (v, max = 120) => { const t = String(v ?? '').trim().slice(0, max); return t || null; };

/** Conditions SQL (alias f) : les photos sans les actes, les actes seulement, ceux à compléter, ou les fichiers qui y ressemblent. */
const UNSORTED = 'f.id NOT IN (SELECT file_id FROM acts)';
// Un PDF n'est jamais une photo : tant qu'il n'est pas classé, il n'apparaît que dans les propositions.
// Une photo retouchée prend la place de son original, sauf si quelqu'un a disparu au recadrage : les deux restent alors visibles.
const REPLACED = `SELECT e.edited_from FROM afiles e WHERE e.edited_from IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM media_people m WHERE m.file_id = e.edited_from AND m.status = 'confirmed' AND m.person_id NOT IN (SELECT person_id FROM media_people WHERE file_id = e.id AND status = 'confirmed'))`;
const NOT_REPLACED = `f.id NOT IN (${REPLACED})`;
const NOT_ACT = `${UNSORTED} AND COALESCE(f.file_type, '') <> 'pdf' AND ${NOT_REPLACED}`;
// Fichiers ajoutés un par un, hors des dossiers de la bibliothèque : ils sont rattachés à ce dossier interne, jamais affiché ni analysé.
const LOOSE = '#documents';
const like = (col, words) => words.map((w) => `${col} LIKE '%${w}%'`).join(' OR ');
// Dossiers à l'intérieur de la photothèque seulement (et le nom du dossier ajouté) : ce qu'il y a au-dessus n'indique rien.
const INSIDE = "(SELECT al.name || '/' || substr(f.path, length(al.path) + 1) FROM albums al WHERE al.id = f.album_id)";
const WHERE = {
  photos: NOT_ACT,
  all: `(COALESCE(f.file_type, '') <> 'pdf' OR NOT (${UNSORTED}))`,
  acts: `f.id IN (SELECT file_id FROM acts) AND ${NOT_REPLACED}`,
  todo: `f.id IN (SELECT a.file_id FROM acts a WHERE a.type IS NULL OR NOT EXISTS (SELECT 1 FROM act_people ap WHERE ap.file_id = a.file_id AND ap.main = 1)) AND ${NOT_REPLACED}`,
  suggest: `${UNSORTED} AND f.act_refused = 0 AND (f.file_type = 'pdf' OR f.path IN (SELECT path FROM documents)
    OR (NOT EXISTS (SELECT 1 FROM faces x WHERE x.file_id = f.id) AND (${like(INSIDE, ['acte', 'registre', 'recensement', 'etat civil', 'état civil', 'etat_civil', 'etat-civil'])}
      OR ${like('f.name', ['naissance', 'décès', 'deces', 'matricule', 'livret', 'screenshot', 'capture'])})))`,
};
const whereFor = (mode) => WHERE[Object.prototype.hasOwnProperty.call(WHERE, mode) ? mode : 'photos'];

function createActs(db, gen) {
  const must = (ok, msg) => { if (!ok) throw new Error(msg); };
  // linked : la personne a une place dans l'arbre, donc une fiche à ouvrir ; acts : nombre d'actes où elle est citée.
  const peopleOf = db.prepare(`SELECT ap.person_id AS id, p.name, ap.main, ap.role,
                                 (EXISTS (SELECT 1 FROM parent_child pc WHERE pc.parent_id = p.id OR pc.child_id = p.id) OR EXISTS (SELECT 1 FROM unions u WHERE u.a_id = p.id OR u.b_id = p.id)) AS linked,
                                 (SELECT COUNT(*) FROM act_people z WHERE z.person_id = p.id) AS acts FROM act_people ap JOIN people p ON p.id = ap.person_id
                               WHERE ap.file_id = ? ORDER BY ap.main DESC, ap.position`);

  function get(fileId) {
    const a = db.prepare('SELECT file_id, type, title, date_text, place FROM acts WHERE file_id = ?').get(fileId);
    if (!a) return null;
    const people = peopleOf.all(fileId).map((p) => ({ ...p, linked: !!p.linked }));
    const mains = people.filter((p) => p.main).map((p) => p.id);
    return { ...a, tree: a.type ? known(a.type, mains) : { date: null, place: null }, people: people.filter((p) => p.main), others: people.filter((p) => !p.main) };
  }

  /** Date et lieu déjà connus de l'arbre pour ce type d'acte : sert de repli, sans rien recopier. */
  function known(type, ids) {
    const [a, b] = ids;
    const none = { date: null, place: null };
    if (!a) return none;
    const event = (types) => db.prepare(`SELECT e.date_text AS date, pl.name AS place FROM events e LEFT JOIN places pl ON pl.id = e.place_id
      WHERE e.person_id = ? AND e.type IN (${types.map(() => '?').join(',')}) ORDER BY e.date_from IS NULL, e.date_from LIMIT 1`).get(a, ...types) || none;
    if (type === 'birth' || type === 'death') {
      return db.prepare(`SELECT p.${type}_date AS date, pl.name AS place FROM people p LEFT JOIN places pl ON pl.id = p.${type}_place_id WHERE p.id = ?`).get(a) || none;
    }
    if (type === 'baptism') return event(['baptism', 'christening']);
    if (type === 'burial') return event(['burial', 'cremation']);
    if (type === 'marriage' || type === 'contract') {
      const rows = db.prepare(`SELECT u.start_date AS date, pl.name AS place, u.a_id, u.b_id FROM unions u LEFT JOIN places pl ON pl.id = u.place_id WHERE u.a_id = @a OR u.b_id = @a`).all({ a })
        .filter((u) => !b || u.a_id === b || u.b_id === b);
      return rows.length === 1 ? { date: rows[0].date, place: rows[0].place } : none;
    }
    return none;
  }

  /** Complète l'arbre avec ce que dit l'acte, sans jamais remplacer une information existante. */
  function completeTree(type, ids, date, place) {
    const [a, b] = ids;
    if (type === 'birth' || type === 'death') {
      const have = known(type, [a]);
      const patch = { ...(date && !have.date ? { [`${type}_date`]: date } : {}), ...(place && !have.place ? { [`${type}_place`]: place } : {}) };
      if (Object.keys(patch).length) gen.updatePerson(a, patch);
    } else if (type === 'marriage' && a && b) {
      const id = gen.addUnion(a, b);
      const have = known(type, [a, b]);
      const patch = { ...(date && !have.date ? { start_date: date } : {}), ...(place && !have.place ? { place } : {}) };
      if (Object.keys(patch).length) gen.updateUnion(id, patch);
    }
  }

  function dropDocuments(fileId) {
    let ids = [];
    try { ids = JSON.parse(db.prepare('SELECT doc_ids FROM acts WHERE file_id = ?').get(fileId)?.doc_ids || '[]'); } catch { /* rien à retirer */ }
    for (const id of ids) gen.removeDocument(id);
  }
  function refreshTotals() {
    db.prepare(`UPDATE albums SET total = (SELECT COUNT(*) FROM afiles f WHERE f.album_id = albums.id AND ${NOT_ACT})`).run();
  }

  /** Met de côté des fichiers parmi les actes. Ceux qui y sont déjà gardent leurs informations. */
  const setAside = (fileIds) => db.transaction(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO acts (file_id) SELECT id FROM afiles WHERE id = ?');
    const n = fileIds.reduce((k, id) => k + ins.run(id).changes, 0);
    refreshTotals();
    return n;
  })();

  /** Décrit un acte (ou plusieurs pages d'un même acte) et le joint à la fiche de chaque personne citée. */
  function save({ fileIds, type, title, date, place, people = [], others = [], complete = true }) {
    const labels = actLabels();
    must(Object.prototype.hasOwnProperty.call(labels, type), tr("Type d'acte inconnu"));
    const text = clean(date, 80), where = clean(place), name = type === 'other' ? clean(title, 60) : null;
    if (text) must(parseDate(text).from != null || parseDate(text).to != null, tr("Date non comprise. Exemples : 1941, vers 1950, juin 1962, 12/06/1987"));
    const mains = [...new Set(people)].slice(0, TWO.has(type) ? 2 : 1);
    const cited = others.filter((o, i, all) => o && o.id && !mains.includes(o.id) && all.findIndex((x) => x.id === o.id) === i).slice(0, 30);
    for (const id of [...mains, ...cited.map((o) => o.id)]) must(db.prepare('SELECT 1 FROM people WHERE id = ?').get(id), tr("Personne introuvable"));
    const label = name || labels[type];
    return db.transaction(() => {
      if (complete) completeTree(type, mains, text, where);
      let saved = 0;
      for (const fileId of fileIds) {
        const file = db.prepare('SELECT path FROM afiles WHERE id = ?').get(fileId);
        if (!file) continue;
        dropDocuments(fileId);
        const docs = [];
        const attach = (personId, l) => {
          try {
            const [id] = gen.addDocuments('person', personId, [file.path]).added;
            if (id) { db.prepare('UPDATE documents SET label = ? WHERE id = ?').run(l, id); docs.push(id); }
          } catch { /* fiche déjà pleine : l'acte reste classé */ }
        };
        mains.forEach((id) => attach(id, label));
        cited.forEach((o) => attach(o.id, `${label} (${clean(o.role, 40) || tr("cité")})`));
        db.prepare(`INSERT INTO acts (file_id, type, title, date_text, place, doc_ids) VALUES (@f, @type, @name, @text, @where, @docs)
          ON CONFLICT(file_id) DO UPDATE SET type = @type, title = @name, date_text = @text, place = @where, doc_ids = @docs`)
          .run({ f: fileId, type, name, text, where, docs: JSON.stringify(docs) });
        db.prepare('DELETE FROM act_people WHERE file_id = ?').run(fileId);
        const ins = db.prepare('INSERT INTO act_people (file_id, person_id, main, role, position) VALUES (?,?,?,?,?)');
        mains.forEach((id, i) => ins.run(fileId, id, 1, null, i));
        cited.forEach((o, i) => ins.run(fileId, o.id, 0, clean(o.role, 40), i));
        saved += 1;
      }
      refreshTotals();
      return { saved };
    })();
  }

  /** Remet des fichiers dans les photos ; les pièces jointes créées par le classement sont retirées (jamais le fichier). */
  const remove = (fileIds) => db.transaction(() => {
    let n = 0;
    for (const id of fileIds) {
      dropDocuments(id);
      n += db.prepare('DELETE FROM acts WHERE file_id = ?').run(id).changes;
      db.prepare('UPDATE afiles SET act_refused = 1 WHERE id = ?').run(id);
      db.prepare('DELETE FROM afiles WHERE id = ? AND album_id IN (SELECT id FROM albums WHERE path = ?)').run(id, LOOSE);   // ajouté seul : il ressort
    }
    refreshTotals();
    return n;
  })();

  /**
   * Actes répondant à une recherche, dans l'ordre demandé : { id, date, from }. La date est celle de l'acte, sinon celle de l'arbre.
   * Calculé ici plutôt qu'en SQL : dates approximatives, accents et libellés des types ; il y a au plus quelques milliers d'actes.
   */
  function find({ query, type, people, from, to, sort } = {}) {
    const labels = actLabels();
    const cited = new Map();
    for (const r of db.prepare('SELECT ap.file_id, ap.person_id, ap.main, ap.role, p.name FROM act_people ap JOIN people p ON p.id = ap.person_id ORDER BY ap.main DESC, ap.position').all()) {
      if (!cited.has(r.file_id)) cited.set(r.file_id, []);
      cited.get(r.file_id).push(r);
    }
    const words = plain(query).split(/\s+/).filter(Boolean);
    const out = [];
    for (const a of db.prepare(`SELECT a.*, f.name, f.original_name, f.comments, f.modified_at,
        (SELECT group_concat(t.name, ' ') FROM afile_tags x JOIN atags t ON t.id = x.tag_id WHERE x.file_id = f.id) AS tags FROM acts a JOIN afiles f ON f.id = a.file_id`).all()) {
      const who = cited.get(a.file_id) || [];
      if (type && a.type !== type) continue;
      if (people?.length && !who.some((p) => people.includes(p.name))) continue;
      const tree = a.type && (!a.date_text || !a.place) ? known(a.type, who.filter((p) => p.main).map((p) => p.person_id)) : {};
      const date = a.date_text || tree.date || null, place = a.place || tree.place;
      const d = parseDate(date), start = d.from ?? d.to;
      if ((from != null || to != null) && (start == null || (from != null && (d.to ?? start) < from) || (to != null && start > to))) continue;
      if (words.length) {
        const text = plain([a.name, a.original_name, a.comments, a.tags, a.title, labels[a.type], date, place, ...who.map((p) => `${p.name} ${p.role || ''}`)].filter(Boolean).join(' '));
        if (!words.every((w) => text.includes(w))) continue;
      }
      out.push({ id: a.file_id, date, from: start, name: a.name, modified: a.modified_at || 0 });
    }
    const byName = (x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }) || x.id - y.id;
    if (sort === 'name') out.sort(byName);
    else if (sort === 'modified_at') out.sort((x, y) => y.modified - x.modified || y.id - x.id);
    else out.sort((x, y) => (x.from == null) - (y.from == null) || (x.from ?? 0) - (y.from ?? 0) || byName(x, y));   // du plus ancien au plus récent, sans date à la fin
    return out;
  }

  /** Ce que proposent les filtres de la page des actes. */
  function facets() {
    const types = db.prepare('SELECT type, COUNT(*) AS n FROM acts WHERE type IS NOT NULL GROUP BY type').all();
    const years = [...new Set(find().filter((a) => a.from != null).map((a) => Math.floor(a.from / 10000)))].sort((a, b) => a - b);
    const people = db.prepare('SELECT DISTINCT p.name AS v FROM act_people ap JOIN people p ON p.id = ap.person_id ORDER BY v COLLATE NOCASE').all().map((r) => r.v);
    return { types, years, people };
  }

  const count = (mode) => db.prepare(`SELECT COUNT(*) AS n FROM afiles f WHERE ${whereFor(mode)}`).get().n;
  const counts = () => ({ acts: count('acts'), todo: count('todo'), suggest: count('suggest'), ...facets() });

  return { get, find, known, setAside, save, remove, counts };
}

module.exports = { createActs, whereFor, actLabels, REPLACED, NOT_REPLACED, NOT_ACT, LOOSE };
