// Les faits d'une personne, réunis pour les vues « Fiche » et « Vie et recherches » : naissance, unions, événements, décès, avec leur preuve
// (acte joint, source citée, rien) ; autour, ce qui arrive à ses proches et ses photos datées.
// La naissance, le décès et l'union vivent sur la fiche ; leurs témoins et leurs sources, sur un événement « déclaration » qui leur est lié.
const { tr } = require('./i18n.cjs');
const { createActSearch } = require('./archiveGuide.cjs');

const yearOf = (d) => (d == null ? null : Math.floor(d / 10000));
const LINKED = { birth: ['birth', 'birth-registration'], death: ['death', 'death-registration'] };
const NEW_EVENT = { birth: 'birth-registration', death: 'death-registration', union: 'marriage' };
const ACT_KINDS = { birth: ['birth', 'baptism'], death: ['death', 'burial'], union: ['marriage', 'contract'] };
const WORDS = { birth: /naissance|birth/i, death: /d[ée]c[èe]s|death/i, union: /mariage|marriage/i };
const clean = (v) => { const s = String(v ?? '').trim(); return s || null; };
const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

function createFacts(db, gen, { tx }) {
  const search = createActSearch(db, gen, null);
  const person = (id) => { const p = gen.getPerson(id); if (!p) throw new Error(tr("Personne introuvable")); return p; };
  const unionsOf = db.prepare(`SELECT u.*, pl.name AS place, p.id AS partner_id, p.name AS partner_name FROM unions u
    JOIN people p ON p.id = CASE WHEN u.a_id = @id THEN u.b_id ELSE u.a_id END LEFT JOIN places pl ON pl.id = u.place_id WHERE u.a_id = @id OR u.b_id = @id ORDER BY u.start_from IS NULL, u.start_from, u.rowid`);

  /** Événements « déclaration » qui complètent la naissance, le décès ou une union : { birth, death, [id d'union] } → id d'événement. */
  function linkedEvents(id, unions, events) {
    const out = {};
    for (const k of ['birth', 'death']) out[k] = events.find((e) => !e.role && LINKED[k].includes(e.event_type))?.id ?? null;
    const weddings = events.filter((e) => e.event_type === 'marriage' && (!e.role || e.person_id !== id)).map((e) => ({ id: e.id, who: [e.person_id, ...gen.listEventPeople(e.id).filter((p) => /pou[xs]|conjoint/i.test(p.role)).map((p) => p.person_id)], guest: e.role }));
    for (const u of unions) {
      const hit = weddings.find((w) => w.who.includes(id) && w.who.includes(u.partner_id)) ?? (unions.length === 1 ? weddings.find((w) => !w.guest && w.who.length === 1) : null);
      out[u.id] = hit?.id ?? null;
    }
    return out;
  }

  /** Actes de la bibliothèque dont la personne est le sujet : { file, type, others }. */
  const actsOf = (id) => db.prepare(`SELECT a.file_id AS file, a.type, f.path, (SELECT group_concat(x.person_id) FROM act_people x WHERE x.file_id = a.file_id AND x.main = 1 AND x.person_id <> ap.person_id) AS others
    FROM act_people ap JOIN acts a ON a.file_id = ap.file_id JOIN afiles f ON f.id = a.file_id WHERE ap.person_id = ? AND ap.main = 1 AND a.type IS NOT NULL ORDER BY f.name`).all(id);

  function personFacts(id) {
    const p = person(id), unions = unionsOf.all({ id }), events = gen.listEventsShared(id), linked = linkedEvents(id, unions, events), { done, cited } = search.proofs();
    const acts = actsOf(id), mine = gen.listDocuments('person', id), count = db.prepare('SELECT COUNT(*) FROM citations WHERE target_type = ? AND target_id = ?').pluck();
    const whole = p.birth_from != null && p.birth_from === p.birth_to && p.birth_from % 100 !== 0;
    const ageAt = (from, to) => { if (yearOf(p.birth_from ?? p.birth_to) == null || from == null) return null; const a = whole && from === to && from % 100 ? Math.floor((from - p.birth_from) / 10000) : yearOf(from) - yearOf(p.birth_from ?? p.birth_to); return a >= 0 ? a : null; };
    /** Pages à montrer pour un fait : pièces jointes à l'événement ou à l'union, puis actes classés et pièces de la fiche qui le concernent. */
    const pages = (kind, targets, partner) => {
      const seen = new Set(), out = [];
      const add = (path, source, label) => { if (!seen.has(path)) { seen.add(path); out.push({ ...source, label }); } };
      for (const [type, target] of targets) if (target) for (const d of gen.listDocuments(type, target)) if (!d.missing) add(d.path, d.actFileId ? { file: d.actFileId } : { document: d.id }, d.label);
      if (!kind) return out;
      for (const a of acts) if (ACT_KINDS[kind].includes(a.type) && (kind !== 'union' || !a.others || a.others.split(',').includes(partner))) add(a.path, { file: a.file }, null);
      if (kind !== 'union' || unions.length === 1) for (const d of mine) if (!d.missing && !d.actFileId && WORDS[kind].test(d.label)) add(d.path, { document: d.id }, d.label);
      return out;
    };
    const row = (key, kind, r, { eventId = null, targets, partner, known }) => {
      const docs = pages(kind === 'event' ? null : kind, targets, partner), sources = targets.reduce((n, [t, x]) => n + (x ? count.get(t, x) : 0), 0);
      const proof = docs.length ? 'act' : sources || known ? 'source' : kind !== 'event' && cited.has(id) ? 'maybe' : 'none';
      return { key, kind, eventId, date: '', place: '', text: '', private: false, partner: null, role: null, ...r, year: yearOf(r.from ?? r.to), age: kind === 'birth' ? null : ageAt(r.from ?? r.to, r.to ?? r.from), docs, sources, proof, people: eventId ? gen.listEventPeople(eventId).filter((x) => x.person_id !== partner && x.person_id !== id).length : 0 };
    };
    const secret = (p.private_fields || '').split(',');
    const life = (k) => row(k, k, { type: k, date: p[`${k}_date`] || '', place: p[`${k}_place`] || '', text: p[`${k}_note`] || '', from: p[`${k}_from`], to: p[`${k}_to`], private: secret.includes(k) },
      { eventId: linked[k], targets: [['event', linked[k]]], known: done.has(`${k}:${id}`) });
    const rows = [life('birth')];
    for (const u of unions) rows.push(row(`union:${u.id}`, 'union', { type: u.kind, date: u.start_date || '', place: u.place || '', text: u.note || '', from: u.start_from, to: u.start_to, end: u.end_date || '', private: !!u.private, partner: { id: u.partner_id, name: u.partner_name } },
      { eventId: linked[u.id], targets: [['union', u.id], ['event', linked[u.id]]], partner: u.partner_id, known: done.has(`marriage:${u.id}`) }));
    const hidden = new Set(Object.values(linked)), dates = db.prepare('SELECT date_from, date_to FROM events WHERE id = ?');
    for (const e of events) {
      if (hidden.has(e.id)) continue;
      const d = dates.get(e.id);
      rows.push(row(`event:${e.id}`, 'event', { type: e.event_type, date: e.event_date || '', place: e.place_label || '', text: e.description || '', from: d.date_from, to: d.date_to, private: !!e.private, role: e.role, owner: e.role ? { id: e.person_id, name: e.owner_name } : null }, { eventId: e.id, targets: [['event', e.id]] }));
    }
    const living = gen.livingStatus(p, new Date().getFullYear());
    if (living !== 'living' || p.death_date || p.death_place) rows.push(life('death'));
    const rank = { birth: 0, union: 1, event: 1, death: 2 };
    rows.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.from ?? a.to ?? 99999999) - (b.from ?? b.to ?? 99999999));
    return {
      person: { id: p.id, name: p.name, given: p.given || '', surname: p.surname || '', gender: p.gender, profession: p.profession || '', notes: p.notes || '', living, birthYear: yearOf(p.birth_from ?? p.birth_to), deathYear: yearOf(p.death_to ?? p.death_from) },
      nickname: gen.listNames(id).find((n) => n.kind === 'surnom') ?? null, rows, sources: count.get('person', id), documents: mine.length,
    };
  }

  /** Ce qui se passe autour d'elle, de la rencontre de ses parents à son décès, et ses photos datées avec certitude. */
  function personContext(id) {
    const p = person(id), from0 = p.birth_from ?? p.birth_to, end = p.death_to ?? p.death_from, items = [];
    const get = db.prepare('SELECT p.id, p.name, p.given, p.gender, p.birth_date, p.birth_from, p.birth_to, p.death_date, p.death_from, p.death_to, bp.name AS birth_place, dp.name AS death_place FROM people p LEFT JOIN places bp ON bp.id = p.birth_place_id LEFT JOIN places dp ON dp.id = p.death_place_id WHERE p.id = ?');
    const parentsOf = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').pluck(), childrenOf = db.prepare('SELECT child_id FROM parent_child WHERE parent_id = ?').pluck();
    const add = (label, from, to, date, place, other) => { const at = from ?? to; if (at != null && (end == null || at <= end)) items.push({ label, from: at, year: yearOf(at), date: date || '', place: place || '', otherId: other, age: from0 != null && at >= from0 ? yearOf(at) - yearOf(from0) : null }); };
    const who = (q, m, f, n) => `${q.gender === 'M' ? m : q.gender === 'F' ? f : n} ${q.given || q.name}`;
    const life = (q, name, birth = true) => { if (birth) add(tr("Naissance de {0}", name), q.birth_from, q.birth_to, q.birth_date, q.birth_place, q.id); add(tr("Décès de {0}", name), q.death_from, q.death_to, q.death_date, q.death_place, q.id); };
    const parents = parentsOf.all(id), unions = unionsOf.all({ id }), kids = childrenOf.all(id);
    for (const x of parents) { const q = get.get(x); life(q, who(q, tr("son père"), tr("sa mère"), tr("son parent")), false); }
    if (parents.length === 2) { const u = unionsOf.all({ id: parents[0] }).find((v) => v.partner_id === parents[1]); if (u) add(tr("Mariage de ses parents"), u.start_from, u.start_to, u.start_date, u.place, parents[0]); }
    for (const x of new Set(parents.flatMap((y) => childrenOf.all(y)))) if (x !== id) { const q = get.get(x); life(q, who(q, tr("son frère"), tr("sa sœur"), tr("son frère ou sa sœur"))); }
    for (const u of unions) { const q = get.get(u.partner_id); life(q, who(q, tr("son époux"), tr("son épouse"), tr("son conjoint")), false); }
    for (const x of kids) {
      const q = get.get(x), name = who(q, tr("son fils"), tr("sa fille"), tr("son enfant"));
      life(q, name);
      for (const u of unionsOf.all({ id: x })) add(tr("Mariage de {0}", name), u.start_from, u.start_to, u.start_date, u.place, x);
    }
    const photos = db.prepare(`SELECT f.id, f.name, f.comments, f.taken_date, f.date_text, f.location FROM media_people mp JOIN afiles f ON f.id = mp.file_id
      WHERE mp.person_id = ? AND mp.status = 'confirmed' AND f.taken_date IS NOT NULL AND f.id NOT IN (SELECT file_id FROM acts)
        AND (f.date_source IN ('exif', 'user') OR (f.date_source IS NULL AND f.taken_date <> f.modified_at)) ORDER BY f.taken_date LIMIT 400`).all(id)
      .map((f) => { const at = dayOf(f.taken_date), y = yearOf(at); return { id: f.id, name: clean(f.comments) || f.name, from: at, year: y, date: f.date_text || '', place: f.location || '', age: from0 != null && y >= yearOf(from0) ? y - yearOf(from0) : null }; });
    return { items: items.sort((a, b) => a.from - b.from), photos };
  }

  /** Événement qui porte les témoins et les sources d'un fait ; créé au premier besoin. */
  function factEvent(id, key) {
    const p = person(id), unions = unionsOf.all({ id }), [kind, ref] = String(key).split(':');
    if (kind === 'event') return ref;
    const u = kind === 'union' ? unions.find((x) => x.id === ref) : null;
    if (!u && !LINKED[kind]) throw new Error(tr("Événement introuvable"));
    const have = linkedEvents(id, unions, gen.listEventsShared(id))[u ? u.id : kind];
    if (have) return have;
    return tx(() => {
      const e = gen.createEvent({ person_id: id, event_type: NEW_EVENT[kind], event_date: (u ? u.start_date : p[`${kind}_date`]) || undefined, place_label: (u ? u.place : p[`${kind}_place`]) || undefined, private: u ? u.private : (p.private_fields || '').split(',').includes(kind) });
      if (u) { const g = gen.getPerson(u.partner_id).gender; gen.addEventPerson(e.id, u.partner_id, g === 'F' ? 'épouse' : g === 'M' ? 'époux' : 'conjoint'); }
      return e.id;
    })();
  }

  /** Enregistre un fait, où qu'il soit rangé. `key` vide : nouvel événement. Rend la clé du fait. */
  function saveFact(id, key, input = {}) {
    const p = person(id), has = (k) => Object.prototype.hasOwnProperty.call(input, k);
    const pick = (map) => Object.fromEntries(Object.entries(map).filter(([k]) => has(k)).map(([k, col]) => [col, k === 'private' ? !!input[k] : clean(input[k]) ?? '']));
    if (!key) return `event:${gen.createEvent({ ...pick({ type: 'event_type', date: 'event_date', place: 'place_label', text: 'description', private: 'private' }), person_id: id }).id}`;
    const [kind, ref] = String(key).split(':');
    if (kind === 'event') {
      if (db.prepare('SELECT person_id FROM events WHERE id = ?').pluck().get(ref) !== id) throw new Error(tr("Événement introuvable"));
      gen.updateEvent(ref, pick({ type: 'event_type', date: 'event_date', place: 'place_label', text: 'description', private: 'private' }));
      return key;
    }
    const u = kind === 'union' ? unionsOf.all({ id }).find((x) => x.id === ref) : null;
    if (!u && !LINKED[kind]) throw new Error(tr("Événement introuvable"));
    return tx(() => {
      // La déclaration suit la date et le lieu du fait tant qu'elle disait la même chose.
      const eventId = linkedEvents(id, unionsOf.all({ id }), gen.listEventsShared(id))[u ? u.id : kind], e = eventId && db.prepare('SELECT e.date_text, pl.name AS place FROM events e LEFT JOIN places pl ON pl.id = e.place_id WHERE e.id = ?').get(eventId);
      const was = u ? { date: u.start_date, place: u.place } : { date: p[`${kind}_date`], place: p[`${kind}_place`] }, patch = {};
      if (e && has('date') && (e.date_text || '') === (was.date || '')) patch.event_date = clean(input.date) ?? '';
      if (e && has('place') && (e.place || '') === (was.place || '')) patch.place_label = clean(input.place) ?? '';
      if (e && has('private')) patch.private = !!input.private;
      if (Object.keys(patch).length) gen.updateEvent(eventId, patch);
      if (u) gen.updateUnion(ref, pick({ type: 'kind', date: 'start_date', end: 'end_date', place: 'place', text: 'note', private: 'private' }));
      else {
        const fields = (p.private_fields || '').split(',').filter((f) => f && f !== kind);
        gen.updatePerson(id, { ...pick({ date: `${kind}_date`, place: `${kind}_place`, text: `${kind}_note` }), ...(has('private') ? { private_fields: input.private ? [...fields, kind] : fields } : {}), ...(kind === 'death' && (clean(input.date) || clean(input.place)) ? { living: false } : {}) });
      }
      return key;
    })();
  }

  /** Preuves de tout l'arbre, pour les marquer sur un graphique : personnes dont la naissance ou le décès est prouvé. */
  function proofMap() {
    const { done } = search.proofs(), of = (k) => [...done].filter((x) => x.startsWith(`${k}:`)).map((x) => x.slice(k.length + 1));
    return { birth: of('birth'), death: of('death') };
  }

  /** Portrait de plusieurs personnes : le meilleur visage reconnu, sinon une de leurs photos ({ face } en JPEG base64, ou { file }). */
  function portraits(ids) {
    const face = db.prepare("SELECT thumb FROM faces WHERE person_id = ? AND status = 'confirmed' AND thumb IS NOT NULL ORDER BY quality DESC, score DESC LIMIT 1").pluck();
    const file = db.prepare("SELECT f.id FROM media_people mp JOIN afiles f ON f.id = mp.file_id WHERE mp.person_id = ? AND mp.status = 'confirmed' AND f.id NOT IN (SELECT file_id FROM acts) ORDER BY f.rating DESC, f.taken_date LIMIT 1").pluck();
    const out = {};
    for (const id of ids) { const t = face.get(id); if (t) out[id] = { face: Buffer.from(t).toString('base64') }; else { const f = file.get(id); if (f) out[id] = { file: f }; } }
    return out;
  }

  return { personFacts, personContext, factEvent, saveFact, proofMap, portraits };
}

module.exports = createFacts;
