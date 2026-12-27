// « Les générations » : le livre d'une famille, de la personne de départ à ses ancêtres (ou à ses descendants).
// Un arbre en double page, puis un chapitre par génération : portraits, récits et photos. Les tableaux, l'index et les sources
// sont à la fin. Les textes viennent de book.cjs (faits de l'arbre seulement) ; la version Word reste dans docx.cjs.
const { tr, locale } = require('./i18n.cjs');
const { ordinal } = require('./reports.cjs');
const { createBook, introTexts, truncatedText, legalText, genTitle } = require('./book.cjs');
const L = require('./bookLayout.cjs');
const { yearOf, plural, readable, photoCaption, createPhotoTools, createFlow } = require('./bookPhotos.cjs');
const { E, PAGE, WIDTH, mm, wrap, box, lines, picture } = L;

const MAX_PHOTOS = 200, SUGGESTED = 100, PER_GROUP = 4, SHARP_PORTRAITS = 150;
const parentNum = (e, desc) => (desc ? e.num.replace(/\.?\d+$/, '') : e.sosa > 1 ? String(e.sosa >> 1) : '');

function createGenerationsBook(gen, db, reports) {
  const tools = createPhotoTools(db), { dateOf } = tools;
  const photoRows = db.prepare(`SELECT f.id, f.name, f.taken_date, f.date_text, f.date_source, f.modified_at, f.comments, f.location, f.rating, f.is_favorite, f.width, f.height
    FROM afiles f WHERE f.id NOT IN (SELECT file_id FROM acts) AND COALESCE(f.file_type, '') <> 'pdf'
      AND f.id IN (SELECT mp.file_id FROM media_people mp JOIN json_each(?) j ON j.value = mp.person_id WHERE mp.status = 'confirmed')`);

  /** Une famille = un couple d'ancêtres, ou les enfants d'une même personne. Les photos sont rangées par famille. */
  function groupsOf(people, desc) {
    const groups = new Map();
    for (const e of people) {
      const key = `${e.depth}|${parentNum(e, desc)}`;
      if (!groups.has(key)) groups.set(key, { key, depth: e.depth, from: parentNum(e, desc), people: [], photos: [] });
      groups.get(key).people.push(e);
    }
    return [...groups.values()].sort((a, b) => a.depth - b.depth);
  }

  /** Photos des personnes du livre ; chacune est rangée une seule fois, dans la famille la plus présente sur la photo. */
  function photosOf(groups, hideLiving) {
    const of = new Map();
    for (const g of groups) for (const e of g.people) if (!of.has(e.id)) of.set(e.id, g);
    const out = [];
    for (const f of photoRows.all(JSON.stringify([...of.keys()]))) {
      const people = tools.peopleOf(f.id);
      if (hideLiving && people.some((q) => reports.isLiving(gen.getPerson(q.id)))) continue;
      const count = new Map();
      for (const q of people) if (of.has(q.id)) count.set(of.get(q.id), (count.get(of.get(q.id)) || 0) + 1);
      const group = [...count].sort((a, b) => b[1] - a[1] || a[0].depth - b[0].depth)[0][0];
      const { from, to, date } = dateOf(f);
      out.push({ id: f.id, name: f.name, from, to, year: yearOf(from), date, age: null, comment: (f.comments || '').trim(), place: (f.location || '').trim(), people, group,
        favorite: !!f.is_favorite, ratio: f.width > 0 && f.height > 0 ? f.width / f.height : 1.5, score: (f.is_favorite ? 10 : 0) + (f.rating || 0) * 2 + count.get(group) * 2 + (from != null ? 1 : 0) });
    }
    return out.sort((a, b) => a.group.depth - b.group.depth || (a.from == null) - (b.from == null) || (a.from ?? 0) - (b.from ?? 0) || a.id - b.id);
  }

  /** Les plus parlantes de chaque famille, pour que personne ne soit oublié. */
  function suggest(photos) {
    const taken = new Map(), out = new Set();
    for (const f of [...photos].sort((a, b) => b.score - a.score || a.id - b.id)) {
      const n = taken.get(f.group) || 0;
      if (n >= PER_GROUP * Math.max(1, Math.min(2, f.group.people.length / 2)) || out.size >= SUGGESTED) continue;
      taken.set(f.group, n + 1); out.add(f.id);
    }
    return out;
  }

  function prepare(personId, { mode = 'ascendants', generations = 4, hideLiving = false } = {}) {
    const desc = mode === 'descendants', { root, entries, truncated } = createBook(gen, db, reports).plan(personId, { mode, generations });
    const people = entries.filter((e) => !(hideLiving && reports.isLiving(gen.getPerson(e.id))));
    const photos = photosOf(groupsOf(people, desc), hideLiving), chosen = suggest(photos);
    const cover = [...photos].sort((a, b) => b.score + b.people.length - a.score - a.people.length || a.id - b.id)[0];
    const seen = new Set(photos.flatMap((f) => f.people.map((q) => q.id)));
    return {
      name: root.name, coverId: cover?.id ?? null, maxPhotos: MAX_PHOTOS, people: entries.length, truncated, without: people.filter((e) => !seen.has(e.id)).length,
      photos: photos.map((f) => ({ id: f.id, name: f.name, year: f.year, date: f.date, age: null, favorite: f.favorite, odd: false, selected: chosen.has(f.id) })),
      chapters: [...new Set(entries.map((e) => e.depth))].map((d) => ({ key: String(d), name: genTitle(d, desc) })),
    };
  }

  const caption = (f) => photoCaption({ ...f, others: f.people.length <= 5 ? f.people.map((q) => q.name) : [], comment: f.comment });
  const names = (f) => { const c = caption(f); if (!f.comment && f.people.length && f.people.length <= 5) { const w = f.people.map((q) => q.name).join(', '); c.text = c.text.replace(tr("Avec {0}", w), w); } return c; };

  /** Compose le livre. `imageOf(id, px)` et `portraitOf(personId, net)` rendent { src, w, h } ou null. */
  async function build(personId, { mode = 'ascendants', generations = 4, photoIds = null, coverId = null, titles = {}, title = '', author = '', hideLiving = false, imageOf = () => null, portraitOf = () => null, generatedOn = new Date() } = {}) {
    const desc = mode === 'descendants';
    const book = createBook(gen, db, reports).buildBook(personId, { mode, generations, hideLiving, title, author, photos: false });
    const hidden = (e) => hideLiving && reports.isLiving(gen.getPerson(e.id));
    const visible = book.people.filter((e) => !hidden(e)), groups = groupsOf(book.people, desc);
    const photos = photosOf(groupsOf(visible, desc), hideLiving), wanted = new Set(photoIds ?? suggest(photos));
    const cover = coverId != null && photos.some((f) => f.id === coverId) ? await imageOf(coverId, 2400) : null;
    const faces = new Map(), asPortrait = new Set();
    for (const e of visible) if (!faces.has(e.id)) { const p = await portraitOf(e.id, faces.size < SHARP_PORTRAITS); faces.set(e.id, p?.src || null); if (p?.closeUp) asPortrait.add(p.closeUp); }
    let missing = 0, used = 0;
    for (const f of photos.filter((x) => wanted.has(x.id)).slice(0, MAX_PHOTOS)) {
      // Un gros plan déjà imprimé comme portrait n'est pas répété, sauf s'il porte un commentaire ou montre un groupe.
      if (asPortrait.has(f.id) && !f.comment && f.people.length <= 2) { used++; continue; }
      const im = await imageOf(f.id, 1400);
      if (!im) { missing++; continue; }
      used++;
      groups.find((g) => g.key === f.group.key).photos.push({ ...f, src: im.src, ratio: Math.min(4, Math.max(0.25, im.w / im.h)), px: Math.max(im.w, im.h), caption: names(f) });
    }

    const doc = L.createPages(), { photosFlow, compose, heading } = createFlow(doc, tools);
    const day = generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
    const s = book.stats, span = s.from && s.to ? tr("{0} génération{1}, de {2} à {3}", s.generations, plural(s.generations), s.from, s.to) : tr("{0} génération{1}", s.generations, plural(s.generations));
    L.coverPages(doc, { cover, title: book.title, under: [span, author.trim()].filter(Boolean), note: tr("Livre établi le {0} avec PhotoWave Nexus, à partir de l'arbre et des photos de son auteur.", day) });
    const contentsPage = doc.add('');

    // Arbre en double page (pages 4 et 5) : plus lisible qu'une liste pour savoir qui est qui.
    let treeAt = null;
    if (s.generations > 1) { const t = tree(book.people, desc, faces); treeAt = doc.count() + 1; doc.add(t.left); doc.add(t.right); }

    // Chapitres : une génération, famille par famille.
    const contents = [], pageOf = new Map();
    const byNum = new Map(book.people.map((e) => [e.num, e]));
    for (const d of [...new Set(book.people.map((e) => e.depth))].sort((a, b) => a - b)) {
      const mine = groups.filter((g) => g.depth === d), count = mine.reduce((n, g) => n + g.people.length, 0);
      const name = String(titles[String(d)] || '').trim() || genTitle(d, desc);
      doc.fresh();
      contents.push({ label: name, page: doc.count() });
      const t = wrap(name, WIDTH - 50, 26, 2);
      doc.put(box(PAGE.left, doc.y(), 110, null, E(tr("{0} génération", ordinal(d + 1))), 'm', 'font-size:11.5pt') + box(PAGE.left, doc.y() + 7, WIDTH - 46, null, `<h1>${lines(t)}</h1>`, '', 'font-size:26pt') + dots(book.people, d, desc), Math.max(20, 7 + t.length * 10.3) + 9);
      compose(() => {
        for (const g of mine) {
          const child = byNum.get(g.from);
          // Avec une seule famille dans la génération, le titre du chapitre suffit.
          if (mine.length > 1 && child) {
            const who = hidden(child) ? tr("N° {0}", g.people.map((e) => e.num).join(', ')) : desc ? tr("Les enfants de {0}", child.name) : tr("Les parents de {0}", child.name);
            const l = wrap(who, WIDTH, 11.5);
            doc.need(l.length * 5.5 + 48);
            doc.put(box(PAGE.left, doc.y(), WIDTH, null, lines(l), 'fam', 'font-size:11.5pt;line-height:5.5mm'), l.length * 5.5 + 7);
          }
          const pair = count === 2 && g.people.length === 2 && g.people.every((e) => faces.get(e.id));
          if (pair) couple(g.people); else for (const e of g.people) person(e, count === 1 ? 66 : count === 2 ? 52 : count <= 6 ? 38 : 28);
          if (g.photos.length) { doc.skip(2); photosFlow(g.photos); doc.skip(2); }
        }
      });
      doc.close();
    }
    if (s.truncated) doc.text(truncatedText(), { cls: 'm' });

    const next = () => { if (doc.room() < 75) doc.fresh(); else doc.skip(12); };
    const ordered = desc ? book.people : [...book.people].sort((a, b) => a.sosa - b.sosa);
    // Fin du livre : tableau, index avec les pages, sources.
    doc.fresh(); contents.push({ label: desc ? tr("Tableau des descendants") : tr("Tableau des ancêtres"), page: doc.count() });
    heading(desc ? tr("Tableau des descendants") : tr("Tableau des ancêtres"));
    const fact = (date, place) => [readable(date), place].filter(Boolean).join(', ');
    table([[tr("N°"), 18], [tr("Nom"), 50], [tr("Naissance"), 42], [tr("Décès"), 36], [tr("Profession"), 24]], ordered.map((e) => { const p = gen.getPerson(e.id); return hidden(e) ? [e.num, e.name, '', '', ''] : [e.num, e.name, fact(p.birth_date, p.birth_place), fact(p.death_date, p.death_place), p.profession || '']; }));
    next(); contents.push({ label: tr("Index des noms"), page: doc.count() });
    heading(tr("Index des noms"));
    index(visible);
    if (book.sources.length) {
      next(); contents.push({ label: tr("Sources citées"), page: doc.count() });
      heading(tr("Sources citées"));
      const cited = new Map();
      for (const e of ordered) for (const x of e.sources) cited.set(x, [...(cited.get(x) || []), e.num]);
      for (const x of book.sources) { const n = cited.get(x.label) || []; doc.text(`${x.label} (${tr("n° {0}", n.slice(0, 12).join(', '))}${n.length > 12 ? '…' : ''})`, { pt: 9.5, lh: 5, after: 1.5 }); }
    }
    doc.skip(8); doc.text(legalText(day), { pt: 8.5, lh: 4.4, cls: 'm' });

    // Le sommaire est écrit en dernier, quand les numéros de page sont connus.
    let y = PAGE.top, toc = box(PAGE.left, y, WIDTH, null, `<h1>${E(tr("Sommaire"))}</h1>`, '', 'font-size:24pt'); y += 18;
    for (const c of [...(treeAt ? [{ label: tr("L'arbre"), page: treeAt }] : []), ...contents]) { toc += box(PAGE.left, y, WIDTH - 20, null, lines(wrap(c.label, WIDTH - 24, 12, 1)), '', 'font-size:12pt;line-height:7mm') + box(PAGE.right - 20, y, 20, null, String(c.page), 'r', 'font-size:12pt;line-height:7mm') + box(PAGE.left, y + 7.6, WIDTH, 0.2, '', '', 'background:#ddd5c3'); y += 9.4; }
    y += 8;
    for (const t of introTexts(book)) { const l = wrap(t, 150, 9.5); toc += box(PAGE.left, y, WIDTH, null, lines(l), 'm', 'font-size:9.5pt;line-height:5mm'); y += l.length * 5 + 3; }
    doc.set(contentsPage, toc);

    return { html: L.document(book.title, doc.html()), title: book.title, stats: { pages: doc.count(), photos: used, people: s.people, generations: s.generations, missing, treeAt, truncated: s.truncated } };

    // ─── Personnes ────────────────────────────────────────────────────────────
    function frame(e, x, y0, w, h) {
      const src = faces.get(e.id);
      if (src) return L.portrait(src, x, y0, w, h);
      const init = hidden(e) ? '' : e.name.split(/[\s-]+/).filter((v) => /^\p{L}/u.test(v)).map((v) => v[0]).slice(0, 3).join('').toUpperCase();
      return box(x, y0, w, h, E(init), 'init', `font-size:${Math.round(w * 0.75)}pt;line-height:${mm(h)}`);
    }
    function seenAt(e) { pageOf.set(e.num, doc.count()); }
    function story(e) { return [...e.paragraphs.map((t) => [t, 'txt']), ...(e.notes ? [[e.notes, 'm']] : [])]; }

    /** Un couple seul dans sa génération : deux grands portraits côte à côte, puis les deux récits. */
    function couple(two) {
      const w = 80, h = 100;
      const head = two.map((e) => wrap(e.name, w - 4, 15)), hh = Math.max(...head.map((l) => l.length)) * 6.6 + 6;
      doc.need(h + hh + 10);
      const y0 = doc.y(); two.forEach(seenAt);
      doc.put(two.map((e, i) => { const x = PAGE.left + i * (w + 10); return frame(e, x, y0, w, h) + box(x, y0 + h + 4, w + 6, null, `<h2>${lines(head[i])}</h2>`, '', 'font-size:15pt;line-height:6.6mm') + box(x, y0 + h + 4 + head[i].length * 6.6, w, null, E(`${e.num} · ${e.years}`.replace(/ · $/, '')), 'm', 'font-size:10.5pt'); }).join(''), h + hh + 10);
      for (const e of two) { for (const [t, cls] of story(e)) doc.text(t, { cls, pt: 10.5, lh: 5.7, after: 2.5 }); doc.skip(4); }
    }

    /** Portrait à gauche, récit à droite ; un récit long continue sur la page suivante dans la même colonne. */
    function person(e, w) {
      const h = w * 1.25, x = PAGE.left + w + 8, col = WIDTH - w - 8, small = w < 34, pt = small ? 9.5 : 10.5, lh = small ? 5 : 5.7, namePt = small ? 12 : 15, nameH = small ? 5.4 : 6.6;
      const head = wrap(e.name, col, namePt), top = head.length * nameH + 6;
      const text = story(e).flatMap(([t, cls]) => [...wrap(t, col - 4, pt).map((l) => [l, cls]), null]).slice(0, -1);
      const size = (list) => list.reduce((n, l) => n + (l ? lh : 2.2), 0);
      doc.need(Math.max(h, top + Math.min(size(text), lh * 3)));
      const y0 = doc.y(); seenAt(e);
      const take = (room) => { let n = 0, used = 0; while (n < text.length && used + (text[n] ? lh : 2.2) <= room) { used += text[n] ? lh : 2.2; n++; } return text.splice(0, Math.max(1, n)); };
      const draw = (list, y1) => { let yy = y1, out = ''; for (const l of list) { if (l) { out += box(x, yy, col + 4, null, lines([l[0]]), l[1], `font-size:${pt}pt;line-height:${mm(lh)}`); yy += lh; } else yy += 2.2; } return out; };
      const first = text.length ? take(PAGE.bottom - y0 - top) : [];
      doc.put(frame(e, PAGE.left, y0, w, h) + box(x, y0, col + 4, null, `<h2>${lines(head)}</h2>`, '', `font-size:${namePt}pt;line-height:${mm(nameH)}`) + box(x, y0 + head.length * nameH, col, null, E(`${e.num} · ${e.years}`.replace(/ · $/, '')), 'm', `font-size:${pt}pt`) + draw(first, y0 + top), Math.max(h, top + size(first)));
      while (text.length) { doc.fresh(); const more = take(PAGE.bottom - doc.y()); doc.put(draw(more, doc.y()), size(more)); }
      doc.skip(small ? 7 : 10);
    }

    // ─── Tableau et index ─────────────────────────────────────────────────────
    function table(cols, rows) {
      const line = (cells, cls, x0 = PAGE.left) => { let x = x0; return cells.map((c, i) => { const h = box(x, doc.y() + 1.2, cols[i][1], null, lines(c), i === 0 || cls ? `m ${cls}` : cls, 'font-size:8.5pt;line-height:4.2mm'); x += cols[i][1]; return h; }).join(''); };
      const head = () => doc.put(line(cols.map(([t]) => [t]), 'th') + box(PAGE.left, doc.y() + 6, WIDTH, 0.35, '', '', 'background:#1f2422'), 7.4);
      head();
      for (const r of rows) {
        const cells = r.map((c, i) => wrap(c, cols[i][1] - 3, 8.5)), h = Math.max(1, ...cells.map((c) => c.length)) * 4.2 + 2.6;
        if (doc.room() < h) { doc.fresh(); head(); }
        doc.put(line(cells, '') + box(PAGE.left, doc.y() + h - 0.2, WIDTH, 0.15, '', '', 'background:#ddd5c3'), h);
      }
    }
    function index(list) {
      const items = list.filter((e, i) => list.findIndex((x) => x.id === e.id) === i).map((e) => { const p = gen.getPerson(e.id); return { label: p.surname && p.given ? `${p.surname} ${p.given}` : p.name, page: pageOf.get(e.num) }; }).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
      const col = (WIDTH - 12) / 2;
      while (items.length) {
        const y0 = doc.y(), per = Math.floor((PAGE.bottom - y0) / 5.4), now = items.splice(0, per * 2), half = Math.min(per, Math.ceil(now.length / 2));
        doc.put(now.map((it, i) => { const c = i < half ? 0 : 1, x = PAGE.left + c * (col + 12), yy = y0 + (i - c * half) * 5.4; return box(x, yy, col - 8, null, lines(wrap(it.label, col - 14, 9.5, 1)), '', 'font-size:9.5pt') + box(x + col - 14, yy, 14, null, String(it.page), 'm r', 'font-size:9.5pt'); }).join(''), half * 5.4);
        if (items.length) doc.fresh();
      }
    }
  }

  return { prepare, build };
}

/** Repère en haut de chapitre : un point par personne, la génération en cours en rouge. La personne de départ est en bas pour des ancêtres. */
function dots(people, depth, desc) {
  const deep = Math.max(...people.map((e) => e.depth)), first = Math.max(0, Math.min(depth - 2, deep - 4)), shown = Math.min(deep - first + 1, 5), W = 40, gap = 5;
  let out = '';
  for (let k = 0; k < shown; k++) {
    const d = first + k, row = people.filter((e) => e.depth === d), n = Math.min(row.length, 16), y = desc ? k * gap : (shown - 1 - k) * gap;
    for (let i = 0; i < n; i++) {
      // Ancêtres : chacun à sa place, les inconnus laissent un vide.
      const slots = 2 ** d, c = !desc && slots <= 16 ? (row[i].sosa - slots + 0.5) / slots : (i + 0.5) / n;
      out += `<circle cx="${Math.round(c * W * 100) / 100}" cy="${y + 1.2}" r="1.1" fill="${d === depth ? '#c23b22' : '#cfc6b2'}"/>`;
    }
  }
  const h = shown * gap;
  return `<svg class="b" style="left:${mm(PAGE.right - W)};top:${mm(PAGE.top)};width:${mm(W)};height:${mm(h)}" viewBox="0 0 ${W} ${h}">${out}</svg>`;
}

/** Arbre sur deux pages : une colonne par génération. Aucun nom n'est posé dans la pliure, seuls les traits la traversent. */
function tree(people, desc, faces) {
  const TOP = 44, BOTTOM = 272;
  const byNum = new Map(people.map((e) => [e.num, { e, kids: [] }]));
  for (const n of byNum.values()) { const up = byNum.get(parentNum(n.e, desc)); if (up && n.e.depth) up.kids.push(n); }
  const root = byNum.get(people[0].num);
  let deep = Math.min(4, Math.max(...people.map((e) => e.depth)));
  const leaves = (n, max) => (n.e.depth >= max || !n.kids.length ? 1 : n.kids.reduce((k, c) => k + leaves(c, max), 0));
  while (deep > 1 && leaves(root, deep) > 26) deep--;
  const cols = deep + 1, onLeft = Math.ceil(cols / 2) === cols / 2 ? cols / 2 : cols === 5 ? 2 : cols === 3 ? 1 : Math.ceil(cols / 2);
  const total = Math.min(leaves(root, deep), 40), step = Math.min(44, (BOTTOM - TOP) / total), y0 = TOP + (BOTTOM - TOP - step * total) / 2;
  let next = 0;
  const place = (n) => {
    if (n.e.depth >= deep || !n.kids.length) { n.y = y0 + (next + 0.5) * step; next++; return n.y; }
    const ys = n.kids.map(place); n.y = (ys[0] + ys[ys.length - 1]) / 2; return n.y;
  };
  place(root);
  const shown = [...byNum.values()].filter((n) => n.e.depth <= deep && n.y != null && n.y <= BOTTOM);
  const colOf = (d) => (d < onLeft ? { side: 0, x: 18 + d * (180 / onLeft), w: 180 / onLeft } : { side: 1, x: 14 + (d - onLeft) * (180 / (cols - onLeft)), w: 180 / (cols - onLeft) });
  const html = [box(18, 20, 180, null, `<h1>${E(tr("L'arbre"))}</h1>`, '', 'font-size:28pt'), ''];
  for (let d = 0; d <= deep; d++) {
    const row = shown.filter((n) => n.e.depth === d).sort((a, b) => a.y - b.y), c = colOf(d);
    const space = row.length > 1 ? Math.min(...row.slice(1).map((n, i) => n.y - row[i].y)) : 60;
    const ph = space >= 48 && c.w >= 80 ? 36 : space >= 26 ? 20 : space >= 17 ? 14 : 0, pw = ph * 0.8, tight = space < 13, pt = tight ? 8 : ph > 30 ? 13 : 10, lh = tight ? 3.5 : ph > 30 ? 5.6 : 4.4;
    for (const n of row) {
      const src = ph ? faces.get(n.e.id) : null, tx = c.x + (src ? pw + 3 : 0), tw = c.w - 9 - (src ? pw + 3 : 0);
      const name = wrap(n.e.name, tw, pt, tight ? 1 : 2), years = n.e.years ? 1 : 0, th = (name.length + years) * lh;
      html[c.side] += (src ? L.portrait(src, c.x, n.y - ph / 2, pw, ph) : '') + box(tx, n.y - th / 2, tw + 5, null, `<b>${lines(name)}</b>${years ? `<span class="l m" style="font-size:${pt - 1.5}pt">${E(n.e.years)}</span>` : ''}`, '', `font-size:${pt}pt;line-height:${mm(lh)}`);
      // Traits vers la génération suivante : de la fin de la colonne au début de la suivante.
      if (d < deep && n.kids.length) {
        const c2 = colOf(d + 1), xa = c.x + c.w - 6, ys = n.kids.map((k) => k.y).filter((v) => v != null), bar = c.x + c.w - 3.5;
        const h = (side, x1, x2, y) => { html[side] += box(x1, y - 0.12, x2 - x1, 0.25, '', '', 'background:#a49a86'); };
        h(c.side, xa, c2.side === c.side ? bar : 210, n.y);
        const vx = c2.side === c.side ? bar : 5, vs = c2.side;
        if (c2.side !== c.side) h(1, 0, vx, n.y);
        html[vs] += box(vx - 0.12, Math.min(...ys, n.y), 0.25, Math.max(...ys, n.y) - Math.min(...ys, n.y), '', '', 'background:#a49a86');
        for (const v of ys) h(vs, vx, c2.x - 2, v);
      }
    }
  }
  if (Math.max(...people.map((e) => e.depth)) > deep) html[1] += box(14, 276, 176, null, E(tr("L'arbre s'arrête ici, faute de place. La suite est dans les chapitres.")), 'm', 'font-size:8.5pt');
  return { left: html[0], right: html[1] };
}

module.exports = { createGenerationsBook };
