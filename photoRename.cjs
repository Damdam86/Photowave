// Renommage des photos d'après ce que PhotoWave sait d'elles : « 1968-06-15 - Mariage - Lyon - Anne Moreau, Paul Lefèvre.jpg ».
// Règles : on propose, l'utilisateur valide ; jamais d'écrasement ; jamais de nom inventé (une photo sans date ou sans sujet garde
// le sien) ; chaque changement est noté AVANT d'être fait, donc annulable, même après une coupure de courant.
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const { tr } = require('./i18n.cjs');
const { parseDate } = require('./fuzzyDate.cjs');
const xmp = require('./xmp.cjs');
const { actLabels, whereFor } = require('./acts.cjs');

const MAX_NAME = 120;        // longueur du nom, hors extension
const MAX_PATH = 250;        // Windows s'arrête à 260 pour tout le chemin ; on garde de la place pour une fiche .xmp à côté
const MIN_ROOM = 40;
const SUFFIX_ROOM = 7;       // « (1234) » en cas de noms identiques
const PIECES = ['date', 'event', 'place', 'people', 'original'];
const DEFAULTS = { pieces: ['date', 'event', 'place', 'people'], style: 'spaces', firstGivenOnly: false };
const BIRTH_KINDS = new Set(['naissance', 'birth', 'maiden']);
const SPOUSE_ROLES = /^(époux|épouse|mari|marié|mariée|femme|conjoint|conjointe|husband|wife|spouse|bride|groom)$/i;
const CLOUD = /[\\/](OneDrive[^\\/]*|Google ?Drive|GoogleDrive[^\\/]*|My Drive|Mon Drive|Dropbox[^\\/]*|iCloud ?Drive|iCloudDrive|com~apple~CloudDocs|pCloudDrive)([\\/]|$)/i;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const eventLabels = () => ({
  birth: tr("Naissance"), death: tr("Décès"), baptism: tr("Baptême"), christening: tr("Baptême"), marriage: tr("Mariage"),
  residence: tr("Résidence"), occupation: tr("Profession"), military: tr("Service militaire"), migration: tr("Migration"),
  emigration: tr("Émigration"), immigration: tr("Immigration"), education: tr("Études"), burial: tr("Inhumation"),
  cremation: tr("Crémation"), census: tr("Recensement"), graduation: tr("Diplôme"), confirmation: tr("Confirmation"),
  'first-communion': tr("Première communion"), 'bar-mitzvah': 'Bar-mitsva', 'bas-mitzvah': 'Bat-mitsva', retirement: tr("Retraite"),
  'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès"),
});
const VAGUE = new Set(['other', 'event', 'fact']);

const fold = (s) => s.normalize('NFC').toLowerCase();
const pad = (n, w = 2) => String(n).padStart(w, '0');
const ymd = (n) => ({ y: Math.floor(n / 10000), m: Math.floor(n / 100) % 100, d: n % 100 });
const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

/** Retire d'un morceau de nom ce qu'un système de fichiers refuse ou ce qui serait invisible. */
function cleanPart(s) {
  return String(s ?? '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[/\\|]/g, '-').replace(/[<>:"?*]/g, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s.\-]+|[\s.\-]+$/g, '');
}

/** Date telle qu'elle s'écrit au début d'un nom : l'année d'abord, sans jamais ajouter de précision. */
function dateLabel(p) {
  if (!p || (p.from == null && p.to == null)) return null;
  const one = (part) => {
    const a = ymd(part.from);
    if (part.kind === 'exact') return `${pad(a.y, 4)}-${pad(a.m)}-${pad(a.d)}`;
    if (part.kind === 'month') return `${pad(a.y, 4)}-${pad(a.m)}`;
    if (part.kind === 'season') return `${pad(a.y, 4)} (${{ 3: tr("printemps"), 6: tr("été"), 9: tr("automne"), 12: tr("hiver") }[a.m] || ''})`;
    if (part.from !== part.to && part.kind !== 'year') return `${pad(a.y, 4)}`;
    return pad(a.y, 4);
  };
  const [a, b] = p.parts || [p];
  if (p.kind === 'about') return tr("{0} (vers)", one(a));
  if (p.kind === 'before') return tr("{0} (avant)", one(a));
  if (p.kind === 'after') return tr("{0} (après)", one(a));
  if (p.kind === 'between' && b) {
    const y1 = ymd(p.from).y, y2 = ymd(p.to).y;
    return y1 === y2 ? pad(y1, 4) : tr("{0} (à {1})", pad(y1, 4), pad(y2, 4));
  }
  return one(a);
}

function normalizeOptions(o = {}) {
  const list = Array.isArray(o.pieces) ? o.pieces.filter((p, i, all) => PIECES.includes(p) && all.indexOf(p) === i) : [];
  return {
    pieces: list.length ? list : [...DEFAULTS.pieces],
    style: o.style === 'compact' ? 'compact' : 'spaces',
    firstGivenOnly: o.firstGivenOnly === true,
  };
}

function createRenamer(db, { fsImpl = fs, sidecarMove = xmp.moveSidecar, acts = null } = {}) {
  let busy = false;

  // ─── Ce que l'on sait des photos ───────────────────────────────────────────
  function load(ids) {
    const scope = ids ? 'WHERE f.id IN (SELECT value FROM json_each(@ids))' : `WHERE ${whereFor('all')}`;
    const only = (col) => (ids ? `AND ${col} IN (SELECT value FROM json_each(@ids))` : '');
    const arg = ids ? { ids: JSON.stringify(ids) } : {};
    const all = (sql) => db.prepare(sql).all(arg);
    const files = all(`SELECT f.id, f.name, f.path, f.taken_date, f.modified_at, f.date_source, f.date_text, f.location, f.face_tags, f.original_name
                       FROM afiles f ${scope} ORDER BY f.taken_date, f.name, f.id`);
    const people = new Map();
    const birth = new Map();
    for (const r of db.prepare('SELECT person_id, kind, given, surname FROM person_names ORDER BY rowid').all()) {
      if (r.surname && BIRTH_KINDS.has(String(r.kind).toLowerCase()) && !birth.has(r.person_id)) birth.set(r.person_id, r);
    }
    for (const p of db.prepare('SELECT id, name, given, surname, birth_from, death_to FROM people').all()) people.set(p.id, { ...p, birthName: birth.get(p.id) || null });
    const links = new Map(), faceX = new Map(), events = new Map(), partners = new Map(), roles = new Map();
    const push = (map, k, v) => { if (map.has(k)) map.get(k).push(v); else map.set(k, [v]); };
    for (const r of all(`SELECT file_id, person_id, region FROM media_people WHERE status = 'confirmed' ${only('file_id')} ORDER BY created_at, rowid`)) push(links, r.file_id, r);
    for (const r of all(`SELECT file_id, person_id, x + w / 2 AS cx FROM faces WHERE status = 'confirmed' AND person_id IS NOT NULL ${only('file_id')}`)) faceX.set(`${r.file_id}|${r.person_id}`, r.cx);
    for (const r of all(`SELECT ef.file_id, e.id, e.person_id, e.type, e.date_text, e.date_from, e.date_to, e.description, pl.name AS place
                         FROM event_files ef JOIN events e ON e.id = ef.event_id LEFT JOIN places pl ON pl.id = e.place_id
                         WHERE 1 = 1 ${only('ef.file_id')} ORDER BY e.date_from, e.rowid`)) push(events, r.file_id, r);
    for (const r of db.prepare('SELECT event_id, person_id, role FROM event_people').all()) if (SPOUSE_ROLES.test(r.role)) push(roles, r.event_id, r.person_id);
    for (const r of db.prepare('SELECT a_id, b_id FROM unions').all()) { push(partners, r.a_id, r.b_id); push(partners, r.b_id, r.a_id); }
    const actFiles = new Set(all(`SELECT file_id FROM acts WHERE 1 = 1 ${only('file_id')}`).map((r) => r.file_id));
    return { files, people, links, faceX, events, partners, roles, actFiles };
  }

  /** Nom de naissance, comme en généalogie ; à défaut le nom affiché dans PhotoWave. */
  function personLabel(p, o) {
    let full = p.name;
    if (p.birthName) full = `${p.given || p.birthName.given || String(p.name).split(/\s+/)[0]} ${p.birthName.surname}`;
    if (o.firstGivenOnly) {
      const surname = p.birthName?.surname || p.surname, given = p.given || p.birthName?.given;
      if (surname && given) full = `${given.trim().split(/[\s,]+/)[0]} ${surname}`;
    }
    return cleanPart(full).replace(/,/g, '');
  }

  /** Personnes de gauche à droite comme sur la photo ; celles dont on ne connaît pas la place viennent ensuite. */
  function orderedPeople(f, k) {
    let tags = null;
    const legacyX = (name) => {
      if (tags === null) { try { const t = JSON.parse(f.face_tags || '[]'); tags = Array.isArray(t) ? t : []; } catch { tags = []; } }
      const t = tags.find((v) => v && v.person === name);
      return t && Number.isFinite(t.x) ? t.x + (Number(t.width) || 0) / 2 : null;
    };
    return (k.links.get(f.id) || []).map((l, i) => {
      const p = k.people.get(l.person_id);
      return p && { p, i, x: k.faceX.get(`${f.id}|${l.person_id}`) ?? legacyX(p.name) };
    }).filter(Boolean).sort((a, b) => (a.x == null) - (b.x == null) || (a.x ?? 0) - (b.x ?? 0) || a.i - b.i).map((e) => e.p);
  }

  /** La date à écrire, ou la raison de ne pas en écrire. Une date de fichier (souvent celle du scanner) n'est jamais utilisée. */
  function photoDate(f, event, folks) {
    const source = f.date_source ?? (f.taken_date === f.modified_at ? 'file' : 'exif');
    let own = null;
    if (f.taken_date != null && (source === 'exif' || source === 'user')) {
      if (source === 'user' && f.date_text) own = parseDate(f.date_text);
      const n = dayOf(f.taken_date);
      // Une date saisie au 1ᵉʳ janvier veut presque toujours dire « cette année-là ».
      if (!own || (own.from == null && own.to == null)) own = source === 'user' && n % 10000 === 101 ? parseDate(String(ymd(n).y)) : { kind: 'exact', from: n, to: n };
    }
    const ev = event && (event.date_from != null || event.date_to != null) ? parseDate(event.date_text) : null;
    if (ev && (ev.from != null || ev.to != null)) {
      const inside = own && own.from != null && own.to != null && own.from >= (ev.from ?? 0) && own.to <= (ev.to ?? 99999999);
      return { date: inside ? own : ev };
    }
    if (!own) return { missing: 'date' };
    // Photo « prise » après la mort ou avant la naissance de quelqu'un : c'est la date de numérisation, pas celle de la photo.
    if (source === 'exif' && folks.some((p) => (p.death_to && own.from > p.death_to) || (p.birth_from && own.to < p.birth_from))) return { missing: 'date-doubt' };
    return { date: own };
  }

  /** Un acte ne se nomme pas comme une photo : « 1968-06-15 - Acte de mariage - Lyon - Paul Moreau et Anne Lefèvre ». Les témoins n'y figurent pas. */
  function describeAct(f, k, o) {
    const a = acts.get(f.id);
    const ids = a.people.map((p) => p.id);
    const tree = a.type ? acts.known(a.type, ids) : {};
    const date = parseDate(a.date_text || tree.date), rawPlace = a.place || tree.place;
    const who = ids.map((id) => personLabel(k.people.get(id), o)).filter(Boolean);
    const missing = [];
    if (!a.type) missing.push('act-type');
    else if (!who.length) missing.push('act-people');
    return {
      act: true, missing: dateLabel(date) ? null : 'date', actMissing: missing, date: dateLabel(date), event: a.type ? cleanPart(a.title || actLabels()[a.type]) : null,
      place: rawPlace ? cleanPart(String(rawPlace).split(',')[0]) : null,
      names: who.length ? [{ label: who.length === 2 ? tr("{0} et {1}##couple", who[0], who[1]) : who[0], main: true }] : [],
      original: cleanPart(path.parse(f.original_name || f.name).name),
    };
  }

  function describe(f, k, o) {
    if (acts && k.actFiles.has(f.id)) return describeAct(f, k, o);
    const folks = orderedPeople(f, k);
    const evs = k.events.get(f.id) || [];
    const day = f.taken_date != null ? dayOf(f.taken_date) : null;
    const event = evs.find((e) => day && e.date_from && e.date_to && day >= e.date_from && day <= e.date_to) || evs[0] || null;
    const { date, missing } = photoDate(f, event, folks);

    let occasion = null, mains = new Set();
    if (event) {
      const labels = eventLabels();
      const note = String(event.description || '').split('\n')[0].trim();
      occasion = labels[event.type] || (VAGUE.has(event.type) ? (note && note.length <= 40 ? note : null) : event.type);
      mains = new Set([event.person_id, ...(k.roles.get(event.id) || []), ...(event.type === 'marriage' ? k.partners.get(event.person_id) || [] : [])]);
      const owner = k.people.get(event.person_id);
      if (occasion && owner && !folks.some((p) => mains.has(p.id))) {
        const who = personLabel(owner, o);
        if (who) occasion = /^[aeiouyhàâäéèêëîïôöùûüœæ]/i.test(who) ? tr("{0} d'{1}##occasion", occasion, who) : tr("{0} de {1}##occasion", occasion, who);
      }
    }
    // « Lyon, Rhône, France » → « Lyon » ; des coordonnées ne sont pas un lieu lisible.
    const rawPlace = [f.location, event?.place].find((v) => v && /\p{L}{2}/u.test(v));
    const place = rawPlace ? cleanPart(String(rawPlace).split(',').map((s) => s.trim()).find(Boolean)) : null;
    const names = folks.map((p) => ({ label: personLabel(p, o), main: mains.has(p.id) })).filter((n) => n.label);
    const original = cleanPart(path.parse(f.original_name || f.name).name);
    return { date: date ? dateLabel(date) : null, missing, event: occasion ? cleanPart(occasion) : null, place, names, original };
  }

  // ─── Composition du nom ────────────────────────────────────────────────────
  function peopleText(names, keep, o) {
    let shown = names;
    if (keep < names.length) {
      // On garde d'abord les personnes concernées par l'événement (les mariés), toujours dans l'ordre de la photo.
      const chosen = new Set([...names].sort((a, b) => b.main - a.main).slice(0, keep));
      shown = names.filter((n) => chosen.has(n));
    }
    const rest = names.length - shown.length;
    const text = shown.map((n) => n.label).join(o.style === 'compact' ? '_' : ', ');
    if (!rest) return text;
    return rest === 1 ? tr("{0} et 1 autre", text) : tr("{0} et {1} autres", text, rest);
  }

  function compose(info, o, room) {
    const build = (keep, withPlace = true, cut = Infinity) => {
      const part = {
        date: info.date, event: info.event && info.event.slice(0, cut), place: withPlace ? info.place : null,
        people: info.names.length ? peopleText(info.names, keep, o).slice(0, cut) : null, original: info.original,
      };
      const list = o.pieces.map((k) => part[k]).filter(Boolean);
      const text = o.style === 'compact'
        ? list.map((s) => s.replace(/[\s,()']+/g, '-').replace(/-?_-?/g, '_').replace(/^-+|-+$/g, '')).join('_')
        : list.join(' - ');
      return text.replace(/[\s.]+$/, '');
    };
    for (let keep = Math.min(info.names.length, 6); keep >= 1; keep--) { const s = build(keep); if (s.length <= room) return s; }
    for (const [place, cut] of [[true, Infinity], [false, Infinity], [false, 40], [false, 20]]) { const s = build(1, place, cut); if (s.length <= room) return s; }
    return build(1, false, 20).slice(0, room).trim();
  }

  // ─── Aperçu ────────────────────────────────────────────────────────────────
  function readDir(dir, cache) {
    if (!cache.has(dir)) {
      let names = null;
      try { names = new Map(fsImpl.readdirSync(dir).map((n) => [fold(n), n])); } catch { /* dossier absent ou illisible */ }
      cache.set(dir, names);
    }
    return cache.get(dir);
  }
  /** Fiche .xmp d'un autre logiciel (Lightroom…) : renommer la photo la séparerait de ses réglages. */
  function foreignSidecar(f, listing) {
    const base = path.parse(f.path).name;
    for (const cand of new Set([`${base}.xmp`, `${path.basename(f.path)}.xmp`])) {
      const real = listing.get(fold(cand));
      if (!real) continue;
      try { if (!xmp.parseSidecar(fsImpl.readFileSync(path.join(path.dirname(f.path), real), 'utf8')).managed) return true; } catch { return true; }
    }
    return false;
  }
  const isNumbered = (current, base) => current === base || (current.startsWith(`${base} (`) && /^ \(\d+\)$/.test(current.slice(base.length)));

  function plan({ fileIds = null, options } = {}) {
    const o = normalizeOptions(options);
    const k = load(fileIds);
    const cache = new Map(), taken = new Map();
    const items = [];
    for (const f of k.files) {
      const dir = path.dirname(f.path), ext = path.extname(f.path);
      const item = { id: f.id, from: path.basename(f.path), dir, to: null, status: 'ready', missing: [], reason: null };
      items.push(item);
      const listing = readDir(dir, cache);
      if (!listing || !listing.has(fold(item.from))) { item.status = 'blocked'; item.reason = tr("Fichier introuvable (disque débranché ou photo déplacée)"); continue; }
      const info = describe(f, k, o);
      const uses = (p) => o.pieces.includes(p);
      if (uses('date') && !info.date) item.missing.push(info.missing || 'date');
      if (info.act) item.missing.push(...info.actMissing);
      else if (!(uses('people') && info.names.length) && !(uses('event') && info.event) && !uses('original')) item.missing.push('subject');
      if (item.missing.length) { item.status = 'incomplete'; continue; }
      const room = Math.min(MAX_NAME, MAX_PATH - dir.length - 1 - ext.length) - SUFFIX_ROOM;
      if (room < MIN_ROOM) { item.status = 'blocked'; item.reason = tr("Chemin du dossier trop long pour un nom complet"); continue; }
      const base = compose(info, o, room);
      if (!base || RESERVED.test(base)) { item.status = 'incomplete'; item.missing.push('subject'); continue; }
      item.base = base;
      if (isNumbered(path.parse(item.from).name.normalize('NFC'), base)) { item.status = 'same'; continue; }
      if (foreignSidecar(f, listing)) { item.status = 'blocked'; item.reason = tr("Fiche .xmp d'un autre logiciel à côté : renommer la photo l'en séparerait"); continue; }
      if (!taken.has(dir)) taken.set(dir, new Set(listing.keys()));
      const used = taken.get(dir);
      const free = (b) => {
        const mine = fold(b + ext) === fold(item.from);   // seule la casse change
        return (mine || !used.has(fold(b + ext))) && (mine || (!used.has(fold(`${b}.xmp`)) && !used.has(fold(`${b}${ext}.xmp`))));
      };
      let n = 1, name = base;
      while (!free(name) && n < 10000) { n += 1; name = `${base} (${n})`; }
      used.add(fold(name + ext));
      item.to = name + ext;
    }
    const count = (s) => items.filter((i) => i.status === s).length;
    return {
      options: o, items,
      counts: { total: items.length, ready: count('ready'), same: count('same'), incomplete: count('incomplete'), blocked: count('blocked') },
      cloud: [...new Set(items.filter((i) => i.status === 'ready' && CLOUD.test(i.dir + path.sep)).map((i) => i.dir.match(CLOUD)?.[1]).filter(Boolean))],
    };
  }

  // ─── Exécution et journal ──────────────────────────────────────────────────
  /** Les chemins de documents joints suivent la photo sans encombrer l'historique de la généalogie. */
  function untracked(fn) {
    let had = false;
    try { had = db.prepare('UPDATE _cur SET off = 1').run().changes > 0; } catch { /* historique non installé */ }
    try { return fn(); } finally { if (had) db.prepare('UPDATE _cur SET off = 0').run(); }
  }
  function writePaths(from, to) {
    const name = path.basename(to);
    db.prepare(`UPDATE afiles SET original_name = CASE WHEN COALESCE(original_name, name) = @name THEN NULL ELSE COALESCE(original_name, name) END,
                name = @name, path = @to WHERE path = @from`).run({ name, to, from });
    db.prepare('UPDATE OR IGNORE documents SET path = ? WHERE path = ?').run(to, from);
  }
  const sameEntry = (a, b) => fold(a) === fold(b);
  const freeTarget = (from, to) => !fsImpl.existsSync(to) || (sameEntry(from, to) && (() => {
    try { const a = fsImpl.statSync(from), b = fsImpl.statSync(to); return a.ino === b.ino && a.dev === b.dev; } catch { return false; }
  })());
  function moveFile(from, to, commit) {
    if (path.dirname(from) !== path.dirname(to)) throw new Error(tr("Chemin de destination invalide"));
    if (!fsImpl.existsSync(from)) throw new Error(tr("Fichier introuvable (disque débranché ou photo déplacée)"));
    if (!freeTarget(from, to)) throw new Error(tr("Un fichier porte déjà ce nom"));
    fsImpl.renameSync(from, to);
    try { untracked(() => db.transaction(commit)()); } catch (err) { fsImpl.renameSync(to, from); throw err; }
    for (const style of ['adobe', 'appended']) { try { sidecarMove(from, to, style); } catch { /* la fiche est facultative */ } }
  }
  const pause = () => new Promise((r) => setImmediate(r));

  async function runMoves(moves, onProgress) {
    if (busy) throw new Error(tr("Un renommage est déjà en cours"));
    busy = true;
    const batch = randomUUID(), out = { batch, renamed: 0, errors: [] };
    const note = db.prepare("INSERT INTO rename_log (batch, file_id, old_path, new_path, status) VALUES (?, ?, ?, ?, 'pending')");
    const done = db.prepare("UPDATE rename_log SET status = 'done' WHERE id = ?"), drop = db.prepare('DELETE FROM rename_log WHERE id = ?');
    try {
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        let row = null;
        try {
          row = note.run(batch, m.id, m.from, m.to).lastInsertRowid;
          moveFile(m.from, m.to, () => { writePaths(m.from, m.to); done.run(row); });
          out.renamed += 1;
        } catch (err) { if (row) drop.run(row); out.errors.push({ name: path.basename(m.from), error: err.message }); }
        if (i % 25 === 24) { onProgress?.({ done: i + 1, total: moves.length }); await pause(); }
      }
    } finally { busy = false; }
    return out;
  }

  /** Renomme exactement ce qui a été montré. Une photo modifiée depuis l'aperçu est laissée telle quelle. */
  async function apply({ items, options } = {}, { onProgress } = {}) {
    const wanted = new Map(items.map((i) => [i.id, i.to]));
    const now = plan({ fileIds: [...wanted.keys()], options });
    const moves = [], errors = [];
    for (const it of now.items) {
      const to = wanted.get(it.id), ext = path.extname(it.from);
      const agreed = it.status === 'ready' && typeof to === 'string' && path.basename(to) === to && path.extname(to) === ext && isNumbered(to.slice(0, to.length - ext.length), it.base);
      if (agreed) moves.push({ id: it.id, from: path.join(it.dir, it.from), to: path.join(it.dir, to) });
      else errors.push({ name: it.from, error: it.reason || tr("La photo a changé depuis l'aperçu") });
    }
    const r = await runMoves(moves, onProgress);
    return { ...r, errors: [...errors, ...r.errors] };
  }

  /** Annule un renommage : chaque photo reprend son nom d'avant, sauf si elle a bougé depuis ou si ce nom est repris par une autre. */
  async function undo(batch) {
    if (busy) throw new Error(tr("Un renommage est déjà en cours"));
    const rows = db.prepare("SELECT * FROM rename_log WHERE batch = ? AND status = 'done' ORDER BY id DESC").all(String(batch));
    if (!rows.length) throw new Error(tr("Rien à annuler"));
    busy = true;
    const out = { restored: 0, errors: [] };
    const mark = db.prepare("UPDATE rename_log SET status = 'undone' WHERE id = ?");
    try {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        try { moveFile(r.new_path, r.old_path, () => { writePaths(r.new_path, r.old_path); mark.run(r.id); }); out.restored += 1; }
        catch (err) { out.errors.push({ name: path.basename(r.new_path), error: err.message }); }
        if (i % 25 === 24) await pause();
      }
    } finally { busy = false; }
    return out;
  }

  const history = (limit = 20) => db.prepare(`SELECT batch, MIN(ts) AS ts, COUNT(*) AS total, SUM(status = 'done') AS active FROM rename_log
    WHERE status <> 'pending' GROUP BY batch ORDER BY MIN(id) DESC LIMIT ?`).all(limit)
    .map((b) => ({ ...b, sample: db.prepare('SELECT old_path, new_path FROM rename_log WHERE batch = ? ORDER BY id LIMIT 1').get(b.batch) }))
    .map(({ sample, ...b }) => ({ ...b, from: path.basename(sample.old_path), to: path.basename(sample.new_path) }));

  /** Au démarrage : termine ou oublie un renommage interrompu (coupure, plantage) entre le disque et la base. */
  function recover() {
    let fixed = 0;
    for (const r of db.prepare("SELECT * FROM rename_log WHERE status = 'pending'").all()) {
      const oldThere = fsImpl.existsSync(r.old_path), newThere = fsImpl.existsSync(r.new_path);
      if (!oldThere && !newThere) continue;             // disque débranché : on réessaiera
      if (newThere && (!oldThere || sameEntry(r.old_path, r.new_path))) {
        untracked(() => db.transaction(() => { writePaths(r.old_path, r.new_path); db.prepare("UPDATE rename_log SET status = 'done' WHERE id = ?").run(r.id); })());
        fixed += 1;
      } else db.prepare('DELETE FROM rename_log WHERE id = ?').run(r.id);
    }
    return fixed;
  }

  return { plan, apply, runMoves, undo, history, recover };
}

module.exports = { createRenamer, eventLabels, dateLabel, cleanPart, normalizeOptions, DEFAULTS, PIECES };
