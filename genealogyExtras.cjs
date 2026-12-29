// Outils de généalogiste : événements partagés (témoins), branches mortes, rubriques personnelles,
// journal des recherches, rechercher / remplacer.

const { tr } = require('./i18n.cjs');
const crypto = require('crypto');
const uuid = () => crypto.randomUUID();
const clean = (v) => (v == null ? null : String(v).trim() || null);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const REPLACE_FIELDS = {
  place: { label: tr("Lieux") },
  profession: { label: tr("Professions") },
  surname: { label: tr("Noms de famille") },
  given: { label: tr("Prénoms") },
  notes: { label: tr("Notes") },
};

function createExtras(db, gen, { tx }) {
  // ─── Événements partagés ─────────────────────────────────────────────────
  const must = (id, what) => { if (!id) throw new Error(tr("{0} introuvable", what)); };

  // Rôle tapé dans la langue de l'interface (« witness ») : enregistré sous son nom français, commun aux deux langues.
  const ROLES = [tr("témoin"), tr("parrain"), tr("marraine"), tr("conjoint"), tr("père"), tr("mère"), tr("fils"), tr("fille"), tr("frère"), tr("sœur"), tr("déclarant"), tr("autre")];
  const ROLES_FR = ['témoin', 'parrain', 'marraine', 'conjoint', 'père', 'mère', 'fils', 'fille', 'frère', 'sœur', 'déclarant', 'autre'];
  const canonRole = (r) => ROLES_FR[ROLES.indexOf(r.toLowerCase())] ?? r;
  function addEventPerson(eventId, personId, role = 'témoin') {
    const ev = db.prepare('SELECT person_id FROM events WHERE id = ?').get(eventId);
    must(ev, tr("Événement"));
    must(gen.getPerson(personId), tr("Personne"));
    if (ev.person_id === personId) throw new Error(tr("Cette personne est déjà la personne principale de l'événement"));
    const r = canonRole(clean(role) || 'témoin');
    if (r.length > 40) throw new Error(tr("Rôle trop long"));
    db.prepare('INSERT INTO event_people (event_id, person_id, role) VALUES (?,?,?) ON CONFLICT(event_id, person_id) DO UPDATE SET role = excluded.role').run(eventId, personId, r);
    return listEventPeople(eventId);
  }
  const removeEventPerson = (eventId, personId) => db.prepare('DELETE FROM event_people WHERE event_id = ? AND person_id = ?').run(eventId, personId).changes > 0;
  const listEventPeople = (eventId) => db.prepare(`SELECT ep.person_id, p.name, ep.role FROM event_people ep JOIN people p ON p.id = ep.person_id
                                                    WHERE ep.event_id = ? ORDER BY ep.rowid`).all(eventId);

  /** Événements d'une personne : les siens, et ceux auxquels elle participe (avec son rôle). */
  function listEventsShared(personId) {
    return db.prepare(`
      SELECT e.id, e.person_id, e.type AS event_type, e.date_text AS event_date, pl.name AS place_label, e.description, e.private,
             CASE WHEN e.person_id = @p THEN NULL ELSE ep.role END AS role, op.name AS owner_name,
             (SELECT COUNT(*) FROM event_people x WHERE x.event_id = e.id) AS participants
      FROM events e
      JOIN people op ON op.id = e.person_id
      LEFT JOIN places pl ON pl.id = e.place_id
      LEFT JOIN event_people ep ON ep.event_id = e.id AND ep.person_id = @p
      WHERE e.person_id = @p OR ep.person_id = @p
      ORDER BY e.date_from IS NULL, e.date_from, e.created_at, e.rowid`).all({ p: personId });
  }

  // ─── Branches mortes et ancêtres à rechercher ────────────────────────────
  /**
   * Personnes dont on ne connaît pas les parents, qui ne sont pas déclarées « branche close » et dont la recherche
   * n'est pas terminée : la liste de travail du généalogiste. On ne garde que celles qui sont dans l'arbre.
   */
  function researchTargets({ limit = 200 } = {}) {
    return db.prepare(`
      SELECT p.id, p.name, p.birth_date
      FROM people p
      WHERE p.dead_end = 0 AND p.research_done = 0
        AND NOT EXISTS (SELECT 1 FROM parent_child pc WHERE pc.child_id = p.id)
        AND (EXISTS (SELECT 1 FROM parent_child pc2 WHERE pc2.parent_id = p.id) OR EXISTS (SELECT 1 FROM unions u WHERE u.a_id = p.id OR u.b_id = p.id))
      ORDER BY p.birth_from IS NULL, p.birth_from, p.name COLLATE NOCASE LIMIT ?`).all(limit);
  }

  // ─── Rubriques personnelles ──────────────────────────────────────────────
  const listCustomFields = (personId) => db.prepare('SELECT id, label, value, private FROM custom_fields WHERE person_id = ? ORDER BY position, rowid').all(personId);
  function saveCustomField(personId, { id, label, value, private: priv }) {
    must(gen.getPerson(personId), tr("Personne"));
    const l = clean(label), v = clean(value);
    if (!l || !v) throw new Error(tr("La rubrique et sa valeur sont obligatoires"));
    if (l.length > 60 || v.length > 500) throw new Error(tr("Texte trop long"));
    if (id) {
      const r = db.prepare('UPDATE custom_fields SET label = ?, value = ?, private = COALESCE(?, private) WHERE id = ? AND person_id = ?').run(l, v, priv == null ? null : priv ? 1 : 0, id, personId);
      if (!r.changes) throw new Error(tr("Rubrique introuvable"));
      return id;
    }
    const n = db.prepare('SELECT COUNT(*) AS n FROM custom_fields WHERE person_id = ?').get(personId).n;
    if (n >= 50) throw new Error(tr("50 rubriques au plus par personne"));
    const nid = uuid();
    db.prepare('INSERT INTO custom_fields (id, person_id, label, value, position, private) VALUES (?,?,?,?,?,?)').run(nid, personId, l, v, n, priv ? 1 : 0);
    return nid;
  }
  const deleteCustomField = (id) => db.prepare('DELETE FROM custom_fields WHERE id = ?').run(id).changes > 0;

  // ─── Journal des recherches ──────────────────────────────────────────────
  function addResearch({ person_id = null, text }) {
    const t = clean(text);
    if (!t) throw new Error(tr("Décrivez la recherche"));
    if (t.length > 1000) throw new Error(tr("Texte trop long"));
    if (person_id) must(gen.getPerson(person_id), tr("Personne"));
    const id = uuid();
    db.prepare('INSERT INTO research_log (id, person_id, text) VALUES (?,?,?)').run(id, person_id || null, t);
    return getResearch(id);
  }
  const getResearch = (id) => db.prepare(`SELECT r.id, r.person_id, p.name AS person_name, r.text, r.status, r.created_at, r.done_at
                                           FROM research_log r LEFT JOIN people p ON p.id = r.person_id WHERE r.id = ?`).get(id) || null;
  function updateResearch(id, patch = {}) {
    const cur = getResearch(id);
    must(cur, tr("Recherche"));
    const sets = [], vals = [];
    if (Object.prototype.hasOwnProperty.call(patch, 'text')) { const t = clean(patch.text); if (!t || t.length > 1000) throw new Error(tr("Texte invalide")); sets.push('text = ?'); vals.push(t); }
    if (Object.prototype.hasOwnProperty.call(patch, 'status')) {
      if (!['todo', 'done'].includes(patch.status)) throw new Error(tr("État inconnu"));
      sets.push('status = ?', 'done_at = ?'); vals.push(patch.status, patch.status === 'done' ? Math.floor(Date.now() / 1000) : null);
    }
    if (sets.length) db.prepare(`UPDATE research_log SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    return getResearch(id);
  }
  const deleteResearch = (id) => db.prepare('DELETE FROM research_log WHERE id = ?').run(id).changes > 0;
  function listResearch({ personId = null, status = null, limit = 500 } = {}) {
    const where = [], args = [];
    if (personId) { where.push('r.person_id = ?'); args.push(personId); }
    if (status) { where.push('r.status = ?'); args.push(status); }
    return db.prepare(`SELECT r.id, r.person_id, p.name AS person_name, r.text, r.status, r.created_at, r.done_at
                       FROM research_log r LEFT JOIN people p ON p.id = r.person_id
                       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                       ORDER BY r.status = 'done', r.created_at DESC, r.rowid DESC LIMIT ?`).all(...args, limit);
  }
  const openResearchCount = () => db.prepare("SELECT COUNT(*) AS n FROM research_log WHERE status = 'todo'").get().n;

  // ─── Rechercher / remplacer ──────────────────────────────────────────────
  /**
   * Remplace du texte dans un champ pour toutes les personnes (ou tous les lieux). `dryRun` : ne change rien et montre
   * ce qui changerait. Sans l'option « majuscules », la recherche ignore la casse ; « mot entier » évite de transformer
   * « Paris » en « Parisot ».
   */
  function findReplace({ field, find, replace = '', matchCase = false, wholeWord = false, dryRun = true } = {}) {
    if (!REPLACE_FIELDS[field]) throw new Error(tr("Champ inconnu"));
    const needle = String(find ?? '');
    if (!needle.trim()) throw new Error(tr("Indiquez le texte à chercher"));
    if (needle.length > 200 || String(replace).length > 200) throw new Error(tr("Texte trop long"));
    const re = new RegExp((wholeWord ? '(?<![\\p{L}\\p{N}])' : '') + esc(needle) + (wholeWord ? '(?![\\p{L}\\p{N}])' : ''), `u${matchCase ? '' : 'i'}g`);
    const sub = (text) => String(text).replace(re, () => String(replace));
    const SAMPLE = 20;

    if (field === 'place') {
      const rows = db.prepare('SELECT id, name FROM places').all().filter((r) => { re.lastIndex = 0; return re.test(r.name); });
      const plan = rows.map((r) => ({ id: r.id, before: r.name, after: sub(r.name).replace(/\s+/g, ' ').trim() })).filter((x) => x.after && x.after !== x.before);
      const result = { field, matches: plan.length, samples: plan.slice(0, SAMPLE).map((x) => ({ before: x.before, after: x.after })), applied: 0 };
      if (dryRun || !plan.length) return result;
      tx(() => {
        for (const x of plan) {
          const existing = db.prepare('SELECT id FROM places WHERE name = ? AND id <> ?').get(x.after, x.id);
          if (existing) {             // le lieu corrigé existe déjà : on fusionne (tout ce qui pointait ici pointe là)
            for (const [table, col] of [['people', 'birth_place_id'], ['people', 'death_place_id'], ['events', 'place_id'], ['unions', 'place_id']]) db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`).run(existing.id, x.id);
            db.prepare('UPDATE places SET lat = COALESCE(lat, (SELECT lat FROM places WHERE id = ?)), lon = COALESCE(lon, (SELECT lon FROM places WHERE id = ?)) WHERE id = ?').run(x.id, x.id, existing.id);
            db.prepare('DELETE FROM places WHERE id = ?').run(x.id);
          } else db.prepare('UPDATE places SET name = ? WHERE id = ?').run(x.after, x.id);
          result.applied++;
        }
      })();
      return result;
    }

    const col = { profession: 'profession', surname: 'surname', given: 'given', notes: 'notes' }[field];
    const rows = db.prepare(`SELECT id, name, given, surname, ${col} AS v FROM people WHERE ${col} IS NOT NULL AND ${col} <> ''`).all()
      .filter((r) => { re.lastIndex = 0; return re.test(r.v); });
    const plan = rows.map((r) => ({ ...r, after: field === 'notes' ? sub(r.v) : sub(r.v).replace(/\s+/g, ' ').trim() })).filter((x) => x.after !== x.v && (field === 'notes' || x.after));
    const result = { field, matches: plan.length, samples: plan.slice(0, SAMPLE).map((x) => ({ name: x.name, before: x.v, after: x.after })), applied: 0 };
    if (dryRun || !plan.length) return result;
    tx(() => {
      for (const x of plan) {
        if (field === 'surname' || field === 'given') {
          const given = field === 'given' ? x.after : x.given, surname = field === 'surname' ? x.after : x.surname;
          const composed = [x.given, x.surname].filter(Boolean).join(' ').trim();
          const newName = x.name === composed ? [given, surname].filter(Boolean).join(' ').trim() : x.name;    // un nom d'usage personnalisé n'est pas touché
          db.prepare('UPDATE people SET given = ?, surname = ?, name = ?, updated_at = unixepoch() WHERE id = ?').run(given, surname, newName || x.name, x.id);
        } else db.prepare(`UPDATE people SET ${col} = ?, updated_at = unixepoch() WHERE id = ?`).run(x.after, x.id);
        result.applied++;
      }
    })();
    return result;
  }

  return {
    addEventPerson, removeEventPerson, listEventPeople, listEventsShared,
    researchTargets, listCustomFields, saveCustomField, deleteCustomField,
    addResearch, updateResearch, deleteResearch, listResearch, openResearchCount, findReplace,
    REPLACE_FIELDS,
  };
}

module.exports = createExtras;
