const { tr } = require('./i18n.cjs');
const Database = require('better-sqlite3');
const path = require('path');
const os = require('os');
const fs = require('fs');

const dbPath = process.env.PHOTOBRIDGE_USER_DATA || path.join(os.homedir(), '.photobridge');
const dbFile = path.join(dbPath, 'photobridge.db');

if (!fs.existsSync(dbPath)) fs.mkdirSync(dbPath, { recursive: true });

console.log('🗄️ DB: Initializing at', dbFile);

const db = new Database(dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS valbums (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE,
    created_at INTEGER DEFAULT (unixepoch())
  );

  CREATE TABLE IF NOT EXISTS valb_files (
    album_id INTEGER NOT NULL,
    file_id  INTEGER NOT NULL,
    added_at INTEGER DEFAULT (unixepoch()),
    PRIMARY KEY (album_id, file_id),
    FOREIGN KEY (album_id) REFERENCES valbums(id) ON DELETE CASCADE,
    FOREIGN KEY (file_id)  REFERENCES afiles(id)  ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS albums (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL,
    path      TEXT NOT NULL UNIQUE,
    created_at  INTEGER DEFAULT (unixepoch()),
    last_scan   INTEGER DEFAULT 0,
    total       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS afiles (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    album_id    INTEGER NOT NULL,
    name        TEXT NOT NULL,
    path        TEXT NOT NULL UNIQUE,
    size        INTEGER DEFAULT 0,
    file_type   TEXT,
    width       INTEGER,
    height      INTEGER,
    taken_date  INTEGER,
    modified_at INTEGER,
    is_favorite INTEGER DEFAULT 0,
    rating      INTEGER DEFAULT 0,
    comments    TEXT,
    location    TEXT,
    gps_lat     REAL,
    gps_lon     REAL,
    e_make      TEXT,
    e_model     TEXT,
    e_lens      TEXT,
    FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_afiles_album   ON afiles(album_id);
  CREATE INDEX IF NOT EXISTS idx_afiles_date    ON afiles(taken_date);
  CREATE INDEX IF NOT EXISTS idx_afiles_rating  ON afiles(rating);

  CREATE TABLE IF NOT EXISTS athumbs (
    file_id    INTEGER PRIMARY KEY,
    thumb_data BLOB,
    updated_at INTEGER DEFAULT (unixepoch()),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS atags (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS afile_tags (
    file_id INTEGER NOT NULL,
    tag_id  INTEGER NOT NULL,
    PRIMARY KEY (file_id, tag_id),
    FOREIGN KEY (file_id) REFERENCES afiles(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id)  REFERENCES atags(id)  ON DELETE CASCADE
  );
`);

console.log('🗄️ DB: Schema ready');

// Migrations: add columns to existing databases
try { db.exec('ALTER TABLE afiles ADD COLUMN face_tags TEXT'); } catch (_) {}

// ─── Migrations de schéma + couche généalogie ────────────────────────────────
const { migrate } = require('./migrations.cjs');
const createGenealogy = require('./genealogy.cjs');

const migration = migrate(db, {
  // Copie de sécurité avant de toucher à une base existante.
  backup: (fromVersion) => {
    const target = `${dbFile}.avant-v${fromVersion}-${Date.now()}.bak`;
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    console.log('🗄️ DB: sauvegarde avant migration →', target);
  },
});
if (migration.applied.length) console.log('🗄️ DB: migrations appliquées', JSON.stringify(migration.applied));

const gen = createGenealogy(db);
const publicDb = require('./publicDb.cjs').createPublicDb(db, gen);     // vue de la base sans ce qui est privé (documents, exports)
const history = require('./history.cjs').install(db);   // historique + annulation (déclencheurs sur les tables de la généalogie)
const sidecars = require('./sidecarSync.cjs')(db, gen);
const { createActs, whereFor, NOT_ACT, NOT_REPLACED, LOOSE } = require('./acts.cjs');
const acts = createActs(db, gen);
const renamer = require('./photoRename.cjs').createRenamer(db, { acts });
try { const n = renamer.recover(); if (n) console.log(`✏️ ${n} renommage(s) interrompu(s) terminé(s)`); }
catch (err) { console.warn('Reprise des renommages ignorée :', err.message); }
const hasher = require('./hashing.cjs').createHasher(db);
const faces = require('./faces/faceStore.cjs')(db, gen, { modelId: require('./faces/faceModels.cjs').MODEL_ID });
// Une seule fois : retire les cadres en double (dessiné à la main + reconnu) laissés par les versions précédentes.
try { if (gen.meta.get('facetags_reconciled') !== '1') { faces.reconcileFaceTags(); gen.meta.set('facetags_reconciled', '1'); } }
catch (err) { console.warn('Nettoyage des étiquettes de visage ignoré :', err.message); }


// ─── Albums ───────────────────────────────────────────────────────────────────

function listAlbums() {
  return db.prepare('SELECT * FROM albums WHERE path <> ? ORDER BY created_at DESC').all(LOOSE);
}

function addAlbum(folderPath, name) {
  db.prepare(
    'INSERT OR IGNORE INTO albums (path, name) VALUES (?, ?)'
  ).run(folderPath, name || path.basename(folderPath));
  // lastInsertRowid garde la valeur d'une insertion précédente quand le dossier existe déjà : on relit donc toujours l'identifiant.
  return db.prepare('SELECT id FROM albums WHERE path = ?').get(folderPath).id;
}

// ─── Dossiers imbriqués ─────────────────────────────────────────────────────────
// Une photo appartient à UN seul dossier de la bibliothèque : le plus précis qui la contient (« Images/Photos scannées » plutôt que « Images »).
// Sans cette règle, un dossier ajouté après son dossier parent restait vide (ses photos étaient déjà rattachées au parent).
const FOLDER_CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';
const foldCase = (p) => (FOLDER_CASE_INSENSITIVE ? p.toLowerCase() : p);
const trimSep = (p) => p.replace(/[\\/]+$/, '');
/** `child` est-il STRICTEMENT à l'intérieur de `root` ? */
function isInside(child, root) { return foldCase(child).startsWith(foldCase(trimSep(root)) + path.sep); }
const likeEscape = (s) => s.replace(/[\\%_]/g, '\\$&');
const insideLike = (root) => `${likeEscape(trimSep(root) + path.sep)}%`;

/** Le dossier de la bibliothèque le plus précis qui contient ce fichier (identifiant), ou null. */
function albumOfPath(filePath) {
  let best = null;
  for (const a of db.prepare('SELECT id, path FROM albums').all()) {
    if (isInside(filePath, a.path) && (!best || trimSep(a.path).length > trimSep(best.path).length)) best = a;
  }
  return best ? best.id : null;
}

/** Rattache chaque photo au dossier le plus précis qui la contient. Sans effet si rien n'est imbriqué ; peut être rejoué. */
function rehomeNestedAlbums() {
  const albums = db.prepare('SELECT id, path FROM albums').all().sort((a, b) => trimSep(a.path).length - trimSep(b.path).length);
  const touched = new Set();
  let moved = 0;
  for (const child of albums) {
    const ancestors = albums.filter((a) => a.id !== child.id && (a.path === LOOSE || isInside(child.path + path.sep + 'x', a.path)));
    if (!ancestors.length) continue;
    const r = db.prepare(`UPDATE afiles SET album_id = ? WHERE path LIKE ? ESCAPE '\\' AND album_id IN (${ancestors.map(() => '?').join(',')})`)
      .run(child.id, insideLike(child.path), ...ancestors.map((a) => a.id));
    if (r.changes) { moved += r.changes; touched.add(child.id); for (const a of ancestors) touched.add(a.id); }
  }
  for (const id of touched) updateAlbumStats(id);
  return moved;
}

function updateAlbumStats(albumId) {
  const { total } = db.prepare(`SELECT COUNT(*) as total FROM afiles f WHERE album_id = ? AND ${NOT_ACT}`).get(albumId);
  db.prepare('UPDATE albums SET total = ?, last_scan = unixepoch() WHERE id = ?').run(total, albumId);
}

// Personnes confirmées d'une photo, en JSON (les noms peuvent contenir des virgules).
const PEOPLE_JSON = `(SELECT json_group_array(p.name) FROM media_people mp
  JOIN people p ON p.id = mp.person_id WHERE mp.file_id = f.id AND mp.status = 'confirmed')`;
function parsePeople(json) {
  try { const v = JSON.parse(json || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; }
}

// Pour la liste des actes : type, titre, date et personnes concernées (pas les témoins).
const ACT_COLUMNS = `(SELECT type FROM acts WHERE file_id = f.id) AS act_type, (SELECT title FROM acts WHERE file_id = f.id) AS act_title,
  (SELECT date_text FROM acts WHERE file_id = f.id) AS act_date,
  (SELECT json_group_array(name) FROM (SELECT p.name FROM act_people ap JOIN people p ON p.id = ap.person_id WHERE ap.file_id = f.id AND ap.main = 1 ORDER BY ap.position)) AS act_people`;

// ─── Files ────────────────────────────────────────────────────────────────────

const INSERT_FILE = db.prepare(`
  INSERT INTO afiles (album_id, name, path, size, file_type, width, height, taken_date, date_source, modified_at, e_make, e_model, e_lens, location, gps_lat, gps_lon)
  VALUES (@album_id, @name, @path, @size, @file_type, @width, @height, @taken_date, @date_source, @modified_at, @e_make, @e_model, @e_lens, @location, @gps_lat, @gps_lon)
  ON CONFLICT(path) DO UPDATE SET
    sha256 = CASE WHEN excluded.size <> size OR excluded.modified_at <> modified_at THEN NULL ELSE sha256 END,
    size = excluded.size, modified_at = excluded.modified_at,
    width = COALESCE(excluded.width, width), height = COALESCE(excluded.height, height),
    taken_date = CASE WHEN date_source = 'user' THEN taken_date ELSE COALESCE(excluded.taken_date, taken_date) END,
    date_source = CASE WHEN date_source = 'user' THEN 'user' ELSE excluded.date_source END,
    e_make = COALESCE(excluded.e_make, e_make), e_model = COALESCE(excluded.e_model, e_model),
    e_lens = COALESCE(excluded.e_lens, e_lens), location = COALESCE(excluded.location, location),
    gps_lat = COALESCE(excluded.gps_lat, gps_lat), gps_lon = COALESCE(excluded.gps_lon, gps_lon)
`);

function upsertFile(data) {
  INSERT_FILE.run({ date_source: null, ...data });
  return db.prepare('SELECT id FROM afiles WHERE path = ?').get(data.path).id;
}

function listFiles(albumId, { offset = 0, limit = 50, sort = 'taken_date', filter = {} } = {}) {
  const sortMap = {
    name: 'f.name ASC',
    taken_date: 'f.taken_date DESC',
    rating: 'f.rating DESC',
    modified_at: 'f.modified_at DESC',
  };
  // `f.id` départage les photos de même date : sans lui, la pagination peut répéter ou sauter des photos.
  const orderBy = `${sortMap[sort] || 'f.taken_date DESC'}, f.id DESC`;

  // Les actes ne se mêlent pas aux photos, sauf demande explicite ou photos d'un événement (où l'acte a sa place).
  const conditions = [whereFor(filter.acts || (filter.eventId ? 'all' : 'photos'))];
  if (filter.eventId) conditions.push(NOT_REPLACED);
  const params = [];
  const byAct = ['acts', 'todo'].includes(filter.acts);
  // Actes : recherche, personnes, dates et tri portent sur ce que dit l'acte, pas sur le fichier (voir acts.cjs).
  let found = null;
  if (byAct) {
    const day = (ms) => { const d = new Date(ms); return Number.isFinite(ms) ? d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() : null; };
    found = acts.find({ query: filter.query, type: filter.actType, people: filter.people, from: day(filter.dateFrom), to: day(filter.dateTo), sort });
    filter = { ...filter, query: undefined, people: undefined, dateFrom: undefined, dateTo: undefined };
    conditions.push('f.id IN (SELECT value FROM json_each(?))');
    params.push(JSON.stringify(found.map((a) => a.id)));
  }

  if (albumId !== null && albumId !== undefined) {
    conditions.push('f.album_id = ?');
    params.push(albumId);
  }
  if (filter.rating > 0) {
    conditions.push('f.rating >= ?');
    params.push(filter.rating);
  }
  if (filter.isFavorite) {
    conditions.push('f.is_favorite = 1');
  }
  // Personnes (noms ou identifiants) : la photo doit montrer AU MOINS UNE de ces personnes (lien confirmé).
  const names = Array.isArray(filter.people) ? filter.people.filter((s) => typeof s === 'string' && s) : [];
  const ids = Array.isArray(filter.personIds) ? filter.personIds.filter((s) => typeof s === 'string' && s) : [];
  if (names.length || ids.length) {
    const parts = [];
    if (names.length) { parts.push(`p.name IN (${names.map(() => '?').join(',')})`); params.push(...names); }
    if (ids.length) { parts.push(`p.id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
    conditions.push(`EXISTS (SELECT 1 FROM media_people mp JOIN people p ON p.id = mp.person_id WHERE mp.file_id = f.id AND mp.status = 'confirmed' AND (${parts.join(' OR ')}))`);
  }
  // Étiquettes : au moins une.
  const tagNames = Array.isArray(filter.tags) ? filter.tags.filter((s) => typeof s === 'string' && s) : [];
  if (tagNames.length) {
    conditions.push(`EXISTS (SELECT 1 FROM afile_tags x JOIN atags xt ON xt.id = x.tag_id WHERE x.file_id = f.id AND xt.name IN (${tagNames.map(() => '?').join(',')}))`);
    params.push(...tagNames);
  }
  // Période (millisecondes) et photos « à dater » (date seulement devinée d'après le fichier).
  if (Number.isFinite(filter.dateFrom)) { conditions.push('f.taken_date >= ?'); params.push(filter.dateFrom); }
  if (Number.isFinite(filter.dateTo)) { conditions.push('f.taken_date <= ?'); params.push(filter.dateTo); }
  if (filter.undated) {
    conditions.push(`(f.taken_date IS NULL OR (COALESCE(f.date_source, '') <> 'user' AND (f.date_source IN ('file', 'scan') OR (f.date_source IS NULL AND f.taken_date = f.modified_at))))`);
  }
  if (typeof filter.eventId === 'string' && filter.eventId) {
    conditions.push('EXISTS (SELECT 1 FROM event_files ef WHERE ef.file_id = f.id AND ef.event_id = ?)');
    params.push(filter.eventId);
  }
  if (filter.noPeople) {
    conditions.push("NOT EXISTS (SELECT 1 FROM media_people nm WHERE nm.file_id = f.id AND nm.status = 'confirmed')");
  }
  if (filter.query) {
    // Nom (actuel ou d'origine), commentaire, lieu, mot-clé ou personne identifiée.
    conditions.push(`(f.name LIKE ? OR f.original_name LIKE ? OR f.comments LIKE ? OR f.location LIKE ?
      OR EXISTS (SELECT 1 FROM afile_tags qx JOIN atags qt ON qt.id = qx.tag_id WHERE qx.file_id = f.id AND qt.name LIKE ?)
      OR EXISTS (SELECT 1 FROM media_people qm JOIN people qp ON qp.id = qm.person_id WHERE qm.file_id = f.id AND qm.status = 'confirmed' AND qp.name LIKE ?))`);
    const q = `%${filter.query}%`;
    params.push(q, q, q, q, q, q);
  }
  if (filter.camera) { conditions.push("(COALESCE(f.e_make, '') || ' ' || COALESCE(f.e_model, '')) = ?"); params.push(filter.camera); }
  if (filter.location) { conditions.push('f.location LIKE ?'); params.push(`%${filter.location}%`); }
  if (filter.fileType) { conditions.push('f.file_type = ?'); params.push(filter.fileType); }
  if (filter.orientation === 'landscape') conditions.push('f.width > f.height * 1.1');
  else if (filter.orientation === 'portrait') conditions.push('f.width < f.height * 0.9');
  else if (filter.orientation === 'square') conditions.push('f.width BETWEEN f.height * 0.9 AND f.height * 1.1');
  if (filter.hasGPS === true) conditions.push('f.gps_lat IS NOT NULL AND f.gps_lon IS NOT NULL');
  else if (filter.hasGPS === false) conditions.push('(f.gps_lat IS NULL OR f.gps_lon IS NULL)');

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  let files = db.prepare(`
    SELECT f.*, GROUP_CONCAT(DISTINCT t.name) as tags, ${PEOPLE_JSON} as people${byAct ? `, ${ACT_COLUMNS}` : ''}
    FROM afiles f
    LEFT JOIN afile_tags ft ON ft.file_id = f.id
    LEFT JOIN atags t ON t.id = ft.tag_id
    ${whereClause}
    GROUP BY f.id
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `).all(...params, byAct ? -1 : limit, byAct ? 0 : offset);
  if (byAct) {
    const rows = new Map(files.map((f) => [f.id, f]));
    files = found.filter((a) => rows.has(a.id)).slice(offset, offset + limit).map((a) => ({ ...rows.get(a.id), act_date: a.date }));
  }

  return files.map(f => {
    let faceTags = [];
    if (f.face_tags) {
      try { faceTags = JSON.parse(f.face_tags); } catch (_) {}
    }
    return {
      ...f,
      tags: f.tags ? f.tags.split(',') : [],
      people: parsePeople(f.people),
      ...(byAct ? { act_people: parsePeople(f.act_people) } : {}),
      face_tags: faceTags,
    };
  });
}

/** Nombre de photos correspondant à un filtre (même sémantique que listFiles). */
function countFilesMatching(albumId, filter = {}) {
  return listFiles(albumId, { limit: 1e9, filter, sort: 'name' }).length;
}

/** Valeurs proposées par les filtres (appareils, lieux, personnes, années, types) sur toute la bibliothèque. */
function filterFacets(albumId = null) {
  const where = albumId != null ? 'WHERE album_id = ?' : '';
  const args = albumId != null ? [albumId] : [];
  const one = (sql) => db.prepare(sql).all(...args).map((r) => r.v);
  return {
    cameras: one(`SELECT DISTINCT TRIM(e_make || ' ' || e_model) AS v FROM afiles ${where ? where + ' AND' : 'WHERE'} e_make IS NOT NULL AND e_model IS NOT NULL ORDER BY v`),
    locations: one(`SELECT DISTINCT location AS v FROM afiles ${where ? where + ' AND' : 'WHERE'} location IS NOT NULL AND location <> '' ORDER BY v`),
    years: one(`SELECT DISTINCT CAST(strftime('%Y', taken_date/1000, 'unixepoch') AS INTEGER) AS v FROM afiles ${where ? where + ' AND' : 'WHERE'} taken_date IS NOT NULL ORDER BY v DESC`),
    people: db.prepare(`SELECT DISTINCT p.name AS v FROM media_people mp JOIN people p ON p.id = mp.person_id JOIN afiles f ON f.id = mp.file_id
                        WHERE mp.status = 'confirmed' ${albumId != null ? 'AND f.album_id = ?' : ''} ORDER BY v COLLATE NOCASE`).all(...args).map((r) => r.v),
  };
}

/**
 * Accueil « à faire » : ce qui mérite l'attention aujourd'hui, du plus utile au moins urgent.
 * Tout est calculé sur place ; aucune donnée ne quitte l'ordinateur.
 */
function homeTodo({ today = new Date() } = {}) {
  const photos = db.prepare(`SELECT COUNT(*) AS n FROM afiles f WHERE ${NOT_ACT}`).get().n;
  const people = gen.countPeople();
  const toIdentify = people > 0 ? countFilesMatching(null, { noPeople: true }) : 0;
  const undated = countFilesMatching(null, { undated: true });
  const issues = gen.checkConsistency({ today }).length;
  const duplicates = gen.findDuplicates().length;
  const birthdays = gen.upcomingBirthdays({ today, days: 14 }).filter((b) => !b.dead).slice(0, 5);
  // « Il y a N ans » : photos prises ces 3 derniers jours du calendrier, une année passée (dates fiables seulement).
  const onThisDay = [];
  const rows = db.prepare(`SELECT id, name, taken_date FROM afiles f
    WHERE ${NOT_ACT} AND taken_date IS NOT NULL AND COALESCE(date_source, '') IN ('exif', 'user')
      AND strftime('%m-%d', taken_date / 1000, 'unixepoch', 'localtime') BETWEEN ? AND ?
    ORDER BY taken_date DESC LIMIT 60`);
  const fmt = (dt) => `${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1), to = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (fmt(from) <= fmt(to)) {
    for (const r of rows.all(fmt(from), fmt(to))) {
      const yearsAgo = today.getFullYear() - new Date(r.taken_date).getFullYear();
      if (yearsAgo > 0) onThisDay.push({ id: r.id, name: r.name, yearsAgo });
    }
  }
  onThisDay.sort((a, b) => a.yearsAgo - b.yearsAgo);
  const toResearch = gen.researchTargets({ limit: 500 }).length;
  const openResearch = gen.openResearchCount();
  return { photos, people, toIdentify, undated, issues, duplicates, birthdays, toResearch, openResearch, onThisDay: onThisDay.slice(0, 8) };
}

// Orientation EXIF : les téléphones enregistrent les photos « couchées » avec une indication de rotation.
const pendingOrientation = (limit = 25) => db.prepare('SELECT id, path FROM afiles WHERE orientation IS NULL ORDER BY id LIMIT ?').all(limit);
/** Images de la bibliothèque sans miniature : leur format n'était pas lisible quand elles sont entrées. */
const withoutThumbnail = () => db.prepare("SELECT f.id, f.path FROM afiles f LEFT JOIN athumbs t ON t.file_id = f.id WHERE t.file_id IS NULL AND COALESCE(f.file_type, '') <> 'pdf' ORDER BY f.id DESC").all();
function photoReadable(id, { jpeg, width, height }) {
  storeThumbnail(id, jpeg);
  db.prepare('UPDATE afiles SET orientation = 1, width = ?, height = ?, faces_scanned = NULL WHERE id = ?').run(width, height, id);
}
const orientationPending = () => db.prepare('SELECT COUNT(*) AS n FROM afiles WHERE orientation IS NULL').get().n;
/** Enregistre l'orientation et, si elle tourne l'image, les dimensions telles qu'on la voit. */
function setOrientation(fileId, orientation, width, height) {
  db.prepare('UPDATE afiles SET orientation = ?, width = COALESCE(?, width), height = COALESCE(?, height) WHERE id = ?')
    .run(orientation || 1, width ?? null, height ?? null, fileId);
}
function getFileById(fileId) {
  return db.prepare('SELECT id, path, name, orientation, file_type FROM afiles WHERE id = ?').get(fileId);
}

/** Date saisie par l'utilisateur (millisecondes) pour des photos scannées ou sans date fiable. */
function setTakenDate(fileIds, ms, text = null) {
  if (!Number.isFinite(ms)) throw new Error(tr("Date invalide"));
  const up = db.prepare("UPDATE afiles SET taken_date = ?, date_text = ?, date_source = 'user' WHERE id = ?");
  db.transaction(() => fileIds.forEach((id) => up.run(ms, text, id)))();
  return fileIds.length;
}

function getFileByPath(filePath) {
  return db.prepare('SELECT id, modified_at FROM afiles WHERE path = ?').get(filePath);
}

function updateMetadata(fileId, { rating, comments, isFavorite, tags, people, location, gps_lat, gps_lon, faceTags }) {
  if (rating !== undefined || comments !== undefined || isFavorite !== undefined || location !== undefined || gps_lat !== undefined || gps_lon !== undefined || faceTags !== undefined) {
    const updates = [];
    const vals = [];
    if (rating !== undefined)     { updates.push('rating = ?');      vals.push(rating); }
    if (comments !== undefined)   { updates.push('comments = ?');    vals.push(comments); }
    if (isFavorite !== undefined) { updates.push('is_favorite = ?'); vals.push(isFavorite ? 1 : 0); }
    if (location !== undefined)   { updates.push('location = ?');    vals.push(location); }
    if (gps_lat !== undefined)    { updates.push('gps_lat = ?');     vals.push(gps_lat); }
    if (gps_lon !== undefined)    { updates.push('gps_lon = ?');     vals.push(gps_lon); }
    if (faceTags !== undefined)   { updates.push('face_tags = ?');   vals.push(JSON.stringify(faceTags)); }
    if (updates.length) {
      db.prepare(`UPDATE afiles SET ${updates.join(', ')} WHERE id = ?`).run(...vals, fileId);
    }
  }

  if (Array.isArray(tags)) {
    db.prepare('DELETE FROM afile_tags WHERE file_id = ?').run(fileId);
    for (const name of tags) {
      db.prepare('INSERT OR IGNORE INTO atags (name) VALUES (?)').run(name);
      const tag = db.prepare('SELECT id FROM atags WHERE name = ?').get(name);
      db.prepare('INSERT OR IGNORE INTO afile_tags (file_id, tag_id) VALUES (?, ?)').run(fileId, tag.id);
    }
  }

  if (Array.isArray(people)) gen.setFilePeople(fileId, people);
}

// ─── Thumbnails ───────────────────────────────────────────────────────────────

function getThumbnail(fileId) {
  const row = db.prepare('SELECT thumb_data FROM athumbs WHERE file_id = ?').get(fileId);
  return row ? row.thumb_data : null;
}

const dropThumbnail = (fileId) => db.prepare('DELETE FROM athumbs WHERE file_id = ?').run(fileId);
function storeThumbnail(fileId, thumbBuffer) {
  db.prepare(`
    INSERT INTO athumbs (file_id, thumb_data, updated_at) VALUES (?, ?, unixepoch())
    ON CONFLICT(file_id) DO UPDATE SET thumb_data = excluded.thumb_data, updated_at = excluded.updated_at
  `).run(fileId, thumbBuffer);
}

function hasThumbnail(fileId) {
  return !!db.prepare('SELECT 1 FROM athumbs WHERE file_id = ?').get(fileId);
}

// ─── Personnes (API par nom, conservée pour les écrans existants) ────────────
// L'identité réelle est l'UUID ; ces fonctions retrouvent la personne par son nom.

function rewriteFaceTags(transform) {
  const files = db.prepare("SELECT id, face_tags FROM afiles WHERE face_tags IS NOT NULL").all();
  for (const f of files) {
    try {
      const tags = JSON.parse(f.face_tags);
      if (!Array.isArray(tags)) continue;
      db.prepare('UPDATE afiles SET face_tags = ? WHERE id = ?').run(JSON.stringify(transform(tags)), f.id);
    } catch (_) {}
  }
}

/** Retrouve UNE personne par son nom ; refuse si plusieurs homonymes (il faut alors passer par l'identifiant). */
function soleByName(name) {
  const ids = gen.findByName(name);
  if (ids.length > 1) throw new Error(tr("Plusieurs personnes s'appellent « {0} » : utilisez la fiche personne pour les distinguer", name));
  return ids[0] || null;
}

function listPersons() {
  return gen.listPeople().map(({ id, name, gender, photo_count, birth_year, death_year }) => ({ id, name, gender, photo_count, birth_year, death_year }));
}

function addPerson(name) {
  return gen.findOrCreateByName(name);
}

function renamePerson(oldName, newName) {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error(tr("Le nom ne peut pas être vide"));
  const id = soleByName(oldName);
  if (!id) return;
  db.transaction(() => {
    gen.updatePerson(id, { name: trimmed });
    rewriteFaceTags(tags => tags.map(t => t.person === oldName ? { ...t, person: trimmed } : t));
  })();
}

function deletePerson(name) {
  const id = soleByName(name);
  if (!id) return;
  if (gen.isInTree(id)) {
    throw new Error(tr("Cette personne fait partie de l'arbre généalogique : retirez-la de l'arbre avant de la supprimer"));
  }
  db.transaction(() => {
    gen.deletePerson(id);
    rewriteFaceTags(tags => tags.filter(t => t.person !== name));
  })();
}

/** Renommage par identifiant (fiable avec des homonymes). Met aussi à jour les zones de visages portant l'ancien nom. */
function renamePersonById(id, newName) {
  const trimmed = String(newName || '').trim();
  if (!trimmed) throw new Error(tr("Le nom ne peut pas être vide"));
  const old = gen.getPerson(id);
  if (!old) throw new Error(tr("Personne introuvable"));
  db.transaction(() => {
    gen.updatePerson(id, { name: trimmed });
    rewriteFaceTags(tags => tags.map(t => t.person === old.name ? { ...t, person: trimmed } : t));
  })();
}

/** Suppression complète par identifiant : fiche, relations, liens photo et zones de visages. */
function deletePersonById(id) {
  const old = gen.getPerson(id);
  if (!old) throw new Error(tr("Personne introuvable"));
  const sameName = gen.findByName(old.name).length;
  db.transaction(() => {
    gen.deletePerson(id);
    if (sameName <= 1) rewriteFaceTags(tags => tags.filter(t => t.person !== old.name));
  })();
}

function updatePersonGender(name, gender) {
  const id = soleByName(name);
  if (id) gen.updatePerson(id, { gender });
}

function bulkUpdateMetadata(fileIds, metadata) {
  const run = db.transaction(() => {
    for (const id of fileIds) updateMetadata(id, metadata);
  });
  run();
}

function getFilesByIds(ids) {
  if (!ids || ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(`SELECT id, path, name, taken_date FROM afiles WHERE id IN (${placeholders})`).all(...ids);
}

function updateFilePath(fileId, name, filePath) {
  db.prepare('UPDATE afiles SET name = ?, path = ? WHERE id = ?').run(name, filePath, fileId);
}

// ─── Remove album (folder) from library ──────────────────────────────────────

/**
 * Retire un dossier de la bibliothèque. Si un dossier plus large de la bibliothèque le contient, ses photos y sont rattachées
 * (avec leurs étiquettes, notes et personnes) ; sinon elles sortent de la bibliothèque (les fichiers sur le disque ne sont jamais touchés).
 */
function removeAlbum(albumId) {
  const album = db.prepare('SELECT id, path FROM albums WHERE id = ?').get(albumId);
  if (!album) return;
  db.transaction(() => {
    const parents = db.prepare('SELECT id, path FROM albums WHERE id <> ?').all(albumId).filter((a) => isInside(album.path + path.sep + 'x', a.path))
      .sort((a, b) => trimSep(b.path).length - trimSep(a.path).length);
    if (parents.length) db.prepare('UPDATE afiles SET album_id = ? WHERE album_id = ?').run(parents[0].id, albumId);
    db.prepare('DELETE FROM albums WHERE id = ?').run(albumId);
    if (parents.length) updateAlbumStats(parents[0].id);
  })();
}

// ─── Virtual albums ───────────────────────────────────────────────────────────

// Un album intelligent est défini par une règle (étiquettes, personnes, note minimale, période) : il se remplit seul.
const RULE_KEYS = ['tags', 'people', 'minRating', 'yearFrom', 'yearTo', 'query', 'favorite'];
function normalizeRule(rule) {
  const r = {};
  if (!rule || typeof rule !== 'object') return null;
  for (const k of ['tags', 'people']) {
    const a = Array.isArray(rule[k]) ? rule[k].filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()) : [];
    if (a.length) r[k] = [...new Set(a)];
  }
  if (Number(rule.minRating) > 0) r.minRating = Math.min(5, Math.trunc(Number(rule.minRating)));
  for (const k of ['yearFrom', 'yearTo']) if (Number.isFinite(Number(rule[k])) && rule[k] !== '' && rule[k] != null) r[k] = Math.trunc(Number(rule[k]));
  if (typeof rule.query === 'string' && rule.query.trim()) r.query = rule.query.trim();
  if (rule.favorite) r.favorite = true;
  return Object.keys(r).length ? r : null;
}
function ruleToFilter(rule) {
  const f = {};
  if (rule.tags) f.tags = rule.tags;
  if (rule.people) f.people = rule.people;
  if (rule.minRating) f.rating = rule.minRating;
  if (rule.favorite) f.isFavorite = true;
  if (rule.query) f.query = rule.query;
  if (rule.yearFrom != null) f.dateFrom = new Date(rule.yearFrom, 0, 1).getTime();
  if (rule.yearTo != null) f.dateTo = new Date(rule.yearTo, 11, 31, 23, 59, 59, 999).getTime();
  return f;
}
const parseRule = (s) => { try { return s ? normalizeRule(JSON.parse(s)) : null; } catch (_) { return null; } };

function listValbums() {
  const rows = db.prepare(`
    SELECT v.id, v.name, v.created_at, v.rule, COUNT(f.id) as file_count
    FROM valbums v
    LEFT JOIN valb_files vf ON vf.album_id = v.id LEFT JOIN afiles f ON f.id = vf.file_id AND ${NOT_REPLACED}
    GROUP BY v.id ORDER BY v.name ASC
  `).all();
  return rows.map((v) => {
    const rule = parseRule(v.rule);
    if (!rule) return { id: v.id, name: v.name, created_at: v.created_at, file_count: v.file_count, rule: null };
    return { id: v.id, name: v.name, created_at: v.created_at, rule, file_count: countFiles(ruleToFilter(rule)) };
  });
}

function countFiles(filter) {
  return listFiles(null, { limit: 1e9, filter }).length;
}

function createValb(name, rule = null) {
  const r = normalizeRule(rule);
  if (rule && !r) throw new Error(tr("La règle de l'album est vide"));
  const info = db.prepare('INSERT INTO valbums (name, rule) VALUES (?, ?)').run(name.trim(), r ? JSON.stringify(r) : null);
  return { id: info.lastInsertRowid, name: name.trim(), file_count: r ? countFiles(ruleToFilter(r)) : 0, created_at: Math.floor(Date.now() / 1000), rule: r };
}

function renameValb(id, name) {
  db.prepare('UPDATE valbums SET name = ? WHERE id = ?').run(name.trim(), id);
}

function deleteValb(id) {
  db.prepare('DELETE FROM valbums WHERE id = ?').run(id);
}

function addFilesToValb(albumId, fileIds) {
  const insert = db.prepare('INSERT OR IGNORE INTO valb_files (album_id, file_id) VALUES (?, ?)');
  const run = db.transaction(() => fileIds.forEach(fid => insert.run(albumId, fid)));
  run();
}

function removeFilesFromValb(albumId, fileIds) {
  const del = db.prepare('DELETE FROM valb_files WHERE album_id = ? AND file_id = ?');
  const run = db.transaction(() => fileIds.forEach(fid => del.run(albumId, fid)));
  run();
}

function listValbFiles(albumId) {
  const rule = parseRule(db.prepare('SELECT rule FROM valbums WHERE id = ?').get(albumId)?.rule);
  if (rule) return listFiles(null, { limit: 1e9, sort: 'taken_date', filter: ruleToFilter(rule) });
  const rows = db.prepare(`
    SELECT f.*, GROUP_CONCAT(DISTINCT t.name) as tags, ${PEOPLE_JSON} as people
    FROM afiles f
    JOIN valb_files vf ON vf.file_id = f.id
    LEFT JOIN afile_tags ft ON ft.file_id = f.id
    LEFT JOIN atags t ON t.id = ft.tag_id
    WHERE vf.album_id = ? AND ${NOT_REPLACED}
    GROUP BY f.id
    ORDER BY vf.added_at DESC
  `).all(albumId);
  return rows.map(f => ({ ...f, tags: f.tags ? f.tags.split(',') : [], people: parsePeople(f.people) }));
}

// ─── Stats ────────────────────────────────────────────────────────────────────

function getStats() {
  const photos = db.prepare(`SELECT COUNT(*) as n FROM afiles f WHERE ${NOT_ACT}`).get().n;
  const albums = db.prepare('SELECT COUNT(*) as n FROM albums WHERE path <> ?').get(LOOSE).n;
  // Photos ajoutées sans leur dossier (depuis un GEDCOM, par exemple) : elles ne sont comptées dans aucun dossier de la bibliothèque.
  const loose = db.prepare(`SELECT COUNT(*) as n FROM afiles f WHERE f.album_id IN (SELECT id FROM albums WHERE path = ?) AND ${NOT_ACT}`).get(LOOSE).n;
  const persons = gen.countPeople();
  const tags = db.prepare('SELECT COUNT(*) as n FROM atags').get().n;
  const cameras = db.prepare(
    "SELECT e_make as make, e_model as model, COUNT(*) as count FROM afiles WHERE e_make IS NOT NULL GROUP BY e_make, e_model ORDER BY count DESC LIMIT 10"
  ).all();
  const byMonth = db.prepare(`
    SELECT strftime('%Y-%m', taken_date/1000, 'unixepoch') as month, COUNT(*) as count
    FROM afiles f WHERE taken_date IS NOT NULL AND ${NOT_ACT}
    GROUP BY month ORDER BY month ASC LIMIT 24
  `).all();
  const recentFiles = db.prepare(
    `SELECT id, name, taken_date FROM afiles f WHERE ${NOT_ACT} ORDER BY taken_date DESC LIMIT 8`
  ).all();
  const topRated = db.prepare(
    `SELECT id, name, rating FROM afiles f WHERE rating >= 4 AND ${NOT_ACT} ORDER BY rating DESC, taken_date DESC LIMIT 5`
  ).all();
  return { photos, albums, loose, persons, tags, cameras, byMonth, recentFiles, topRated };
}

// ─── Tags ─────────────────────────────────────────────────────────────────────

function listTags() {
  return db.prepare(`
    SELECT t.id, t.name, COUNT(ft.file_id) as photo_count
    FROM atags t
    LEFT JOIN afile_tags ft ON ft.tag_id = t.id
    GROUP BY t.id ORDER BY photo_count DESC, t.name ASC
  `).all();
}

function renameTag(oldName, newName) {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error(tr("Le nom du tag ne peut pas être vide"));
  db.prepare('UPDATE atags SET name = ? WHERE name = ?').run(trimmed, oldName);
}

function deleteTag(name) {
  db.prepare('DELETE FROM atags WHERE name = ?').run(name);
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

/**
 * Retire de la base les photos d'un dossier qui n'existent plus sur le disque. Garde-fou : une photo absente de la liste du scan
 * n'est retirée que si le fichier est réellement introuvable (un dossier momentanément illisible ne doit jamais vider la bibliothèque).
 */
function removeDeletedFiles(albumId, presentPaths, { exists = fs.existsSync } = {}) {
  const existing = db.prepare('SELECT id, path FROM afiles WHERE album_id = ?').all(albumId);
  const pathSet = new Set(presentPaths);
  const toDelete = existing.filter(f => !pathSet.has(f.path) && !exists(f.path));
  if (toDelete.length > 0) {
    const del = db.prepare('DELETE FROM afiles WHERE id = ?');
    const run = db.transaction((rows) => { for (const r of rows) del.run(r.id); });
    run(toDelete);
  }
  return toDelete.length;
}

// ─── Généalogie (voir genealogy.cjs) ────────────────────────────────────────

// ─── Reset ────────────────────────────────────────────────────────────────────

/** Copie cohérente de toute la base dans un fichier (même pendant que l'application l'utilise). */
function backupTo(filePath) {
  const fs = require('fs');
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath); // VACUUM INTO refuse d'écraser ; l'utilisateur a déjà confirmé
  db.exec(`VACUUM INTO '${String(filePath).replace(/'/g, "''")}'`);
}

function resetDatabase() {
  db.exec('DELETE FROM albums; DELETE FROM atags; DELETE FROM people; DELETE FROM places;');
}

// Bibliothèques créées avant la règle « un dossier = les photos les plus précises » : un dossier ajouté après son parent était vide.
try { const n = rehomeNestedAlbums(); if (n) console.log(`📁 ${n} photo(s) rattachée(s) à leur dossier le plus précis`); }
catch (err) { console.warn('Rattachement des dossiers imbriqués ignoré :', err.message); }

module.exports = {
  listAlbums, looseAlbum: () => addAlbum(LOOSE, 'Documents'), addAlbum, updateAlbumStats, removeAlbum, albumOfPath, rehomeNestedAlbums,
  countFilesMatching, homeTodo, filterFacets, listValbums, createValb, setTakenDate, normalizeRule, ruleToFilter, renameValb, deleteValb, addFilesToValb, removeFilesFromValb, listValbFiles,
  upsertFile, listFiles, getFileByPath, pendingOrientation, withoutThumbnail, photoReadable, orientationPending, setOrientation, getFileById, removeDeletedFiles, updateMetadata, bulkUpdateMetadata,
  getFilesByIds, updateFilePath,
  getThumbnail, storeThumbnail, dropThumbnail, hasThumbnail,
  listPersons, addPerson, renamePerson, deletePerson, updatePersonGender, renamePersonById, deletePersonById,
  getStats, listTags, renameTag, deleteTag,
  resetDatabase, backupTo,
  sidecars, // synchronisation avec les fichiers XMP
  acts, // actes numérisés distingués des photos
  renamer, // renommage des photos (aperçu, journal, annulation)
  hasher, // empreintes SHA-256 et doublons
  faces, // reconnaissance faciale locale (visages, regroupements, suggestions)
  publicDb,
  sqlite: db, // poignée SQLite brute (modules qui exécutent leurs propres requêtes)
  history, gen, // couche généalogie (personnes UUID, relations, événements, liens photo, exports)
};
