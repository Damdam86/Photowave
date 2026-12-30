// Albums de photos : ceux que l'on remplit à la main, ceux qui se remplissent seuls d'après une règle, et les idées d'albums tirées
// de l'arbre, des lieux et des dates. Tout est calculé sur l'ordinateur. Une date devinée d'après le fichier ne compte jamais.
const { tr } = require('./i18n.cjs');
const { NOT_ACT, NOT_REPLACED } = require('./acts.cjs');

/** Date de prise de vue connue (appareil ou saisie), et non devinée d'après le fichier ou le scan. */
const CERTAIN_DATE = "(f.taken_date IS NOT NULL AND (COALESCE(f.date_source, '') = 'user' OR NOT (COALESCE(f.date_source, '') IN ('file', 'scan') OR (f.date_source IS NULL AND f.taken_date IS f.modified_at))))";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 864e5;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStart = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayEnd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999).getTime(); };
/** « Tain, Drôme, France » → « Drôme » ; un lieu sans département se désigne lui-même. */
const regionOf = (place) => { const s = place.split(',').map((x) => x.trim()).filter(Boolean); return s.length >= 3 ? s[s.length - 2] : s[0] || ''; };

function normalizeRule(rule) {
  const r = {};
  if (!rule || typeof rule !== 'object') return null;
  for (const k of ['tags', 'people', 'personIds', 'awayFrom']) {
    const a = Array.isArray(rule[k]) ? rule[k].filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()) : [];
    if (a.length) r[k] = [...new Set(a)];
  }
  if (r.personIds) delete r.people;                            // l'identifiant survit à un changement de nom
  if (rule.together && (r.personIds || r.people || []).length > 1) r.together = true;
  if (Number(rule.minRating) > 0) r.minRating = Math.min(5, Math.trunc(Number(rule.minRating)));
  for (const k of ['yearFrom', 'yearTo']) if (Number.isFinite(Number(rule[k])) && rule[k] !== '' && rule[k] != null) r[k] = Math.trunc(Number(rule[k]));
  for (const k of ['dateFrom', 'dateTo']) if (typeof rule[k] === 'string' && DAY.test(rule[k])) r[k] = rule[k];
  for (const k of ['query', 'location']) if (typeof rule[k] === 'string' && rule[k].trim()) r[k] = rule[k].trim();
  if (rule.favorite) r.favorite = true;
  if (rule.sure && ['yearFrom', 'yearTo', 'dateFrom', 'dateTo'].some((k) => r[k] != null)) r.sure = true;     // sans les dates devinées
  return Object.keys(r).length ? r : null;
}
const parseRule = (s) => { try { return s ? normalizeRule(JSON.parse(s)) : null; } catch (_) { return null; } };
/** Même règle, même clé, quel que soit l'ordre dans lequel elle a été écrite. */
const ruleKey = (rule) => { const r = normalizeRule(rule) || {}; return JSON.stringify(Object.keys(r).sort().map((k) => [k, Array.isArray(r[k]) ? [...r[k]].sort() : r[k]])); };

function createAlbums(db, { listFiles, peopleJson, parsePeople }) {
  /** Photos prises ailleurs que `home` : celles dont le lieu le dit, et celles sans lieu prises le même jour. */
  function awayIds(home) {
    const near = home.map(norm), out = [], days = new Set(), unplaced = [];
    for (const f of db.prepare(`SELECT f.id, TRIM(COALESCE(f.location, '')) AS place, CASE WHEN ${CERTAIN_DATE} THEN f.taken_date END AS at FROM afiles f WHERE ${NOT_ACT}`).iterate()) {
      if (!f.place) { if (f.at != null) unplaced.push(f); continue; }
      const p = norm(f.place);
      if (near.some((n) => p.includes(n))) continue;
      out.push(f.id); if (f.at != null) days.add(dayOf(f.at));
    }
    for (const f of unplaced) if (days.has(dayOf(f.at))) out.push(f.id);
    return out;
  }

  function ruleToFilter(rule) {
    const f = {};
    if (rule.tags) f.tags = rule.tags;
    if (rule.personIds) f[rule.together ? 'allPersonIds' : 'personIds'] = rule.personIds;
    else if (rule.people) f[rule.together ? 'allPeople' : 'people'] = rule.people;
    if (rule.minRating) f.rating = rule.minRating;
    if (rule.favorite) f.isFavorite = true;
    if (rule.query) f.query = rule.query;
    if (rule.location) f.location = rule.location;
    if (rule.awayFrom) f.fileIds = awayIds(rule.awayFrom);
    const from = [rule.yearFrom != null ? new Date(rule.yearFrom, 0, 1).getTime() : null, rule.dateFrom ? dayStart(rule.dateFrom) : null].filter((x) => x != null);
    const to = [rule.yearTo != null ? new Date(rule.yearTo, 11, 31, 23, 59, 59, 999).getTime() : null, rule.dateTo ? dayEnd(rule.dateTo) : null].filter((x) => x != null);
    if (from.length) f.dateFrom = Math.max(...from);
    if (to.length) f.dateTo = Math.min(...to);
    if (rule.sure) f.certainDate = true;
    return f;
  }
  const idsFor = (rule) => listFiles(null, { limit: 1e9, sort: 'taken_date', filter: ruleToFilter(rule), idsOnly: true });
  /** Quelques images réparties dans l'album plutôt que les dernières, souvent presque identiques. */
  const spread = (ids, n) => (ids.length <= n ? ids : Array.from({ length: n }, (_, i) => ids[Math.floor((i * ids.length) / n)]));

  const nameById = db.prepare('SELECT name FROM people WHERE id = ?').pluck();
  /** La règle telle qu'on la montre : les personnes y ont leur nom d'aujourd'hui. */
  const shown = (rule) => (rule?.personIds ? { ...rule, people: rule.personIds.map((id) => nameById.get(id) ?? tr("personne supprimée")) } : rule);

  const manualIds = db.prepare(`SELECT f.id FROM valb_files vf JOIN afiles f ON f.id = vf.file_id AND ${NOT_REPLACED} WHERE vf.album_id = ? ORDER BY vf.added_at DESC, f.id DESC`).pluck();
  function listValbums() {
    return db.prepare('SELECT id, name, created_at, rule FROM valbums ORDER BY name COLLATE NOCASE').all().map((v) => {
      const rule = parseRule(v.rule), ids = rule ? idsFor(rule) : manualIds.all(v.id);
      return { id: v.id, name: v.name, created_at: v.created_at, rule: shown(rule), file_count: ids.length, cover: spread(ids, 3) };
    });
  }
  const named = (name) => { const n = String(name || '').trim().slice(0, 200); if (!n) throw new Error(tr("Donnez un nom à l'album.")); return n; };
  const free = (name, id = null) => { if (db.prepare('SELECT 1 FROM valbums WHERE name = ? AND id IS NOT ?').get(name, id)) throw new Error(tr("Un album porte déjà ce nom.")); return name; };

  function createValb(name, rule = null) {
    const r = normalizeRule(rule);
    if (rule && !r) throw new Error(tr("La règle de l'album est vide"));
    const n = free(named(name)), info = db.prepare('INSERT INTO valbums (name, rule) VALUES (?, ?)').run(n, r ? JSON.stringify(r) : null), ids = r ? idsFor(r) : [];
    return { id: Number(info.lastInsertRowid), name: n, file_count: ids.length, created_at: Math.floor(Date.now() / 1000), rule: shown(r), cover: spread(ids, 3) };
  }
  const renameValb = (id, name) => { db.prepare('UPDATE valbums SET name = ? WHERE id = ?').run(free(named(name), id), id); };
  /** Change le nom et la règle. Un album rempli à la main le reste, un album automatique aussi. */
  function updateValb(id, { name, rule }) {
    const v = db.prepare('SELECT rule FROM valbums WHERE id = ?').get(id);
    if (!v) throw new Error(tr("Album introuvable"));
    const r = v.rule ? normalizeRule(rule) : null;
    if (v.rule && !r) throw new Error(tr("La règle de l'album est vide"));
    db.prepare('UPDATE valbums SET name = ?, rule = ? WHERE id = ?').run(free(named(name), id), r ? JSON.stringify(r) : null, id);
  }
  const deleteValb = (id) => { db.prepare('DELETE FROM valbums WHERE id = ?').run(id); };
  const each = (sql) => (albumId, fileIds) => { const s = db.prepare(sql); db.transaction(() => fileIds.forEach((f) => s.run(albumId, f)))(); };
  const addFilesToValb = each('INSERT OR IGNORE INTO valb_files (album_id, file_id) VALUES (?, ?)');
  const removeFilesFromValb = each('DELETE FROM valb_files WHERE album_id = ? AND file_id = ?');
  function listValbFiles(albumId) {
    const rule = parseRule(db.prepare('SELECT rule FROM valbums WHERE id = ?').get(albumId)?.rule);
    if (rule) return listFiles(null, { limit: 1e9, sort: 'taken_date', filter: ruleToFilter(rule) });
    return db.prepare(`
      SELECT f.*, GROUP_CONCAT(DISTINCT t.name) as tags, ${peopleJson} as people
      FROM afiles f JOIN valb_files vf ON vf.file_id = f.id
      LEFT JOIN afile_tags ft ON ft.file_id = f.id LEFT JOIN atags t ON t.id = ft.tag_id
      WHERE vf.album_id = ? AND ${NOT_REPLACED} GROUP BY f.id ORDER BY vf.added_at DESC`).all(albumId)
      .map((f) => ({ ...f, tags: f.tags ? f.tags.split(',') : [], people: parsePeople(f.people) }));
  }
  function previewRule(rule) {
    const r = normalizeRule(rule);
    if (!r) return { count: 0, ids: [] };
    const ids = idsFor(r);
    return { count: ids.length, ids: spread(ids, 12) };
  }

  // ─── Idées d'albums ────────────────────────────────────────────────────────

  /** Les photos et ce qui les relie : personnes identifiées, lieu, date sûre. */
  function gather() {
    const photos = db.prepare(`SELECT f.id, TRIM(COALESCE(f.location, '')) AS place, f.is_favorite AS fav, CASE WHEN ${CERTAIN_DATE} THEN f.taken_date END AS at FROM afiles f WHERE ${NOT_ACT} ORDER BY f.taken_date DESC, f.id DESC`).all();
    const byId = new Map(photos.map((p) => [p.id, p])), of = new Map();
    for (const r of db.prepare("SELECT file_id, person_id FROM media_people WHERE status = 'confirmed'").all()) if (byId.has(r.file_id)) { if (!of.has(r.person_id)) of.set(r.person_id, new Set()); of.get(r.person_id).add(r.file_id); }
    const regions = new Map();
    for (const p of photos) if (p.place) { const k = regionOf(p.place); regions.set(k, (regions.get(k) || 0) + 1); }
    const home = [...regions].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { photos, of, home };
  }

  /** Suites de jours passés loin de chez soi, trois jours sans photo au plus entre deux. */
  function trips(photos, home) {
    const out = photos.filter((p) => p.at != null && p.place && !norm(p.place).includes(norm(home))).sort((a, b) => a.at - b.at), list = [];
    for (const p of out) {
      const t = list[list.length - 1];
      if (t && dayStart(dayOf(p.at)) - dayStart(t.to) <= 3 * DAY_MS + 36e5) { t.to = dayOf(p.at); t.places.push(p.place); } else list.push({ from: dayOf(p.at), to: dayOf(p.at), places: [p.place] });
    }
    return list;
  }
  const most = (l) => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0][0]; };

  /**
   * Idées prêtes à créer : { ref, kind, rule, count, cover, … } ; les textes sont composés par l'écran.
   * Une idée déjà créée ou écartée ne revient pas.
   */
  function albumIdeas() {
    const { photos, of, home } = gather(), order = new Map(photos.map((p, i) => [p.id, i]));
    const done = new Set([...db.prepare('SELECT rule FROM valbums WHERE rule IS NOT NULL').pluck().all().map((r) => ruleKey(parseRule(r))), ...db.prepare("SELECT ref FROM reviewed WHERE kind = 'album'").pluck().all()]);
    const dismissed = db.prepare("SELECT COUNT(*) FROM reviewed WHERE kind = 'album'").pluck().get();
    const who = db.prepare('SELECT id, name, given, surname, gender FROM people WHERE id = ?'), person = (id) => { const p = who.get(id); return { id, name: p.name, given: p.given || p.name, surname: p.surname || '', gender: p.gender }; };
    // Le mari d'abord : son nom est celui de la famille, et l'ordre ne dépend pas de l'ordre de saisie.
    const pair = (u) => { const p = [person(u.a_id), person(u.b_id)]; return p[1].gender === 'M' && p[0].gender !== 'M' ? p.reverse() : p; };
    const all = [];
    const push = (kind, rule, ids, more = {}) => { const ref = ruleKey(rule); if (!done.has(ref) && !all.some((i) => i.ref === ref)) all.push({ ref, kind, rule, count: ids.length, cover: spread(ids, 3), ...more }); };
    const sorted = (set) => [...set].sort((a, b) => order.get(a) - order.get(b)), take = (list, n, size = (x) => x.ids.length) => list.sort((a, b) => size(b) - size(a)).slice(0, n);

    // 1. Les couples de l'arbre ensemble sur la photo, puis leur famille.
    const unions = db.prepare('SELECT a_id, b_id, start_from, start_to FROM unions').all(), couples = [], families = [];
    const children = new Map();
    for (const r of db.prepare('SELECT parent_id, child_id FROM parent_child').all()) { if (!children.has(r.parent_id)) children.set(r.parent_id, new Set()); children.get(r.parent_id).add(r.child_id); }
    for (const u of unions) {
      const a = of.get(u.a_id) ?? new Set(), b = of.get(u.b_id) ?? new Set(), ids = [...a].filter((x) => b.has(x));
      if (ids.length >= 3) couples.push({ u, ids });
      const mine = children.get(u.a_id) ?? new Set(), kids = [...(children.get(u.b_id) ?? [])].filter((k) => mine.has(k) && of.has(k));
      if (!a.size || !b.size || kids.length < 2) continue;
      const some = new Set([...a, ...b, ...kids.flatMap((k) => [...of.get(k)])]);
      if (some.size >= 10) families.push({ u, kids, ids: [...some] });
    }
    for (const c of take(couples, 6)) push('couple', { personIds: pair(c.u).map((p) => p.id), together: true }, sorted(c.ids), { people: pair(c.u) });
    for (const f of take(families, 3)) push('family', { personIds: [...pair(f.u).map((p) => p.id), ...f.kids] }, sorted(f.ids), { people: pair(f.u) });

    // 2. Les voyages : chaque séjour, puis tous ceux d'une personne.
    const dated = photos.filter((p) => p.at != null), stayOn = new Map();         // jour → séjour
    const stays = (home ? trips(photos, home) : []).map((t) => ({ t, ids: [] }));
    for (const s of stays) for (let d = dayStart(s.t.from) + DAY_MS / 2; dayOf(d) <= s.t.to; d += DAY_MS) stayOn.set(dayOf(d), s);
    for (const p of dated) stayOn.get(dayOf(p.at))?.ids.push(p.id);
    for (const s of take(stays.filter((x) => x.ids.length >= 4), 6)) push('trip', { dateFrom: s.t.from, dateTo: s.t.to, sure: true }, s.ids, { place: most(s.t.places), from: s.t.from, to: s.t.to });
    if (home) {
      const far = new Set(awayIds([home])), people = [...of].map(([id, set]) => ({ id, ids: [...set].filter((x) => far.has(x)) })).filter((p) => p.ids.length >= 3);
      for (const p of take(people, 3)) push('travels', { personIds: [p.id], awayFrom: [home] }, sorted(p.ids), { people: [person(p.id)], place: home });
    }
    const places = new Map();
    for (const p of photos) if (p.place) { if (!places.has(p.place)) places.set(p.place, []); places.get(p.place).push(p); }
    // Un lieu tout entier dans un seul séjour est déjà proposé avec lui.
    const inOneStay = (l) => { const s = l[0].at != null && stayOn.get(dayOf(l[0].at)); return !!s && s.ids.length >= 4 && l.every((p) => p.at != null && stayOn.get(dayOf(p.at)) === s); };
    const lower = [...places].map(([place, l]) => ({ place, key: place.toLowerCase(), l })), under = (key) => lower.filter((x) => x.key.includes(key));
    const spots = lower.filter((x) => x.l.length >= 3 && !inOneStay(x.l)).map((x) => ({ place: x.place, key: x.key, count: under(x.key).reduce((n, y) => n + y.l.length, 0) }));
    for (const s of take(spots, 6, (x) => x.count)) push('place', { location: s.place }, sorted(under(s.key).flatMap((x) => x.l.map((p) => p.id))), { place: s.place });

    // 3. Les grands jours : un mariage de l'arbre ce jour-là, sinon beaucoup de photos le même jour.
    const days = new Map();
    for (const p of dated) { const d = dayOf(p.at); if (!days.has(d)) days.set(d, []); days.get(d).push(p.id); }
    const weddings = new Map(unions.filter((u) => u.start_from && u.start_from === u.start_to).map((u) => { const s = String(u.start_from).padStart(8, '0'); return [`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`, u]; }));
    const big = [...days].map(([d, ids]) => ({ d, ids, u: weddings.get(d) })).filter((x) => (x.u ? x.ids.length >= 2 : x.ids.length >= 12 && !stayOn.has(x.d)));
    for (const x of take(big, 5, (y) => y.ids.length + (y.u ? 1e6 : 0))) push(x.u ? 'wedding' : 'day', { dateFrom: x.d, dateTo: x.d, sure: true }, x.ids, { from: x.d, to: x.d, ...(x.u ? { people: pair(x.u) } : {}) });

    // 4. Les personnes les plus photographiées, les mots-clés, les favoris.
    for (const p of take([...of].map(([id, set]) => ({ id, ids: [...set] })).filter((x) => x.ids.length >= 8), 6)) push('person', { personIds: [p.id] }, sorted(p.ids), { people: [person(p.id)] });
    const tags = new Map();
    for (const r of db.prepare('SELECT t.name, x.file_id FROM afile_tags x JOIN atags t ON t.id = x.tag_id').all()) if (order.has(r.file_id)) { if (!tags.has(r.name)) tags.set(r.name, []); tags.get(r.name).push(r.file_id); }
    for (const t of take([...tags].map(([name, ids]) => ({ name, ids })).filter((x) => x.ids.length >= 5), 4)) push('tag', { tags: [t.name] }, sorted(t.ids), { tag: t.name });
    const fav = photos.filter((p) => p.fav).map((p) => p.id);
    if (fav.length >= 5) push('favorites', { favorite: true }, fav);
    return { ideas: all, home, dismissed };
  }
  const dismissIdea = (ref) => { if (typeof ref !== 'string' || !ref || ref.length > 5000) throw new Error(tr("Demande invalide")); db.prepare("INSERT OR IGNORE INTO reviewed (kind, ref) VALUES ('album', ?)").run(ref); };
  const restoreIdeas = () => db.prepare("DELETE FROM reviewed WHERE kind = 'album'").run().changes;

  /** Années (dates sûres seulement) et lieux des photos, avec leur nombre. */
  function photoIndex() {
    const years = db.prepare(`SELECT CAST(strftime('%Y', f.taken_date / 1000, 'unixepoch', 'localtime') AS INTEGER) AS year, COUNT(*) AS count FROM afiles f WHERE ${NOT_ACT} AND ${CERTAIN_DATE} GROUP BY year ORDER BY year DESC`).all();
    const places = db.prepare(`SELECT TRIM(f.location) AS place, COUNT(*) AS count FROM afiles f WHERE ${NOT_ACT} AND TRIM(COALESCE(f.location, '')) <> '' GROUP BY 1 ORDER BY count DESC, 1`).all();
    return { years, places, undated: db.prepare(`SELECT COUNT(*) FROM afiles f WHERE ${NOT_ACT} AND NOT ${CERTAIN_DATE}`).pluck().get() };
  }

  return { listValbums, createValb, renameValb, updateValb, deleteValb, addFilesToValb, removeFilesFromValb, listValbFiles, previewRule, albumIdeas, dismissIdea, restoreIdeas, photoIndex, ruleToFilter };
}

module.exports = { createAlbums, normalizeRule, ruleKey, CERTAIN_DATE };
