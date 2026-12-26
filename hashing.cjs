// Empreinte SHA-256 du contenu des photos : identité stable (même après renommage ou déplacement)
// et détection des doublons exacts. Calculée en arrière-plan, sans bloquer l'interface.
const crypto = require('crypto');
const fs = require('fs');

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });
}

function createHasher(db) {
  let running = false;

  const progress = () => db.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN sha256 IS NOT NULL THEN 1 ELSE 0 END) AS hashed FROM afiles").get();

  /** Calcule les empreintes manquantes, par lots. Une seule exécution à la fois. */
  async function hashPending({ batch = 25, onProgress } = {}) {
    if (running) return { alreadyRunning: true };
    running = true;
    const failed = new Set();
    let done = 0;
    try {
      for (;;) {
        const rows = db.prepare('SELECT id, path FROM afiles WHERE sha256 IS NULL ORDER BY id LIMIT ?').all(batch + failed.size)
          .filter((r) => !failed.has(r.id)).slice(0, batch);
        if (!rows.length) break;
        for (const r of rows) {
          try {
            const hash = await hashFile(r.path);
            // Ne pas enregistrer si le fichier a changé pendant le calcul (le scan remettra NULL).
            db.prepare('UPDATE afiles SET sha256 = ? WHERE id = ? AND path = ?').run(hash, r.id, r.path);
            done++;
          } catch (_) { failed.add(r.id); }
        }
        onProgress?.(progress());
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      running = false;
    }
    return { hashed: done, failed: failed.size };
  }

  /** Groupes de photos au contenu strictement identique. */
  function duplicateGroups(limit = 200) {
    const groups = db.prepare(`
      SELECT sha256, COUNT(*) AS count, MAX(size) AS size FROM afiles
      WHERE sha256 IS NOT NULL AND sha256 <> ''
      GROUP BY sha256 HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC, MAX(size) DESC LIMIT ?`).all(limit);
    const files = db.prepare('SELECT id, name, path, album_id, size, taken_date FROM afiles WHERE sha256 = ? ORDER BY path');
    return groups.map((g) => ({ ...g, files: files.all(g.sha256) }));
  }

  return { hashPending, duplicateGroups, progress, isRunning: () => running };
}

module.exports = { hashFile, createHasher };
