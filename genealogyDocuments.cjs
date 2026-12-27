// Documents joints : acte numérisé, PDF, scan, enregistrement sonore… rattachés à une personne, un événement, une union ou une source.
// PhotoWave retient le CHEMIN du fichier (le document reste où il est) ; supprimer la pièce jointe ne supprime jamais le fichier.
// Seuls des types de documents courants sont acceptés : un exécutable ou un script ne peut ni être joint ni être ouvert.

const { tr } = require('./i18n.cjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ALLOWED_EXT = new Set([
  'pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic',
  'txt', 'rtf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'csv', 'ged',
  'mp3', 'wav', 'm4a', 'ogg', 'flac', 'mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm',
]);
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp']);
const TARGETS = { person: 'people', event: 'events', union: 'unions', source: 'sources' };
const MAX_PER_TARGET = 200;

const extOf = (p) => path.extname(p).slice(1).toLowerCase();
const isAllowedPath = (p) => typeof p === 'string' && path.isAbsolute(p) && !p.includes('\0') && ALLOWED_EXT.has(extOf(p));

function createDocuments(db, gen, { fsImpl = fs } = {}) {
  const must = (ok, msg) => { if (!ok) throw new Error(msg); };

  function addDocuments(targetType, targetId, paths) {
    must(TARGETS[targetType], tr("Type de cible inconnu"));
    must(db.prepare(`SELECT 1 FROM ${TARGETS[targetType]} WHERE id = ?`).get(targetId), tr("Cible introuvable"));
    must(Array.isArray(paths) && paths.length > 0 && paths.length <= 50, tr("Choisissez de 1 à 50 fichiers"));
    const have = db.prepare('SELECT COUNT(*) AS n FROM documents WHERE target_type = ? AND target_id = ?').get(targetType, targetId).n;
    must(have + paths.length <= MAX_PER_TARGET, tr("{0} documents au plus ici", MAX_PER_TARGET));
    const added = [], refused = [];
    const ins = db.prepare('INSERT OR IGNORE INTO documents (id, target_type, target_id, path, label, ext, size) VALUES (?,?,?,?,?,?,?)');
    for (const p of paths) {
      if (!isAllowedPath(p)) { refused.push({ path: String(p), reason: tr("Type de fichier non pris en charge") }); continue; }
      let st;
      try { st = fsImpl.statSync(p); } catch (_) { refused.push({ path: p, reason: tr("Fichier introuvable") }); continue; }
      if (!st.isFile()) { refused.push({ path: p, reason: tr("Ce n'est pas un fichier") }); continue; }
      const id = crypto.randomUUID();
      const r = ins.run(id, targetType, targetId, p, path.basename(p), extOf(p), st.size);
      if (r.changes) added.push(id); else refused.push({ path: p, reason: tr("Déjà joint ici") });
    }
    return { added, refused };
  }

  /** Documents d'une cible, avec « missing » si le fichier a été déplacé ou supprimé depuis. */
  function listDocuments(targetType, targetId) {
    must(TARGETS[targetType], tr("Type de cible inconnu"));
    return db.prepare(`SELECT id, path, label, ext, size, added_at, (SELECT a.file_id FROM acts a JOIN afiles f ON f.id = a.file_id WHERE f.path = documents.path) AS actFileId
      FROM documents WHERE target_type = ? AND target_id = ? ORDER BY added_at, rowid`).all(targetType, targetId)
      .map((d) => ({ ...d, isImage: IMAGE_EXT.has(d.ext), missing: !fsImpl.existsSync(d.path) }));
  }
  const documentCounts = (personId) => {
    const out = { person: db.prepare("SELECT COUNT(*) AS n FROM documents WHERE target_type = 'person' AND target_id = ?").get(personId).n, event: {} };
    for (const r of db.prepare(`SELECT d.target_id AS id, COUNT(*) AS n FROM documents d JOIN events e ON e.id = d.target_id WHERE d.target_type = 'event' AND e.person_id = ? GROUP BY d.target_id`).all(personId)) out.event[r.id] = r.n;
    return out;
  };
  /** Chemin d'un document enregistré, prêt à être ouvert ; refuse tout ce qui n'a pas été joint ou dont le type n'est plus accepté. */
  function openablePath(id) {
    const d = db.prepare('SELECT path FROM documents WHERE id = ?').get(id);
    must(d, tr("Document introuvable"));
    must(isAllowedPath(d.path), tr("Type de fichier non pris en charge"));
    must(fsImpl.existsSync(d.path), tr("Le fichier a été déplacé ou supprimé"));
    return d.path;
  }
  const removeDocument = (id) => db.prepare('DELETE FROM documents WHERE id = ?').run(id).changes > 0;

  return { addDocuments, listDocuments, documentCounts, openablePath, removeDocument, isAllowedDocumentPath: isAllowedPath, ALLOWED_EXT };
}

module.exports = createDocuments;
