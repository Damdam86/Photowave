// Construit un projet geneart-project v1 à partir de la généalogie locale.
// Principe de minimisation : on n'envoie que ce qui sera imprimé (les ancêtres affichés), sans notes,
// sans événements, sans chemins de fichiers, sans identifiants internes (identifiants p1, p2… propres à cet envoi).
const { tr } = require('../i18n.cjs');
const { validateProject, posterSlots, filledSlots, pickParents, yearText } = require('./projectSpec.cjs');
const { portraitQuality } = require('./printQuality.cjs');
const { normalizeSex } = require('../genealogy.cjs');

const CURRENT_YEAR = () => new Date().getFullYear();
const LIVING_HORIZON = 110; // sans décès connu, une personne née il y a moins de 110 ans est considérée vivante

/** Personne vivante ou possiblement vivante (à protéger). */
function possiblyLiving(person, now = CURRENT_YEAR()) {
  if (person.living === 1) return true;
  if (person.living === 0 || person.death_date) return false;
  const year = person.birth_from ? Math.floor(person.birth_from / 10000) : null;
  return year != null && now - year < LIVING_HORIZON;
}

const yearFromRange = (from, to) => {
  const n = from ?? to;
  return n ? Math.floor(n / 10000) : null;
};

const initialOf = (s) => (s ? `${Array.from(s.trim())[0].toUpperCase()}.` : '');

/**
 * @param db   base SQLite (better-sqlite3)
 * @param gen  couche généalogie
 * @param opts { rootId, generations=4, livingNames:'full'|'initials', livingDates:boolean, includePlaces:boolean,
 *               withPortraits:boolean, model, paper, title }
 * @returns { project, localIds (p1->UUID), portraitPlan:[{mediaId, personId(local), face}], summary, warnings }
 */
function buildProject(db, gen, opts) {
  const {
    rootId, generations = 4, livingNames = 'full', livingDates = true, includePlaces = false,
    withPortraits = false, model, paper, title,
  } = opts || {};
  const root = gen.getPerson(rootId);
  if (!root) throw new Error(tr("Personne de départ introuvable"));
  const g = Math.min(7, Math.max(2, Math.trunc(Number(generations)) || 4));

  const parentRows = db.prepare('SELECT parent_id, child_id, kind FROM parent_child ORDER BY rowid');
  const all = parentRows.all();
  const byChild = new Map();
  for (const r of all) { if (!byChild.has(r.child_id)) byChild.set(r.child_id, []); byChild.get(r.child_id).push(r); }

  // 1. Ancêtres affichés : mêmes règles que la mise en case côté GeneArt (père/mère retenus, générations limitées).
  const people = new Map();         // uuid -> ligne personne
  const depth = new Map();
  const chosenLinks = [];           // { child, parent, kind } en uuid
  let missing = 0;
  const cache = new Map();
  const lookup = (id) => { if (!cache.has(id)) cache.set(id, gen.getPerson(id)); return cache.get(id); };
  const queue = [[root.id, 0]];
  depth.set(root.id, 0); people.set(root.id, lookup(root.id));
  while (queue.length) {
    const [id, level] = queue.shift();
    if (level >= g - 1) continue;
    const links = (byChild.get(id) || []).map((r) => ({ child: r.child_id, parent: r.parent_id, kind: r.kind }));
    const byId = new Map(links.map((l) => [l.parent, { id: l.parent, sex: normalizeSex(lookup(l.parent).gender) }]));
    const { father, mother } = pickParents(id, links, byId);
    const chosen = [father, mother].filter(Boolean);
    if (chosen.length < 2) missing += 2 - chosen.length;
    for (const parent of chosen) {
      const link = links.find((l) => l.parent === parent);
      chosenLinks.push({ child: id, parent, kind: link.kind });
      if (!depth.has(parent)) { depth.set(parent, level + 1); people.set(parent, lookup(parent)); queue.push([parent, level + 1]); }
    }
  }

  // 2. Identifiants propres à cet envoi
  const order = [...people.keys()];
  const local = new Map(order.map((uuid, i) => [uuid, `p${i + 1}`]));
  const now = CURRENT_YEAR();

  let livingCount = 0, undated = 0;
  const projectPeople = order.map((uuid) => {
    const p = people.get(uuid);
    const living = possiblyLiving(p, now);
    if (living) livingCount++;
    const sex = normalizeSex(p.gender);
    let given = p.given || (p.name ? p.name.split(/\s+/)[0] : '') || '';
    let surname = p.surname || '';
    if (living && livingNames === 'initials') given = initialOf(given);
    const out = { id: local.get(uuid) };
    if (given) out.given = given;
    if (surname) out.surname = surname;
    if (sex !== 'U') out.sex = sex;
    const showDates = !living || livingDates;
    const event = (from, to, text, place) => {
      const e = {};
      const y = yearFromRange(from, to) ?? (yearText({ text }) ? Number(yearText({ text })) : null);
      if (y) e.year = y;
      if (text && !living) e.text = String(text).slice(0, 64);      // texte détaillé seulement pour les personnes décédées
      if (includePlaces && place && !living) e.place = String(place).slice(0, 120);
      return Object.keys(e).length ? e : null;
    };
    if (showDates) {
      const b = event(p.birth_from, p.birth_to, p.birth_date, p.birth_place);
      const d = event(p.death_from, p.death_to, p.death_date, p.death_place);
      if (b) out.birth = b; else undated++;
      if (d) out.death = d;
    }
    if (living) out.living = true; else if (p.living === 0 || p.death_date) out.living = false;
    return out;
  });

  const project = {
    format: 'geneart-project', version: 1,
    source: { app: 'PhotoWave Nexus', version: opts.appVersion || '0.3.0' },
    title: String(title || tr("Famille {0}", root.surname || root.name)).slice(0, 80),
    root: local.get(root.id),
    options: { product: 'poster-tree', generations: g, ...(model ? { model } : {}), ...(paper ? { paper } : {}) },
    people: projectPeople,
    parents: chosenLinks.map((l) => ({ child: local.get(l.child), parent: local.get(l.parent), kind: l.kind || 'biological' })),
    unions: [],
  };

  // 3. Unions entre personnes retenues
  for (const u of db.prepare('SELECT a_id, b_id, kind, start_from FROM unions').all()) {
    if (!people.has(u.a_id) || !people.has(u.b_id)) continue;
    const kind = ['marriage', 'partnership', 'pacs', 'other'].includes(u.kind) ? u.kind : 'other';
    const year = u.start_from ? Math.floor(u.start_from / 10000) : null;
    const union = { a: local.get(u.a_id), b: local.get(u.b_id), kind };
    if (year && !(possiblyLiving(people.get(u.a_id), now) && !livingDates)) union.year = year;
    project.unions.push(union);
  }
  if (!project.unions.length) delete project.unions;
  if (!project.parents.length) delete project.parents;

  // 4. Portraits possibles (meilleur visage confirmé de chaque personne retenue)
  const portraitPlan = [];
  if (withPortraits) {
    const bestFace = db.prepare(`SELECT f.id, f.file_id, f.x, f.y, f.w, f.h, f.quality, a.path, a.width, a.height, a.name
      FROM faces f JOIN afiles a ON a.id = f.file_id
      WHERE f.person_id = ? AND f.status = 'confirmed' ORDER BY f.quality DESC, f.w * a.width DESC LIMIT 1`);
    order.forEach((uuid, i) => {
      const face = bestFace.get(uuid);
      if (!face) return;
      const sourcePx = Math.round(face.w * (face.width || 0));
      portraitPlan.push({ mediaId: `m${i + 1}`, person: local.get(uuid), face, sourcePx, quality: portraitQuality(sourcePx, 40) });
    });
  }

  const check = validateProject(project);
  if (!check.ok) throw new Error(tr("Projet invalide : {0} — {1}", check.errors[0].path, check.errors[0].message));

  const slots = posterSlots(project);
  const filled = filledSlots(slots);
  const warnings = [];
  if (!project.parents) warnings.push(tr("La personne de départ n'a aucun parent connu : l'affiche ne contiendra qu'elle."));
  if (missing > 0 && project.parents) warnings.push(tr("{0} ancêtre(s) manquant(s) : leurs cases resteront vides (ou masquées).", missing));
  if (undated > 0) warnings.push(tr("{0} personne(s) sans date de naissance.", undated));
  if (livingCount > 0) warnings.push(tr("{0} personne(s) vivante(s) ou possiblement vivante(s) seront incluses{1}.", livingCount, livingNames === 'initials' ? tr(" (prénoms réduits à l’initiale)") : ''));
  const lowPortraits = portraitPlan.filter((p) => p.quality.level === 'low').length;
  if (lowPortraits) warnings.push(tr("{0} portrait(s) de faible définition (sous 150 dpi à 4 cm).", lowPortraits));

  return {
    project, localIds: new Map([...local].map(([uuid, id]) => [id, uuid])), portraitPlan,
    summary: {
      people: project.people.length, slotsFilled: filled, slotsTotal: 2 ** g - 1, generations: g, missingAncestors: missing,
      living: livingCount, undated, portraits: portraitPlan.length, lowPortraits, unions: project.unions?.length ?? 0,
    },
    warnings,
  };
}

module.exports = { buildProject, possiblyLiving };
