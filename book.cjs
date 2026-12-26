// Livre de famille : un document soigné (couverture, introduction, tableau des ancêtres, un chapitre par génération avec, pour chaque
// personne, portrait, état civil, récit rédigé à partir des données, sources et photos, puis index des noms et sources citées).
// Le texte est TOUJOURS fabriqué à partir des faits de l'arbre : rien n'est inventé. Tout ce qui est saisi est échappé dans la page.

const { tr, getLang, locale } = require('./i18n.cjs');
const { ordinal } = require('./reports.cjs');
const { escapeHtml: E } = require('./reports.cjs');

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

  /** @returns le contenu complet du livre (données seulement ; la mise en page est dans renderBookHtml). */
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

const genTitle = (g) => [tr("La personne de départ"), tr("Les parents"), tr("Les grands-parents"), tr("Les arrière-grands-parents"), tr("Les arrière-arrière-grands-parents")][g] || tr("{0} génération", ordinal(g + 1));

const CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { font-family: "Georgia", "Times New Roman", serif; color: #1f2422; font-size: 10.5pt; line-height: 1.5; margin: 0; }
  h1 { font-size: 22pt; margin: 0 0 10pt; font-weight: 600; break-after: avoid; }
  h2 { font-size: 14pt; margin: 0 0 2pt; font-weight: 600; break-after: avoid; }
  h3 { font-size: 9pt; margin: 10pt 0 3pt; text-transform: uppercase; letter-spacing: .07em; color: #7a6a3a; break-after: avoid; }
  .cover { height: 23.5cm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; page-break-after: always; }
  .cover .t { font-size: 32pt; line-height: 1.15; font-weight: 600; margin: 0 1cm 10pt; }
  .cover .s { font-size: 14pt; color: #7a6a3a; letter-spacing: .08em; text-transform: uppercase; }
  .cover .a { margin-top: 28pt; font-size: 12pt; color: #4b5550; }
  .cover .d { margin-top: 6pt; font-size: 10pt; color: #98a09b; }
  .cover img { width: 5.2cm; height: 5.2cm; object-fit: cover; border-radius: 50%; border: 3pt solid #c9b88a; margin-bottom: 22pt; }
  .page { page-break-before: always; }
  .chapter { page-break-before: always; }
  .chapter-title { border-bottom: 1.5px solid #c9b88a; padding-bottom: 6pt; margin-bottom: 14pt; }
  .chapter-title small { display: block; font-size: 10pt; color: #6b7570; font-weight: 400; margin-top: 2pt; }
  .toc ul { list-style: none; padding: 0; margin: 0 0 12pt; } .toc li { padding: 2pt 0; border-bottom: 1px dotted #d8d2bf; }
  .toc .n { color: #7a6a3a; font-weight: 600; margin-right: 6pt; } .toc .c { color: #98a09b; float: right; }
  .person { margin: 0 0 20pt; break-inside: avoid-page; overflow: hidden; }
  .person .head { display: flex; gap: 10pt; align-items: flex-start; border-bottom: 1px solid #ece7d8; padding-bottom: 5pt; margin-bottom: 6pt; }
  .person .head img { width: 2.4cm; height: 2.4cm; object-fit: cover; border-radius: 4pt; border: 1px solid #c9b88a; flex: none; }
  .person .num { color: #7a6a3a; margin-right: 6pt; } .person .yrs { color: #6b7570; font-size: 10pt; font-weight: 400; margin-left: 6pt; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 6pt; }
  th { text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .05em; color: #6b7570; border-bottom: 1px solid #c9b88a; padding: 3pt 4pt; }
  td { padding: 2.5pt 4pt; border-bottom: 1px solid #ece7d8; vertical-align: top; } tr { break-inside: avoid; }
  .kv td:first-child { width: 22%; color: #6b7570; }
  p { margin: 0 0 6pt; text-align: justify; hyphens: auto; } .notes { color: #4b5550; font-style: italic; }
  ul.src { margin: 0; padding-left: 14pt; font-size: 9pt; color: #4b5550; } ul.src li { margin: 1pt 0; }
  .gallery { display: flex; gap: 6pt; margin-top: 6pt; } .gallery img { max-width: 32%; max-height: 5.5cm; object-fit: cover; border: 1px solid #d8d2bf; }
  .index { columns: 2; column-gap: 1cm; font-size: 9.5pt; } .index div { break-inside: avoid; padding: 1pt 0; } .index .n { color: #7a6a3a; float: right; }
  .legal { font-size: 8.5pt; color: #6b7570; border-top: 1px solid #c9b88a; margin-top: 14pt; padding-top: 6pt; }
`;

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

/** Livre → page HTML (aucun script, aucune ressource distante ; seules les images intégrées sont autorisées). */
function renderBookHtml(book, { generatedOn = new Date() } = {}) {
  const date = generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  const s = book.stats;
  const byDepth = new Map();
  for (const p of book.people) { if (!byDepth.has(p.depth)) byDepth.set(p.depth, []); byDepth.get(p.depth).push(p); }
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const range = (list) => { const nums = list.map((p) => p.num); return nums.length > 1 ? tr("{0} à {1}", nums[0], nums[nums.length - 1]) : nums[0]; };
  const anchor = (p) => `p-${String(p.num).replace(/[^0-9a-z]/gi, '_')}`;
  const img = (d, cls = '') => `<img ${cls ? `class="${cls}" ` : ''}src="${E(d)}" alt="">`;

  const cover = `<section class="cover">${book.cover ? img(book.cover) : ''}<div class="s">${E(book.subtitle)}</div><div class="t">${E(book.title)}</div>${book.author ? `<div class="a">${E(book.author)}</div>` : ''}<div class="d">${E(date)}</div></section>`;
  const toc = `<section class="toc"><h1>${E(tr("Sommaire"))}</h1><ul>
    <li><span class="n">I</span>Introduction</li><li><span class="n">II</span>${E(book.mode === 'descendants' ? tr("Tableau des descendants") : tr("Tableau des ancêtres"))}</li>
    ${depths.map((d, i) => `<li><span class="n">${i + 1}</span>${E(genTitle(d))} <span class="c">${E(tr("{0} personne{1}", byDepth.get(d).length, byDepth.get(d).length > 1 ? 's' : ''))}</span></li>`).join('')}
    <li><span class="n">▸</span>${E(tr("Index des noms"))}</li>${book.sources.length ? `<li><span class="n">▸</span>${E(tr("Sources citées"))}</li>` : ''}</ul></section>`;
  const intro = `<section class="page"><h1>Introduction</h1>
    ${introTexts(book).map((t) => `<p>${E(t)}</p>`).join('')}
    ${s.truncated ? `<p><b>${E(truncatedText())}</b></p>` : ''}</section>`;
  const overview = `<section class="page"><h1>${E(book.mode === 'descendants' ? tr("Tableau des descendants") : tr("Tableau des ancêtres"))}</h1>
    ${depths.map((d) => `<h3>${E(genTitle(d))}</h3><table><thead><tr><th>${E(tr("N°"))}</th><th>${E(tr("Nom"))}</th><th>${E(tr("Années"))}</th></tr></thead><tbody>${byDepth.get(d).map((p) => `<tr><td>${E(p.num)}</td><td>${E(p.name)}</td><td>${E(p.years)}</td></tr>`).join('')}</tbody></table>`).join('')}</section>`;
  const chapters = depths.map((d, i) => `<section class="chapter"><div class="chapter-title"><h1>${i + 1}. ${E(genTitle(d))}<small>${book.mode === 'descendants' ? tr("Numéros") : 'Sosa'} ${E(range(byDepth.get(d)))}</small></h1></div>
    ${byDepth.get(d).map((p) => `<article class="person" id="${anchor(p)}"><div class="head">${p.portrait ? img(p.portrait) : ''}<div><h2><span class="num">${E(p.num)}.</span>${E(p.name)}<span class="yrs">${E(p.years)}</span></h2></div></div>
      ${p.facts.length ? `<table class="kv"><tbody>${p.facts.map(([k, v]) => `<tr><td>${E(k)}</td><td>${E(v)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${p.paragraphs.map((t) => `<p>${E(t)}</p>`).join('')}${p.notes ? `<p class="notes">${E(p.notes)}</p>` : ''}
      ${p.sources.length ? `<h3>Sources</h3><ul class="src">${p.sources.map((x) => `<li>${E(x)}</li>`).join('')}</ul>` : ''}
      ${p.gallery.length ? `<div class="gallery">${p.gallery.map((g) => img(g)).join('')}</div>` : ''}</article>`).join('')}</section>`).join('');
  const sorted = [...book.people].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const index = `<section class="page"><h1>${E(tr("Index des noms"))}</h1><div class="index">${sorted.map((p) => `<div>${E(p.name)}<span class="n">${E(p.num)}</span></div>`).join('')}</div></section>`;
  const sources = book.sources.length ? `<section class="page"><h1>${E(tr("Sources citées"))}</h1><ul class="src">${book.sources.map((x) => `<li>${E(x.label)}${x.n > 1 ? E(tr(" — {0} fois", x.n)) : ''}</li>`).join('')}</ul></section>` : '';
  const legal = `<div class="legal">${E(legalText(date))}</div>`;
  return `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${E(book.title)}</title><style>${CSS}</style></head><body>${cover}${toc}${intro}${overview}${chapters}${index}${sources}${legal}</body></html>`;
}

module.exports = { createBook, renderBookHtml, introTexts, truncatedText, legalText, MAX_PEOPLE };
