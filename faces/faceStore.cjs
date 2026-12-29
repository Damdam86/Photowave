// Stockage et logique métier des visages : regroupement, suggestions, attribution à une personne.
// Tout est local ; les empreintes ne sont jamais exportées (ni JSON, ni GEDCOM, ni XMP).
const { tr } = require('../i18n.cjs');
const { REPLACED } = require('../acts.cjs');
const crypto = require('crypto');
const fm = require('./faceMath.cjs');

const yieldToUi = () => new Promise((resolve) => setImmediate(resolve));
const uuid = () => crypto.randomUUID();
const dataUrl = (buf) => (buf ? `data:image/jpeg;base64,${Buffer.from(buf).toString('base64')}` : null);
const EXEMPLARS_PER_PERSON = 40;

function createFaceStore(db, gen, { modelId }) {
  // ─── Réglages ──────────────────────────────────────────────────────────────
  const getSettings = () => ({
    enabled: gen.meta.get('faces_enabled') === '1',
    sensitivity: fm.SENSITIVITY[gen.meta.get('faces_sensitivity')] ? gen.meta.get('faces_sensitivity') : 'balanced',
    modelsDir: gen.meta.get('faces_models_dir') || null,
  });
  function setSettings({ enabled, sensitivity, modelsDir }) {
    if (typeof enabled === 'boolean') gen.meta.set('faces_enabled', enabled ? '1' : '0');
    if (sensitivity !== undefined) {
      if (!fm.SENSITIVITY[sensitivity]) throw new Error(tr("Sensibilité inconnue"));
      gen.meta.set('faces_sensitivity', sensitivity);
    }
    if (modelsDir !== undefined) modelsDir ? gen.meta.set('faces_models_dir', String(modelsDir)) : gen.meta.del('faces_models_dir');
    return getSettings();
  }
  const thresholds = () => fm.SENSITIVITY[getSettings().sensitivity];

  // ─── Analyse des photos ────────────────────────────────────────────────────
  const pendingCount = () => db.prepare("SELECT COUNT(*) AS n FROM afiles WHERE faces_scanned IS NULL AND COALESCE(file_type, '') <> 'pdf' AND id NOT IN (SELECT file_id FROM acts)").get().n;
  const pendingFiles = (limit = 20) => db.prepare("SELECT id, path, name, width, height FROM afiles WHERE faces_scanned IS NULL AND COALESCE(file_type, '') <> 'pdf' AND id NOT IN (SELECT file_id FROM acts) ORDER BY id LIMIT ?").all(limit);
  const markScanned = (fileId, tag) => db.prepare('UPDATE afiles SET faces_scanned = ? WHERE id = ?').run(tag, fileId);
  const resetErrors = () => db.prepare("UPDATE afiles SET faces_scanned = NULL WHERE faces_scanned LIKE 'error:%'").run().changes;

  /** Enregistre les visages d'une photo (remplace ceux qui n'ont pas été validés par l'utilisateur). */
  function saveFaces(fileId, faces) {
    db.transaction(() => {
      db.prepare("DELETE FROM faces WHERE file_id = ? AND status IN ('unassigned','suggested')").run(fileId);
      const ins = db.prepare(`INSERT INTO faces (id, file_id, x, y, w, h, score, quality, landmarks, embedding, thumb, model)
                              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const f of faces) {
        ins.run(uuid(), fileId, f.rel.x, f.rel.y, f.rel.w, f.rel.h, f.score, f.quality ?? 0, JSON.stringify(f.landmarks || []),
          f.embedding ? fm.embeddingToBlob(f.embedding) : null, f.thumb || null, modelId);
      }
      markScanned(fileId, modelId);
      adoptManualTags(fileId);
    })();
    return faces.length;
  }

  function stats() {
    const one = (sql) => db.prepare(sql).get().n;
    const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM faces GROUP BY status').all().map((r) => [r.status, r.n]));
    return {
      photos: one("SELECT COUNT(*) AS n FROM afiles WHERE COALESCE(file_type, '') <> 'pdf' AND id NOT IN (SELECT file_id FROM acts)"),
      scanned: one("SELECT COUNT(*) AS n FROM afiles WHERE COALESCE(file_type, '') <> 'pdf' AND id NOT IN (SELECT file_id FROM acts) AND faces_scanned IS NOT NULL AND faces_scanned NOT LIKE 'error:%'"),
      errors: one("SELECT COUNT(*) AS n FROM afiles WHERE faces_scanned LIKE 'error:%'"),
      faces: one('SELECT COUNT(*) AS n FROM faces'),
      unassigned: byStatus.unassigned || 0, suggested: byStatus.suggested || 0, confirmed: byStatus.confirmed || 0, ignored: byStatus.ignored || 0,
      groups: one("SELECT COUNT(DISTINCT cluster_id) AS n FROM faces WHERE status = 'unassigned' AND cluster_id IS NOT NULL"),
    };
  }

  // ─── Étiquettes de visage historiques (afiles.face_tags) ───────────────────
  // L'écran d'étiquetage, les exports XMP (zones MWG) et le reste de l'application les utilisent déjà.
  function editFaceTags(fileId, transform) {
    const row = db.prepare('SELECT face_tags FROM afiles WHERE id = ?').get(fileId);
    let tags = [];
    try { tags = row?.face_tags ? JSON.parse(row.face_tags) : []; } catch (_) { tags = []; }
    if (!Array.isArray(tags)) tags = [];
    db.prepare('UPDATE afiles SET face_tags = ? WHERE id = ?').run(JSON.stringify(transform(tags)), fileId);
  }

  // Un cadre dessiné à la main a un identifiant « tag_… » ; un visage reconnu, l'identifiant (UUID) de la ligne de la table faces.
  const isManualTag = (t) => String(t && t.id).startsWith('tag_');
  const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  /** Part du plus petit des deux cadres (en %) recouverte par l'autre : un cadre dessiné peut englober le visage détecté. */
  function overlap(a, b) {
    const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    const smaller = Math.min(a.width * a.height, b.width * b.height);
    return smaller > 0 ? (ix * iy) / smaller : 0;
  }
  const SAME_FACE = 0.5;
  const faceBox = (f) => ({ x: f.x * 100, y: f.y * 100, width: f.w * 100, height: f.h * 100 });
  const readTags = (fileId) => {
    const row = db.prepare('SELECT face_tags FROM afiles WHERE id = ?').get(fileId);
    try { const t = row?.face_tags ? JSON.parse(row.face_tags) : []; return Array.isArray(t) ? t : []; } catch (_) { return []; }
  };

  /**
   * Une photo déjà étiquetée à la main, puis analysée : les visages détectés qui recouvrent un cadre nommé sont rattachés à cette
   * personne (ce que l'utilisateur a déjà dit), au lieu d'être proposés comme nouvelles suggestions ou de créer un second cadre.
   */
  function adoptManualTags(fileId) {
    const manual = readTags(fileId).filter((t) => isManualTag(t) && t.person);
    if (!manual.length) return 0;
    let n = 0;
    const faces = db.prepare("SELECT * FROM faces WHERE file_id = ? AND status IN ('unassigned','suggested')").all(fileId);
    for (const face of faces) {
      const m = manual.find((t) => overlap(t, faceBox(face)) >= SAME_FACE);
      if (!m) continue;
      const person = db.prepare('SELECT id, name FROM people WHERE name = ? COLLATE NOCASE').get(String(m.person).trim());
      if (!person) continue;
      assignOne(face, person); n++;
    }
    return n;
  }

  /** Nettoyage (une fois) : cadres en double d'une même personne (dessiné à la main + reconnu), puis rattachement des visages déjà détectés. */
  function reconcileFaceTags() {
    let removed = 0, adopted = 0;
    db.transaction(() => {
      for (const row of db.prepare("SELECT id, face_tags FROM afiles WHERE face_tags IS NOT NULL AND face_tags <> '[]'").all()) {
        let tags; try { tags = JSON.parse(row.face_tags); } catch (_) { continue; }
        if (!Array.isArray(tags)) continue;
        const kept = [];
        for (const t of tags) {
          const dup = t.person && tags.some((o) => o !== t && sameName(o.person, t.person) && overlap(o, t) >= SAME_FACE
            && ((!isManualTag(o) && isManualTag(t)) || (isManualTag(o) === isManualTag(t) && tags.indexOf(o) < tags.indexOf(t))));
          if (dup) removed++; else kept.push(t);
        }
        if (kept.length !== tags.length) db.prepare('UPDATE afiles SET face_tags = ? WHERE id = ?').run(JSON.stringify(kept), row.id);
        adopted += adoptManualTags(row.id);
      }
    })();
    return { removed, adopted };
  }

  // ─── Attribution ───────────────────────────────────────────────────────────
  const getFace = (id) => db.prepare('SELECT * FROM faces WHERE id = ?').get(id);

  function assignOne(face, person) {
    db.prepare("UPDATE faces SET status = 'confirmed', person_id = ?, suggested_person_id = NULL, suggestion_score = NULL, cluster_id = NULL WHERE id = ?").run(person.id, face.id);
    // Un lien confirmé à la main garde son origine : retirer le visage ne le supprimera pas.
    const prior = db.prepare('SELECT status FROM media_people WHERE file_id = ? AND person_id = ?').get(face.file_id, person.id);
    gen.linkFile({ file_id: face.file_id, person_id: person.id, status: 'confirmed', confidence: 100,
      reason: prior && prior.status === 'confirmed' ? null : 'face', region: { x: face.x, y: face.y, w: face.w, h: face.h } });
    const added = { id: face.id, ...faceBox(face), person: person.name };
    editFaceTags(face.file_id, (tags) => [
      // Le visage reconnu remplace le cadre que l'utilisateur avait dessiné pour la même personne au même endroit (pas de doublon).
      ...tags.filter((t) => t.id !== face.id && !(isManualTag(t) && sameName(t.person, person.name) && overlap(t, added) >= SAME_FACE)),
      added,
    ]);
  }

  /** Attribue des visages à une personne (action explicite de l'utilisateur). */
  function assign(faceIds, personId) {
    const person = gen.getPerson(personId);
    if (!person) throw new Error(tr("Personne introuvable"));
    let n = 0;
    db.transaction(() => {
      for (const id of faceIds) {
        const face = getFace(id);
        if (!face || face.status === 'confirmed' && face.person_id === personId) continue;
        if (face.status === 'confirmed') releaseOne(face);
        assignOne(face, person); n++;
      }
    })();
    return n;
  }

  /** Retire l'attribution : le lien photo ↔ personne n'est supprimé que s'il venait du visage et qu'aucun autre visage ne le justifie. */
  function releaseOne(face) {
    editFaceTags(face.file_id, (tags) => tags.filter((t) => t.id !== face.id));
    if (!face.person_id) return;
    const others = db.prepare("SELECT COUNT(*) AS n FROM faces WHERE file_id = ? AND person_id = ? AND status = 'confirmed' AND id <> ?").get(face.file_id, face.person_id, face.id).n;
    const link = db.prepare('SELECT reason FROM media_people WHERE file_id = ? AND person_id = ?').get(face.file_id, face.person_id);
    if (!others && link && link.reason === 'face') db.prepare('DELETE FROM media_people WHERE file_id = ? AND person_id = ?').run(face.file_id, face.person_id);
  }

  function unassign(faceId) {
    db.transaction(() => {
      const face = getFace(faceId);
      if (!face) return;
      if (face.status === 'confirmed') releaseOne(face);
      db.prepare("UPDATE faces SET status = 'unassigned', person_id = NULL, suggested_person_id = NULL, suggestion_score = NULL WHERE id = ?").run(faceId);
    })();
  }

  /** « Ce n'est pas un visage » / « ne pas identifier » : le visage disparaît des listes. */
  function ignore(faceIds) {
    db.transaction(() => {
      for (const id of faceIds) {
        const face = getFace(id);
        if (!face) continue;
        if (face.status === 'confirmed') releaseOne(face);
        db.prepare("UPDATE faces SET status = 'ignored', person_id = NULL, suggested_person_id = NULL, suggestion_score = NULL, cluster_id = NULL WHERE id = ?").run(id);
      }
    })();
  }

  function acceptSuggestion(faceId) {
    const f = getFace(faceId);
    if (!f || f.status !== 'suggested' || !f.suggested_person_id) throw new Error(tr("Suggestion introuvable ou déjà traitée"));
    assign([faceId], f.suggested_person_id);
  }

  function rejectSuggestion(faceId) {
    db.transaction(() => {
      const f = getFace(faceId);
      if (!f || f.status !== 'suggested') throw new Error(tr("Suggestion introuvable ou déjà traitée"));
      db.prepare('INSERT OR IGNORE INTO face_rejections (face_id, person_id) VALUES (?, ?)').run(faceId, f.suggested_person_id);
      db.prepare("UPDATE faces SET status = 'unassigned', suggested_person_id = NULL, suggestion_score = NULL WHERE id = ?").run(faceId);
    })();
  }

  /** Accepte d'un coup les suggestions dont la similarité atteint `minPercent` %. */
  function acceptAbove(minPercent) {
    const rows = db.prepare("SELECT id, suggestion_score AS s FROM faces WHERE status = 'suggested'").all()
      .filter((r) => fm.toPercent(r.s) >= minPercent);
    for (const r of rows) acceptSuggestion(r.id);
    return rows.length;
  }

  /** Nomme tout un groupe : personne existante, ou nouvelle personne créée avec ce nom. */
  function assignCluster(clusterId, { personId, newName }) {
    const person = personId ? gen.getPerson(personId) : gen.createPerson({ name: newName });
    if (!person) throw new Error(tr("Personne introuvable"));
    const ids = db.prepare("SELECT id FROM faces WHERE cluster_id = ? AND status = 'unassigned'").all(clusterId).map((r) => r.id);
    assign(ids, person.id);
    return { personId: person.id, count: ids.length, fileIds: fileIdsOf(ids) };
  }

  /** Photos concernées par ces visages (pour mettre à jour les sidecars XMP). */
  function fileIdsOf(faceIds) {
    const q = db.prepare('SELECT file_id FROM faces WHERE id = ?');
    return [...new Set(faceIds.map((id) => q.get(id)?.file_id).filter((n) => n != null))];
  }

  // ─── Suggestions (reconnaissance) ──────────────────────────────────────────
  function prototypes() {
    const rows = db.prepare("SELECT person_id, embedding FROM faces WHERE status = 'confirmed' AND embedding IS NOT NULL ORDER BY quality DESC").all();
    const byPerson = new Map();
    for (const r of rows) {
      if (!byPerson.has(r.person_id)) byPerson.set(r.person_id, []);
      byPerson.get(r.person_id).push(fm.blobToEmbedding(r.embedding));
    }
    return new Map([...byPerson].map(([p, vs]) => [p, fm.diverseSample(vs, EXEMPLARS_PER_PERSON)]));
  }

  /** Propose, pour chaque visage à identifier, la personne confirmée la plus ressemblante (si assez sûr). */
  async function recomputeSuggestions() {
    const { suggest, minQuality } = thresholds();
    const protos = prototypes();
    const rejected = new Set(db.prepare('SELECT face_id || \'|\' || person_id AS k FROM face_rejections').all().map((r) => r.k));
    const rows = db.prepare("SELECT id, embedding, quality, status, suggested_person_id FROM faces WHERE status IN ('unassigned','suggested') AND embedding IS NOT NULL").all();
    const upd = db.prepare("UPDATE faces SET status = ?, suggested_person_id = ?, suggestion_score = ? WHERE id = ?");
    let suggested = 0;
    for (let i = 0; i < rows.length; i += 300) {
      db.transaction(() => {
        for (const r of rows.slice(i, i + 300)) {
          let best = null;
          if (r.quality >= minQuality) {
            const vec = fm.blobToEmbedding(r.embedding);
            for (const [personId, ex] of protos) {
              if (rejected.has(`${r.id}|${personId}`)) continue;
              const s = fm.personSimilarity(vec, ex);
              if (s >= suggest && (!best || s > best.s)) best = { personId, s };
            }
          }
          if (best) { upd.run('suggested', best.personId, best.s, r.id); suggested++; }
          else if (r.status === 'suggested') upd.run('unassigned', null, null, r.id);
        }
      })();
      await yieldToUi();
    }
    return { suggested, people: protos.size };
  }

  // ─── Regroupement des visages inconnus ─────────────────────────────────────
  function rebuildClusters() {
    const { cluster, minQuality } = thresholds();
    const rows = db.prepare("SELECT id, embedding, quality FROM faces WHERE status = 'unassigned' AND embedding IS NOT NULL").all()
      .filter((r) => r.quality >= minQuality * 0.5);
    const groups = fm.clusterEmbeddings(rows.map((r) => ({ id: r.id, vec: fm.blobToEmbedding(r.embedding), quality: r.quality })), cluster);
    db.transaction(() => {
      db.prepare('UPDATE faces SET cluster_id = NULL').run();
      const upd = db.prepare('UPDATE faces SET cluster_id = ? WHERE id = ?');
      for (const [id, k] of groups) upd.run(k, id);
    })();
    return { groups: new Set(groups.values()).size, faces: rows.length };
  }

  // ─── Lecture pour l'interface ──────────────────────────────────────────────
  function listClusters({ offset = 0, limit = 30, minSize = 1, samples = 8 } = {}) {
    const heads = db.prepare(`
      SELECT cluster_id, COUNT(*) AS size, COUNT(DISTINCT file_id) AS photos FROM faces
      WHERE status = 'unassigned' AND cluster_id IS NOT NULL AND file_id NOT IN (${REPLACED})
      GROUP BY cluster_id HAVING COUNT(*) >= ? ORDER BY size DESC, cluster_id LIMIT ? OFFSET ?`).all(minSize, limit, offset);
    const pick = db.prepare(`SELECT f.id, f.file_id, a.name AS file_name, f.quality, f.thumb FROM faces f JOIN afiles a ON a.id = f.file_id
                             WHERE f.cluster_id = ? AND f.status = 'unassigned' AND f.file_id NOT IN (${REPLACED}) ORDER BY f.quality DESC LIMIT ?`);
    return heads.map((h) => ({
      clusterId: h.cluster_id, size: h.size, photos: h.photos,
      faces: pick.all(h.cluster_id, samples).map((f) => ({ id: f.id, fileId: f.file_id, fileName: f.file_name, quality: f.quality, thumb: dataUrl(f.thumb) })),
    }));
  }

  function clusterFaces(clusterId, { offset = 0, limit = 60 } = {}) {
    return db.prepare(`SELECT f.id, f.file_id, a.name AS file_name, f.quality, f.thumb FROM faces f JOIN afiles a ON a.id = f.file_id
                       WHERE f.cluster_id = ? AND f.status = 'unassigned' AND f.file_id NOT IN (${REPLACED}) ORDER BY f.quality DESC LIMIT ? OFFSET ?`).all(clusterId, limit, offset)
      .map((f) => ({ id: f.id, fileId: f.file_id, fileName: f.file_name, quality: f.quality, thumb: dataUrl(f.thumb) }));
  }

  function listSuggestions({ offset = 0, limit = 60 } = {}) {
    return db.prepare(`
      SELECT f.id, f.file_id, a.name AS file_name, f.suggestion_score AS s, f.thumb, p.id AS person_id, p.name AS person_name
      FROM faces f JOIN afiles a ON a.id = f.file_id JOIN people p ON p.id = f.suggested_person_id
      WHERE f.status = 'suggested' AND f.file_id NOT IN (${REPLACED}) ORDER BY f.suggestion_score DESC, f.id LIMIT ? OFFSET ?`).all(limit, offset)
      .map((r) => ({ faceId: r.id, fileId: r.file_id, fileName: r.file_name, personId: r.person_id, personName: r.person_name, percent: fm.toPercent(r.s), thumb: dataUrl(r.thumb) }));
  }

  function peopleSummary() {
    return db.prepare(`
      SELECT p.id, p.name,
             SUM(CASE WHEN f.status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
             SUM(CASE WHEN f.status = 'suggested' AND f.suggested_person_id = p.id THEN 1 ELSE 0 END) AS suggested
      FROM people p JOIN faces f ON f.person_id = p.id OR f.suggested_person_id = p.id
      GROUP BY p.id HAVING confirmed > 0 OR suggested > 0 ORDER BY confirmed DESC, p.name`).all();
  }

  function personFaces(personId, { limit = 80, offset = 0 } = {}) {
    return db.prepare(`SELECT f.id, f.file_id, a.name AS file_name, f.thumb FROM faces f JOIN afiles a ON a.id = f.file_id
                       WHERE f.person_id = ? AND f.status = 'confirmed' AND f.file_id NOT IN (${REPLACED}) ORDER BY f.quality DESC LIMIT ? OFFSET ?`).all(personId, limit, offset)
      .map((f) => ({ id: f.id, fileId: f.file_id, fileName: f.file_name, thumb: dataUrl(f.thumb) }));
  }

  /** Visages confirmés d'une personne, avec la date et l'âge de chaque photo : matière de la vidéo d'évolution. */
  function evolutionCandidates(personId) {
    const person = db.prepare('SELECT id, name, birth_from, birth_to FROM people WHERE id = ?').get(personId);
    if (!person) return { person: null, candidates: [] };
    const rows = db.prepare(`SELECT f.id, f.file_id, f.quality, f.landmarks, f.thumb, a.name AS file_name, a.taken_date, a.date_source, a.modified_at
                             FROM faces f JOIN afiles a ON a.id = f.file_id
                             WHERE f.person_id = ? AND f.status = 'confirmed' AND f.landmarks IS NOT NULL AND a.taken_date IS NOT NULL AND f.file_id NOT IN (${REPLACED})
                             ORDER BY a.taken_date, f.id`).all(personId);
    const candidates = rows.filter((r) => { try { return JSON.parse(r.landmarks).length === 5; } catch (_) { return false; } }).map((r) => {
      const src = r.date_source ?? (r.taken_date === r.modified_at ? 'file' : 'exif');
      const reliable = src === 'exif' || src === 'user';
      const age = gen.ageAt ? gen.ageAt(person, r.taken_date) : null;
      return {
        faceId: r.id, fileId: r.file_id, fileName: r.file_name, takenDate: r.taken_date, year: new Date(r.taken_date).getFullYear(),
        age: reliable && age != null && age >= 0 ? age : null, reliable, quality: r.quality ?? 0, thumb: dataUrl(r.thumb),
      };
    });
    return { person: { id: person.id, name: person.name }, candidates };
  }

  /** Un visage (avec le chemin de sa photo et ses repères relatifs), pour fabriquer son portrait aligné. */
  function faceForPortrait(faceId) {
    const r = db.prepare(`SELECT f.id, f.landmarks, a.id AS file_id, a.path FROM faces f JOIN afiles a ON a.id = f.file_id WHERE f.id = ?`).get(faceId);
    if (!r) return null;
    try { return { id: r.id, fileId: r.file_id, path: r.path, landmarks: JSON.parse(r.landmarks) }; } catch (_) { return null; }
  }

  function facesForFile(fileId) {
    return db.prepare(`SELECT f.id, f.x, f.y, f.w, f.h, f.status, f.person_id, p.name AS person_name, f.suggestion_score AS s,
                              sp.name AS suggested_name
                       FROM faces f LEFT JOIN people p ON p.id = f.person_id LEFT JOIN people sp ON sp.id = f.suggested_person_id
                       WHERE f.file_id = ? ORDER BY f.x`).all(fileId)
      .map((f) => ({ id: f.id, x: f.x, y: f.y, w: f.w, h: f.h, status: f.status, personId: f.person_id, personName: f.person_name, suggestedName: f.suggested_name, percent: f.s == null ? null : fm.toPercent(f.s) }));
  }

  /** Efface TOUTES les données de reconnaissance (visages, empreintes, vignettes). Les étiquettes validées restent. */
  function deleteAll() {
    return db.transaction(() => {
      const faces = db.prepare('DELETE FROM faces').run().changes;
      db.prepare('UPDATE afiles SET faces_scanned = NULL').run();
      return { faces };
    })();
  }

  return {
    getSettings, setSettings, thresholds,
    pendingCount, pendingFiles, markScanned, resetErrors, saveFaces, stats, reconcileFaceTags,
    assign, unassign, ignore, fileIdsOf, acceptSuggestion, rejectSuggestion, acceptAbove, assignCluster,
    recomputeSuggestions, rebuildClusters,
    listClusters, clusterFaces, listSuggestions, peopleSummary, personFaces, evolutionCandidates, faceForPortrait, facesForFile, deleteAll,
  };
}

module.exports = createFaceStore;
