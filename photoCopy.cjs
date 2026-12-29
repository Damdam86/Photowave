// Une copie retouchée reprend tout ce qu'on savait de l'original : date, légende, lieu, note, mots-clés, personnes, visages et événements.
/** @param move  boîte relative dans l'original → boîte dans la copie, ou null si elle a été coupée au recadrage */
/** Lignes d'une table reprises d'une photo à l'autre (toutes les colonnes, sauf la photo elle-même). */
function copyRows(db, table, from, to) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).filter((c) => c !== 'file_id');
  if (cols.length) db.prepare(`INSERT OR IGNORE INTO ${table} (file_id, ${cols.join(', ')}) SELECT ?, ${cols.join(', ')} FROM ${table} WHERE file_id = ?`).run(to, from);
}
const PLACES = ['afile_tags', 'event_files', 'valb_files', 'acts', 'act_people'];       // mots-clés, événements, albums, description d'acte

function copyPhotoInfo(db, from, to, { move }) {
  db.transaction(() => {
    db.prepare(`UPDATE afiles SET (taken_date, date_text, date_source, comments, location, gps_lat, gps_lon, rating, is_favorite, e_make, e_model, e_lens)
      = (SELECT taken_date, date_text, CASE WHEN date_source IS NULL AND taken_date = modified_at THEN 'file' ELSE date_source END, comments, location, gps_lat, gps_lon, rating, is_favorite, e_make, e_model, e_lens FROM afiles WHERE id = @from), edited_from = @from WHERE id = @to`).run({ from, to });
    for (const t of PLACES) copyRows(db, t, from, to);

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

/**
 * La retouche d'une copie a été reprise : ses visages suivent le nouveau cadre.
 * @param move  boîte dans l'ancienne version → boîte dans la nouvelle, ou null si elle en est sortie
 * @param back  { from, wasOut, move } : visages de l'original absents de l'ancienne version, et qui reviennent dans la nouvelle
 */
function reframePhoto(db, id, { move, back = null }) {
  db.transaction(() => {
    const gone = new Set(), kept = new Set(), nameOf = db.prepare('SELECT id FROM people WHERE name = ?').pluck();
    const set = db.prepare('UPDATE faces SET x = ?, y = ?, w = ?, h = ? WHERE id = ?'), del = db.prepare('DELETE FROM faces WHERE id = ?');
    for (const f of db.prepare('SELECT id, x, y, w, h, person_id, status FROM faces WHERE file_id = ?').all(id)) {
      const b = move(f);
      if (f.status === 'confirmed' && f.person_id) (b ? kept : gone).add(f.person_id);
      if (b) set.run(b.x, b.y, b.w, b.h, f.id); else del.run(f.id);
    }
    const read = (file) => { try { const t = JSON.parse(db.prepare('SELECT face_tags FROM afiles WHERE id = ?').pluck().get(file) || '[]'); return Array.isArray(t) ? t : []; } catch { return []; } };
    const box = (t) => ([t.x, t.y, t.width, t.height].every(Number.isFinite) ? { x: t.x / 100, y: t.y / 100, w: t.width / 100, h: t.height / 100 } : null);
    const put = (t, b) => ({ ...t, x: b.x * 100, y: b.y * 100, width: b.w * 100, height: b.h * 100 });
    const tags = read(id).flatMap((t) => { const o = box(t), b = o && move(o); for (const p of t.person ? nameOf.all(t.person) : []) (b ? kept : gone).add(p); return b ? [put(t, b)] : []; });
    if (back) {
      const cols = db.prepare('PRAGMA table_info(faces)').all().map((c) => c.name).filter((c) => !['id', 'file_id', 'x', 'y', 'w', 'h', 'landmarks', 'created_at'].includes(c));
      const add = db.prepare(`INSERT INTO faces (id, file_id, x, y, w, h, ${cols.join(', ')}) SELECT ?, ?, ?, ?, ?, ?, ${cols.join(', ')} FROM faces WHERE id = ?`);
      const again = new Set();
      for (const f of db.prepare('SELECT id, x, y, w, h, person_id, status FROM faces WHERE file_id = ?').all(back.from)) {
        const b = back.wasOut(f) ? back.move(f) : null;
        if (b) { add.run(require('crypto').randomUUID(), id, b.x, b.y, b.w, b.h, f.id); if (f.status === 'confirmed' && f.person_id) again.add(f.person_id); }
      }
      for (const t of read(back.from)) { const o = box(t), b = o && back.wasOut(o) ? back.move(o) : null; if (b) { tags.push(put(t, b)); for (const p of t.person ? nameOf.all(t.person) : []) again.add(p); } }
      for (const p of again) { kept.add(p); db.prepare('INSERT OR IGNORE INTO media_people (file_id, person_id, status, confidence, reason) SELECT ?, person_id, status, confidence, reason FROM media_people WHERE file_id = ? AND person_id = ?').run(id, back.from, p); }
    }
    db.prepare('UPDATE afiles SET face_tags = ? WHERE id = ?').run(tags.length ? JSON.stringify(tags) : null, id);
    for (const p of gone) if (!kept.has(p)) db.prepare('DELETE FROM media_people WHERE file_id = ? AND person_id = ?').run(id, p);
  })();
}

/** Retour à l'original : ce qui a été noté entre-temps sur la version retouchée lui revient (date, légende, lieu, note, mots-clés, albums, personnes). */
function bringBack(db, from, to) {
  db.transaction(() => {
    db.prepare(`UPDATE afiles SET (taken_date, date_text, date_source, comments, location, gps_lat, gps_lon, rating, is_favorite)
      = (SELECT taken_date, date_text, date_source, comments, location, gps_lat, gps_lon, rating, is_favorite FROM afiles WHERE id = ?) WHERE id = ?`).run(from, to);
    for (const t of PLACES) copyRows(db, t, from, to);
    db.prepare(`INSERT INTO media_people (file_id, person_id, status, confidence, reason) SELECT ?, person_id, status, confidence, reason FROM media_people WHERE file_id = ? AND status = 'confirmed'
      ON CONFLICT (file_id, person_id) DO UPDATE SET status = 'confirmed'`).run(to, from);
  })();
}
module.exports = { copyPhotoInfo, reframePhoto, bringBack };
