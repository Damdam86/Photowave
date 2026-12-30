// Ce qui est marqué « privé » ne doit apparaître dans aucun document destiné à d'autres (rapports, livres, arbres, GEDCOM, IA).
// Plutôt que de compter sur chaque module pour y penser, on leur donne une AUTRE vue de la base : une seconde connexion, en lecture seule,
// où les tables sont remplacées par des vues déjà expurgées. Un module qui oublierait la question ne peut donc rien laisser passer.
const Database = require('better-sqlite3');
const { tr } = require('./i18n.cjs');
const createGenealogy = require('./genealogy.cjs');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const COUNT = `SELECT (SELECT COUNT(*) FROM people WHERE private = 1) AS people,
  (SELECT COUNT(*) FROM people WHERE private = 0 AND private_fields IS NOT NULL) AS fields,
  (SELECT COUNT(*) FROM events WHERE private = 1) + (SELECT COUNT(*) FROM unions WHERE private = 1) + (SELECT COUNT(*) FROM custom_fields WHERE private = 1) AS facts`;

/** Ce qui est marqué privé dans l'arbre : fiches, fiches dont un champ est privé, événements/unions/rubriques. */
function privacyCounts(db) {
  const r = db.prepare(COUNT).get();
  return { ...r, any: r.people + r.fields + r.facts > 0 };
}

const NO_PERSON = (col) => `${col} NOT IN (SELECT id FROM hidden_people)`;
const NO_EVENT = (col) => `${col} NOT IN (SELECT id FROM hidden_events)`;
const NO_FILE = (col) => `${col} NOT IN (SELECT id FROM hidden_files)`;
const TARGET_OK = `NOT (t.target_type = 'person' AND NOT ${NO_PERSON('t.target_id')}) AND NOT (t.target_type = 'event' AND NOT ${NO_EVENT('t.target_id')})
  AND NOT (t.target_type = 'union' AND t.target_id IN (SELECT id FROM hidden_unions))`;

/** Mêmes règles que livingStatus (genealogy.cjs), sur les VRAIES dates : une date cachée ne doit pas faire passer un vivant pour un défunt. */
const LIVING = `CASE WHEN t.living IS NOT NULL THEN t.living WHEN t.death_date IS NOT NULL OR t.death_from IS NOT NULL OR t.death_to IS NOT NULL THEN 0
  WHEN COALESCE(t.birth_from, t.birth_to) IS NULL THEN NULL WHEN CAST(strftime('%Y', 'now') AS INTEGER) - COALESCE(t.birth_from, t.birth_to) / 10000 < 110 THEN 1 ELSE 0 END`;

function install(ro) {
  const columns = (table) => ro.prepare(`SELECT name FROM pragma_table_info(${q(table)})`).pluck().all();
  const view = (table, replaced = {}, where = '1') => {
    const cols = columns(table).map((c) => `${replaced[c] ?? `t.${c}`} AS ${c}`);
    ro.exec(`CREATE TEMP VIEW ${table} AS SELECT t.rowid AS rowid, ${cols.join(', ')} FROM main.${table} t WHERE ${where}`);
  };
  ro.exec(`CREATE TEMP TABLE hidden_people (id TEXT PRIMARY KEY); CREATE TEMP TABLE hidden_events (id TEXT PRIMARY KEY);
           CREATE TEMP TABLE hidden_unions (id TEXT PRIMARY KEY); CREATE TEMP TABLE hidden_files (id INTEGER PRIMARY KEY)`);
  const field = (f, col) => `CASE WHEN t.private = 1 OR instr(COALESCE(t.private_fields, ''), ${q(f)}) THEN NULL ELSE t.${col} END`;
  const person = { name: `CASE WHEN t.private = 1 THEN ${q(tr("Personne non affichée"))} ELSE t.name END`, given: `CASE WHEN t.private = 1 THEN ${q(tr("Personne non affichée"))} ELSE t.given END`,
    surname: 'CASE WHEN t.private = 1 THEN NULL ELSE t.surname END', living: LIVING, private: 't.private * 2', private_fields: 'NULL', profession: field('profession', 'profession'), notes: field('notes', 'notes') };
  for (const k of ['birth', 'death']) for (const c of ['date', 'from', 'to', 'place_id', 'note']) person[`${k}_${c}`] = field(k, `${k}_${c}`);
  view('people', person);
  view('person_names', {}, NO_PERSON('t.person_id'));
  view('custom_fields', {}, `t.private = 0 AND ${NO_PERSON('t.person_id')}`);
  view('parent_child', { kind: `CASE WHEN ${NO_PERSON('t.child_id')} AND ${NO_PERSON('t.parent_id')} THEN t.kind ELSE 'biological' END` });
  view('associations', {}, `${NO_PERSON('t.a_id')} AND ${NO_PERSON('t.b_id')}`);
  const shown = 't.id NOT IN (SELECT id FROM hidden_unions)';
  view('unions', { private: '0', kind: `CASE WHEN ${shown} THEN t.kind ELSE 'other' END`,
    ...Object.fromEntries(['start_date', 'start_from', 'start_to', 'end_date', 'end_from', 'end_to', 'place_id', 'note'].map((c) => [c, `CASE WHEN ${shown} THEN t.${c} END`])) });
  view('events', {}, NO_EVENT('t.id'));
  view('event_people', {}, `${NO_EVENT('t.event_id')} AND ${NO_PERSON('t.person_id')}`);
  view('event_files', {}, `${NO_EVENT('t.event_id')} AND ${NO_FILE('t.file_id')}`);
  view('citations', {}, TARGET_OK);
  view('documents', {}, TARGET_OK);
  // Une source qui ne sert qu'à du privé en dirait déjà trop par son seul titre.
  view('sources', {}, 'NOT EXISTS (SELECT 1 FROM main.citations c WHERE c.source_id = t.id) OR EXISTS (SELECT 1 FROM temp.citations c WHERE c.source_id = t.id)');
  view('afiles', {}, NO_FILE('t.id'));
  for (const t of ['media_people', 'faces']) view(t, {}, `${NO_FILE('t.file_id')} AND (t.person_id IS NULL OR ${NO_PERSON('t.person_id')})`);
  view('acts', {}, NO_FILE('t.file_id'));
  view('act_people', {}, NO_FILE('t.file_id'));
}

/** Listes de ce qui est caché, refaites à chaque document : elles suivent les derniers changements. */
function refresh(ro) {
  ro.transaction(() => {
    for (const t of ['people', 'events', 'unions', 'files']) ro.exec(`DELETE FROM temp.hidden_${t}`);
    ro.exec(`
      INSERT INTO hidden_people SELECT id FROM main.people WHERE private = 1;
      INSERT INTO hidden_events SELECT e.id FROM main.events e JOIN main.people p ON p.id = e.person_id WHERE e.private = 1 OR p.private = 1
        OR (e.type IN ('birth', 'birth-registration') AND instr(COALESCE(p.private_fields, ''), 'birth')) OR (e.type IN ('death', 'death-registration') AND instr(COALESCE(p.private_fields, ''), 'death'));
      INSERT INTO hidden_unions SELECT id FROM main.unions WHERE private = 1 OR a_id IN (SELECT id FROM hidden_people) OR b_id IN (SELECT id FROM hidden_people);
      INSERT INTO hidden_files
        SELECT file_id FROM main.media_people WHERE status = 'confirmed' AND person_id IN (SELECT id FROM hidden_people)
        UNION SELECT file_id FROM main.faces WHERE status = 'confirmed' AND person_id IN (SELECT id FROM hidden_people)
        UNION SELECT file_id FROM main.act_people WHERE person_id IN (SELECT id FROM hidden_people)
        UNION SELECT file_id FROM main.event_files WHERE event_id IN (SELECT id FROM hidden_events);`);
  })();
}

/**
 * @param main  base habituelle (better-sqlite3) et sa couche généalogie
 * @returns { counts, open({ includePrivate }) → { sqlite, gen, redacted } }. Sans rien de privé, c'est la base habituelle qui est rendue.
 */
function createPublicDb(main, gen) {
  let ro = null, roGen = null;
  return {
    counts: () => privacyCounts(main),
    open({ includePrivate = false } = {}) {
      if (includePrivate || !privacyCounts(main).any) return { sqlite: main, gen, redacted: false };
      if (!ro) { const c = new Database(main.name, { readonly: true, fileMustExist: true }); install(c); roGen = createGenealogy(c); ro = c; }
      refresh(ro);
      return { sqlite: ro, gen: roGen, redacted: true };
    },
    close() { if (ro) ro.close(); ro = null; roGen = null; },
  };
}

module.exports = { createPublicDb, privacyCounts };
