// Historique des modifications de la généalogie et annulation.
// Des déclencheurs SQLite notent, pour chaque table de la généalogie, l'ancienne et la nouvelle valeur de chaque ligne modifiée.
// Un « lot » = tout ce qu'a fait un seul appel de l'interface (une fusion, un ajout d'acte, une suppression…) : on l'annule d'un bloc.
// Limites assumées : les photos, étiquettes de visage et albums ne sont pas suivis ; pas de « rétablir » ; l'historique garde 90 jours / 300 lots.

const { tr } = require('./i18n.cjs');
const TRACKED = ['people', 'person_names', 'parent_child', 'unions', 'associations', 'events', 'event_people', 'sources', 'citations', 'custom_fields', 'research_log', 'places', 'documents'];
const LINKS = new Set(['media_people', 'event_files', 'act_people', 'external_refs']);      // non suivies : sans valeur une fois la personne ou l'événement disparu
const KEEP_BATCHES = 300, KEEP_DAYS = 90;

const LABELS = {
  'genealogy:add-relative': tr("Ajout d’un proche"), 'genealogy:replace-parent': tr("Parent remplacé"), 'genealogy:fact-save': tr("Fiche modifiée"), 'genealogy:remove-relationship': tr("Lien de parenté retiré"), 'genealogy:merge': tr("Fusion de deux fiches"), 'genealogy:merge-many': tr("Fusion après import"),
  'genealogy:record-act': tr("Saisie d’un acte"), 'genealogy:record-census': tr("Recensement d’un foyer"), 'genealogy:bulk-add': tr("Ajout de plusieurs proches"),
  'genealogy:apply-parent': tr("Parents donnés à la fratrie"), 'genealogy:import-gedcom': tr("Import GEDCOM"), 'documents:remove': tr("Document retiré"),
  'pg:persons:create': tr("Nouvelle personne"), 'pg:persons:update': tr("Fiche modifiée"), 'pg:persons:delete': tr("Personne supprimée"),
};

function install(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS change_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, batch INTEGER NOT NULL, ts INTEGER NOT NULL DEFAULT (unixepoch()), label TEXT,
    tbl TEXT NOT NULL, op TEXT NOT NULL, rid INTEGER NOT NULL, old TEXT, new TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_change_log_batch ON change_log(batch);
  CREATE TEMP TABLE IF NOT EXISTS _cur (id INTEGER NOT NULL, label TEXT, off INTEGER NOT NULL DEFAULT 0);`);
  if (!db.prepare('SELECT 1 FROM _cur').get()) db.prepare('INSERT INTO _cur (id, label, off) VALUES (0, NULL, 0)').run();
  let counter = db.prepare('SELECT COALESCE(MAX(batch), 0) m FROM change_log').get().m;

  // Les déclencheurs sont recréés à chaque ouverture : ils suivent ainsi les colonnes ajoutées par les migrations.
  for (const t of TRACKED) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all();
    if (!cols.length || cols.some((c) => /blob/i.test(c.type))) continue;
    const obj = (p) => `json_object(${cols.map((c) => `'${c.name}', ${p}."${c.name}"`).join(', ')})`;
    const when = 'WHEN (SELECT off FROM _cur) = 0';
    const ins = (op, rid, old, nw) => `INSERT INTO change_log (batch, label, tbl, op, rid, old, new) VALUES ((SELECT id FROM _cur), (SELECT label FROM _cur), '${t}', '${op}', ${rid}, ${old}, ${nw});`;
    db.exec(`DROP TRIGGER IF EXISTS hist_${t}_i; DROP TRIGGER IF EXISTS hist_${t}_u; DROP TRIGGER IF EXISTS hist_${t}_d;
      CREATE TEMP TRIGGER hist_${t}_i AFTER INSERT ON ${t} ${when} BEGIN ${ins('I', 'NEW.rowid', 'NULL', obj('NEW'))} END;
      CREATE TEMP TRIGGER hist_${t}_u AFTER UPDATE ON ${t} ${when} BEGIN ${ins('U', 'NEW.rowid', obj('OLD'), obj('NEW'))} END;
      CREATE TEMP TRIGGER hist_${t}_d AFTER DELETE ON ${t} ${when} BEGIN ${ins('D', 'OLD.rowid', obj('OLD'), 'NULL')} END;`);
  }

  /** À appeler au début de chaque appel de l'interface : ce qui suit forme un nouveau lot. */
  function beginBatch(label) { counter += 1; db.prepare('UPDATE _cur SET id = ?, label = ?, off = 0').run(counter, label || null); return counter; }

  const nameOf = (row) => { try { const o = JSON.parse(row); return o.name || o.title || null; } catch { return null; } };
  function list({ limit = 100 } = {}) {
    const rows = db.prepare(`SELECT batch, MIN(ts) ts, MAX(label) label, COUNT(*) n FROM change_log WHERE batch > 0 GROUP BY batch ORDER BY batch DESC LIMIT ?`).all(Math.min(500, Math.max(1, limit)));
    return rows.map((r) => {
      const first = db.prepare("SELECT tbl, op, old, new FROM change_log WHERE batch = ? AND tbl IN ('people','sources') ORDER BY seq LIMIT 1").get(r.batch);
      const who = first ? nameOf(first.new || first.old) : null;
      return { batch: r.batch, ts: r.ts, label: LABELS[r.label] || (r.label ? tr("Modification") : tr("Modification")), channel: r.label, changes: r.n, about: who };
    });
  }

  function revertRows(rows) {
    for (const r of rows) {
      const q = (s) => `"${s}"`;
      if (r.op === 'I') db.prepare(`DELETE FROM ${q(r.tbl)} WHERE rowid = ?`).run(r.rid);
      else {
        const o = JSON.parse(r.old), keys = Object.keys(o);
        if (r.op === 'D') db.prepare(`INSERT INTO ${q(r.tbl)} (rowid, ${keys.map(q).join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`).run(r.rid, ...keys.map((k) => o[k]));
        else db.prepare(`UPDATE ${q(r.tbl)} SET ${keys.map((k) => `${q(k)} = ?`).join(', ')} WHERE rowid = ?`).run(...keys.map((k) => o[k]), r.rid);
      }
    }
  }

  /** Annule tous les lots dont le numéro est ≥ fromBatch (le plus récent d'abord). Tout ou rien. */
  function undoFrom(fromBatch) {
    const rows = db.prepare('SELECT * FROM change_log WHERE batch >= ? AND batch > 0 ORDER BY seq DESC').all(fromBatch);
    if (!rows.length) throw new Error(tr("Rien à annuler"));
    const batches = new Set(rows.map((r) => r.batch));
    db.pragma('foreign_keys = OFF');                          // l'ordre des lignes d'une suppression en cascade n'est pas garanti : on vérifie à la fin
    try {
      db.prepare('UPDATE _cur SET off = 1').run();
      db.transaction(() => {
        revertRows(rows);
        // Photos rattachées à une fiche qui vient de disparaître : le lien part avec elle (comme lors d'une suppression ordinaire).
        for (const b of db.pragma('foreign_key_check')) if (LINKS.has(b.table)) db.prepare(`DELETE FROM ${b.table} WHERE rowid = ?`).run(b.rowid);
        const bad = db.pragma('foreign_key_check');
        if (bad.length) throw new Error(tr("Annulation impossible : des données ont changé depuis (liens orphelins)"));
        db.prepare('DELETE FROM change_log WHERE batch >= ? AND batch > 0').run(fromBatch);
      })();
    } finally { db.prepare('UPDATE _cur SET off = 0').run(); db.pragma('foreign_keys = ON'); }
    return { batches: batches.size, changes: rows.length };
  }
  function undoLast() {
    const last = db.prepare('SELECT MAX(batch) b FROM change_log WHERE batch > 0').get().b;
    if (!last) throw new Error(tr("Rien à annuler"));
    const label = db.prepare('SELECT label FROM change_log WHERE batch = ? LIMIT 1').get(last).label;
    return { ...undoFrom(last), label: LABELS[label] || tr("Modification") };
  }
  function prune() {
    const cutoff = Math.floor(Date.now() / 1000) - KEEP_DAYS * 86400;
    db.prepare('DELETE FROM change_log WHERE batch = 0 OR ts < ?').run(cutoff);
    const keepFrom = db.prepare('SELECT batch FROM (SELECT DISTINCT batch FROM change_log ORDER BY batch DESC LIMIT 1 OFFSET ?)').get(KEEP_BATCHES - 1);
    if (keepFrom) db.prepare('DELETE FROM change_log WHERE batch < ?').run(keepFrom.batch);
  }
  prune();
  const canUndo = () => !!db.prepare('SELECT 1 FROM change_log WHERE batch > 0 LIMIT 1').get();
  return { beginBatch, list, undoLast, undoFrom, canUndo, prune, TRACKED };
}

module.exports = { install, LABELS };
