// Saisie à partir d'un acte, saisie de groupe, recherche avancée de personnes.
// Un acte (naissance, mariage, décès) crée d'un seul geste les personnes, leurs liens, les dates et lieux, les témoins
// et la citation de la source : tout ou rien (une erreur n'enregistre rien).

const { REPLACED } = require('./acts.cjs');
const { tr } = require('./i18n.cjs');
const clean = (v) => (v == null ? null : String(v).trim() || null);

const ACT_TYPES = ['birth', 'marriage', 'death'];

function createAdvanced(db, gen, { tx }) {
  /** Une personne d'un acte : existante ({ id }) ou à créer ({ name | given + surname, gender, birth_date }). */
  function resolvePerson(spec, label, created) {
    if (!spec || typeof spec !== 'object') return null;
    if (spec.id) {
      const p = gen.getPerson(spec.id);
      if (!p) throw new Error(tr("{0} : personne introuvable", label));
      return p;
    }
    const given = clean(spec.given), surname = clean(spec.surname), name = clean(spec.name) || [given, surname].filter(Boolean).join(' ');
    if (!name) return null;                                  // case laissée vide dans l'assistant : rien à créer
    const p = gen.createPerson({ name, given, surname, gender: spec.gender || undefined, birth_date: clean(spec.birth_date) || undefined, profession: clean(spec.profession) || undefined });
    created.push(p.name);
    return p;
  }

  /**
   * @param act {
   *   type: 'birth' | 'marriage' | 'death', date, place,
   *   people: {
   *     birth:    { child, father?, mother? }
   *     marriage: { groom, bride, groomFather?, groomMother?, brideFather?, brideMother? }
   *     death:    { deceased, father?, mother?, spouse? }
   *   },
   *   witnesses?: [{ person: spec, role }],          // témoins, déclarants, parrain…
   *   source?: { id | title, kind?, reference?, author?, page?, quality? }
   * }
   */
  function recordAct(act) {
    if (!act || !ACT_TYPES.includes(act.type)) throw new Error(tr("Type d'acte inconnu"));
    const date = clean(act.date), place = clean(act.place);
    const pp = act.people || {};
    return tx(() => {
      const created = [], links = [];
      const P = (key, label) => resolvePerson(pp[key], label, created);
      const parentsOf = (child, fatherKey, motherKey, who) => {
        const father = P(fatherKey, tr("Père {0}", who)), mother = P(motherKey, tr("Mère {0}", who));
        if (father) { gen.addParent(father.id, child.id); links.push(`${father.name} → ${child.name}`); if (!father.gender) gen.updatePerson(father.id, { gender: 'M' }); }
        if (mother) { gen.addParent(mother.id, child.id); links.push(`${mother.name} → ${child.name}`); if (!mother.gender) gen.updatePerson(mother.id, { gender: 'F' }); }
        if (father && mother) { try { gen.addUnion(father.id, mother.id); } catch (_) { /* déjà unis */ } }
        return { father, mother };
      };
      let main, event = null, cited = [];

      if (act.type === 'birth') {
        const child = P('child', tr("L'enfant"));
        if (!child) throw new Error(tr("Le nom de l'enfant est obligatoire"));
        main = child;
        gen.updatePerson(child.id, { ...(date ? { birth_date: date } : {}), ...(place ? { birth_place: place } : {}) });
        parentsOf(child, 'father', 'mother', tr("de l'enfant"));
        cited = [child.id];
      } else if (act.type === 'marriage') {
        const groom = P('groom', tr("L'époux")), bride = P('bride', tr("L'épouse"));
        if (!groom || !bride) throw new Error(tr("Les noms de l'époux et de l'épouse sont obligatoires"));
        if (groom.id === bride.id) throw new Error(tr("Les deux époux sont la même personne"));
        if (!groom.gender) gen.updatePerson(groom.id, { gender: 'M' });
        if (!bride.gender) gen.updatePerson(bride.id, { gender: 'F' });
        parentsOf(groom, 'groomFather', 'groomMother', tr("de l'époux"));
        parentsOf(bride, 'brideFather', 'brideMother', tr("de l'épouse"));
        const unionId = gen.addUnion(groom.id, bride.id, { kind: 'marriage', start_date: date || undefined, place: place || undefined });
        gen.updateUnion(unionId, { ...(date ? { start_date: date } : {}), ...(place ? { place } : {}) });
        main = groom;
        event = gen.createEvent({ person_id: groom.id, event_type: 'marriage', event_date: date || undefined, place_label: place || undefined });
        gen.addEventPerson(event.id, bride.id, 'épouse');
        cited = [{ type: 'union', id: unionId }, { type: 'event', id: event.id }];
      } else {
        const deceased = P('deceased', tr("Le défunt"));
        if (!deceased) throw new Error(tr("Le nom du défunt est obligatoire"));
        main = deceased;
        gen.updatePerson(deceased.id, { living: false, ...(date ? { death_date: date } : {}), ...(place ? { death_place: place } : {}) });
        parentsOf(deceased, 'father', 'mother', tr("du défunt"));
        const spouse = P('spouse', tr("Le conjoint"));
        if (spouse) { try { gen.addUnion(deceased.id, spouse.id); } catch (_) { /* déjà unis */ } }
        cited = [deceased.id];
      }

      // Témoins, déclarants : rattachés à un événement (créé pour une naissance ou un décès, existant pour un mariage).
      const witnesses = Array.isArray(act.witnesses) ? act.witnesses.slice(0, 20) : [];
      const resolved = witnesses.map((w) => ({ p: resolvePerson(w && w.person, tr("Témoin"), created), role: clean(w && w.role) || 'témoin' })).filter((w) => w.p);
      if (resolved.length) {
        if (!event) {
          event = gen.createEvent({ person_id: main.id, event_type: act.type === 'birth' ? 'birth-registration' : 'death-registration', event_date: date || undefined, place_label: place || undefined, description: act.type === 'birth' ? tr("Déclaration de naissance") : tr("Déclaration de décès") });
          cited.push({ type: 'event', id: event.id });
        }
        for (const w of resolved) if (w.p.id !== main.id) gen.addEventPerson(event.id, w.p.id, w.role);
      }

      // Source : une seule, citée partout où l'acte apporte une information.
      let sourceId = null;
      if (act.source && typeof act.source === 'object' && (act.source.id || clean(act.source.title))) {
        sourceId = act.source.id || gen.createSource({ title: act.source.title, kind: act.source.kind || 'acte', author: act.source.author, reference: act.source.reference }).id;
        const quality = act.source.quality == null ? 3 : act.source.quality;
        const targets = [...cited.map((c) => (typeof c === 'string' ? { type: 'person', id: c } : c)), ...(act.type === 'marriage' ? [{ type: 'person', id: main.id }] : [])];
        const seen = new Set();
        for (const t of targets) { const k = `${t.type}:${t.id}`; if (seen.has(k)) continue; seen.add(k); gen.addCitation({ source_id: sourceId, target_type: t.type, target_id: t.id, page: act.source.page, quality }); }
      }
      return { mainPersonId: main.id, mainPersonName: main.name, created, links, sourceId, eventId: event ? event.id : null };
    })();
  }

  // ─── Saisie de groupe ──────────────────────────────────────────────────────
  /**
   * Plusieurs proches d'un coup : une ligne par personne, « Prénom Nom, 1990 », « Marie Dupont (12 juin 1950) »,
   * « Paul Dupont ». Même règles que l'ajout rapide : un frère ou une sœur reçoit les parents connus.
   */
  function parseBulkLine(line) {
    const t = String(line).trim();
    if (!t) return null;
    let m = t.match(/^(.*?)\s*[(\[]\s*([^)\]]+?)\s*[)\]]$/);
    if (m) return { name: m[1].trim(), birth_date: m[2].trim() };
    m = t.match(/^(.*?)\s*[,;\t]\s*(.+)$/);
    if (m) return { name: m[1].trim(), birth_date: m[2].trim() };
    return { name: t, birth_date: undefined };
  }
  function bulkAddRelatives(personId, kind, text) {
    if (!['child', 'sibling', 'father', 'mother', 'spouse'].includes(kind)) throw new Error(tr("Type de proche inconnu"));
    const lines = String(text || '').split(/\r?\n/).map(parseBulkLine).filter((x) => x && x.name);
    if (!lines.length) throw new Error(tr("Indiquez au moins un nom"));
    if (lines.length > 40) throw new Error(tr("40 personnes au plus à la fois"));
    return tx(() => lines.map((l) => {
      const p = gen.addRelative(personId, kind, { name: l.name, birth_date: l.birth_date });
      return { id: p.id, name: p.name };
    }))();
  }

  // ─── Recherche avancée de personnes ────────────────────────────────────────
  /**
   * Critères combinés (tous facultatifs, tous cumulatifs) :
   * text (nom, prénom, autres noms), place (naissance, décès, événements, unions), profession, notes,
   * birthFrom / birthTo, deathFrom / deathTo (années ; une date approximative compte si son intervalle recoupe la période),
   * gender, status ('living'|'dead'), noParents, noSources, hasPhotos, deadEnd, hasEvent (type).
   */
  function searchPeople(c = {}) {
    const where = [], args = [];
    const like = (v) => `%${String(v).replace(/[\\%_]/g, '\\$&')}%`;
    // Chaque mot compte, dans n'importe quel ordre : « NOM Prénom » trouve « Prénom NOM ».
    for (const word of (clean(c.text) || '').split(/\s+/).filter(Boolean)) {
      where.push(`(p.name LIKE ? ESCAPE '\\' OR p.given LIKE ? ESCAPE '\\' OR p.surname LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM person_names n WHERE n.person_id = p.id AND (n.given LIKE ? ESCAPE '\\' OR n.surname LIKE ? ESCAPE '\\')))`);
      const q = like(word); args.push(q, q, q, q, q);
    }
    if (clean(c.place)) {
      where.push(`(bp.name LIKE ? ESCAPE '\\' OR dp.name LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM events e JOIN places pl ON pl.id = e.place_id WHERE e.person_id = p.id AND pl.name LIKE ? ESCAPE '\\')
        OR EXISTS (SELECT 1 FROM unions u JOIN places pu ON pu.id = u.place_id WHERE (u.a_id = p.id OR u.b_id = p.id) AND pu.name LIKE ? ESCAPE '\\'))`);
      const q = like(c.place.trim()); args.push(q, q, q, q);
    }
    if (clean(c.profession)) { where.push("p.profession LIKE ? ESCAPE '\\'"); args.push(like(c.profession.trim())); }
    if (clean(c.notes)) { where.push("p.notes LIKE ? ESCAPE '\\'"); args.push(like(c.notes.trim())); }
    const year = (v) => (Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : null);
    const bf = year(c.birthFrom), bt = year(c.birthTo), df = year(c.deathFrom), dt = year(c.deathTo);
    if (bf != null) { where.push('p.birth_to IS NOT NULL AND p.birth_to >= ?'); args.push(bf * 10000 + 101); }
    if (bt != null) { where.push('p.birth_from IS NOT NULL AND p.birth_from <= ?'); args.push(bt * 10000 + 1231); }
    if (df != null) { where.push('p.death_to IS NOT NULL AND p.death_to >= ?'); args.push(df * 10000 + 101); }
    if (dt != null) { where.push('p.death_from IS NOT NULL AND p.death_from <= ?'); args.push(dt * 10000 + 1231); }
    if (c.gender === 'M' || c.gender === 'F') { where.push('p.gender = ?'); args.push(c.gender); }
    if (c.status === 'dead') where.push('(p.living = 0 OR p.death_date IS NOT NULL OR p.death_from IS NOT NULL)');
    if (c.status === 'living') where.push('(p.living = 1 OR (p.living IS NULL AND p.death_from IS NULL AND p.death_date IS NULL))');
    if (c.noParents) where.push('NOT EXISTS (SELECT 1 FROM parent_child pc WHERE pc.child_id = p.id)');
    if (c.noSources) where.push("NOT EXISTS (SELECT 1 FROM citations ci WHERE ci.target_type = 'person' AND ci.target_id = p.id)");
    if (c.hasPhotos) where.push("EXISTS (SELECT 1 FROM media_people mp WHERE mp.person_id = p.id AND mp.status = 'confirmed')");
    if (c.deadEnd) where.push('p.dead_end = 1');
    if (clean(c.hasEvent)) { where.push('EXISTS (SELECT 1 FROM events e WHERE e.person_id = p.id AND e.type = ?)'); args.push(c.hasEvent.trim()); }
    const limit = Math.min(1000, Math.max(1, Math.trunc(Number(c.limit)) || 300));
    const rows = db.prepare(`
      SELECT p.id, p.name, p.gender, p.birth_date, p.death_date, p.profession, p.living, bp.name AS birth_place, dp.name AS death_place,
             (SELECT COUNT(*) FROM media_people mp WHERE mp.person_id = p.id AND mp.status = 'confirmed' AND mp.file_id NOT IN (${REPLACED})) AS photos
      FROM people p LEFT JOIN places bp ON bp.id = p.birth_place_id LEFT JOIN places dp ON dp.id = p.death_place_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY COALESCE(p.surname, p.name) COLLATE NOCASE, COALESCE(p.given, '') COLLATE NOCASE LIMIT ?`).all(...args, limit + 1);
    return { people: rows.slice(0, limit), truncated: rows.length > limit };
  }

  // ─── Index des lieux ────────────────────────────────────────────────────────
  /**
   * Tous les lieux avec le nombre de fois où ils servent (naissances, décès, événements, unions).
   * Un lieu s'écrit du plus précis au plus large, séparé par des virgules (« Mâcon, Saône-et-Loire, France ») :
   * `parts` donne les niveaux du plus large au plus précis, pour bâtir l'arborescence pays > département > commune.
   */
  function placeIndex() {
    const rows = db.prepare(`
      SELECT pl.id, pl.name, pl.lat, pl.lon,
        (SELECT COUNT(*) FROM people p WHERE p.birth_place_id = pl.id) AS births,
        (SELECT COUNT(*) FROM people p WHERE p.death_place_id = pl.id) AS deaths,
        (SELECT COUNT(*) FROM events e WHERE e.place_id = pl.id) AS events,
        (SELECT COUNT(*) FROM unions u WHERE u.place_id = pl.id) AS unions
      FROM places pl ORDER BY pl.name COLLATE NOCASE`).all();
    return rows.map((r) => ({ ...r, total: r.births + r.deaths + r.events + r.unions, parts: r.name.split(',').map((s) => s.trim()).filter(Boolean).reverse() }));
  }
  /** Noms des lieux déjà saisis (pour les suggestions). */
  const placeNames = () => db.prepare('SELECT name FROM places ORDER BY name COLLATE NOCASE LIMIT 5000').all().map((r) => r.name);
  /** Qui est lié à un lieu : naissances, décès, événements, unions. */
  function placePeople(placeId) {
    const q = (sql) => db.prepare(sql).all(placeId);
    return {
      births: q('SELECT p.id, p.name, p.birth_date AS date FROM people p WHERE p.birth_place_id = ? ORDER BY p.birth_from IS NULL, p.birth_from'),
      deaths: q('SELECT p.id, p.name, p.death_date AS date FROM people p WHERE p.death_place_id = ? ORDER BY p.death_from IS NULL, p.death_from'),
      events: q('SELECT p.id, p.name, e.type, e.date_text AS date FROM events e JOIN people p ON p.id = e.person_id WHERE e.place_id = ? ORDER BY e.date_from IS NULL, e.date_from'),
      unions: q('SELECT u.id, pa.name AS a_name, pb.name AS b_name, pa.id AS a_id, u.start_date AS date FROM unions u JOIN people pa ON pa.id = u.a_id JOIN people pb ON pb.id = u.b_id WHERE u.place_id = ? ORDER BY u.start_from IS NULL, u.start_from'),
    };
  }

  // ─── Recensement d'un foyer : toutes les personnes d'une feuille de recensement en une seule saisie ────────
  const REL_LABEL = { head: 'chef de ménage', spouse: 'conjoint(e)', child: 'enfant', other: 'autre membre du foyer' };
  const normName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
  /**
   * @param c { year, place?, source?: { title, reference?, page? }, rows: [{ name, relation: 'head'|'spouse'|'child'|'other', age?, birth_date?, occupation?, existingId? }] }
   * Une personne déjà présente est réutilisée seulement si son nom est identique ET que sa naissance (±2 ans) est connue des deux côtés ;
   * le résultat dit qui a été réutilisé, pour que rien ne soit fusionné à l'insu de l'utilisateur.
   */
  function recordCensus(c) {
    if (!c || typeof c !== 'object') throw new Error(tr("Recensement invalide"));
    const year = Number(c.year);
    if (!Number.isInteger(year) || year < 1500 || year > 2100) throw new Error(tr("L'année du recensement est obligatoire"));
    const rows = (Array.isArray(c.rows) ? c.rows : []).filter((r) => r && clean(r.name));
    if (!rows.length) throw new Error(tr("Indiquez au moins une personne"));
    if (rows.length > 40) throw new Error(tr("40 personnes au plus par foyer"));
    if (rows.filter((r) => r.relation === 'head').length > 1) throw new Error(tr("Un seul chef de ménage par foyer"));
    const place = clean(c.place);
    return tx(() => {
      const created = [], reused = [], people = [];
      for (const r of rows) {
        const age = r.age === '' || r.age == null ? null : Number(r.age);
        const est = Number.isFinite(age) && age >= 0 && age < 120 ? year - age : null;
        const birth = clean(r.birth_date) || (est != null ? `vers ${est}` : undefined);
        let p = null;
        if (r.existingId) { p = gen.getPerson(r.existingId); if (!p) throw new Error(tr("{0} : personne introuvable", r.name)); }
        else if (est != null || clean(r.birth_date)) {
          const key = normName(r.name);
          const by = clean(r.birth_date) ? Math.floor((require('./fuzzyDate.cjs').parseDate(r.birth_date).from || 0) / 10000) || est : est;
          const hits = db.prepare('SELECT id, name, birth_from FROM people').all().filter((q) => normName(q.name) === key && q.birth_from != null && by != null && Math.abs(Math.floor(q.birth_from / 10000) - by) <= 2);
          if (hits.length === 1) p = gen.getPerson(hits[0].id);
        }
        if (p) reused.push(p.name);
        else { p = gen.createPerson({ name: clean(r.name), birth_date: birth, profession: clean(r.occupation) || undefined }); created.push(p.name); }
        if (clean(r.occupation) && !p.profession) gen.updatePerson(p.id, { profession: clean(r.occupation) });
        people.push({ p, rel: REL_LABEL[r.relation] ? r.relation : 'other', occupation: clean(r.occupation) });
      }
      const head = people.find((x) => x.rel === 'head') || null;
      const spouse = people.find((x) => x.rel === 'spouse') || null;
      if (head && spouse && head.p.id !== spouse.p.id) { try { gen.addUnion(head.p.id, spouse.p.id); } catch (_) { /* déjà unis */ } }
      if (head) for (const x of people) {
        if (x.rel !== 'child' || x.p.id === head.p.id) continue;
        try { gen.addParent(head.p.id, x.p.id); } catch (_) { /* lien déjà là ou cycle : on laisse tel quel */ }
        if (spouse) { try { gen.addParent(spouse.p.id, x.p.id); } catch (_) { /* idem */ } }
      }
      let sourceId = null;
      if (c.source && clean(c.source.title)) sourceId = gen.createSource({ title: c.source.title, kind: 'recensement', reference: c.source.reference }).id;
      const events = [];
      for (const x of people) {
        const ev = gen.createEvent({ person_id: x.p.id, event_type: 'census', event_date: String(year), place_label: place || undefined,
          description: `Recensement ${year} : ${REL_LABEL[x.rel]}${x.occupation ? `, ${x.occupation}` : ''}` });
        for (const o of people) if (o.p.id !== x.p.id) gen.addEventPerson(ev.id, o.p.id, REL_LABEL[o.rel]);
        if (sourceId) gen.addCitation({ source_id: sourceId, target_type: 'event', target_id: ev.id, page: clean(c.source.page), quality: 3 });
        events.push(ev.id);
      }
      return { created, reused, count: people.length, headId: head ? head.p.id : people[0].p.id, sourceId, events: events.length };
    })();
  }

  return { recordAct, recordCensus, bulkAddRelatives, parseBulkLine, searchPeople, placeIndex, placePeople, placeNames };
}

module.exports = createAdvanced;
