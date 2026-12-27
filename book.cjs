// Livre de famille : un document soigné (couverture, introduction, tableau des ancêtres, un chapitre par génération avec, pour chaque
// personne, portrait, état civil, récit rédigé à partir des données, sources et photos, puis index des noms et sources citées).
// Le texte est TOUJOURS fabriqué à partir des faits de l'arbre : rien n'est inventé. Tout ce qui est saisi est échappé dans la page.

const { tr } = require('./i18n.cjs');
const { ordinal } = require('./reports.cjs');

const MAX_PEOPLE = 800;
const MAX_PHOTOS_PER_PERSON = 3;
const MAX_PHOTOS_TOTAL = 250;
const yearOf = (v) => (v == null ? null : Math.floor(v / 10000));

function createBook(gen, db, reports, { portraitOf = () => null, photosOf = () => [] } = {}) {
  /** Qui figure dans le livre, dans quel ordre, avec quel numéro. */
  function plan(personId, { mode, generations }) {
    const root = gen.getPerson(personId);
    if (!root) throw new Error(tr("Personne introuvable"));
    const max = Math.min(12, Math.max(1, Math.trunc(Number(generations)) || 5));
    const entries = [];
    if (mode === 'descendants') {
      const walk = (p, num, depth, path) => {
        if (entries.length >= MAX_PEOPLE || path.has(p.id)) return;
        entries.push({ id: p.id, num: num.join('.'), depth });
        if (depth + 1 >= max) return;
        let i = 0;
        const next = new Set(path).add(p.id);
        for (const cid of reports.childIdsOf(p.id)) { const c = gen.getPerson(cid); if (c) walk(c, [...num, ++i], depth + 1, next); }
      };
      walk(root, [1], 0, new Set());
    } else {
      const visit = (p, sosa, depth, path) => {
        if (depth >= max || entries.length >= MAX_PEOPLE || path.has(p.id)) return;
        entries.push({ id: p.id, num: String(sosa), depth, sosa });
        const { father, mother } = reports.parentsOf(p.id);
        const next = new Set(path).add(p.id);
        if (father) visit(father, sosa * 2, depth + 1, next);
        if (mother) visit(mother, sosa * 2 + 1, depth + 1, next);
      };
      visit(root, 1, 0, new Set());
    }
    return { root, entries, truncated: entries.length >= MAX_PEOPLE };
  }

  const years = (p) => {
    const b = yearOf(p.birth_from ?? p.birth_to), d = yearOf(p.death_to ?? p.death_from);
    if (b == null && d == null) return '';
    return `${b ?? '?'} – ${d ?? ''}`.trim();
  };

  /** @returns le contenu complet du livre (données seulement ; mise en page : generationsBook.cjs en PDF, docx.cjs en Word). */
  function buildBook(personId, { mode = 'ascendants', generations = 5, hideLiving = false, title = '', author = '', photos = true } = {}) {
    const { root, entries, truncated } = plan(personId, { mode, generations });
    let photoBudget = MAX_PHOTOS_TOTAL;
    const citedSources = new Map();
    const people = [];
    for (const e of entries) {
      const p = gen.getPerson(e.id);
      const hidden = hideLiving && reports.isLiving(p);
      const sheet = reports.personSheet(e.id, { hideLiving });
      const bio = reports.biography(e.id, { hideLiving });
      const facts = ((sheet.blocks.find((b) => b.kind === 'kv' && b.title === tr("État civil")) || {}).rows || []).filter(([k]) => k !== tr("Sexe")).slice(0, 12);
      const text = (bio.blocks.find((b) => b.title === tr("Biographie")) || {}).text || '';
      const notes = (bio.blocks.find((b) => b.title === tr("Notes")) || {}).text || '';
      const sources = (bio.blocks.find((b) => b.title === tr("Sources")) || {}).items || [];
      for (const s of sources) citedSources.set(s, (citedSources.get(s) || 0) + 1);
      let portrait = null, gallery = [];
      if (photos && !hidden) {
        portrait = portraitOf(e.id) || null;
        const want = Math.min(MAX_PHOTOS_PER_PERSON, photoBudget);
        if (want > 0) { gallery = photosOf(e.id, want); photoBudget -= gallery.length; }
      }
      people.push({ ...e, name: hidden ? tr("Personne vivante") : p.name, years: hidden ? '' : years(p), facts: facts.filter(([, v]) => v), paragraphs: text.split(/\n{2,}/).filter(Boolean), notes, sources, portrait, gallery });
    }
    const dated = people.map((x) => parseInt(x.years, 10)).filter(Number.isFinite);
    const depthCount = new Set(people.map((x) => x.depth)).size;
    const name = hideLiving && reports.isLiving(root) ? tr("Personne vivante") : root.name;
    return {
      title: title.trim() || (mode === 'descendants' ? tr("Les descendants de {0}", name) : tr("Livre de famille de {0}", name)),
      subtitle: mode === 'descendants' ? tr("Livre de descendance") : tr("Livre d'ascendance"),
      author: author.trim(), mode, rootName: name, cover: photos && !(hideLiving && reports.isLiving(root)) ? (people[0] && people[0].portrait) : null,
      stats: { people: people.length, generations: depthCount, from: dated.length ? Math.min(...dated) : null, to: dated.length ? Math.max(...dated) : null, photos: MAX_PHOTOS_TOTAL - photoBudget + people.filter((x) => x.portrait).length, truncated },
      people,
      sources: [...citedSources.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([label, n]) => ({ label, n })),
    };
  }
  return { buildBook, plan };
}

const genTitle = (g, desc = false) => (desc
  ? [tr("La personne de départ"), tr("Les enfants"), tr("Les petits-enfants"), tr("Les arrière-petits-enfants")]
  : [tr("La personne de départ"), tr("Les parents"), tr("Les grands-parents"), tr("Les arrière-grands-parents"), tr("Les arrière-arrière-grands-parents")])[g] || tr("{0} génération", ordinal(g + 1));

// Textes communs au livre PDF et au livre Word.
const introTexts = (book) => {
  const s = book.stats, desc = book.mode === 'descendants';
  const span = s.from && s.to ? tr(", de {0} à {1}", s.from, s.to) : '';
  return [
    desc ? tr("Ce livre rassemble {0} personne{1} sur {2} génération{3}{4}, descendant{5} de {6}.", s.people, s.people > 1 ? 's' : '', s.generations, s.generations > 1 ? 's' : '', span, s.people > 1 ? 's' : '', book.rootName)
      : tr("Ce livre rassemble {0} personne{1} sur {2} génération{3}{4}, en remontant à partir de {5}.", s.people, s.people > 1 ? 's' : '', s.generations, s.generations > 1 ? 's' : '', span, book.rootName),
    desc ? tr("Les personnes sont numérotées selon la méthode d'Aboville : 1 est la personne de départ, 1.2 son deuxième enfant, 1.2.1 le premier enfant de celui-ci, et ainsi de suite.")
      : tr("Les ancêtres sont numérotés selon la méthode Sosa-Stradonitz : 1 est la personne de départ, son père porte le numéro 2 et sa mère le numéro 3 ; le père d’une personne de numéro n porte le numéro 2n, sa mère 2n+1."),
    tr("Chaque fiche est rédigée à partir des seules informations enregistrées dans l'arbre généalogique : une date, un lieu ou un lien de parenté qui n'y figure pas n'apparaît pas dans le texte. Les sources sont indiquées lorsqu'elles ont été saisies."),
  ];
};
const truncatedText = () => tr("Ce livre a été limité à 800 personnes : choisissez moins de générations pour tout y retrouver.");
const legalText = (date) => tr("Livre établi le {0} avec PhotoWave Nexus à partir de l'arbre généalogique de son auteur. Les informations proviennent des recherches de l'auteur et peuvent contenir des erreurs ; vérifiez-les dans les sources citées avant de les reprendre.", date);

module.exports = { createBook, introTexts, truncatedText, legalText, genTitle, MAX_PEOPLE };
