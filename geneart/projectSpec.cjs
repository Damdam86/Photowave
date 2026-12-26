// Spécification geneart-project v1 : validation stricte et conversion en cases d'affiche.
// ⚠ Ce fichier existe en deux exemplaires (ici, et worker/bridge-spec.mjs dans le dépôt GeneArt).
// Les deux sont vérifiés par les MÊMES exemples (docs/geneart-project/v1/examples) : gardez-les synchronisés.

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const SHA256 = /^[a-f0-9]{64}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const SEX = ['M', 'F', 'U'];
const PARENT_KINDS = ['biological', 'adoptive', 'foster', 'other'];
const UNION_KINDS = ['marriage', 'partnership', 'pacs', 'other'];
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const PAPERS = ['A4', 'A3', 'A2'];
const LIMITS = { people: 5000, parents: 10000, unions: 5000, media: 300, mediaBytes: 8388608, parentsPerChild: 4, maxErrors: 20 };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** Valide un projet. Retourne { ok, errors:[{path,message}] } (20 erreurs au plus). */
function validateProject(project) {
  const errors = [];
  const err = (path, message) => { if (errors.length < LIMITS.maxErrors) errors.push({ path, message }); };
  const keys = (o, allowed, path) => { for (const k of Object.keys(o)) if (!allowed.includes(k)) err(`${path}.${k}`, 'Champ non prévu par la spécification'); };
  const str = (v, path, max, { required = false } = {}) => {
    if (v === undefined) { if (required) err(path, 'Champ obligatoire'); return; }
    if (typeof v !== 'string' || (required && !v.trim())) return err(path, 'Texte attendu');
    if (v.length > max) return err(path, `Trop long (${max} caractères au plus)`);
    if (CONTROL.test(v)) err(path, 'Caractères de contrôle interdits');
  };
  const id = (v, path) => { if (typeof v !== 'string' || !ID.test(v)) err(path, 'Identifiant invalide (lettres, chiffres, - et _ ; 64 caractères au plus)'); };

  if (!isObj(project)) return { ok: false, errors: [{ path: '$', message: 'Objet JSON attendu' }] };
  keys(project, ['format', 'version', 'source', 'title', 'root', 'options', 'people', 'parents', 'unions', 'media'], '$');
  if (project.format !== 'geneart-project') err('$.format', 'Doit valoir « geneart-project »');
  if (project.version !== 1) err('$.version', 'Version non prise en charge (1 attendu)');
  str(project.title, '$.title', 80, { required: true });
  id(project.root, '$.root');

  if (project.source !== undefined) {
    if (!isObj(project.source)) err('$.source', 'Objet attendu');
    else { keys(project.source, ['app', 'version'], '$.source'); str(project.source.app, '$.source.app', 60); str(project.source.version, '$.source.version', 30); }
  }
  if (project.options !== undefined) {
    const o = project.options;
    if (!isObj(o)) err('$.options', 'Objet attendu');
    else {
      keys(o, ['product', 'model', 'generations', 'paper'], '$.options');
      if (o.product !== undefined && o.product !== 'poster-tree') err('$.options.product', 'Produit inconnu');
      if (o.model !== undefined && !(typeof o.model === 'string' && /^[a-z0-9-]{1,40}$/.test(o.model))) err('$.options.model', 'Modèle invalide');
      if (o.generations !== undefined && !isInt(o.generations, 2, 7)) err('$.options.generations', 'Entre 2 et 7');
      if (o.paper !== undefined && !PAPERS.includes(o.paper)) err('$.options.paper', 'Format inconnu');
    }
  }

  const people = Array.isArray(project.people) ? project.people : (err('$.people', 'Liste attendue'), []);
  if (people.length < 1) err('$.people', 'Au moins une personne');
  if (people.length > LIMITS.people) err('$.people', `${LIMITS.people} personnes au plus`);
  const ids = new Set();
  const personById = new Map();
  const event = (e, path) => {
    if (e === undefined) return;
    if (!isObj(e)) return err(path, 'Objet attendu');
    keys(e, ['year', 'text', 'place'], path);
    if (e.year !== undefined && !isInt(e.year, 1, 2999)) err(`${path}.year`, 'Année entre 1 et 2999');
    str(e.text, `${path}.text`, 64); str(e.place, `${path}.place`, 120);
  };
  people.slice(0, LIMITS.people).forEach((p, i) => {
    const path = `$.people[${i}]`;
    if (!isObj(p)) return err(path, 'Objet attendu');
    keys(p, ['id', 'given', 'surname', 'sex', 'birth', 'death', 'living', 'portrait'], path);
    id(p.id, `${path}.id`);
    if (typeof p.id === 'string') { if (ids.has(p.id)) err(`${path}.id`, 'Identifiant en double'); ids.add(p.id); personById.set(p.id, p); }
    str(p.given, `${path}.given`, 80); str(p.surname, `${path}.surname`, 80);
    if (p.sex !== undefined && !SEX.includes(p.sex)) err(`${path}.sex`, 'M, F ou U');
    event(p.birth, `${path}.birth`); event(p.death, `${path}.death`);
    if (p.living !== undefined && typeof p.living !== 'boolean') err(`${path}.living`, 'Booléen attendu');
    if (p.portrait !== undefined) id(p.portrait, `${path}.portrait`);
  });
  if (typeof project.root === 'string' && ID.test(project.root) && !ids.has(project.root)) err('$.root', 'La personne de départ est absente de la liste');

  // Filiation
  const parentsOf = new Map();
  const seenLinks = new Set();
  const links = project.parents === undefined ? [] : Array.isArray(project.parents) ? project.parents : (err('$.parents', 'Liste attendue'), []);
  if (links.length > LIMITS.parents) err('$.parents', `${LIMITS.parents} liens au plus`);
  links.slice(0, LIMITS.parents).forEach((l, i) => {
    const path = `$.parents[${i}]`;
    if (!isObj(l)) return err(path, 'Objet attendu');
    keys(l, ['child', 'parent', 'kind'], path);
    id(l.child, `${path}.child`); id(l.parent, `${path}.parent`);
    if (l.kind !== undefined && !PARENT_KINDS.includes(l.kind)) err(`${path}.kind`, 'Type de filiation inconnu');
    if (typeof l.child !== 'string' || typeof l.parent !== 'string') return;
    if (!ids.has(l.child) || !ids.has(l.parent)) return err(path, 'Personne inconnue');
    if (l.child === l.parent) return err(path, 'Une personne ne peut pas être son propre parent');
    const key = `${l.child}>${l.parent}`;
    if (seenLinks.has(key)) return err(path, 'Lien en double');
    seenLinks.add(key);
    if (!parentsOf.has(l.child)) parentsOf.set(l.child, []);
    parentsOf.get(l.child).push(l.parent);
    if (parentsOf.get(l.child).length > LIMITS.parentsPerChild) err(path, `Plus de ${LIMITS.parentsPerChild} parents pour une personne`);
  });
  // Cycles : personne ne peut être son propre ancêtre
  const state = new Map();
  const visit = (node) => {
    if (state.get(node) === 2) return false;
    if (state.get(node) === 1) return true;
    state.set(node, 1);
    for (const parent of parentsOf.get(node) || []) if (visit(parent)) return true;
    state.set(node, 2);
    return false;
  };
  for (const node of parentsOf.keys()) if (visit(node)) { err('$.parents', 'Cycle de filiation : une personne serait son propre ancêtre'); break; }

  // Unions
  const unions = project.unions === undefined ? [] : Array.isArray(project.unions) ? project.unions : (err('$.unions', 'Liste attendue'), []);
  if (unions.length > LIMITS.unions) err('$.unions', `${LIMITS.unions} unions au plus`);
  unions.slice(0, LIMITS.unions).forEach((u, i) => {
    const path = `$.unions[${i}]`;
    if (!isObj(u)) return err(path, 'Objet attendu');
    keys(u, ['a', 'b', 'kind', 'year'], path);
    id(u.a, `${path}.a`); id(u.b, `${path}.b`);
    if (u.kind !== undefined && !UNION_KINDS.includes(u.kind)) err(`${path}.kind`, "Type d'union inconnu");
    if (u.year !== undefined && !isInt(u.year, 1, 2999)) err(`${path}.year`, 'Année entre 1 et 2999');
    if (typeof u.a === 'string' && typeof u.b === 'string') {
      if (!ids.has(u.a) || !ids.has(u.b)) err(path, 'Personne inconnue');
      else if (u.a === u.b) err(path, 'Une personne ne peut pas être son propre conjoint');
    }
  });

  // Médias (portraits joints)
  const media = project.media === undefined ? [] : Array.isArray(project.media) ? project.media : (err('$.media', 'Liste attendue'), []);
  if (media.length > LIMITS.media) err('$.media', `${LIMITS.media} médias au plus`);
  const mediaIds = new Set(), mediaOwner = new Map();
  media.slice(0, LIMITS.media).forEach((m, i) => {
    const path = `$.media[${i}]`;
    if (!isObj(m)) return err(path, 'Objet attendu');
    keys(m, ['id', 'kind', 'person', 'mime', 'bytes', 'sha256', 'width', 'height'], path);
    id(m.id, `${path}.id`); id(m.person, `${path}.person`);
    if (typeof m.id === 'string') { if (mediaIds.has(m.id)) err(`${path}.id`, 'Identifiant en double'); mediaIds.add(m.id); }
    if (m.kind !== 'portrait') err(`${path}.kind`, 'Seuls les portraits sont pris en charge');
    if (!MIMES.includes(m.mime)) err(`${path}.mime`, 'JPEG, PNG ou WebP uniquement');
    if (!isInt(m.bytes, 1, LIMITS.mediaBytes)) err(`${path}.bytes`, 'Taille entre 1 octet et 8 Mo');
    if (typeof m.sha256 !== 'string' || !SHA256.test(m.sha256)) err(`${path}.sha256`, 'Empreinte SHA-256 en hexadécimal minuscule attendue');
    for (const dim of ['width', 'height']) if (m[dim] !== undefined && !isInt(m[dim], 1, 20000)) err(`${path}.${dim}`, 'Dimension invalide');
    if (typeof m.person === 'string') {
      if (!ids.has(m.person)) err(`${path}.person`, 'Personne inconnue');
      else if (mediaOwner.has(m.person)) err(path, 'Un seul portrait par personne');
      else mediaOwner.set(m.person, m.id);
    }
  });
  for (const [pid, p] of personById) {
    if (p.portrait !== undefined && mediaOwner.get(pid) !== p.portrait) err(`$.people[${[...personById.keys()].indexOf(pid)}].portrait`, 'Ce portrait ne correspond à aucun média de cette personne');
  }
  return { ok: errors.length === 0, errors };
}

// ─── Conversion en cases d'affiche ────────────────────────────────────────────
// Les affiches d'arbre numérotent leurs 127 cases en « tas » : case 0 = la personne de départ,
// père de la case i en 2i+1, mère en 2i+2.

const yearText = (event) => {
  if (!event) return '';
  if (Number.isInteger(event.year) && event.year >= 100) return String(event.year);
  const m = String(event.text || '').match(/(?:^|\D)(\d{3,4})(?=\D|$)/);
  return m ? m[1] : '';
};

const KIND_RANK = { biological: 0, adoptive: 1, foster: 2, other: 3 };

/** Père et mère d'une personne : biologiques d'abord ; le sexe place le père (M) et la mère (F). */
function pickParents(childId, links, personById) {
  const list = links.filter((l) => l.child === childId)
    .map((l, i) => ({ id: l.parent, rank: KIND_RANK[l.kind || 'biological'] ?? 3, i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i).slice(0, 2).map((x) => x.id);
  if (list.length === 2) {
    const [a, b] = list.map((x) => personById.get(x));
    if ((a.sex === 'F' && b.sex !== 'F') || (b.sex === 'M' && a.sex !== 'M')) return { father: list[1], mother: list[0] };
    return { father: list[0], mother: list[1] };
  }
  if (list.length === 1) return personById.get(list[0]).sex === 'F' ? { mother: list[0] } : { father: list[0] };
  return {};
}

/** Cases d'affiche (127) d'un projet valide : { generations, people:[{first,last,birth,death}] }. */
function posterSlots(project, { rootId = project.root, generations = project.options?.generations ?? 4 } = {}) {
  const g = Math.min(7, Math.max(2, Math.trunc(Number(generations)) || 4));
  const personById = new Map(project.people.map((p) => [p.id, p]));
  const links = project.parents || [];
  const people = Array.from({ length: 127 }, () => ({ first: '', last: '', birth: '', death: '' }));
  const limit = 2 ** g - 1;
  const visit = (pid, index, path) => {
    const p = personById.get(pid);
    if (!p || index >= limit || path.has(pid)) return;
    people[index] = { first: p.given || '', last: p.surname || '', birth: yearText(p.birth), death: yearText(p.death) };
    const next = new Set(path).add(pid);
    const { father, mother } = pickParents(pid, links, personById);
    if (father) visit(father, index * 2 + 1, next);
    if (mother) visit(mother, index * 2 + 2, next);
  };
  visit(rootId, 0, new Set());
  return { generations: g, people };
}

/** Nombre de cases remplies (pour l'aperçu avant envoi). */
const filledSlots = (slots) => slots.people.filter((p) => p.first || p.last).length;

module.exports = { validateProject, posterSlots, filledSlots, yearText, pickParents, LIMITS, MIMES, PAPERS };
