// Synchronisation base <-> sidecars XMP (voir xmp.cjs pour le format et les garde-fous).
const { tr } = require('./i18n.cjs');
const xmp = require('./xmp.cjs');

const yieldToUi = () => new Promise((resolve) => setImmediate(resolve));
const MAX_DETAILS = 20;

function createSidecarSync(db, gen) {
  // ─── Réglages ──────────────────────────────────────────────────────────────
  const STYLES = ['adobe', 'appended'];
  const getSettings = () => ({
    autoWrite: gen.meta.get('xmp_autowrite') === '1',
    style: STYLES.includes(gen.meta.get('xmp_style')) ? gen.meta.get('xmp_style') : 'adobe',
  });
  function setSettings({ autoWrite, style }) {
    if (typeof autoWrite === 'boolean') gen.meta.set('xmp_autowrite', autoWrite ? '1' : '0');
    if (style !== undefined) {
      if (!STYLES.includes(style)) throw new Error(tr("Format de sidecar inconnu"));
      gen.meta.set('xmp_style', style);
    }
    return getSettings();
  }

  // ─── Données d'une photo ───────────────────────────────────────────────────
  function getFile(fileId) {
    const f = db.prepare('SELECT id, name, path, width, height, rating, comments, is_favorite, face_tags FROM afiles WHERE id = ?').get(fileId);
    if (!f) return null;
    const tags = db.prepare('SELECT t.name FROM afile_tags ft JOIN atags t ON t.id = ft.tag_id WHERE ft.file_id = ? ORDER BY t.name').all(fileId).map((r) => r.name);
    const people = db.prepare(`SELECT p.id, p.name FROM media_people mp JOIN people p ON p.id = mp.person_id
                               WHERE mp.file_id = ? AND mp.status = 'confirmed' ORDER BY mp.created_at, p.name`).all(fileId);
    let regions = [];
    try {
      const parsed = f.face_tags ? JSON.parse(f.face_tags) : [];
      regions = (Array.isArray(parsed) ? parsed : []).filter((t) => t && t.person).map((t) => ({ person: t.person, x: t.x, y: t.y, width: t.width, height: t.height }));
    } catch (_) { /* zones illisibles : ignorées */ }
    return {
      id: f.id, path: f.path, rating: f.rating || 0, comments: f.comments || '', favorite: !!f.is_favorite,
      data: { name: f.name, width: f.width, height: f.height, rating: f.rating || 0, favorite: !!f.is_favorite, comments: f.comments || '', tags, people, regions },
    };
  }

  function fileIds({ albumId, fileIds: ids } = {}) {
    if (Array.isArray(ids)) return ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    if (albumId != null) return db.prepare("SELECT id FROM afiles WHERE album_id = ? AND COALESCE(file_type, '') <> 'pdf' ORDER BY id").all(Number(albumId)).map((r) => r.id);
    return db.prepare("SELECT id FROM afiles WHERE COALESCE(file_type, '') <> 'pdf' ORDER BY id").all().map((r) => r.id);
  }

  // ─── Écriture ──────────────────────────────────────────────────────────────
  async function writeAll(scope = {}, { onProgress } = {}) {
    const style = getSettings().style;
    const ids = fileIds(scope);
    const out = { total: ids.length, written: 0, unchanged: 0, empty: 0, conflicts: 0, errors: 0, details: [] };
    for (let i = 0; i < ids.length; i++) {
      const f = getFile(ids[i]);
      if (f) {
        const r = xmp.writeSidecar(f.path, f.data, style);
        if (r.status === 'written') out.written++;
        else if (r.status === 'unchanged') out.unchanged++;
        else if (r.status === 'empty') out.empty++;
        else {
          if (r.status === 'conflict') out.conflicts++; else out.errors++;
          if (out.details.length < MAX_DETAILS) out.details.push({ path: r.path, reason: r.reason });
        }
      }
      if (i % 25 === 24) { onProgress?.({ done: i + 1, total: ids.length }); await yieldToUi(); }
    }
    return out;
  }

  // ─── Lecture (reconstruction) ──────────────────────────────────────────────
  /** Complète la base avec le contenu d'un sidecar. N'écrase JAMAIS une valeur déjà présente. */
  function applySidecar(fileId, info) {
    const cur = getFile(fileId);
    const res = { tags: 0, people: 0, rating: false, comments: false, favorite: false };
    if (!cur || !info) return res;
    db.transaction(() => {
      const have = new Set(cur.data.tags.map((t) => t.toLowerCase()));
      for (const tag of info.tags || []) {
        if (have.has(tag.toLowerCase())) continue;
        db.prepare('INSERT OR IGNORE INTO atags (name) VALUES (?)').run(tag);
        const t = db.prepare('SELECT id FROM atags WHERE name = ?').get(tag);
        db.prepare('INSERT OR IGNORE INTO afile_tags (file_id, tag_id) VALUES (?, ?)').run(fileId, t.id);
        have.add(tag.toLowerCase()); res.tags++;
      }
      for (const p of info.people || []) {
        const known = p.id ? gen.getPerson(p.id) : null;
        const person = known || gen.findOrCreateByName(p.name);
        const exists = db.prepare('SELECT 1 FROM media_people WHERE file_id = ? AND person_id = ?').get(fileId, person.id);
        if (exists) continue; // confirmé, suggéré ou rejeté : la base fait foi
        gen.linkFile({ file_id: fileId, person_id: person.id, status: 'confirmed' });
        res.people++;
      }
      if (!cur.rating && info.rating > 0) { db.prepare('UPDATE afiles SET rating = ? WHERE id = ?').run(Math.min(5, info.rating), fileId); res.rating = true; }
      if (!cur.comments && info.comments) { db.prepare('UPDATE afiles SET comments = ? WHERE id = ?').run(info.comments, fileId); res.comments = true; }
      if (!cur.favorite && info.favorite) { db.prepare('UPDATE afiles SET is_favorite = 1 WHERE id = ?').run(fileId); res.favorite = true; }
    })();
    return res;
  }

  async function readAll(scope = {}, { onProgress } = {}) {
    const style = getSettings().style;
    const ids = fileIds(scope);
    const out = { total: ids.length, found: 0, tags: 0, people: 0, rating: 0, comments: 0, favorites: 0 };
    for (let i = 0; i < ids.length; i++) {
      const f = getFile(ids[i]);
      const info = f ? xmp.readSidecar(f.path, style) : null;
      if (info && info.managed) {
        out.found++;
        const r = applySidecar(ids[i], info);
        out.tags += r.tags; out.people += r.people;
        out.rating += r.rating ? 1 : 0; out.comments += r.comments ? 1 : 0; out.favorites += r.favorite ? 1 : 0;
      }
      if (i % 25 === 24) { onProgress?.({ done: i + 1, total: ids.length }); await yieldToUi(); }
    }
    return out;
  }

  return { getSettings, setSettings, getFile, fileIds, writeAll, readAll, applySidecar };
}

module.exports = createSidecarSync;
