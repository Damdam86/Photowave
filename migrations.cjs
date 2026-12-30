// Migrations de schéma versionnées (PRAGMA user_version).
// Règles : une migration est autonome (elle ne dépend pas du code applicatif qui évolue),
// s'exécute dans une transaction, et une sauvegarde de la base est faite avant toute
// migration d'une base existante.
const { embeddedSource } = require('./photoDates.cjs');
const crypto = require('crypto');
const { parseDate } = require('./fuzzyDate.cjs');

const uuid = () => crypto.randomUUID();
const hasTable = (db, name) =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const hasLegacyPeople = (db) => hasTable(db, 'people') && !columnsOf(db, 'people').has('birth_from');
const columnsOf = (db, table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));

const SCHEMA_V2 = `
  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS places (
    id   TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    lat  REAL,
    lon  REAL
  );

  -- Une seule table de personnes pour les photos ET la généalogie.
  -- Identifiant stable (UUID) ; le nom n'est PAS unique (homonymes possibles).
  CREATE TABLE IF NOT EXISTS people (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,          -- nom d'usage affiché
    given          TEXT,
    surname        TEXT,
    gender         TEXT,
    birth_date     TEXT,                   -- texte saisi (« vers 1950 », « 12 juin 1987 »…)
    birth_from     INTEGER,                -- intervalle AAAAMMJJ pour trier / filtrer
    birth_to       INTEGER,
    birth_place_id TEXT REFERENCES places(id) ON DELETE SET NULL,
    death_date     TEXT,
    death_from     INTEGER,
    death_to       INTEGER,
    death_place_id TEXT REFERENCES places(id) ON DELETE SET NULL,
    living         INTEGER,                -- NULL = inconnu
    profession     TEXT,
    notes          TEXT,
    research_done  INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS idx_people_name ON people(name COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS idx_people_birth ON people(birth_from);

  -- Autres noms (nom de naissance, d'épouse, surnom…)
  CREATE TABLE IF NOT EXISTS person_names (
    id        TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    kind      TEXT NOT NULL DEFAULT 'alias',
    given     TEXT,
    surname   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_person_names_person ON person_names(person_id);

  -- Filiation : un enfant peut avoir plusieurs parents (biologiques, adoptifs…)
  CREATE TABLE IF NOT EXISTS parent_child (
    parent_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    child_id  TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    kind      TEXT NOT NULL DEFAULT 'biological',
    PRIMARY KEY (parent_id, child_id),
    CHECK (parent_id <> child_id)
  );
  CREATE INDEX IF NOT EXISTS idx_parent_child_child ON parent_child(child_id);

  -- Unions : une personne peut en avoir plusieurs (a_id < b_id par convention)
  CREATE TABLE IF NOT EXISTS unions (
    id         TEXT PRIMARY KEY,
    a_id       TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    b_id       TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL DEFAULT 'marriage',
    start_date TEXT, start_from INTEGER, start_to INTEGER,
    end_date   TEXT, end_from   INTEGER, end_to   INTEGER,
    place_id   TEXT REFERENCES places(id) ON DELETE SET NULL,
    UNIQUE (a_id, b_id),
    CHECK (a_id <> b_id)
  );

  -- Liens non déductibles (ex. « frère » sans parent connu)
  CREATE TABLE IF NOT EXISTS associations (
    a_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    b_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'sibling',
    PRIMARY KEY (a_id, b_id, kind),
    CHECK (a_id <> b_id)
  );

  CREATE TABLE IF NOT EXISTS events (
    id          TEXT PRIMARY KEY,
    person_id   TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    date_text   TEXT, date_from INTEGER, date_to INTEGER,
    place_id    TEXT REFERENCES places(id) ON DELETE SET NULL,
    description TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS idx_events_person ON events(person_id, date_from);

  -- Liens photo <-> personne (remplace afile_persons, pg_media_links et pg_suggestions)
  CREATE TABLE IF NOT EXISTS media_people (
    file_id    INTEGER NOT NULL REFERENCES afiles(id) ON DELETE CASCADE,
    person_id  TEXT    NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    status     TEXT    NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','suggested','rejected')),
    confidence INTEGER NOT NULL DEFAULT 100,
    reason     TEXT,
    region     TEXT,                       -- JSON {x,y,w,h} relatif, pour les visages
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (file_id, person_id)
  );
  CREATE INDEX IF NOT EXISTS idx_media_people_person ON media_people(person_id, status);
`;

const RANK = { rejected: 0, suggested: 1, confirmed: 2 };

function splitName(name) {
  const t = String(name || '').trim().split(/\s+/).filter(Boolean);
  return { given: t[0] || null, surname: t.length > 1 ? t.slice(1).join(' ') : null };
}

/** v2 : modèle unifié (UUID) + reprise des anciennes tables `persons`, `afile_persons`, `pg_*`. */
function v2(db) {
  // Toute première version de l'application (v2.0) : une table « people (id, name, data) » jamais exploitée. Comme elle porte le même nom
  // que la table actuelle, « CREATE TABLE IF NOT EXISTS » ne la remplacerait pas et la migration échouerait (colonne birth_from absente).
  // On la met de côté telle quelle (rien n'est perdu) ; la table actuelle est alors créée normalement.
  if (hasLegacyPeople(db)) {
    let name = 'people_v1_legacy';
    for (let i = 2; hasTable(db, name); i++) name = `people_v1_legacy_${i}`;
    db.exec(`ALTER TABLE people RENAME TO ${name}`);
  }
  // Très ancien schéma (pg_persons) : jamais utilisé en production, on repart de zéro.
  if (hasTable(db, 'pg_persons')) {
    db.exec('DROP TABLE IF EXISTS pg_suggestions; DROP TABLE IF EXISTS pg_media_links; DROP TABLE IF EXISTS pg_life_events; DROP TABLE IF EXISTS pg_persons;');
  }
  db.exec(SCHEMA_V2);

  const placeCache = new Map();
  const place = (label) => {
    const name = String(label || '').trim();
    if (!name) return null;
    if (placeCache.has(name)) return placeCache.get(name);
    let row = db.prepare('SELECT id FROM places WHERE name = ?').get(name);
    if (!row) {
      row = { id: uuid() };
      db.prepare('INSERT INTO places (id, name) VALUES (?, ?)').run(row.id, name);
    }
    placeCache.set(name, row.id);
    return row.id;
  };
  const upsertLink = (fileId, personId, status, confidence, reason) => {
    const cur = db.prepare('SELECT status FROM media_people WHERE file_id=? AND person_id=?').get(fileId, personId);
    if (cur && RANK[cur.status] >= RANK[status]) return;
    db.prepare(`INSERT INTO media_people (file_id, person_id, status, confidence, reason) VALUES (?,?,?,?,?)
                ON CONFLICT(file_id, person_id) DO UPDATE SET status=excluded.status, confidence=excluded.confidence, reason=excluded.reason`)
      .run(fileId, personId, status, confidence, reason);
  };

  if (!hasTable(db, 'persons')) return { migrated: 0 };

  const cols = columnsOf(db, 'persons');
  const idMap = new Map(); // ancien id entier -> UUID
  const insert = db.prepare(`INSERT INTO people
    (id, name, given, surname, gender, birth_date, birth_from, birth_to, death_date, death_from, death_to, notes, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const r of db.prepare('SELECT * FROM persons ORDER BY id').all()) {
    const id = uuid();
    idMap.set(r.id, id);
    const derived = splitName(r.name);
    const b = parseDate(cols.has('birth_date') ? r.birth_date : null);
    const d = parseDate(cols.has('death_date') ? r.death_date : null);
    insert.run(id, r.name,
      (cols.has('first_name') && r.first_name) || derived.given,
      (cols.has('last_name') && r.last_name) || derived.surname,
      cols.has('gender') ? r.gender : null,
      b.text || null, b.from, b.to, d.text || null, d.from, d.to,
      cols.has('notes') ? r.notes : null,
      r.created_at ?? Math.floor(Date.now() / 1000));
  }

  if (hasTable(db, 'afile_persons')) {
    for (const r of db.prepare('SELECT file_id, person_id FROM afile_persons').all()) {
      if (idMap.has(r.person_id)) upsertLink(r.file_id, idMap.get(r.person_id), 'confirmed', 100, null);
    }
  }
  if (hasTable(db, 'pg_media_links')) {
    for (const r of db.prepare('SELECT file_id, person_id, link_type, confidence FROM pg_media_links').all()) {
      if (!idMap.has(r.person_id)) continue;
      const st = r.link_type === 'suggested' ? 'suggested' : 'confirmed';
      upsertLink(r.file_id, idMap.get(r.person_id), st, r.confidence ?? 100, null);
    }
  }
  if (hasTable(db, 'pg_suggestions')) {
    for (const r of db.prepare('SELECT file_id, person_id, reason, score, status FROM pg_suggestions').all()) {
      if (!idMap.has(r.person_id)) continue;
      const st = r.status === 'accepted' ? 'confirmed' : r.status === 'rejected' ? 'rejected' : 'suggested';
      upsertLink(r.file_id, idMap.get(r.person_id), st, r.score ?? 50, r.reason);
    }
  }
  if (hasTable(db, 'pg_life_events')) {
    for (const r of db.prepare('SELECT * FROM pg_life_events ORDER BY id').all()) {
      if (!idMap.has(r.person_id)) continue;
      const dt = parseDate(r.event_date);
      db.prepare(`INSERT INTO events (id, person_id, type, date_text, date_from, date_to, place_id, description, created_at)
                  VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(uuid(), idMap.get(r.person_id), r.event_type, dt.text || null, dt.from, dt.to,
             place(r.place_label), r.description, r.created_at ?? Math.floor(Date.now() / 1000));
    }
  }

  // Enfants d'abord (clés étrangères), puis l'ancienne table de personnes.
  for (const t of ['pg_suggestions', 'pg_media_links', 'pg_life_events', 'afile_persons', 'persons']) {
    db.exec(`DROP TABLE IF EXISTS ${t}`);
  }
  return { migrated: idMap.size };
}

/** v3 : empreinte du contenu des photos (doublons, identité stable) + traçabilité des imports GEDCOM. */
function v3(db) {
  if (!columnsOf(db, 'afiles').has('sha256')) db.exec('ALTER TABLE afiles ADD COLUMN sha256 TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_afiles_sha256 ON afiles(sha256);
    -- Origine des personnes importées : un même fichier GEDCOM n'est pas importé deux fois.
    CREATE TABLE IF NOT EXISTS external_refs (
      person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      source    TEXT NOT NULL,           -- empreinte du fichier importé
      ref       TEXT NOT NULL,           -- identifiant dans le fichier (@I12@)
      PRIMARY KEY (source, ref)
    );
    CREATE INDEX IF NOT EXISTS idx_external_refs_person ON external_refs(person_id);
  `);
  return {};
}

/** v4 : reconnaissance faciale locale (visages détectés, empreintes, suggestions). */
function v4(db) {
  if (!columnsOf(db, 'afiles').has('faces_scanned')) db.exec('ALTER TABLE afiles ADD COLUMN faces_scanned TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS faces (
      id        TEXT PRIMARY KEY,
      file_id   INTEGER NOT NULL REFERENCES afiles(id) ON DELETE CASCADE,
      x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,   -- boîte relative (0..1), coin haut-gauche
      score     REAL NOT NULL,              -- confiance du détecteur
      quality   REAL NOT NULL DEFAULT 0,    -- 0..1 (taille, netteté, pose)
      landmarks TEXT,                       -- JSON : 5 points relatifs
      embedding BLOB,                       -- 128 réels 32 bits normalisés ; NULL si inutilisable
      thumb     BLOB,                       -- vignette JPEG
      person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
      status    TEXT NOT NULL DEFAULT 'unassigned'
                CHECK (status IN ('unassigned','suggested','confirmed','ignored')),
      suggested_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
      suggestion_score    REAL,             -- cosinus
      cluster_id INTEGER,
      model     TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_faces_file ON faces(file_id);
    CREATE INDEX IF NOT EXISTS idx_faces_person ON faces(person_id, status);
    CREATE INDEX IF NOT EXISTS idx_faces_status ON faces(status, cluster_id);

    -- Suggestions refusées : on ne les repropose pas.
    CREATE TABLE IF NOT EXISTS face_rejections (
      face_id   TEXT NOT NULL REFERENCES faces(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      PRIMARY KEY (face_id, person_id)
    );

    -- Une personne supprimée libère ses visages (ils redeviennent à identifier).
    CREATE TRIGGER IF NOT EXISTS trg_faces_person_delete BEFORE DELETE ON people BEGIN
      UPDATE faces SET status = 'unassigned', person_id = NULL WHERE person_id = OLD.id AND status = 'confirmed';
      UPDATE faces SET status = 'unassigned', suggested_person_id = NULL, suggestion_score = NULL
        WHERE suggested_person_id = OLD.id AND status = 'suggested';
    END;
  `);
  return {};
}

/** v5 : orientation EXIF des photos (NULL = pas encore examinée). Les miniatures et dimensions d'avant sont à refaire. */
function v5(db) {
  if (!columnsOf(db, 'afiles').has('orientation')) db.exec('ALTER TABLE afiles ADD COLUMN orientation INTEGER');
  return {};
}

/** v6 : albums intelligents (règle JSON) et origine de la date d'une photo (exif / fichier / saisie par l'utilisateur). */
function v6(db) {
  if (hasTable(db, 'valbums') && !columnsOf(db, 'valbums').has('rule')) db.exec('ALTER TABLE valbums ADD COLUMN rule TEXT');
  if (!columnsOf(db, 'afiles').has('date_source')) db.exec('ALTER TABLE afiles ADD COLUMN date_source TEXT');
  return {};
}

/** v7 : photos rattachées à un événement de vie (mariage, naissance, vacances…). */
function v7(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_files (
      event_id TEXT    NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      file_id  INTEGER NOT NULL REFERENCES afiles(id) ON DELETE CASCADE,
      PRIMARY KEY (event_id, file_id)
    );
    CREATE INDEX IF NOT EXISTS idx_event_files_file ON event_files(file_id);
  `);
  return {};
}

/** v8 : sources et citations (d'où vient chaque information : acte d'état civil, registre, livre, témoignage…). */
function v8(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sources (
      id         TEXT PRIMARY KEY,
      title      TEXT NOT NULL,
      author     TEXT,
      kind       TEXT NOT NULL DEFAULT 'autre',
      reference  TEXT,                       -- cote, adresse web, lieu de conservation…
      notes      TEXT,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    -- Une citation relie une source à une personne, un événement ou une union (page précise, fiabilité 0 à 3).
    CREATE TABLE IF NOT EXISTS citations (
      id          TEXT PRIMARY KEY,
      source_id   TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('person','event','union')),
      target_id   TEXT NOT NULL,
      page        TEXT,
      quality     INTEGER NOT NULL DEFAULT 0 CHECK (quality BETWEEN 0 AND 3),
      note        TEXT,
      created_at  INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_citations_target ON citations(target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_citations_source ON citations(source_id);
    -- Supprimer une personne, un événement ou une union emporte ses citations (pas d'orphelins).
    CREATE TRIGGER IF NOT EXISTS trg_citations_person_delete AFTER DELETE ON people BEGIN
      DELETE FROM citations WHERE target_type = 'person' AND target_id = OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_citations_event_delete AFTER DELETE ON events BEGIN
      DELETE FROM citations WHERE target_type = 'event' AND target_id = OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_citations_union_delete AFTER DELETE ON unions BEGIN
      DELETE FROM citations WHERE target_type = 'union' AND target_id = OLD.id; END;
  `);
  return {};
}

/** v9 : événements partagés (témoins), branches mortes, rubriques personnelles, journal des recherches. */
function v9(db) {
  if (!columnsOf(db, 'people').has('dead_end')) db.exec('ALTER TABLE people ADD COLUMN dead_end INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    -- Un événement appartient à une personne (le « principal ») ; d'autres y participent : témoins, parrain, conjoint…
    CREATE TABLE IF NOT EXISTS event_people (
      event_id  TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      role      TEXT NOT NULL DEFAULT 'témoin',
      PRIMARY KEY (event_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS idx_event_people_person ON event_people(person_id);

    -- Rubriques personnelles : « Numéro matricule », « Surnom au village »…
    CREATE TABLE IF NOT EXISTS custom_fields (
      id        TEXT PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      label     TEXT NOT NULL,
      value     TEXT NOT NULL,
      position  INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_custom_fields_person ON custom_fields(person_id);

    -- Journal des recherches : ce qu'on a cherché, où, ce qu'on a trouvé, ce qui reste à faire.
    CREATE TABLE IF NOT EXISTS research_log (
      id         TEXT PRIMARY KEY,
      person_id  TEXT REFERENCES people(id) ON DELETE CASCADE,   -- NULL : recherche générale
      text       TEXT NOT NULL,
      status     TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','done')),
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      done_at    INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_research_person ON research_log(person_id, status);
  `);
  return {};
}

/** v10 : documents joints (actes numérisés, PDF, images, sons) : on garde le chemin du fichier, jamais une copie cachée. */
function v10(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id          TEXT PRIMARY KEY,
      target_type TEXT NOT NULL CHECK (target_type IN ('person','event','source','union')),
      target_id   TEXT NOT NULL,
      path        TEXT NOT NULL,
      label       TEXT NOT NULL,
      ext         TEXT NOT NULL,
      size        INTEGER NOT NULL DEFAULT 0,
      added_at    INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE (target_type, target_id, path)
    );
    CREATE INDEX IF NOT EXISTS idx_documents_target ON documents(target_type, target_id);
    CREATE TRIGGER IF NOT EXISTS trg_documents_person_delete AFTER DELETE ON people BEGIN
      DELETE FROM documents WHERE target_type = 'person' AND target_id = OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_documents_event_delete AFTER DELETE ON events BEGIN
      DELETE FROM documents WHERE target_type = 'event' AND target_id = OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_documents_union_delete AFTER DELETE ON unions BEGIN
      DELETE FROM documents WHERE target_type = 'union' AND target_id = OLD.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_documents_source_delete AFTER DELETE ON sources BEGIN
      DELETE FROM documents WHERE target_type = 'source' AND target_id = OLD.id; END;
  `);
  return {};
}

/** v11 : renommage des photos (journal annulable, nom d'origine), dates approximatives (« vers 1941 »), actes distingués des photos. */
function v11(db) {
  const cols = columnsOf(db, 'afiles');
  if (!cols.has('original_name')) db.exec('ALTER TABLE afiles ADD COLUMN original_name TEXT');   // NULL : jamais renommée
  if (!cols.has('date_text')) db.exec('ALTER TABLE afiles ADD COLUMN date_text TEXT');           // date telle que saisie
  if (!cols.has('act_refused')) db.exec('ALTER TABLE afiles ADD COLUMN act_refused INTEGER NOT NULL DEFAULT 0');  // « ce n'est pas un acte »
  db.exec(`
    CREATE TABLE IF NOT EXISTS rename_log (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      batch    TEXT NOT NULL,
      file_id  INTEGER,                    -- indicatif : le journal survit au retrait d'un dossier
      old_path TEXT NOT NULL,
      new_path TEXT NOT NULL,
      status   TEXT NOT NULL CHECK (status IN ('pending','done','undone')),
      ts       INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_rename_log_batch ON rename_log(batch);

    -- Fichiers de la photothèque qui sont des actes : hors du fil de photos. type NULL : mis de côté, à décrire plus tard.
    CREATE TABLE IF NOT EXISTS acts (
      file_id   INTEGER PRIMARY KEY REFERENCES afiles(id) ON DELETE CASCADE,
      type      TEXT,
      title     TEXT,
      date_text TEXT,
      place     TEXT,
      doc_ids   TEXT                       -- JSON : pièces jointes créées par ce classement
    );
    CREATE TABLE IF NOT EXISTS act_people (
      file_id   INTEGER NOT NULL REFERENCES acts(file_id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      main      INTEGER NOT NULL,          -- 1 : l'acte est le sien ; 0 : témoin, parrain, déclarant…
      role      TEXT,
      position  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (file_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS idx_act_people_person ON act_people(person_id);
  `);
  return {};
}

/** v12 : photo retouchée → photo d'origine (les deux restent dans la bibliothèque ; les livres ne proposent que la version retouchée). */
function v12(db) {
  if (!columnsOf(db, 'afiles').has('edited_from')) db.exec('ALTER TABLE afiles ADD COLUMN edited_from INTEGER REFERENCES afiles(id) ON DELETE SET NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_afiles_edited_from ON afiles(edited_from) WHERE edited_from IS NOT NULL');
  return {};
}

/** v13 : informations « privées » (jamais dans les documents destinés à d'autres), et dates écrites avec un doute relues : elles se trient enfin. */
function v13(db) {
  const add = (table, col, def) => { if (!columnsOf(db, table).has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };
  for (const t of ['people', 'events', 'unions', 'custom_fields']) add(t, 'private', 'INTEGER NOT NULL DEFAULT 0');
  add('people', 'private_fields', 'TEXT');                    // parmi birth, death, profession, notes, séparés par des virgules
  let dates = 0;
  for (const [table, text, from, to] of [['people', 'birth_date', 'birth_from', 'birth_to'], ['people', 'death_date', 'death_from', 'death_to'], ['events', 'date_text', 'date_from', 'date_to'],
    ['unions', 'start_date', 'start_from', 'start_to'], ['unions', 'end_date', 'end_from', 'end_to']]) {
    const up = db.prepare(`UPDATE ${table} SET ${from} = ?, ${to} = ? WHERE id = ?`);
    for (const r of db.prepare(`SELECT id, ${text} AS t FROM ${table} WHERE ${text} IS NOT NULL AND ${from} IS NULL AND ${to} IS NULL`).all()) {
      const d = parseDate(r.t);
      if (d.from != null || d.to != null) { up.run(d.from, d.to, r.id); dates++; }
    }
  }
  return { dates };
}

/** v14 : la date écrite par un scanner n'est pas celle de la photo ; elle ne sert plus à calculer un âge. Rien n'est effacé : la photo est « à dater ». */
function v14(db) {
  const up = db.prepare('UPDATE afiles SET date_source = ? WHERE id = ?');
  let scans = 0;
  for (const f of db.prepare(`SELECT id, taken_date, e_make, e_model FROM afiles WHERE taken_date IS NOT NULL
                              AND (date_source = 'exif' OR (date_source IS NULL AND taken_date IS NOT modified_at))`).all()) {
    const s = embeddedSource({ takenMs: f.taken_date, make: f.e_make, model: f.e_model });
    if (s === 'scan') { up.run(s, f.id); scans++; }
  }
  return { scans };
}

/** v15 : une photo retouchée prend la place de l'original dans la bibliothèque et les albums, et garde ses réglages pour être reprise. */
function v15(db) {
  if (!columnsOf(db, 'afiles').has('edit_settings')) db.exec('ALTER TABLE afiles ADD COLUMN edit_settings TEXT');
  if (hasTable(db, 'valb_files')) {
    const add = db.prepare('INSERT OR IGNORE INTO valb_files (album_id, file_id) SELECT v.album_id, e.id FROM afiles e JOIN valb_files v ON v.file_id = e.edited_from');
    for (let i = 0; i < 20 && add.run().changes; i++);               // retouche d'une retouche : on descend toute la chaîne
  }
  if (columnsOf(db, 'albums').has('total')) db.exec(`UPDATE albums SET total = (SELECT COUNT(*) FROM afiles f WHERE f.album_id = albums.id AND ${require('./acts.cjs').NOT_ACT})`);
  return {};
}

/** v16 : ce que l'utilisateur a examiné dans « À vérifier et relier » ne lui est plus proposé. */
function v16(db) {
  db.exec("CREATE TABLE IF NOT EXISTS reviewed (kind TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY (kind, ref))");
  return {};
}

// Texte des actes : la naissance, le décès et l'union ont enfin leur propre note (auparavant perdue à l'import GEDCOM).
function v17(db) {
  const add = (t, c) => { if (!db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = ?`).get(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} TEXT`); };
  add('people', 'birth_note'); add('people', 'death_note'); add('unions', 'note');
  // « Rose Jeanne MOREAU » saisi d'un bloc était rangé « Rose » + « Jeanne MOREAU » : seul le nom en capitales est le nom de famille.
  const set = db.prepare('UPDATE people SET given = ?, surname = ? WHERE id = ?');
  let names = 0;
  for (const p of db.prepare("SELECT id, name, given, surname FROM people WHERE surname LIKE '% %' AND given NOT LIKE '% %'").all()) {
    if (p.name !== `${p.given} ${p.surname}`) continue;
    const words = p.surname.split(' '), at = words.findIndex((w) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase());
    if (at < 1 || words.slice(0, at).some((w) => /^(de|du|des|la|le|les|von|van|der|den|di|da|del|della|el|ben|saint|sainte|d['’].*)$/i.test(w)) || words.slice(at).some((w) => w !== w.toUpperCase())) continue;
    set.run([p.given, ...words.slice(0, at)].join(' '), words.slice(at).join(' '), p.id); names++;
  }
  return { names };
}

const MIGRATIONS = [
  { version: 2, name: 'modele-genealogique-unifie', up: v2 },
  { version: 3, name: 'empreintes-photos-et-imports', up: v3 },
  { version: 4, name: 'reconnaissance-faciale', up: v4 },
  { version: 5, name: 'orientation-photos', up: v5 },
  { version: 6, name: 'albums-intelligents-et-datation', up: v6 },
  { version: 7, name: 'photos-des-evenements', up: v7 },
  { version: 8, name: 'sources-et-citations', up: v8 },
  { version: 9, name: 'evenements-partages-recherches', up: v9 },
  { version: 10, name: 'documents-joints', up: v10 },
  { version: 11, name: 'renommage-des-photos', up: v11 },
  { version: 12, name: 'photos-retouchees', up: v12 },
  { version: 13, name: 'informations-privees', up: v13 },
  { version: 14, name: 'dates-de-scan', up: v14 },
  { version: 15, name: 'retouches-sans-doublon', up: v15 },
  { version: 16, name: 'deja-examine', up: v16 },
  { version: 17, name: 'texte-des-actes', up: v17 },
];
const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Applique les migrations en attente.
 * @param {object} opts.backup  function(fromVersion) appelée AVANT de modifier une base existante.
 */
function migrate(db, { backup } = {}) {
  const from = db.pragma('user_version', { simple: true });
  const pending = MIGRATIONS.filter((m) => m.version > from);
  if (!pending.length) return { from, to: from, applied: [] };

  // Une base déjà utilisée (version > 0 ou anciennes tables) est sauvegardée avant toute migration.
  const existing = from > 0 || hasLegacyPeople(db) || ['persons', 'afile_persons', 'pg_persons', 'pg_media_links'].some((t) => hasTable(db, t));
  if (existing && backup) backup(from);

  const applied = [];
  for (const m of pending) {
    db.transaction(() => {
      const result = m.up(db);
      db.pragma(`user_version = ${m.version}`);
      applied.push({ version: m.version, name: m.name, ...(result || {}) });
    })();
  }
  return { from, to: LATEST, applied };
}

module.exports = { migrate, LATEST, MIGRATIONS };
