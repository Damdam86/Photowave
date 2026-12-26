// Sources, citations et fiches famille.
// Une « source » (acte de mariage de Dijon, recensement de 1901, livre de famille…) peut étayer plusieurs informations ;
// une « citation » dit précisément quoi (page, fiabilité) pour une personne, un événement ou une union.

const { tr } = require('./i18n.cjs');
const crypto = require('crypto');
const uuid = () => crypto.randomUUID();
const clean = (v) => (v == null ? null : String(v).trim() || null);
const KINDS = ['acte', 'registre', 'recensement', 'livre', 'site', 'temoignage', 'photo', 'autre'];
const TARGETS = ['person', 'event', 'union'];

function createSources(db, gen, { tx }) {
  const mustSource = (id) => {
    const s = db.prepare('SELECT * FROM sources WHERE id = ?').get(id);
    if (!s) throw new Error(tr("Source introuvable"));
    return s;
  };

  function createSource({ title, author, kind, reference, notes } = {}) {
    const t = clean(title);
    if (!t) throw new Error(tr("Le titre de la source est obligatoire"));
    const id = uuid();
    db.prepare('INSERT INTO sources (id, title, author, kind, reference, notes) VALUES (?,?,?,?,?,?)')
      .run(id, t, clean(author), KINDS.includes(kind) ? kind : 'autre', clean(reference), clean(notes));
    return mustSource(id);
  }

  function updateSource(id, patch = {}) {
    mustSource(id);
    const sets = [], vals = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
    if (has('title')) { const t = clean(patch.title); if (!t) throw new Error(tr("Le titre de la source est obligatoire")); sets.push('title = ?'); vals.push(t); }
    for (const k of ['author', 'reference', 'notes']) if (has(k)) { sets.push(`${k} = ?`); vals.push(clean(patch[k])); }
    if (has('kind')) { sets.push('kind = ?'); vals.push(KINDS.includes(patch.kind) ? patch.kind : 'autre'); }
    if (sets.length) db.prepare(`UPDATE sources SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    return mustSource(id);
  }

  const deleteSource = (id) => db.prepare('DELETE FROM sources WHERE id = ?').run(id).changes > 0;

  /** Toutes les sources, avec le nombre d'informations qu'elles étayent. */
  const listSources = () => db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM citations c WHERE c.source_id = s.id) AS usage
    FROM sources s ORDER BY s.title COLLATE NOCASE`).all();

  function targetExists(type, id) {
    const table = { person: 'people', event: 'events', union: 'unions' }[type];
    return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);
  }

  function addCitation({ source_id, target_type, target_id, page, quality, note } = {}) {
    if (!TARGETS.includes(target_type)) throw new Error(tr("Type de cible inconnu"));
    mustSource(source_id);
    if (!targetExists(target_type, target_id)) throw new Error(tr("Cible introuvable"));
    const q = Math.min(3, Math.max(0, Math.trunc(Number(quality)) || 0));
    const dup = db.prepare('SELECT id FROM citations WHERE source_id = ? AND target_type = ? AND target_id = ? AND COALESCE(page, \'\') = ?')
      .get(source_id, target_type, target_id, clean(page) || '');
    if (dup) return getCitation(dup.id);
    const id = uuid();
    db.prepare('INSERT INTO citations (id, source_id, target_type, target_id, page, quality, note) VALUES (?,?,?,?,?,?,?)')
      .run(id, source_id, target_type, target_id, clean(page), q, clean(note));
    return getCitation(id);
  }

  const getCitation = (id) => db.prepare(`
    SELECT c.*, s.title AS source_title, s.kind AS source_kind, s.author AS source_author, s.reference AS source_reference
    FROM citations c JOIN sources s ON s.id = c.source_id WHERE c.id = ?`).get(id) || null;

  function updateCitation(id, patch = {}) {
    if (!getCitation(id)) throw new Error(tr("Citation introuvable"));
    const sets = [], vals = [];
    const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
    if (has('page')) { sets.push('page = ?'); vals.push(clean(patch.page)); }
    if (has('note')) { sets.push('note = ?'); vals.push(clean(patch.note)); }
    if (has('quality')) { sets.push('quality = ?'); vals.push(Math.min(3, Math.max(0, Math.trunc(Number(patch.quality)) || 0))); }
    if (sets.length) db.prepare(`UPDATE citations SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    return getCitation(id);
  }

  const deleteCitation = (id) => db.prepare('DELETE FROM citations WHERE id = ?').run(id).changes > 0;

  const listCitations = (type, id) => db.prepare(`
    SELECT c.*, s.title AS source_title, s.kind AS source_kind, s.author AS source_author, s.reference AS source_reference
    FROM citations c JOIN sources s ON s.id = c.source_id
    WHERE c.target_type = ? AND c.target_id = ? ORDER BY c.created_at, c.rowid`).all(type, id);

  /** Nombre de citations d'une personne et de chacun de ses événements / unions (pour afficher « 2 sources »). */
  function citationCounts(personId) {
    const out = { person: db.prepare("SELECT COUNT(*) AS n FROM citations WHERE target_type = 'person' AND target_id = ?").get(personId).n, event: {}, union: {} };
    for (const r of db.prepare(`SELECT c.target_id AS id, COUNT(*) AS n FROM citations c JOIN events e ON e.id = c.target_id
                                WHERE c.target_type = 'event' AND e.person_id = ? GROUP BY c.target_id`).all(personId)) out.event[r.id] = r.n;
    for (const r of db.prepare(`SELECT c.target_id AS id, COUNT(*) AS n FROM citations c JOIN unions u ON u.id = c.target_id
                                WHERE c.target_type = 'union' AND (u.a_id = @p OR u.b_id = @p) GROUP BY c.target_id`).all({ p: personId })) out.union[r.id] = r.n;
    return out;
  }

  /**
   * Fiches famille d'une personne : une par union (couple, mariage, enfants communs), plus une pour les enfants
   * dont l'autre parent n'est pas connu.
   */
  function familySheets(personId) {
    const me = gen.getPerson(personId);
    if (!me) throw new Error(tr("Personne introuvable"));
    const kids = db.prepare(`
      SELECT p.id, p.name, p.birth_date, p.death_date, p.birth_from
      FROM parent_child pc JOIN people p ON p.id = pc.child_id WHERE pc.parent_id = ?
      ORDER BY p.birth_from IS NULL, p.birth_from, p.name COLLATE NOCASE`).all(personId);
    const otherParents = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ? AND parent_id <> ?');
    const unions = gen.listUnionsFor(personId);
    const sheets = unions.map((u) => ({
      unionId: u.id, partner: { id: u.partner_id, name: u.partner_name }, kind: u.kind, start_date: u.start_date, end_date: u.end_date, place: u.place, children: [],
    }));
    const alone = { unionId: null, partner: null, kind: null, start_date: null, end_date: null, place: null, children: [] };
    for (const k of kids) {
      const others = otherParents.all(k.id, personId).map((r) => r.parent_id);
      const sheet = sheets.find((s) => others.includes(s.partner.id));
      const child = { id: k.id, name: k.name, birth_date: k.birth_date, death_date: k.death_date };
      if (sheet) sheet.children.push(child);
      else if (others.length === 0) alone.children.push(child);
      else {
        // L'autre parent est connu mais sans union enregistrée : une fiche « couple sans union ».
        const pid = others[0];
        let s = sheets.find((x) => x.unionId === null && x.partner && x.partner.id === pid);
        if (!s) { s = { ...alone, partner: { id: pid, name: gen.getPerson(pid)?.name ?? '?' }, children: [] }; sheets.push(s); }
        s.children.push(child);
      }
    }
    if (alone.children.length) sheets.push(alone);
    return { person: { id: me.id, name: me.name }, sheets };
  }

  return { createSource, updateSource, deleteSource, listSources, addCitation, updateCitation, deleteCitation, listCitations, citationCounts, familySheets, KINDS };
}

module.exports = createSources;
