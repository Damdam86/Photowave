// « Où chercher l'acte ? » : pour une naissance, un mariage ou un décès sans acte, dit si l'acte peut exister, qui le garde
// (archives du département, mairie, outre-mer) et mène au bon site. Tout est calculé ici, avec deux listes embarquées :
// aucun nom ne part, on ouvre seulement la page d'accueil du site choisi.
//
// Les années exactes en ligne varient d'une commune à l'autre et aucune liste nationale fiable ne les donne : le conseil s'appuie
// sur les règles communes à toute la France (1539, 1792, délai de 75 ans) et reste prudent dans ses mots.
const fs = require('fs');
const path = require('path');
const { tr } = require('./i18n.cjs');
const { norm, COUNTRIES } = require('./gazetteer.cjs');

const ALIAS = {    // anciens noms de départements → code actuel (null : partagé entre plusieurs, seule la commune permet de trancher)
  'seine inferieure': '76', 'loire inferieure': '44', 'charente inferieure': '17', 'basses pyrenees': '64', 'basses alpes': '04', 'cotes du nord': '22',
  meurthe: '54', 'mont blanc': '73', 'corse': '2A', seine: null, 'seine et oise': null,
};
const ALGERIA = new Set(['algerie', 'algeria', 'oran', 'alger', 'constantine']);
const SITES = {
  anom: { url: 'https://recherche-anom.culture.gouv.fr/', label: () => tr("Archives nationales d'outre-mer") },
  matchid: { url: 'https://deces.matchid.io/', label: () => tr("Décès depuis 1970 (matchID)") },
  nantes: { url: 'https://www.diplomatie.gouv.fr/fr/services-aux-francaises-et-aux-francais/vie-administrative-et-elections/etat-civil-et-nationalite-francaise/etat-civil/demander-un-acte-d-etat-civil', label: () => tr("Français nés, mariés ou décédés à l'étranger") },
};

const yearOf = (v) => (v == null ? null : Math.floor(v / 10000));

function createArchiveGuide(gazetteer, file = path.join(__dirname, 'data', 'archives.json')) {
  let sites = null, deps = null, names = null, communes = null, countries = null;
  const seen = new Map();                      // un lieu revient souvent des centaines de fois dans un arbre
  const load = () => {
    if (sites) return;
    sites = JSON.parse(fs.readFileSync(file, 'utf8')).sites;
    deps = new Map(); names = new Map(); communes = new Map();
    for (const e of gazetteer.entries()) {
      if (e.kind === 9) { deps.set(e.n, e.depCode); names.set(e.depCode, e.nom); }
      else if (e.kind !== 10) { if (!communes.has(e.n)) communes.set(e.n, new Set()); communes.get(e.n).add(e.depCode); }
    }
    countries = new Set(COUNTRIES.map(norm).filter((c) => c !== 'france'));
  };
  const depName = (code) => { load(); return names.get(code) ?? null; };

  /** Lieu écrit librement → { dep } | { country } | null (inconnu ou ambigu : on ne devine pas). */
  function locate(place) {
    if (seen.size > 20000) seen.clear();
    if (!seen.has(place)) seen.set(place, find(place));
    return seen.get(place);
  }
  function find(place) {
    load();
    const parts = String(place || '').replace(/[()]/g, ',').split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return null;
    const names = parts.map(norm);
    const abroad = names.findIndex((n, i) => (i > 0 || names.length === 1) && (countries.has(n) || ALGERIA.has(n)));
    if (abroad >= 0 && !(names.length === 1 && communes.has(names[0]) && !countries.has(names[0]) && !ALGERIA.has(names[0]))) return ALGERIA.has(names[abroad]) ? { country: tr("Algérie"), algeria: true } : { country: parts[abroad] };
    const rest = names.length > 1 ? names.slice(1) : names, homonyms = communes.get(names[0]);
    // Un département écrit en toutes lettres l'emporte ; seul (« Vienne »), il ne compte que s'il n'est pas aussi une commune.
    for (const n of rest) {
      const code = deps.get(n) ?? ALIAS[n];
      if (code && (names.length > 1 || !homonyms || (homonyms.size === 1 && homonyms.has(code)))) return { dep: code };
    }
    for (let i = 0; i < parts.length; i++) {              // « 71 », « 71137 » (INSEE) ou « 71250 » (code postal)
      const m = /^(2[AB]|\d{2})(\d{3})?$/i.exec(parts[i]), out = /^(97[1-8])\d{0,2}$/.exec(parts[i]);
      const code = out ? out[1] : m && m[1].toUpperCase();
      if (code && (sites[code] || depName(code))) return { dep: code };
      if (code === '20' && m[2]) return { dep: Number(m[2]) < 200 ? '2A' : '2B' };
    }
    const seine = rest.includes('seine') || rest.includes('seine et oise') ? ['75', '77', '78', '91', '92', '93', '94', '95'] : null;
    if (names.length === 1 && deps.has(names[0]) && !homonyms?.has(deps.get(names[0]))) return null;      // « Vienne » : la ville ou le département ?
    const found = homonyms ? [...homonyms].filter((c) => !seine || seine.includes(c)) : [];
    if (found.length === 1) return { dep: found[0] };
    if (seine) return names[0] === 'seine' ? null : /^paris\b/.test(names[0]) ? { dep: '75' } : null;
    return /^paris \d|^paris$/.test(names[0]) ? { dep: '75' } : null;
  }

  /**
   * @param kind 'birth' | 'marriage' | 'death' ; @param from,to années possibles (null : inconnues) ; @param where résultat de locate()
   * @returns { status, advice, notes, links } ; status : online | partial | recent | old | none | abroad | unknown
   */
  function advise(kind, from, to, where, now = new Date().getFullYear()) {
    load();
    const links = [], notes = [], add = (id) => { const s = SITES[id]; links.push({ id, label: s.label() }); };
    const dep = where?.dep, site = dep && sites[dep], depLink = () => { if (site) links.push({ id: `dep:${dep}`, label: tr("Archives : {0}", depName(dep)) }); };
    const y1 = from ?? to, y2 = to ?? from;
    if (where && !dep) {
      if (where.algeria && (y1 == null || (y2 >= 1830 && y1 <= 1962))) { if (y1 == null || y1 <= 1918) add('anom'); add('nantes'); return { status: 'abroad', advice: tr("L'état civil européen d'Algérie (à partir de 1830) est aux Archives nationales d'outre-mer, en partie en ligne. Les actes récents se demandent à Nantes."), notes, links }; }
      if (y2 == null || y2 >= 1850) add('nantes');
      return { status: 'abroad', advice: tr("Lieu hors de France ({0}) : l'acte est dans les archives de ce pays. Pour une personne française, un double peut exister au service central d'état civil de Nantes.", where.country), notes, links };
    }
    if (y1 != null && y2 < 1539) return { status: 'none', advice: tr("Avant 1539, les curés ne tenaient presque jamais de registres : il n'existe sans doute pas d'acte. Restent les archives de notaires et de seigneuries."), notes, links };
    if (kind === 'death' && y2 != null && y2 >= 1970) add('matchid');
    // Règles propres à certains territoires
    if (dep === '75' && (y1 == null || y1 < 1860)) notes.push(tr("L'état civil de Paris d'avant 1860 a brûlé en 1871 : seule une partie a été reconstituée."));
    if (['67', '68', '57'].includes(dep) && (y1 == null || (y2 >= 1871 && y1 <= 1918))) notes.push(tr("De 1871 à 1918, les actes y sont souvent en allemand."));
    if (['73', '74', '06'].includes(dep) && y1 != null && y1 < 1860 && y2 >= 1793) notes.push(tr("Ce territoire n'est entièrement français que depuis 1860 : avant, les registres ont souvent été tenus par les curés."));
    if (/^97/.test(dep || '') && (y1 == null || y1 <= 1907)) add('anom');

    if (y1 == null || y2 - y1 > 40) {
      depLink();
      return { status: 'unknown', advice: where ? tr("Date inconnue : commencez par les tables décennales, qui listent les actes de chaque commune par périodes de dix ans depuis 1792.") : tr("Il faut un lieu ou une date pour orienter la recherche."), notes, links };
    }
    if (!where) {
      const advice = kind === 'birth' ? tr("Lieu inconnu ou à préciser (ajoutez le département) : l'acte de mariage indique en général le lieu de naissance.")
        : kind === 'marriage' ? tr("Lieu inconnu ou à préciser (ajoutez le département) : le mariage avait souvent lieu dans la commune de l'épouse.")
          : tr("Lieu inconnu ou à préciser (ajoutez le département) : cherchez là où vivaient le conjoint ou les enfants. Depuis 1945, le décès est noté en marge de l'acte de naissance.");
      return { status: 'unknown', advice, notes, links };
    }
    depLink();
    if (y2 > now - 76) {                                     // registre clos depuis moins de 75 ans pleins
      const advice = kind === 'death' ? tr("Acte récent : demandez une copie à la mairie du lieu de décès. Un acte de décès peut être demandé par tout le monde.")
        : tr("Moins de 75 ans : l'acte n'est pas encore public. Seuls la personne, ses ascendants, ses descendants ou son conjoint peuvent en demander une copie intégrale à la mairie.");
      return { status: 'recent', advice, notes, links: kind === 'death' ? links : [] };
    }
    if (y2 > now - 101) return { status: 'partial', advice: tr("L'acte est public, mais il n'est pas toujours en ligne à cette période : regardez sur le site des archives, sinon demandez à la mairie."), notes, links };
    if (y1 >= 1793) return { status: 'online', advice: tr("Registre d'état civil : il est très probablement en ligne, gratuitement, à la commune et à l'année."), notes, links };
    const change = y2 >= 1792 ? tr("Jusqu'en septembre 1792, cherchez dans les registres paroissiaux ; ensuite, dans l'état civil.") : null;
    if (change) notes.unshift(change);
    const parish = kind === 'birth' ? tr("Cherchez un acte de baptême dans les registres de la paroisse") : kind === 'marriage' ? tr("Cherchez un mariage religieux dans les registres de la paroisse") : tr("Cherchez un acte de sépulture dans les registres de la paroisse");
    if (y1 >= 1668) return { status: 'online', advice: tr("{0} : ils sont le plus souvent en ligne à cette période.", parish), notes, links };
    return { status: 'old', advice: tr("{0}, mais peu de paroisses ont gardé des registres aussi anciens.", parish), notes, links };
  }

  /** Autres registres utiles dans le même département : service militaire et recensements. */
  function extras(p, where) {
    load();
    const site = where?.dep && sites[where.dep], b = yearOf(p.birth_from ?? p.birth_to), d = yearOf(p.death_to ?? p.death_from), out = [];
    if (!site || b == null) return out;
    if (p.gender === 'M' && site.military && b >= 1847 && b <= 1901 && (d == null || d >= b + 20)) out.push(tr("Registre matricule militaire, classe {0} : parcours, adresses, description physique.", b + 20));
    if (site.census && b <= 1936 && (d == null || d >= 1836)) out.push(tr("Recensements de 1836 à 1936, tous les cinq ans : toute la famille, maison par maison."));
    return out;
  }

  const urlOf = (id) => { load(); const m = /^dep:(\w{2,3})$/.exec(String(id)); return m ? (Object.hasOwn(sites, m[1]) ? sites[m[1]].url : null) : Object.hasOwn(SITES, id) ? SITES[id].url : null; };
  return { locate, advise, extras, urlOf, depName };
}

// ─── Actes manquants ────────────────────────────────────────────────────────
const TYPES = { birth: ['birth', 'baptism', 'christening', 'birth-registration'], marriage: ['marriage'], death: ['death', 'burial', 'cremation', 'death-registration'] };
const ACTS = { birth: ['birth', 'baptism'], marriage: ['marriage', 'contract'], death: ['death', 'burial'] };
const WORDS = { birth: /naissance|bapt[eê]me|birth|baptism/i, marriage: /mariage|marriage/i, death: /d[ée]c[èe]s|s[ée]pulture|inhumation|death|burial/i };
const kindIn = (list, v) => Object.keys(list).find((k) => list[k].includes(v));

function createActSearch(db, gen, guide) {
  /** Ce qui est déjà prouvé : « birth:<id> », « death:<id> », « marriage:<id union> » ; `cited` : une source générale sur la fiche. */
  function proofs() {
    const done = new Set(), cited = new Set(), unionsOf = new Map();
    for (const u of db.prepare('SELECT id, a_id, b_id FROM unions').all()) for (const [p, o] of [[u.a_id, u.b_id], [u.b_id, u.a_id]]) { if (!unionsOf.has(p)) unionsOf.set(p, []); unionsOf.get(p).push({ id: u.id, other: o }); }
    // Un acte de mariage lié à une personne vaut pour son union avec l'autre personne citée, ou pour la seule union connue.
    const marry = (person, others) => { const list = unionsOf.get(person) || [], hit = list.filter((u) => others.includes(u.other)); for (const u of hit.length ? hit : list.length === 1 ? list : []) done.add(`marriage:${u.id}`); };
    const mark = (kind, person, others = []) => { if (kind === 'marriage') marry(person, others); else if (kind) done.add(`${kind}:${person}`); };

    const mains = new Map();
    for (const r of db.prepare('SELECT a.file_id, a.type, ap.person_id FROM acts a JOIN act_people ap ON ap.file_id = a.file_id AND ap.main = 1 WHERE a.type IS NOT NULL').all()) { if (!mains.has(r.file_id)) mains.set(r.file_id, { type: r.type, ids: [] }); mains.get(r.file_id).ids.push(r.person_id); }
    for (const { type, ids } of mains.values()) for (const id of ids) mark(kindIn(ACTS, type), id, ids);
    const guests = db.prepare('SELECT person_id FROM event_people WHERE event_id = ?').pluck();
    for (const e of db.prepare(`SELECT e.id, e.type, e.person_id FROM events e WHERE e.id IN (SELECT target_id FROM citations WHERE target_type = 'event') OR e.id IN (SELECT target_id FROM documents WHERE target_type = 'event')`).all()) mark(kindIn(TYPES, e.type), e.person_id, guests.all(e.id));
    for (const t of ['citations', 'documents']) for (const id of db.prepare(`SELECT DISTINCT target_id FROM ${t} WHERE target_type = 'union'`).pluck().all()) done.add(`marriage:${id}`);
    const general = [
      ...db.prepare("SELECT c.target_id AS id, s.title || ' ' || COALESCE(c.page, '') || ' ' || COALESCE(c.note, '') AS text FROM citations c JOIN sources s ON s.id = c.source_id WHERE c.target_type = 'person'").all(),
      ...db.prepare("SELECT target_id AS id, label AS text FROM documents WHERE target_type = 'person'").all(),
    ];
    for (const g of general) {
      const kinds = Object.keys(WORDS).filter((k) => WORDS[k].test(g.text));
      if (!kinds.length) cited.add(g.id);
      for (const k of kinds) mark(k, g.id);
    }
    return { done, cited };
  }

  const PERSON = `SELECT p.id, p.name, p.gender, p.living, p.private, p.dead_end, p.research_done, p.birth_date, p.birth_from, p.birth_to, p.death_date, p.death_from, p.death_to, bp.name AS birth_place, dp.name AS death_place
    FROM people p LEFT JOIN places bp ON bp.id = p.birth_place_id LEFT JOIN places dp ON dp.id = p.death_place_id`;
  const UNION = `SELECT u.id, u.a_id, u.b_id, u.start_date, u.start_from, u.start_to, pl.name AS place, a.name AS a_name, b.name AS b_name FROM unions u
    JOIN people a ON a.id = u.a_id JOIN people b ON b.id = u.b_id LEFT JOIN places pl ON pl.id = u.place_id WHERE u.kind = 'marriage'`;

  function item(kind, id, date, from, to, place, extra = {}) {
    const where = guide.locate(place), a = guide.advise(kind, yearOf(from ?? to), yearOf(to ?? from), where);
    return { key: `${kind}:${id}`, kind, date: date || null, place: place || null, dep: where?.dep || null, depName: where?.dep ? guide.depName(where.dep) : null, ...a, ...extra };
  }
  const missing = (p, unions, { done, cited }, living) => {
    const out = [], maybe = cited.has(p.id);
    if (!done.has(`birth:${p.id}`)) out.push(item('birth', p.id, p.birth_date, p.birth_from, p.birth_to, p.birth_place, { maybe }));
    for (const u of unions) if (!done.has(`marriage:${u.id}`)) out.push(item('marriage', u.id, u.start_date, u.start_from, u.start_to, u.place, { maybe, partner: u.a_id === p.id ? u.b_name : u.a_name }));
    if (living !== 'living' && !done.has(`death:${p.id}`)) out.push(item('death', p.id, p.death_date, p.death_from, p.death_to, p.death_place, { maybe }));
    return out;
  };

  /** Actes à trouver pour une personne, et autres registres utiles. */
  function forPerson(id) {
    const p = db.prepare(`${PERSON} WHERE p.id = ?`).get(id);
    if (!p) throw new Error(tr("Personne introuvable"));
    const unions = db.prepare(`${UNION} AND (u.a_id = @id OR u.b_id = @id) ORDER BY u.start_from`).all({ id });
    return { items: missing(p, unions, proofs(), gen.livingStatus(p, new Date().getFullYear())), extras: guide.extras(p, guide.locate(p.birth_place)) };
  }

  /** Tout l'arbre, par département : seulement les actes qu'on a une chance de trouver, avec un lieu situé en France. */
  function byDepartment() {
    const found = proofs(), now = new Date().getFullYear(), unions = db.prepare(UNION).all(), deps = new Map(), hidden = new Set();
    let skipped = 0;
    const push = (it, personId, name) => {
      if (it.maybe) { skipped++; return; }
      if (!it.dep || !['online', 'partial', 'old'].includes(it.status)) return;
      if (!deps.has(it.dep)) deps.set(it.dep, { code: it.dep, name: it.depName, link: it.links.find((l) => l.id.startsWith('dep:')) || null, items: [] });
      deps.get(it.dep).items.push({ key: it.key, kind: it.kind, status: it.status, date: it.date, place: it.place, personId, name });
    };
    for (const p of db.prepare(PERSON).all()) {
      if (p.private || p.research_done || p.dead_end) { hidden.add(p.id); continue; }
      const living = gen.livingStatus(p, now);
      if (living === 'living') continue;
      for (const it of missing(p, [], found, living)) push(it, p.id, p.name);
    }
    for (const u of unions) if (!found.done.has(`marriage:${u.id}`) && !hidden.has(u.a_id) && !hidden.has(u.b_id)) push(item('marriage', u.id, u.start_date, u.start_from, u.start_to, u.place, { maybe: found.cited.has(u.a_id) || found.cited.has(u.b_id) }), u.a_id, `${u.a_name} & ${u.b_name}`);
    const list = [...deps.values()].sort((a, b) => b.items.length - a.items.length || a.code.localeCompare(b.code));
    for (const d of list) d.items.sort((a, b) => String(a.place).localeCompare(String(b.place), 'fr') || a.name.localeCompare(b.name, 'fr'));
    return { departments: list, total: list.reduce((n, d) => n + d.items.length, 0), skipped };
  }
  return { forPerson, byDepartment, proofs };
}

module.exports = { createArchiveGuide, createActSearch };
