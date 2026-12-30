// Outils « de généalogiste » : contrôles de cohérence, doublons, fusion, anniversaires, ajout rapide d'un proche.
// Tout est calculé localement sur la base unifiée (personnes, filiations, unions, photos).

const { REPLACED } = require('./acts.cjs');
const { withoutLoops } = require('./familyLoops.cjs');
const { tr, getLang } = require('./i18n.cjs');
const fuzzy = require('./fuzzyDate.cjs');
const yearOf = (v) => (v == null ? null : Math.floor(v / 10000));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

function createTools(db, gen, { tx }) {
  const people = () => db.prepare('SELECT id, name, gender, birth_from, birth_to, death_from, death_to, living FROM people').all();

  /**
   * Incohérences probables. Chaque élément : { code, severity, personId, otherId?, message }.
   * On signale, on ne corrige jamais : seul le généalogiste sait qui a raison.
   */
  function checkConsistency({ today = new Date(), all = false } = {}) {
    const out = [];
    const byId = new Map(people().map((p) => [p.id, p]));
    const add = (code, severity, personId, message, otherId = null) => out.push({ code, severity, personId, otherId, message });
    const nowYear = today.getFullYear();

    for (const p of byId.values()) {
      const by = yearOf(p.birth_from ?? p.birth_to), dy = yearOf(p.death_to ?? p.death_from);
      if (by != null && dy != null && dy < by) {
        add('death-before-birth', 'error', p.id, tr("{0} : décès ({1}) avant la naissance ({2}).", p.name, dy, by));
      } else if (by != null && dy != null && dy - by > 110) {
        add('very-old', 'warning', p.id, tr("{0} : {1} ans à son décès, à vérifier.", p.name, dy - by));
      }
      if (p.living === 1 && by != null && nowYear - by > 110) {
        add('living-too-old', 'warning', p.id, tr("{0} est marqué(e) vivant(e) mais serait né(e) en {1}.", p.name, by));
      }
      if (p.living === 1 && dy != null) add('living-with-death', 'warning', p.id, tr("{0} est marqué(e) vivant(e) mais a une date de décès.", p.name));
    }

    const links = db.prepare('SELECT parent_id, child_id FROM parent_child').all();
    for (const r of withoutLoops(links, (id) => yearOf(byId.get(id)?.birth_from ?? byId.get(id)?.birth_to)).cut) {
      const par = byId.get(r.parent_id), kid = byId.get(r.child_id);
      if (par && kid) add('family-loop', 'error', kid.id, tr("{0} est enregistré(e) à la fois comme parent et comme descendant(e) de {1}. L'un des liens est faux, ou deux homonymes ont été fusionnés.", par.name, kid.name), par.id);
    }
    for (const r of links) {
      const par = byId.get(r.parent_id), kid = byId.get(r.child_id);
      if (!par || !kid) continue;
      const pb = yearOf(par.birth_from), kb = yearOf(kid.birth_to ?? kid.birth_from);
      if (pb != null && kb != null) {
        if (pb > kb) add('parent-born-after-child', 'error', kid.id, tr("{0} serait né(e) en {1}, après son enfant {2} ({3}).", par.name, pb, kid.name, kb), par.id);
        else if (kb - pb < 12) add('parent-too-young', 'warning', kid.id, tr("{0} aurait {1} an(s) à la naissance de {2}.", par.name, kb - pb, kid.name), par.id);
        else if (par.gender === 'F' && kb - pb > 55) add('mother-too-old', 'warning', kid.id, tr("{0} aurait {1} ans à la naissance de {2}.", par.name, kb - pb, kid.name), par.id);
        else if (par.gender === 'M' && kb - pb > 85) add('father-too-old', 'warning', kid.id, tr("{0} aurait {1} ans à la naissance de {2}.", par.name, kb - pb, kid.name), par.id);
      }
      const pd = yearOf(par.death_to), kbFrom = yearOf(kid.birth_from);
      if (pd != null && kbFrom != null && kbFrom > pd + (par.gender === 'M' ? 1 : 0)) {
        add('born-after-parent-death', 'error', kid.id, tr("{0} ({1}) serait né(e) après le décès de {2} ({3}).", kid.name, kbFrom, par.name, pd), par.id);
      }
    }

    for (const u of db.prepare('SELECT a_id, b_id, start_from FROM unions').all()) {
      const uy = yearOf(u.start_from);
      if (uy == null) continue;
      for (const id of [u.a_id, u.b_id]) {
        const p = byId.get(id); if (!p) continue;
        const pb = yearOf(p.birth_to ?? p.birth_from), pd = yearOf(p.death_to);
        if (pb != null && uy < pb) add('union-before-birth', 'error', p.id, tr("{0} : union en {1}, avant sa naissance ({2}).", p.name, uy, pb));
        else if (pb != null && uy - pb < 14) add('union-too-young', 'warning', p.id, tr("{0} aurait {1} an(s) à l'union de {2}.", p.name, uy - pb, uy));
        if (pd != null && uy > pd) add('union-after-death', 'error', p.id, tr("{0} : union en {1}, après son décès ({2}).", p.name, uy, pd));
      }
    }

    // Photos ↔ famille : quelqu'un identifié sur une photo avant sa naissance ou bien après sa mort.
    const rows = db.prepare(`
      SELECT mp.file_id, mp.person_id, f.name AS file_name, f.taken_date, COALESCE(f.date_source, '') AS date_source, f.modified_at
      FROM media_people mp JOIN afiles f ON f.id = mp.file_id
      WHERE mp.status = 'confirmed' AND f.taken_date IS NOT NULL AND f.id NOT IN (SELECT file_id FROM acts)`).all();
    const seen = new Set();
    for (const r of rows) {
      const p = byId.get(r.person_id); if (!p) continue;
      if (r.date_source !== 'user' && (r.date_source === 'file' || r.date_source === 'scan' || (r.date_source === '' && r.taken_date === r.modified_at))) continue; // date devinée : pas fiable
      const y = new Date(r.taken_date).getFullYear();
      const by = yearOf(p.birth_from), dy = yearOf(p.death_to);
      if (by != null && y < by) {
        const k = `pb:${p.id}`; if (seen.has(k)) continue; seen.add(k);
        add('photo-before-birth', 'warning', p.id, tr("{0} est identifié(e) sur « {1} » ({2}), avant sa naissance ({3}). Mauvaise date ou mauvaise personne ?", p.name, r.file_name, y, by));
      } else if (dy != null && y > dy + 1) {
        const k = `pd:${p.id}`; if (seen.has(k)) continue; seen.add(k);
        add('photo-after-death', 'warning', p.id, tr("{0} est identifié(e) sur « {1} » ({2}), après son décès ({3}).", p.name, r.file_name, y, dy));
      }
    }

    // Plus de deux parents (hors adoption, tutelle…) : souvent la trace de deux fiches en double, ou d'une fusion d'homonymes.
    for (const r of db.prepare("SELECT child_id, COUNT(*) AS n FROM parent_child WHERE COALESCE(kind, 'biological') = 'biological' GROUP BY child_id HAVING n > 2").all()) {
      const names = db.prepare("SELECT p.name FROM parent_child pc JOIN people p ON p.id = pc.parent_id WHERE pc.child_id = ? AND COALESCE(pc.kind, 'biological') = 'biological' ORDER BY p.name").pluck().all(r.child_id);
      if (byId.get(r.child_id)) add('too-many-parents', 'error', r.child_id, tr("{0} a {1} parents enregistrés : {2}.", byId.get(r.child_id).name, r.n, names.join(', ')));
    }

    checkTimeline(byId, add, nowYear);
    const done = gen.reviewed('issue');
    return out.map((i) => ({ ...i, ref: gen.issueRef(i) })).filter((i) => all || !done.has(i.ref)).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  }

  // ─── Contrôles de chronologie supplémentaires ──────────────────────────────
  // Des règles, pas de l'IA : chaque alerte s'explique (« né en 1890, mais baptisé en 1885 ») et se vérifie dans les sources.
  const DAY = 86400000;
  /** Numéro de jour d'une date AAAAMMJJ précise (mois et jour connus) ; null sinon. */
  const dayNumber = (v) => {
    if (v == null) return null;
    const y = Math.floor(v / 10000), m = Math.floor(v / 100) % 100, d = v % 100;
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? Math.round(Date.UTC(y, m - 1, d) / DAY) : null;
  };
  const precise = (from, to) => from != null && from === to && dayNumber(from) != null;
  // Événements qui peuvent légitimement suivre la mort (obsèques, testament, succession…).
  const AFTER_DEATH_OK = new Set(['burial', 'cremation', 'death', 'death-registration', 'will', 'probate', 'inventory', 'obituary']);
  // Événements qu'une personne n'a qu'une fois : deux dates différentes se contredisent.
  const ONCE = { baptism: tr("baptême"), christening: tr("baptême"), burial: tr("inhumation"), cremation: tr("crémation"), 'birth-registration': tr("déclaration de naissance"), 'death-registration': tr("déclaration de décès"), confirmation: tr("confirmation"), 'first-communion': tr("première communion") };

  function checkTimeline(byId, add, nowYear) {
    // Dates dans le futur.
    for (const p of byId.values()) {
      const by = yearOf(p.birth_from), dy = yearOf(p.death_from);
      if (by != null && by > nowYear) add('date-in-future', 'error', p.id, tr("{0} : naissance en {1}, dans le futur.", p.name, by));
      if (dy != null && dy > nowYear) add('date-in-future', 'error', p.id, tr("{0} : décès en {1}, dans le futur.", p.name, dy));
    }

    // Frères et sœurs d'une même mère nés à moins de 9 mois d'écart (hors jumeaux : même jour).
    const kids = new Map();
    for (const r of db.prepare('SELECT parent_id, child_id FROM parent_child').all()) {
      const par = byId.get(r.parent_id);
      if (!par || par.gender !== 'F') continue;
      (kids.get(par.id) || kids.set(par.id, []).get(par.id)).push(r.child_id);
    }
    for (const [motherId, ids] of kids) {
      const mother = byId.get(motherId);
      if (ids.length > 20) add('many-children', 'warning', motherId, tr("{0} aurait eu {1} enfants : à vérifier (fiches en double ?).", mother.name, ids.length));
      const dated = ids.map((id) => byId.get(id)).filter((c) => c && precise(c.birth_from, c.birth_to)).map((c) => ({ c, n: dayNumber(c.birth_from) })).sort((a, b) => a.n - b.n);
      for (let i = 1; i < dated.length; i++) {
        const gap = dated[i].n - dated[i - 1].n;
        if (gap > 0 && gap < 240) add('sibling-gap', 'warning', dated[i].c.id, tr("{0} et {1}, enfants de {2}, sont nés à {3} jour{4} d'écart (moins de 8 mois) : jumeaux, ou erreur de date ?", dated[i - 1].c.name, dated[i].c.name, mother.name, gap, gap > 1 ? 's' : ''), dated[i - 1].c.id);
      }
    }

    // Événements d'une personne : avant sa naissance, après sa mort, contradictoires entre eux.
    const evs = db.prepare('SELECT person_id, type, date_from, date_to FROM events WHERE date_from IS NOT NULL').all();
    const per = new Map();
    for (const e of evs) (per.get(e.person_id) || per.set(e.person_id, []).get(e.person_id)).push(e);
    for (const [pid, list] of per) {
      const p = byId.get(pid); if (!p) continue;
      const by = yearOf(p.birth_from), dy = yearOf(p.death_to);
      const label = (e) => ONCE[e.type] || e.type;
      for (const e of list) {
        const ey = yearOf(e.date_from);
        if (e.type === 'birth' || e.type === 'death') continue;
        if (by != null && ey < by && !['will', 'inventory'].includes(e.type)) add('event-before-birth', 'error', pid, tr("{0} : {1} en {2}, avant sa naissance ({3}).", p.name, label(e), ey, by));
        else if (dy != null && ey > dy + 1 && !AFTER_DEATH_OK.has(e.type)) add('event-after-death', 'warning', pid, tr("{0} : {1} en {2}, après son décès ({3}).", p.name, label(e), ey, dy));
      }
      // Déclaration de naissance ou de décès : jamais avant l'événement, rarement des années après.
      for (const e of list) {
        const ey = yearOf(e.date_from);
        if (e.type === 'birth-registration' && by != null) {
          if (ey < by) add('registration-gap', 'error', pid, tr("{0} : déclaration de naissance en {1}, avant la naissance ({2}).", p.name, ey, by));
          else if (ey - by > 2) add('registration-gap', 'warning', pid, tr("{0} : déclaration de naissance {1} ans après la naissance ({2}) : à vérifier.", p.name, ey - by, by));
        }
        if (e.type === 'death-registration' && dy != null) {
          if (ey < dy) add('registration-gap', 'error', pid, tr("{0} : déclaration de décès en {1}, avant le décès ({2}).", p.name, ey, dy));
          else if (ey - dy > 2) add('registration-gap', 'warning', pid, tr("{0} : déclaration de décès {1} ans après le décès ({2}) : à vérifier.", p.name, ey - dy, dy));
        }
      }
      // Même événement unique daté de deux façons différentes.
      const seen = new Map();
      for (const e of list) {
        if (!ONCE[e.type]) continue;
        const kind = ONCE[e.type];
        const y = yearOf(e.date_from);
        if (seen.has(kind) && seen.get(kind) !== y) add('conflicting-events', 'warning', pid, tr("{0} : deux dates différentes pour le même événement ({1} : {2} et {3}). Sources contradictoires ?", p.name, kind, seen.get(kind), y));
        else seen.set(kind, y);
      }
    }
  }

  const related = (a, b) => !!db.prepare(`
    SELECT 1 WHERE EXISTS (SELECT 1 FROM parent_child WHERE (parent_id = @a AND child_id = @b) OR (parent_id = @b AND child_id = @a))
       OR EXISTS (SELECT 1 FROM unions WHERE (a_id = @a AND b_id = @b) OR (a_id = @b AND b_id = @a))
       OR EXISTS (SELECT 1 FROM associations WHERE (a_id = @a AND b_id = @b) OR (a_id = @b AND b_id = @a))`).get({ a, b });

  /** Paires de personnes qui ont l'air d'être la même : même nom, naissances compatibles, pas de lien de parenté entre elles. */
  function findDuplicates() {
    const all = people();
    // Les liens directs, chargés une fois : évite une requête par paire (11 s → moins d'1 s sur 100 000 personnes très homonymes).
    const near = new Map();
    const link = (x, y) => { (near.get(x) || near.set(x, new Set()).get(x)).add(y); (near.get(y) || near.set(y, new Set()).get(y)).add(x); };
    for (const r of db.prepare('SELECT parent_id a, child_id b FROM parent_child UNION ALL SELECT a_id, b_id FROM unions UNION ALL SELECT a_id, b_id FROM associations').all()) link(r.a, r.b);
    const related = (x, y) => !!(near.get(x) && near.get(x).has(y));
    const groups = new Map();
    for (const p of all) {
      const key = norm(p.name).split(' ').sort().join(' ');
      if (!key) continue;
      (groups.get(key) || groups.set(key, []).get(key)).push(p);
    }
    const out = [];
    for (const list of groups.values()) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (related(a.id, b.id)) continue;
        const ya = yearOf(a.birth_from), yb = yearOf(b.birth_from);
        if (ya != null && yb != null && Math.abs(ya - yb) > 1) continue;
        if (a.gender && b.gender && a.gender !== b.gender) continue;
        const sure = ya != null && yb != null;
        out.push({ a: a.id, b: b.id, names: [a.name, b.name], confidence: sure ? 'high' : 'medium',
          reason: sure ? tr("Même nom et même année de naissance ({0}).", ya) : tr("Même nom, naissance inconnue pour l'une des deux fiches.") });
      }
    }
    return gen.rankDuplicates(out);
  }

  /**
   * « Est-ce lui ? » — personnes déjà présentes qui ressemblent à celle qu'on s'apprête à ajouter comme proche :
   * même nom (dans n'importe quel ordre), naissance compatible (±1 an, ou inconnue), sexe compatible, pas déjà un proche direct.
   */
  function lookalikes(personId, kind, { name, birth_date } = {}) {
    const key = norm(name).split(' ').sort().join(' ');
    if (!key || key.length < 3) return [];
    const wantGender = kind === 'father' ? 'M' : kind === 'mother' ? 'F' : null;
    const by = yearOf(fuzzy.parseDate(birth_date || '')?.from);
    const out = [];
    for (const p of people()) {
      if (p.id === personId) continue;
      if (norm(p.name).split(' ').sort().join(' ') !== key) continue;
      if (wantGender && p.gender && p.gender !== wantGender) continue;
      const py = yearOf(p.birth_from);
      if (by != null && py != null && Math.abs(by - py) > 1) continue;
      if (related(personId, p.id)) continue;
      out.push({ id: p.id, name: p.name, birth: p.birth_date || '', birthYear: py, sure: by != null && py != null });
    }
    return out.sort((a, b) => Number(b.sure) - Number(a.sure)).slice(0, 5);
  }

  // ─── Frise de vie : les grands moments d'une personne, avec son âge à chaque date ─────────────────────────────────
  const EVENT_LABEL = {
    baptism: tr("Baptême"), christening: tr("Baptême"), burial: tr("Inhumation"), cremation: tr("Crémation"), residence: tr("Résidence"), occupation: tr("Profession"),
    military: tr("Service militaire"), migration: tr("Migration"), emigration: tr("Émigration"), immigration: tr("Immigration"), education: tr("Études"),
    graduation: tr("Diplôme"), census: tr("Recensement"), will: tr("Testament"), marriage: tr("Mariage"), confirmation: tr("Confirmation"),
    'first-communion': tr("Première communion"), adoption: tr("Adoption"), 'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès"),
  };
  function lifeTimeline(personId) {
    const p = gen.getPerson(personId);
    if (!p) throw new Error(tr("Personne introuvable"));
    const raw = (id) => db.prepare('SELECT id, name, gender, birth_from, birth_to, birth_date, death_from, death_to, death_date FROM people WHERE id = ?').get(id);
    const me = raw(personId);
    const by = yearOf(me.birth_from ?? me.birth_to);
    const items = [];
    const add = (kind, label, from, to, text, otherId = null, extra = {}) => {
      const y = yearOf(from ?? to);
      if (y == null) return;
      items.push({ kind, label, year: y, from: from ?? to, date: text || '', age: by != null && kind !== 'birth' ? y - by : null, otherId, ...extra });
    };
    const who = (q, m, f, neutral) => { const w = q.gender === 'M' ? m : q.gender === 'F' ? f : neutral; return w ? `${w} ${q.name}` : q.name; };
    add('birth', tr("Naissance"), me.birth_from, me.birth_to, me.birth_date);
    add('death', tr("Décès"), me.death_from, me.death_to, me.death_date);
    for (const e of db.prepare('SELECT e.id, e.type, e.date_text, e.date_from, e.date_to, e.description, pl.name AS place FROM events e LEFT JOIN places pl ON pl.id = e.place_id WHERE e.person_id = ? AND e.date_from IS NOT NULL').all(personId)) {
      if (e.type === 'birth' || e.type === 'death') continue;
      add('event', `${EVENT_LABEL[e.type] || e.type}${e.description ? ` : ${e.description}` : ''}`, e.date_from, e.date_to, e.date_text, null, { eventId: e.id, type: e.type, place: e.place });
    }
    for (const u of db.prepare('SELECT a_id, b_id, kind, start_date, start_from, start_to, end_date, end_from, end_to FROM unions WHERE a_id = ? OR b_id = ?').all(personId, personId)) {
      const other = raw(u.a_id === personId ? u.b_id : u.a_id);
      if (!other) continue;
      add('union', tr("{0} avec {1}", u.kind === 'marriage' ? tr("Mariage") : u.kind === 'pacs' ? 'PACS' : tr("Union"), other.name), u.start_from, u.start_to, u.start_date, other.id);
      if (u.end_from != null) add('union', tr("Fin de l'union avec {0}", other.name), u.end_from, u.end_to, u.end_date, other.id);
      if (other.death_from != null) add('loss', tr("Décès de {0}", who(other, tr("son époux"), tr("son épouse"), '')), other.death_from, other.death_to, other.death_date, other.id);
    }
    for (const r of db.prepare('SELECT child_id FROM parent_child WHERE parent_id = ?').all(personId)) {
      const c = raw(r.child_id); if (!c) continue;
      add('child', tr("Naissance de {0}", who(c, tr("son fils"), tr("sa fille"), tr("son enfant"))), c.birth_from, c.birth_to, c.birth_date, c.id);
      if (c.death_from != null) add('loss', tr("Décès de {0}", who(c, tr("son fils"), tr("sa fille"), tr("son enfant"))), c.death_from, c.death_to, c.death_date, c.id);
    }
    for (const r of db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').all(personId)) {
      const q = raw(r.parent_id); if (!q || q.death_from == null) continue;
      add('loss', tr("Décès de {0}", who(q, tr("son père"), tr("sa mère"), tr("son parent"))), q.death_from, q.death_to, q.death_date, q.id);
    }
    items.sort((a, b) => a.from - b.from || a.kind.localeCompare(b.kind));
    return { person: { id: me.id, name: me.name, birthYear: by, deathYear: yearOf(me.death_to ?? me.death_from) }, items };
  }

  // ─── Barre d'état du dossier : les grands totaux, d'un coup d'œil ──────────────────────────────────────────────
  function folderCounts() {
    const n = (sql) => db.prepare(sql).get().n;
    return {
      people: n('SELECT COUNT(*) n FROM people'),
      unions: n('SELECT COUNT(*) n FROM unions'),
      places: n(`SELECT COUNT(*) n FROM places WHERE id IN (SELECT birth_place_id FROM people UNION SELECT death_place_id FROM people UNION SELECT place_id FROM events)`),
      surnames: n(`SELECT COUNT(DISTINCT UPPER(TRIM(surname))) n FROM people WHERE surname IS NOT NULL AND TRIM(surname) <> ''`),
      givenNames: n(`SELECT COUNT(DISTINCT UPPER(TRIM(given))) n FROM people WHERE given IS NOT NULL AND TRIM(given) <> ''`),
      sources: n('SELECT COUNT(*) n FROM sources'),
      documents: n('SELECT COUNT(*) n FROM documents'),
      photos: n('SELECT COUNT(DISTINCT file_id) n FROM media_people WHERE status = \'confirmed\''),
    };
  }

  // ─── Lien de parenté entre deux personnes, liens cachés (mariages entre apparentés), implexe ──────────────────────
  /** Ancêtres d'une personne avec leur distance minimale en générations (la personne elle-même à 0). */
  function ancestorDepths(id, max = 30) {
    const seen = new Map([[id, 0]]);
    let frontier = [id];
    const up = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?');
    for (let d = 1; d <= max && frontier.length; d++) {
      const next = [];
      for (const x of frontier) for (const r of up.all(x)) if (!seen.has(r.parent_id)) { seen.set(r.parent_id, d); next.push(r.parent_id); }
      frontier = next;
    }
    return seen;
  }
  const ord = (n) => (n === 1 ? 'premier' : `${n}ᵉ`);
  /** Même calcul en anglais (great-uncle, second cousin once removed…). */
  function kinTermEn(da, db, g) {
    const pick = (mm, ff, neutral) => (g === 'M' ? mm : g === 'F' ? ff : neutral);
    const greats = (n, base) => (n <= 0 ? base : n <= 2 ? `${'great-'.repeat(n)}${base}` : `${n}× great-${base}`);
    if (da === 0 && db === 0) return 'the same person';
    if (db === 0) return da === 1 ? pick('son', 'daughter', 'child') : greats(da - 2, pick('grandson', 'granddaughter', 'grandchild'));
    if (da === 0) return db === 1 ? pick('father', 'mother', 'parent') : greats(db - 2, pick('grandfather', 'grandmother', 'grandparent'));
    if (da === 1 && db === 1) return pick('brother', 'sister', 'sibling');
    if (da === 1) return greats(db - 2, pick('uncle', 'aunt', 'uncle or aunt'));
    if (db === 1) return greats(da - 2, pick('nephew', 'niece', 'nephew or niece'));
    const k = Math.min(da, db) - 1, gap = Math.abs(da - db);
    const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
    return `${ORD[k] || `${k}th`} cousin${gap ? ` ${gap === 1 ? 'once' : gap === 2 ? 'twice' : `${gap} times`} removed` : ''}`;
  }
  /** « A est le/la … de B » pour A à `da` générations sous l'ancêtre commun et B à `db`. */
  function kinTerm(da, db, g) {
    if (getLang() === 'en') return kinTermEn(da, db, g);
    const m = g === 'M', f = g === 'F';
    const pick = (mm, ff, neutral) => (m ? mm : f ? ff : neutral);
    const great = (n, base) => (n <= 0 ? base : n === 1 ? `arrière-${base}` : `${'arrière-'.repeat(1)}${base} (${n + 1} générations)`);
    if (da === 0 && db === 0) return 'la même personne';
    if (db === 0) {   // B est l'ancêtre de A
      const base = da === 1 ? pick('fils', 'fille', 'enfant') : pick('petit-fils', 'petite-fille', 'petit-enfant');
      return da <= 2 ? base : da === 3 ? pick('arrière-petit-fils', 'arrière-petite-fille', 'arrière-petit-enfant') : `${pick('descendant', 'descendante', 'descendant(e)')} à la ${da}ᵉ génération`;
    }
    if (da === 0) {   // A est l'ancêtre de B
      return db === 1 ? pick('père', 'mère', 'parent') : db === 2 ? pick('grand-père', 'grand-mère', 'grand-parent') : db === 3 ? pick('arrière-grand-père', 'arrière-grand-mère', 'arrière-grand-parent') : `${pick('ancêtre', 'ancêtre', 'ancêtre')} à la ${db}ᵉ génération`;
    }
    if (da === 1 && db === 1) return pick('frère', 'sœur', 'frère ou sœur');
    if (da === 1 || db === 1) {   // oncle / neveu
      const n = Math.max(da, db), up = da < db;   // up : A est du côté « ancêtre » (oncle) ; sinon neveu
      if (up) return n === 2 ? pick('oncle', 'tante', 'oncle ou tante') : n === 3 ? pick('grand-oncle', 'grand-tante', 'grand-oncle ou grand-tante') : `${pick('oncle', 'tante', 'oncle ou tante')} à la ${n}ᵉ génération`;
      return n === 2 ? pick('neveu', 'nièce', 'neveu ou nièce') : n === 3 ? pick('petit-neveu', 'petite-nièce', 'petit-neveu ou petite-nièce') : `${pick('neveu', 'nièce', 'neveu ou nièce')} à la ${n}ᵉ génération`;
    }
    const k = Math.min(da, db) - 1, gap = Math.abs(da - db);
    const degree = k === 1 ? pick('cousin germain', 'cousine germaine', 'cousin(e) germain(e)') : k === 2 ? pick('cousin issu de germain', 'cousine issue de germain', 'cousin(e) issu(e) de germain') : k === 3 ? pick('cousin arrière-issu de germain', 'cousine arrière-issue de germain', 'cousin(e) arrière-issu(e) de germain') : `${pick('cousin', 'cousine', 'cousin(e)')} au ${k}ᵉ degré`;
    return gap ? `${degree}, avec ${gap} génération${gap > 1 ? 's' : ''} d'écart (${da > db ? 'plus jeune' : 'plus âgé(e)'})` : degree;
  }
  const label = (id) => gen.getPerson(id)?.name;
  /** Relation de sang : ancêtre(s) commun(s) les plus proches. */
  function bloodLink(aId, bId) {
    const A = ancestorDepths(aId), B = ancestorDepths(bId);
    let best = null;
    for (const [anc, da] of A) {
      const db_ = B.get(anc);
      if (db_ == null) continue;
      const total = da + db_;
      if (!best || total < best.total) best = { total, commons: [{ id: anc, da, db: db_ }] };
      else if (total === best.total && !best.commons.some((c) => c.da === da && c.db === db_ && c.id === anc)) best.commons.push({ id: anc, da, db: db_ });
    }
    return best;
  }
  /** Plus court chemin (parent / enfant / conjoint) entre deux personnes. */
  function relationPath(aId, bId, limit = 40) {
    const prev = new Map([[aId, null]]);
    let frontier = [aId];
    const up = db.prepare('SELECT parent_id id FROM parent_child WHERE child_id = ?'), down = db.prepare('SELECT child_id id FROM parent_child WHERE parent_id = ?');
    const beside = new Map();                    // toutes les unions d'un coup : les relire à chaque pas prenait des secondes sur un grand arbre
    for (const u of db.prepare('SELECT a_id, b_id FROM unions').all()) for (const [x, y] of [[u.a_id, u.b_id], [u.b_id, u.a_id]]) { if (!beside.has(x)) beside.set(x, []); beside.get(x).push({ id: y }); }
    const nb = (x) => [
      ...up.all(x).map((r) => ({ id: r.id, via: 'parent' })),
      ...down.all(x).map((r) => ({ id: r.id, via: 'enfant' })),
      ...(beside.get(x) || []).map((r) => ({ id: r.id, via: 'conjoint' })),
    ];
    for (let d = 0; d < limit && frontier.length && !prev.has(bId); d++) {
      const next = [];
      for (const x of frontier) for (const n of nb(x)) if (!prev.has(n.id)) { prev.set(n.id, { from: x, via: n.via }); next.push(n.id); }
      frontier = next;
    }
    if (!prev.has(bId)) return null;
    const steps = [];
    for (let cur = bId; prev.get(cur); cur = prev.get(cur).from) steps.unshift({ id: cur, name: label(cur), via: prev.get(cur).via });
    return [{ id: aId, name: label(aId), via: null }, ...steps];
  }
  function kinship(aId, bId) {
    const a = gen.getPerson(aId), b = gen.getPerson(bId);
    if (!a || !b) throw new Error(tr("Personne introuvable"));
    if (aId === bId) return { related: true, same: true, text: tr("{0} et {1} sont la même personne.", a.name, b.name), blood: [], path: [] };
    const blood = bloodLink(aId, bId);
    const path = relationPath(aId, bId);
    const out = { related: !!path, a: { id: aId, name: a.name }, b: { id: bId, name: b.name }, blood: [], path: path || [], text: '' };
    if (blood) {
      out.blood = blood.commons.slice(0, 4).map((c) => ({ id: c.id, name: label(c.id), da: c.da, db: c.db, term: kinTerm(c.da, c.db, a.gender) }));
      const term = out.blood[0].term, art = /^[aeiouyéèh]/i.test(term) ? "l'" : a.gender === 'M' ? tr("le ") : a.gender === 'F' ? tr("la ") : '';
      out.text = tr("{0} est {1}{2} de {3}.", a.name, art, term, b.name);
      out.byMarriage = false;
    } else if (path) {
      out.byMarriage = true;
      out.text = tr("{0} et {1} sont liés par alliance (mariage ou union), sans ancêtre commun connu.", a.name, b.name);
    } else out.text = tr("Aucun lien trouvé entre {0} et {1} dans cet arbre.", a.name, b.name);
    return out;
  }
  /** Unions entre personnes qui descendent d'un même ancêtre : « les familles qui se croisaient déjà ». */
  function hiddenLinks({ limit = 200 } = {}) {
    const out = [];
    for (const u of db.prepare('SELECT a_id, b_id FROM unions').all()) {
      const bl = bloodLink(u.a_id, u.b_id);
      if (!bl) continue;
      const c = bl.commons[0], a = gen.getPerson(u.a_id), b = gen.getPerson(u.b_id);
      out.push({ a: { id: a.id, name: a.name }, b: { id: b.id, name: b.name }, ancestors: bl.commons.slice(0, 3).map((x) => ({ id: x.id, name: label(x.id), da: x.da, db: x.db })), degree: c.da + c.db, term: kinTerm(c.da, c.db, a.gender) });
    }
    return out.sort((x, y) => x.degree - y.degree).slice(0, limit);
  }
  /** Implexe : combien de places d'ancêtres sont occupées par la même personne (théorique 2^n par génération). */
  function implexe(rootId, maxGen = 10) {
    if (!gen.getPerson(rootId)) throw new Error(tr("Personne introuvable"));
    const rows = [], up = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?');
    let slots = [rootId];
    const everSeen = new Set([rootId]);
    for (let g = 1; g <= maxGen; g++) {
      const next = [];
      for (const x of slots) for (const r of up.all(x)) next.push(r.parent_id);
      if (!next.length) break;
      const distinct = new Set(next);
      rows.push({ generation: g, theoretical: 2 ** g, known: next.length, distinct: distinct.size, repeated: next.length - distinct.size, newInThisGen: [...distinct].filter((x) => !everSeen.has(x)).length });
      for (const x of distinct) everSeen.add(x);
      slots = next;
      if (slots.length > 20000) break;
    }
    const total = rows.reduce((s, r) => s + r.known, 0), distinctTotal = everSeen.size - 1;
    return { rows, totalSlots: total, distinctAncestors: distinctTotal, implexe: total ? Math.round((1 - distinctTotal / total) * 1000) / 10 : 0 };
  }

  // ─── Film de la famille : les faits datés et placés sur la carte, année par année ─────────────────────────────
  /** Naissances, décès, mariages et événements dont le lieu a des coordonnées, avec l'année ; et ce qui manque de coordonnées. */
  function lifeMap() {
    const rows = db.prepare(`
      SELECT 'birth' kind, p.id pid, p.name, p.birth_from y, pl.id placeId, pl.name place, pl.lat, pl.lon, '' detail FROM people p JOIN places pl ON pl.id = p.birth_place_id WHERE p.birth_from IS NOT NULL
      UNION ALL SELECT 'death', p.id, p.name, p.death_from, pl.id, pl.name, pl.lat, pl.lon, '' FROM people p JOIN places pl ON pl.id = p.death_place_id WHERE p.death_from IS NOT NULL
      UNION ALL SELECT 'union', a.id, a.name || ' et ' || b.name, u.start_from, pl.id, pl.name, pl.lat, pl.lon, '' FROM unions u JOIN people a ON a.id = u.a_id JOIN people b ON b.id = u.b_id JOIN places pl ON pl.id = u.place_id WHERE u.start_from IS NOT NULL
      UNION ALL SELECT 'event', p.id, p.name, e.date_from, pl.id, pl.name, pl.lat, pl.lon, COALESCE(e.description, e.type) FROM events e JOIN people p ON p.id = e.person_id JOIN places pl ON pl.id = e.place_id WHERE e.date_from IS NOT NULL AND e.type NOT IN ('birth','death')`).all();
    const points = [], missing = new Map();
    for (const r of rows) {
      const year = yearOf(r.y);
      if (r.lat == null || r.lon == null) { missing.set(r.placeId, r.place); continue; }
      points.push({ kind: r.kind, personId: r.pid, name: r.name, year, placeId: r.placeId, place: r.place, lat: r.lat, lon: r.lon, detail: r.detail || '' });
    }
    points.sort((a, b) => a.year - b.year);
    return { points, missingPlaces: [...missing.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
      years: points.length ? [points[0].year, points[points.length - 1].year] : null };
  }
  /** Enregistre les coordonnées d'un lieu (valeurs vérifiées : latitude −90…90, longitude −180…180). */
  function setPlaceCoords(placeId, lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error(tr("Coordonnées invalides"));
    const r = db.prepare('UPDATE places SET lat = ?, lon = ? WHERE id = ?').run(lat, lon, placeId);
    if (!r.changes) throw new Error(tr("Lieu introuvable"));
  }

  // ─── Famille étendue : grands-parents, oncles et tantes, cousins, neveux, petits-enfants, beaux-parents ──────
  function relatives(personId) {
    if (!gen.getPerson(personId)) throw new Error(tr("Personne introuvable"));
    const parentsStmt = db.prepare('SELECT parent_id AS id FROM parent_child WHERE child_id = ?');
    const childrenStmt = db.prepare('SELECT child_id AS id FROM parent_child WHERE parent_id = ?');
    const ids = (stmt, id) => stmt.all(id).map((r) => r.id);
    const parents = (id) => ids(parentsStmt, id), children = (id) => ids(childrenStmt, id);
    const uniq = (list) => [...new Set(list)];
    const flat = (list, fn) => uniq(list.flatMap(fn));
    const siblings = (id) => flat(parents(id), children).filter((x) => x !== id);

    const me = personId;
    const par = parents(me), sib = siblings(me), kids = children(me);
    const spouses = uniq(db.prepare('SELECT CASE WHEN a_id = ? THEN b_id ELSE a_id END AS id FROM unions WHERE a_id = ? OR b_id = ?').all(me, me, me).map((r) => r.id));
    const grand = flat(par, parents);
    const exclude = new Set([me, ...par, ...sib, ...kids, ...spouses, ...grand]);
    const auntsUncles = flat(par, siblings).filter((x) => !exclude.has(x));
        const cousins = flat(auntsUncles, children).filter((x) => x !== me && !sib.includes(x) && !par.includes(x));
    const nephews = flat(sib, children).filter((x) => x !== me);
    const grandchildren = flat(kids, children).filter((x) => x !== me);
    const greatGrand = flat(grand, parents);
    const inLaws = flat(spouses, parents).filter((x) => x !== me);
    const cap = (list) => list.slice(0, 300);
    const describe = (id) => {
      const p = db.prepare('SELECT id, name, birth_date, birth_from, birth_to, death_from, death_to FROM people WHERE id = ?').get(id);
      return p && { id: p.id, name: p.name, birth: p.birth_date || '', birthYear: yearOf(p.birth_from ?? p.birth_to), deathYear: yearOf(p.death_to ?? p.death_from) };
    };
    const out = (list) => cap(list).map(describe).filter(Boolean).sort((a, b) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999) || a.name.localeCompare(b.name, 'fr'));
    return {
      grandparents: out(grand), greatGrandparents: out(greatGrand), inLaws: out(inLaws), auntsUncles: out(auntsUncles),
      cousins: out(cousins), nephewsNieces: out(nephews), grandchildren: out(grandchildren),
    };
  }

  // ─── Rapprochement après un import GEDCOM ────────────────────────────────────
  // Après l'import d'un arbre, les personnes que l'on avait créées avant (étiquettes de photos, saisies à la main) existent en double.
  // On compare ces « fiches d'avant » (sans origine GEDCOM) aux personnes importées ; la fusion garde la fiche importée (dates, lieux,
  // sources) et lui rattache les photos, visages, notes et liens de l'ancienne.
  const tokensOf = (name) => norm(name).split(' ').filter(Boolean);

  function importMatches() {
    const rows = db.prepare(`
      SELECT p.id, p.name, p.gender, p.birth_date, p.birth_from, p.birth_to, p.death_from, p.death_to,
             EXISTS (SELECT 1 FROM external_refs e WHERE e.person_id = p.id) AS imported,
             (SELECT COUNT(*) FROM media_people mp WHERE mp.person_id = p.id AND mp.status = 'confirmed' AND mp.file_id NOT IN (${REPLACED})) AS photos,
             ((SELECT COUNT(*) FROM parent_child c WHERE c.parent_id = p.id OR c.child_id = p.id) + (SELECT COUNT(*) FROM unions u WHERE u.a_id = p.id OR u.b_id = p.id)) AS links
      FROM people p`).all();
    const imported = rows.filter((r) => r.imported).map((r) => ({ ...r, toks: new Set(tokensOf(r.name)) }));
    const mine = rows.filter((r) => !r.imported);
    const stats = { imported: imported.length, mine: mine.length, tooShort: 0, noMatch: 0 };
    if (!imported.length) return { groups: [], stats };

    const byToken = new Map();
    for (const b of imported) for (const tk of b.toks) (byToken.get(tk) || byToken.set(tk, []).get(tk)).push(b);
    const parentNames = db.prepare('SELECT p.name FROM parent_child c JOIN people p ON p.id = c.parent_id WHERE c.child_id = ? LIMIT 2');
    const groups = [];
    for (const a of mine) {
      const ta = tokensOf(a.name);
      const single = ta.length < 2;                               // prénom seul (« Éloi ») : proposé seulement s'il y a très peu de choix possibles
      const pool = ta.map((tk) => byToken.get(tk) || []).sort((x, y) => x.length - y.length)[0] || [];
      if (single && (pool.length === 0 || pool.length > 3)) { if (pool.length > 3) stats.tooShort++; else stats.noMatch++; continue; }
      const cands = [];
      for (const b of pool) {
        const tb = b.toks;
        const sa = new Set(ta);
        const aInB = ta.every((tk) => tb.has(tk)), bInA = [...tb].every((tk) => sa.has(tk));
        let score = 0;
        if (aInB && bInA) score = 100;
        else if (single && aInB) score = 60;                      // « Éloi » parmi « Éloi MOREAU »
        else if ((aInB && ta.length >= 2) || (bInA && tb.size >= 2)) score = 80;
        if (!score) continue;
        if (a.gender && b.gender && a.gender !== b.gender) continue;
        const ya = yearOf(a.birth_from), yb = yearOf(b.birth_from);
        if (ya != null && yb != null && Math.abs(ya - yb) > 1) continue;
        if (related(a.id, b.id)) continue;
        cands.push({ b, score: score + (ya != null && yb != null ? 5 : 0) });
      }
      if (!cands.length) { stats.noMatch++; continue; }
      cands.sort((x, y) => y.score - x.score || y.b.links - x.b.links);
      const topScore = cands[0].score;
      const tops = cands.filter((c) => c.score === topScore);
      const recommended = tops.length === 1 ? cands[0].b.id : null;
      const confidence = recommended && cands.length === 1 && topScore >= 100 ? 'high' : recommended ? 'medium' : 'ambiguous';   // un prénom seul n'est jamais « sûr »
      groups.push({
        a: { id: a.id, name: a.name, photos: a.photos, links: a.links, birth: a.birth_date || '' },
        candidates: cands.slice(0, 6).map(({ b, score }) => ({
          id: b.id, name: b.name, score, birth: b.birth_date || '', death: yearOf(b.death_to ?? b.death_from), links: b.links,
          parents: parentNames.all(b.id).map((r) => r.name),
        })),
        recommended, confidence,
      });
    }
    groups.sort((x, y) => ({ high: 0, medium: 1, ambiguous: 2 }[x.confidence] - { high: 0, medium: 1, ambiguous: 2 }[y.confidence]) || x.a.name.localeCompare(y.a.name, 'fr'));
    return { groups, stats };
  }

  /** Applique plusieurs fusions d'un coup : [{ keepId, dropId }]. Une fusion impossible n'empêche pas les autres. */
  function mergeMany(pairs) {
    const list = (Array.isArray(pairs) ? pairs : []).slice(0, 2000);
    let merged = 0;
    const errors = [];
    tx(() => {
      for (const { keepId, dropId } of list) {
        try { mergePeople(keepId, dropId); merged++; }
        catch (err) { errors.push({ keepId, dropId, error: err.message }); }
      }
    })();
    return { merged, errors };
  }

  /** Champs qu'on peut reprendre de la fiche qui disparaît quand les deux se contredisent. */
  const TAKE = { name: ['name', 'given', 'surname'], gender: ['gender'], birth_date: ['birth_date', 'birth_from', 'birth_to'], birth_place: ['birth_place_id'], death_date: ['death_date', 'death_from', 'death_to'], death_place: ['death_place_id'], profession: ['profession'] };

  /** Fusionne `dropId` dans `keepId` (`take` : champs à prendre sur l'autre fiche) : photos, visages, parents, enfants, unions, événements et autres noms sont conservés. */
  function mergePeople(keepId, dropId, take = []) {
    if (keepId === dropId) throw new Error(tr("Choisissez deux personnes différentes"));
    const keep = gen.getPerson(keepId), drop = gen.getPerson(dropId);
    if (!keep || !drop) throw new Error(tr("Personne introuvable"));
    const ordered = (a, b) => (a < b ? [a, b] : [b, a]);

    return tx(() => {
      // 1. Compléter la fiche conservée avec ce que l'autre sait.
      const raw = (id) => db.prepare('SELECT * FROM people WHERE id = ?').get(id);
      const k = raw(keepId), d = raw(dropId);
      const fill = {};
      for (const col of ['given', 'surname', 'gender', 'birth_date', 'birth_from', 'birth_to', 'birth_place_id', 'death_date', 'death_from', 'death_to', 'death_place_id', 'living', 'profession']) {
        if (k[col] == null && d[col] != null) fill[col] = d[col];
      }
      const taken = new Set((Array.isArray(take) ? take : []).filter((f) => Object.hasOwn(TAKE, f)));
      for (const f of taken) if (d[TAKE[f][0]] != null) for (const col of TAKE[f]) fill[col] = d[col];
      if (d.notes && d.notes !== k.notes) fill.notes = k.notes ? `${k.notes}\n\n${d.notes}` : d.notes;
      for (const c of ['birth_note', 'death_note']) if (d[c] && d[c] !== k[c]) fill[c] = k[c] ? `${k[c]}\n\n${d[c]}` : d[c];
      if (d.research_done && !k.research_done) fill.research_done = 1;
      if (d.private && !k.private) fill.private = 1;                 // en cas de doute, ce qui était privé le reste
      const secret = [...new Set(`${k.private_fields || ''},${d.private_fields || ''}`.split(',').filter(Boolean))].join(',');
      if (secret && secret !== k.private_fields) fill.private_fields = secret;
      // Il faut libérer les noms de colonnes du patch SQL direct.
      const cols = Object.keys(fill);
      if (cols.length) db.prepare(`UPDATE people SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = unixepoch() WHERE id = ?`).run(...cols.map((c) => fill[c]), keepId);

      // 2. Photos : un même cliché garde le meilleur statut.
      const rank = { rejected: 0, suggested: 1, confirmed: 2 };
      for (const l of db.prepare('SELECT * FROM media_people WHERE person_id = ?').all(dropId)) {
        const ex = db.prepare('SELECT status FROM media_people WHERE file_id = ? AND person_id = ?').get(l.file_id, keepId);
        if (!ex) db.prepare('UPDATE media_people SET person_id = ? WHERE file_id = ? AND person_id = ?').run(keepId, l.file_id, dropId);
        else if (rank[l.status] > rank[ex.status]) db.prepare('UPDATE media_people SET status = ?, confidence = ?, region = COALESCE(region, ?) WHERE file_id = ? AND person_id = ?').run(l.status, l.confidence, l.region, l.file_id, keepId);
      }
      db.prepare('DELETE FROM media_people WHERE person_id = ?').run(dropId);

      // 3. Visages reconnus.
      db.prepare('UPDATE faces SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare('UPDATE faces SET suggested_person_id = ? WHERE suggested_person_id = ?').run(keepId, dropId);
      db.prepare('UPDATE OR IGNORE face_rejections SET person_id = ? WHERE person_id = ?').run(keepId, dropId);

      // 4. Famille.
      db.prepare('UPDATE OR IGNORE parent_child SET parent_id = ? WHERE parent_id = ?').run(keepId, dropId);
      db.prepare('UPDATE OR IGNORE parent_child SET child_id = ? WHERE child_id = ?').run(keepId, dropId);
      db.prepare('DELETE FROM parent_child WHERE parent_id = ? OR child_id = ?').run(dropId, dropId);
      db.prepare('DELETE FROM parent_child WHERE parent_id = child_id').run();
      if (gen.isAncestor(keepId, keepId)) throw new Error(tr("Fusion impossible : l'une de ces personnes descend de l'autre. Ce sont sans doute deux homonymes de générations différentes."));
      for (const u of db.prepare('SELECT * FROM unions WHERE a_id = ? OR b_id = ?').all(dropId, dropId)) {
        const other = u.a_id === dropId ? u.b_id : u.a_id;
        if (other === keepId) { db.prepare('DELETE FROM unions WHERE id = ?').run(u.id); continue; }
        const [a, b] = ordered(keepId, other);
        const dup = db.prepare('SELECT id, note FROM unions WHERE a_id = ? AND b_id = ?').get(a, b);
        if (dup) {
          if (u.note && u.note !== dup.note) db.prepare('UPDATE unions SET note = ? WHERE id = ?').run(dup.note ? `${dup.note}\n\n${u.note}` : u.note, dup.id);
          if (u.private) db.prepare('UPDATE unions SET private = 1 WHERE id = ?').run(dup.id); db.prepare('DELETE FROM unions WHERE id = ?').run(u.id); }
        else db.prepare('UPDATE unions SET a_id = ?, b_id = ? WHERE id = ?').run(a, b, u.id);
      }
      for (const s of db.prepare('SELECT * FROM associations WHERE a_id = ? OR b_id = ?').all(dropId, dropId)) {
        const other = s.a_id === dropId ? s.b_id : s.a_id;
        db.prepare('DELETE FROM associations WHERE a_id = ? AND b_id = ? AND kind = ?').run(s.a_id, s.b_id, s.kind);
        if (other === keepId) continue;
        const [a, b] = ordered(keepId, other);
        db.prepare('INSERT OR IGNORE INTO associations (a_id, b_id, kind) VALUES (?,?,?)').run(a, b, s.kind);
      }

      // 5. Événements, autres noms (le nom de l'ancienne fiche devient un alias), origines GEDCOM.
      db.prepare('UPDATE events SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare('UPDATE OR IGNORE event_people SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare('DELETE FROM event_people WHERE person_id = ?').run(dropId);
      db.prepare('DELETE FROM event_people WHERE person_id = (SELECT person_id FROM events WHERE id = event_people.event_id)').run();
      db.prepare('UPDATE custom_fields SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare('UPDATE research_log SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare("UPDATE citations SET target_id = ? WHERE target_type = 'person' AND target_id = ?").run(keepId, dropId);
      db.prepare("UPDATE OR IGNORE documents SET target_id = ? WHERE target_type = 'person' AND target_id = ?").run(keepId, dropId);
      db.prepare('UPDATE OR IGNORE act_people SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      db.prepare('UPDATE person_names SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      if (norm(drop.name) !== norm(keep.name)) {
        const [other, o] = taken.has('name') ? [keep, k] : [drop, d];          // le nom écarté reste comme autre nom
        const s = gen.listNames(keepId).some((n) => norm(`${n.given || ''} ${n.surname || ''}`) === norm(other.name));
        if (!s) gen.addName(keepId, { kind: 'alias', given: o.given, surname: o.surname });
      }
      db.prepare('UPDATE OR IGNORE external_refs SET person_id = ? WHERE person_id = ?').run(keepId, dropId);
      if (gen.getRoot() === dropId) gen.setRoot(keepId);
      // Les albums automatiques de la fiche écartée suivent la fiche gardée.
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'valbums'").get()) db.prepare('UPDATE valbums SET rule = REPLACE(rule, @drop, @keep) WHERE INSTR(COALESCE(rule, \'\'), @drop) > 0').run({ drop: dropId, keep: keepId });

      db.prepare('DELETE FROM people WHERE id = ?').run(dropId);
      return gen.getPerson(keepId);
    })();
  }

  /** Anniversaires à venir (naissance ou décès à jour précis) dans les `days` prochains jours. */
  function upcomingBirthdays({ today = new Date(), days = 30 } = {}) {
    const out = [];
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const rows = db.prepare(`SELECT id, name, birth_from, birth_to, death_from, death_to, living FROM people
                             WHERE birth_from IS NOT NULL AND birth_from = birth_to AND birth_from % 100 <> 0 AND (birth_from / 100) % 100 <> 0`).all();
    for (const p of rows) {
      const m = Math.floor(p.birth_from / 100) % 100, d = p.birth_from % 100, y = yearOf(p.birth_from);
      let next = new Date(start.getFullYear(), m - 1, d);
      if (next < start) next = new Date(start.getFullYear() + 1, m - 1, d);
      const inDays = Math.round((next - start) / 86400000);
      if (inDays > days) continue;
      const age = next.getFullYear() - y, dead = p.death_from != null || p.living === 0 || (p.living !== 1 && age > 105);     // sans date de décès, mais né il y a trop longtemps
      out.push({ personId: p.id, name: p.name, date: `${next.getFullYear()}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, inDays, age: next.getFullYear() - y, dead });
    }
    return out.sort((a, b) => a.inDays - b.inDays);
  }

  /**
   * Ajoute un proche à une personne en une seule action.
   * kind : 'father' | 'mother' | 'parent' | 'spouse' | 'child' | 'sibling'. `input` : champs d'une nouvelle personne.
   */
  function addRelative(personId, kind, input = {}) {
    const base = gen.getPerson(personId);
    if (!base) throw new Error(tr("Personne introuvable"));
    return tx(() => {
      const { otherParentId, existingId, ...patch } = input;
      if (kind === 'father' && !patch.gender) patch.gender = 'M';
      if (kind === 'mother' && !patch.gender) patch.gender = 'F';
      let p;
      if (existingId) {
        p = gen.getPerson(existingId);
        if (!p) throw new Error(tr("Personne à relier introuvable"));
        if (existingId === personId) throw new Error(tr("Une personne ne peut pas être son propre proche"));
      } else p = gen.createPerson(patch);
      if (kind === 'father' || kind === 'mother' || kind === 'parent') {
        const others = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').all(personId);
        gen.addParent(p.id, personId);
        for (const o of others) gen.addUnion(o.parent_id, p.id);          // deux parents d'un même enfant forment un couple
      }
      else if (kind === 'child') { gen.addParent(personId, p.id); if (otherParentId) gen.addParent(otherParentId, p.id); }
      else if (kind === 'spouse') gen.addUnion(personId, p.id);
      else if (kind === 'sibling') {
        gen.addSibling(personId, p.id);
        // Les frères et sœurs partagent les parents connus.
        for (const r of db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').all(personId)) gen.addParent(r.parent_id, p.id);
      } else throw new Error(tr("Type de proche inconnu : {0}", kind));
      return p;
    })();
  }

  // ─── Parents communs : « quand on ajoute une génération, les parents valent pour toute la fratrie » ─────
  /** Frères et sœurs d'une personne : ceux qui partagent un parent et ceux liés explicitement comme « frère / sœur ». */
  function siblingIdsOf(personId) {
    const ids = new Set();
    for (const r of db.prepare('SELECT DISTINCT q.child_id AS id FROM parent_child p JOIN parent_child q ON q.parent_id = p.parent_id WHERE p.child_id = ? AND q.child_id <> ?').all(personId, personId)) ids.add(r.id);
    for (const r of db.prepare("SELECT CASE WHEN a_id = ? THEN b_id ELSE a_id END AS id FROM associations WHERE kind = 'sibling' AND (a_id = ? OR b_id = ?)").all(personId, personId, personId)) ids.add(r.id);
    return [...ids];
  }
  /**
   * Après avoir ajouté `parentId` comme parent de `childId` : les frères et sœurs de `childId` qui n'ont pas ce parent et n'ont pas déjà
   * deux autres parents (sinon ce sont peut-être des demi-frères) — à qui l'on propose le même parent.
   */
  function siblingCandidates(childId, parentId) {
    const out = [];
    for (const id of siblingIdsOf(childId)) {
      const parents = db.prepare('SELECT p.id, p.name FROM parent_child pc JOIN people p ON p.id = pc.parent_id WHERE pc.child_id = ?').all(id);
      if (parents.some((p) => p.id === parentId) || parents.length >= 2) continue;
      if (gen.isAncestor(id, parentId)) continue;                         // lui donner ce parent créerait un cycle
      out.push({ id, name: gen.getPerson(id).name, parents: parents.map((p) => p.name) });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }
  /** Donne `parentId` comme parent à chacune de ces personnes (et le relie, comme couple, à leur autre parent). */
  function applyParent(parentId, childIds) {
    return tx(() => {
      let n = 0;
      for (const id of [...new Set(childIds)]) {
        const others = db.prepare('SELECT parent_id FROM parent_child WHERE child_id = ?').all(id);
        gen.addParent(parentId, id); n++;
        for (const o of others) if (o.parent_id !== parentId) gen.addUnion(o.parent_id, parentId);
      }
      return n;
    })();
  }

  // ─── Photos ↔ vie des personnes ─────────────────────────────────────────────

  /** Une date de photo est fiable si elle vient de l'appareil (EXIF) ou si l'utilisateur l'a saisie. */
  const reliableDate = (f) => f.date_source === 'exif' || f.date_source === 'user';

  /** Âge en années entières à une date (ms) ; null si la naissance n'est pas connue à l'année près. */
  function ageAt(person, ms) {
    const by = yearOf(person.birth_from ?? person.birth_to);
    if (by == null || !Number.isFinite(ms)) return null;
    const d = new Date(ms);
    let age = d.getFullYear() - by;
    const exact = person.birth_from != null && person.birth_from === person.birth_to && person.birth_from % 100 !== 0 && Math.floor(person.birth_from / 100) % 100 !== 0;
    if (exact) {
      const bm = Math.floor(person.birth_from / 100) % 100, bd = person.birth_from % 100;
      if (d.getMonth() + 1 < bm || (d.getMonth() + 1 === bm && d.getDate() < bd)) age -= 1;
    }
    return age;
  }

  /** Personnes identifiées sur une photo, avec leur âge à la date de la prise de vue et les anomalies éventuelles. */
  function peopleOnFile(fileId) {
    const f = db.prepare('SELECT taken_date, date_source, modified_at FROM afiles WHERE id = ?').get(fileId);
    if (!f) return [];
    const reliable = reliableDate({ ...f, date_source: f.date_source ?? (f.taken_date === f.modified_at ? 'file' : 'exif') });
    const people = db.prepare(`SELECT p.id, p.name, p.birth_date, p.birth_from, p.birth_to, p.death_to, p.living
                       FROM media_people mp JOIN people p ON p.id = mp.person_id
                       WHERE mp.file_id = ? AND mp.status = 'confirmed' ORDER BY p.name COLLATE NOCASE`).all(fileId).map((p) => {
      const age = reliable && f.taken_date != null ? ageAt(p, f.taken_date) : null;       // date du fichier ou du scan : aucun âge plutôt qu'un âge faux
      const y = f.taken_date != null ? new Date(f.taken_date).getFullYear() : null;
      let warning = null;
      if (reliable && age != null && age < 0) warning = 'before-birth';
      else if (reliable && y != null && yearOf(p.death_to) != null && y > yearOf(p.death_to) + 1) warning = 'after-death';
      return { id: p.id, name: p.name, birth_date: p.birth_date, age: age != null && age >= 0 ? age : null, dateReliable: reliable, warning };
    });
    // Une date d'appareil contredite par une seule personne (photo d'un vieux tirage) fausse l'âge de TOUTES les autres.
    if (f.date_source !== 'user' && people.some((p) => p.warning || p.age > 110)) for (const p of people) { p.age = null; p.dateReliable = false; }
    return people;
  }

  /** Photos d'une personne triées par date, avec son âge sur chacune : sert à « suivre l'évolution au fil des années ». */
  function personPhotoTimeline(personId, { limit = 400 } = {}) {
    const p = db.prepare('SELECT id, name, birth_from, birth_to FROM people WHERE id = ?').get(personId);
    if (!p) return { person: null, photos: [] };
    const rows = db.prepare(`SELECT f.id, f.name, f.taken_date, f.date_source, f.modified_at FROM media_people mp JOIN afiles f ON f.id = mp.file_id
                             WHERE f.id NOT IN (SELECT file_id FROM acts) AND f.id NOT IN (${REPLACED}) AND mp.person_id = ? AND mp.status = 'confirmed' AND f.taken_date IS NOT NULL
                             ORDER BY f.taken_date, f.id LIMIT ?`).all(personId, limit);
    const photos = rows.map((f) => {
      const reliable = reliableDate({ ...f, date_source: f.date_source ?? (f.taken_date === f.modified_at ? 'file' : 'exif') });
      const age = reliable ? ageAt(p, f.taken_date) : null;
      return { fileId: f.id, name: f.name, taken_date: f.taken_date, year: new Date(f.taken_date).getFullYear(), reliable, age: age != null && age >= 0 ? age : null };
    });
    return { person: { id: p.id, name: p.name, birthYear: yearOf(p.birth_from ?? p.birth_to) }, photos };
  }

  // ─── Événements ↔ photos ────────────────────────────────────────────────────
  function linkEventFiles(eventId, fileIds) {
    if (!db.prepare('SELECT 1 FROM events WHERE id = ?').get(eventId)) throw new Error(tr("Événement introuvable"));
    const ins = db.prepare('INSERT OR IGNORE INTO event_files (event_id, file_id) SELECT ?, id FROM afiles WHERE id = ?');
    return tx(() => fileIds.reduce((n, id) => n + ins.run(eventId, id).changes, 0))();
  }
  const unlinkEventFile = (eventId, fileId) => db.prepare('DELETE FROM event_files WHERE event_id = ? AND file_id = ?').run(eventId, fileId).changes > 0;
  const eventPhotoCounts = (personId) => Object.fromEntries(db.prepare(`SELECT e.id, COUNT(ef.file_id) AS n FROM events e LEFT JOIN event_files ef ON ef.event_id = e.id AND ef.file_id NOT IN (${REPLACED})
                                                                       WHERE e.person_id = ? GROUP BY e.id`).all(personId).map((r) => [r.id, r.n]));
  function eventInfo(eventId) {
    return db.prepare(`SELECT e.id, e.person_id, e.type AS event_type, e.date_text AS event_date, pl.name AS place_label, e.description, p.name AS person_name,
                              (SELECT COUNT(*) FROM event_files ef WHERE ef.event_id = e.id AND ef.file_id NOT IN (${REPLACED})) AS photo_count
                       FROM events e JOIN people p ON p.id = e.person_id LEFT JOIN places pl ON pl.id = e.place_id WHERE e.id = ?`).get(eventId) || null;
  }

  return { checkConsistency, findDuplicates, relatives, lifeTimeline, lifeMap, setPlaceCoords, kinship, kinTerm, eventLabel: (type) => EVENT_LABEL[type] || type, hiddenLinks, implexe, lookalikes, folderCounts, importMatches, mergeMany, mergePeople, upcomingBirthdays, addRelative, siblingCandidates, applyParent, siblingIdsOf, ageAt, peopleOnFile, personPhotoTimeline, linkEventFiles, unlinkEventFile, eventPhotoCounts, eventInfo };
}

module.exports = createTools;
