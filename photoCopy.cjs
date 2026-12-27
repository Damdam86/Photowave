// Une copie retouchée reprend tout ce qu'on savait de l'original : date, légende, lieu, note, mots-clés, personnes, visages et événements.
/** @param move  boîte relative dans l'original → boîte dans la copie, ou null si elle a été coupée au recadrage */
function copyPhotoInfo(db, from, to, { move }) {
  db.transaction(() => {
    db.prepare(`UPDATE afiles SET (taken_date, date_text, date_source, comments, location, gps_lat, gps_lon, rating, is_favorite, e_make, e_model, e_lens)
      = (SELECT taken_date, date_text, CASE WHEN date_source IS NULL AND taken_date = modified_at THEN 'file' ELSE date_source END, comments, location, gps_lat, gps_lon, rating, is_favorite, e_make, e_model, e_lens FROM afiles WHERE id = @from), edited_from = @from WHERE id = @to`).run({ from, to });
    db.prepare('INSERT OR IGNORE INTO afile_tags (file_id, tag_id) SELECT ?, tag_id FROM afile_tags WHERE file_id = ?').run(to, from);
    db.prepare('INSERT OR IGNORE INTO event_files (event_id, file_id) SELECT event_id, ? FROM event_files WHERE file_id = ?').run(to, from);

    const gone = new Set(), kept = new Set(), cols = db.prepare('PRAGMA table_info(faces)').all().map((c) => c.name).filter((c) => !['id', 'file_id', 'x', 'y', 'w', 'h', 'landmarks', 'created_at'].includes(c));
    const add = db.prepare(`INSERT INTO faces (id, file_id, x, y, w, h, ${cols.join(', ')}) SELECT ?, ?, ?, ?, ?, ?, ${cols.join(', ')} FROM faces WHERE id = ?`);
    for (const f of db.prepare('SELECT id, x, y, w, h, person_id, status FROM faces WHERE file_id = ?').all(from)) {
      const b = move(f), named = f.status === 'confirmed' && f.person_id;
      if (b) add.run(require('crypto').randomUUID(), to, b.x, b.y, b.w, b.h, f.id);
      if (named) (b ? kept : gone).add(f.person_id);
    }
    const row = db.prepare('SELECT face_tags, faces_scanned FROM afiles WHERE id = ?').get(from);
    let tags = [];
    try { tags = JSON.parse(row.face_tags || '[]'); } catch { /* étiquettes illisibles : ignorées */ }
    const nameOf = db.prepare('SELECT id FROM people WHERE name = ?').pluck();
    const moved = (Array.isArray(tags) ? tags : []).flatMap((t) => {
      const b = [t.x, t.y, t.width, t.height].every(Number.isFinite) ? move({ x: t.x / 100, y: t.y / 100, w: t.width / 100, h: t.height / 100 }) : null, who = t.person ? nameOf.all(t.person) : [];
      for (const id of who) (b ? kept : gone).add(id);
      return b ? [{ ...t, x: b.x * 100, y: b.y * 100, width: b.w * 100, height: b.h * 100 }] : [];
    });
    db.prepare('UPDATE afiles SET face_tags = ?, faces_scanned = ? WHERE id = ?').run(moved.length ? JSON.stringify(moved) : null, row.faces_scanned, to);
    // Une personne dont le visage a été coupé n'est plus sur la copie ; sans visage repéré, on ne peut pas le savoir et on la garde.
    for (const m of db.prepare('SELECT person_id, status, confidence, reason FROM media_people WHERE file_id = ?').all(from)) {
      if (gone.has(m.person_id) && !kept.has(m.person_id)) continue;
      db.prepare('INSERT OR IGNORE INTO media_people (file_id, person_id, status, confidence, reason) VALUES (?,?,?,?,?)').run(to, m.person_id, m.status, m.confidence, m.reason);
    }
  })();
}
module.exports = { copyPhotoInfo };
