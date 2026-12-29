// Suggestion de lieux : liste officielle des communes de France (actuelles et anciennes communes fusionnées) embarquée,
// plus quelques pays, plus les lieux déjà saisis par l'utilisateur. Tout est local : aucun réseau, rien n'est envoyé.
// Les lieux s'écrivent « Commune, Département, Pays » (du plus précis au plus large), ce qui alimente l'index des lieux.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const COUNTRIES = [
  'Afghanistan', 'Afrique du Sud', 'Albanie', 'Algérie', 'Allemagne', 'Andorre', 'Angleterre', 'Argentine', 'Arménie', 'Australie', 'Autriche',
  'Belgique', 'Brésil', 'Bulgarie', 'Cambodge', 'Cameroun', 'Canada', 'Chili', 'Chine', 'Colombie', "Côte d'Ivoire", 'Croatie', 'Cuba', 'Danemark',
  'Écosse', 'Égypte', 'Espagne', 'Estonie', 'États-Unis', 'Finlande', 'France', 'Grèce', 'Haïti', 'Hongrie', 'Inde', 'Irlande', 'Israël', 'Italie',
  'Laos', 'Lettonie', 'Liban', 'Lituanie', 'Luxembourg', 'Madagascar', 'Mali', 'Maroc', 'Mexique', 'Monaco', 'Norvège', 'Pays-Bas', 'Pays de Galles',
  'Pologne', 'Portugal', 'Roumanie', 'Royaume-Uni', 'Russie', 'Sénégal', 'Serbie', 'Slovaquie', 'Slovénie', 'Suède', 'Suisse', 'Syrie', 'Tchéquie',
  'Tunisie', 'Turquie', 'Ukraine', 'Vietnam',
];

/** Minuscules, sans accents, tirets et apostrophes comme des espaces, « st » / « ste » comme « saint » / « sainte ». */
function norm(s) {
  const t = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’_.]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint');
}

const KIND_HINT = { 1: 'ancienne commune', 2: 'ancienne commune', 3: 'arrondissement' };

function load(file = path.join(__dirname, 'data', 'communes.json.gz')) {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  const entries = [];
  for (const [nom, depIdx, cp, pop, kind, parent] of data.rows) {
    const [depCode, depNom] = data.deps[depIdx];
    entries.push({ n: norm(nom), nom, depCode, depNom, dn: norm(depNom), cp, pop, kind, parent, label: `${nom}, ${depNom}, France` });
  }
  for (const [depCode, depNom] of data.deps) entries.push({ n: norm(depNom), nom: depNom, depCode, depNom, dn: norm(depNom), cp: '', pop: 0, kind: 9, parent: '', label: `${depNom}, France` });
  for (const c of COUNTRIES) entries.push({ n: norm(c), nom: c, depCode: '', depNom: '', dn: '', cp: '', pop: 0, kind: 10, parent: '', label: c });
  return { entries, source: data.source };
}

function createGazetteer(file) {
  let cache = null;
  const get = () => (cache ??= load(file));

  /**
   * @param query   ce que l'utilisateur a tapé : « mâc », « st denis, 93 », « cluny saône », « 71000 »
   * @param known   lieux déjà saisis dans l'arbre (chaînes) : proposés en premier, tels qu'écrits
   * @returns [{ label, name, department, postalCode, hint, source: 'arbre'|'officiel' }]
   */
  function suggest(query, { known = [], limit = 8 } = {}) {
    const raw = String(query || '').slice(0, 120);
    const parts = raw.split(',').map((s) => s.trim());
    const q = norm(parts[0]);
    const depQ = parts.length > 1 ? norm(parts.slice(1).join(' ')) : '';
    if (q.length < 2 && !/^\d{2,5}$/.test(q)) return [];
    const res = run(raw, q, depQ, known, limit);
    // « cluny saône » (département tapé sans virgule) : on essaie de couper le texte en « commune » + « département ».
    if (res.filter((r) => r.source === 'officiel').length === 0 && parts.length === 1) {
      const w = q.split(' ');
      for (let i = w.length - 1; i >= 1; i--) {
        const r = run(raw, w.slice(0, i).join(' '), w.slice(i).join(' '), known, limit);
        if (r.some((x) => x.source === 'officiel')) return r;
      }
    }
    return res;
  }

  function run(raw, q, depQ, known, limit) {
    const out = [];
    const seen = new Set();
    const push = (r) => { if (!seen.has(r.label)) { seen.add(r.label); out.push(r); } };

    // 1. Les lieux de l'arbre : ce que l'utilisateur a déjà écrit passe avant tout (même graphie, pas de doublon).
    const nq = norm(raw);
    for (const k of known) if (norm(k).startsWith(nq) || norm(k).split(' ').some((w) => w.startsWith(nq))) push({ label: k, name: k.split(',')[0].trim(), department: '', postalCode: '', hint: 'déjà dans votre arbre', source: 'arbre' });
    const fromTree = out.length;

    // 2. La liste officielle.
    const numeric = /^\d{2,5}$/.test(q);
    const scored = [];
    for (const e of get().entries) {
      let rank = -1;
      if (numeric) { if (e.cp && e.cp.startsWith(q)) rank = 1; else if (e.depCode === q && e.kind === 9) rank = 0; }
      else if (e.n === q) rank = 0;
      else if (e.n.startsWith(q)) rank = 1;
      else if (e.n.includes(' ' + q)) rank = 2;
      else if (q.length >= 4 && e.n.includes(q)) rank = 3;
      if (rank < 0) continue;
      if (depQ && !(e.dn.startsWith(depQ) || e.dn.includes(' ' + depQ) || e.depCode === depQ.toUpperCase())) continue;
      scored.push([rank, e.kind === 0 || e.kind === 9 || e.kind === 10 ? 0 : e.kind === 3 ? 1 : 2, -(e.kind === 10 ? 500000 : e.pop), e.nom.length, e]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    for (const [, , , , e] of scored) {
      if (out.length >= limit + fromTree) break;
      const hint = e.kind === 9 ? 'département' : e.kind === 10 ? 'pays' : [e.cp, KIND_HINT[e.kind] && (e.parent ? `${KIND_HINT[e.kind]}, aujourd'hui dans ${e.parent}` : KIND_HINT[e.kind])].filter(Boolean).join(' · ');
      push({ label: e.label, name: e.nom, department: e.depNom, postalCode: e.cp, hint, source: 'officiel' });
    }
    return out.slice(0, limit);
  }

  return { suggest, entries: () => get().entries, source: () => get().source, size: () => get().entries.length };
}

module.exports = { createGazetteer, norm, COUNTRIES };
