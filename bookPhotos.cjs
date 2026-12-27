// Photos des livres illustrés : date fiable, âge, légende, « qui est qui », et leur mise en rangées. Commun à tous les livres.
const { tr, locale } = require('./i18n.cjs');
const { parseDate, toText } = require('./fuzzyDate.cjs');
const L = require('./bookLayout.cjs');
const { PAGE, WIDTH, wrap, box, lines, picture } = L;

const yearOf = (n) => (n == null ? null : Math.floor(n / 10000));
const isExact = (from, to) => from != null && from === to && from % 100 !== 0;
const readable = (t) => (t ? toText(t) || t : '');        // « 20 juin 1959 » → « 20 June 1959 » si l'application est en anglais
const plural = (n) => (n > 1 ? 's' : '');

/** Âge à une date ; null si inconnu ou hors de la vie de la personne. */
function ageAt(p, from, to) {
  const by = yearOf(p.birth_from ?? p.birth_to), y = yearOf(from ?? to);
  if (by == null || y == null) return null;
  let age = y - by;
  if (isExact(p.birth_from, p.birth_to) && isExact(from, to) && from % 10000 < p.birth_from % 10000) age -= 1;
  const end = p.death_to ?? p.death_from;
  return age < 0 || (end != null && y > yearOf(end)) ? null : age;
}
const ageText = (age) => (age == null ? '' : age === 0 ? '' : tr("à {0} an{1}", age, plural(age)));

function photoCaption(f) {
  const when = [f.date, ageText(f.age)].filter(Boolean).join(', ');
  const what = f.comment || (f.others.length ? tr("Avec {0}", f.others.join(', ')) : '');
  return { text: [when, what, f.place && !what.includes(f.place) ? f.place : ''].filter(Boolean).join(' · '), bold: when.length };
}

function createPhotoTools(db) {
  const peopleRows = db.prepare(`SELECT p.id, p.name, p.birth_from, p.birth_to, p.death_from, p.death_to FROM media_people mp JOIN people p ON p.id = mp.person_id WHERE mp.file_id = ? AND mp.status = 'confirmed' ORDER BY p.name COLLATE NOCASE`);
  const faceRows = db.prepare(`SELECT person_id AS id, x, y, w, h FROM faces WHERE file_id = ? AND status = 'confirmed' AND person_id IS NOT NULL ORDER BY x + w / 2`);
  const isGroup = (f) => !f.act && f.people.length >= 3 && faceRows.all(f.id).length >= 3;
  /** Date de la photo si elle est sûre : saisie par l'utilisateur ou donnée par l'appareil. */
  function dateOf(f) {
    const source = f.date_source ?? (f.taken_date === f.modified_at ? 'file' : 'exif');
    let from = null, to = null, date = '';
    if (f.taken_date != null && (source === 'exif' || source === 'user')) {
      const typed = f.date_text ? parseDate(f.date_text) : null;
      if (typed && (typed.from ?? typed.to) != null) { from = typed.from ?? typed.to; to = typed.to ?? typed.from; date = readable(f.date_text); }
      else { const d = new Date(f.taken_date); from = to = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); date = d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' }); }
    }
    return { from, to, date };
  }
  return { isGroup, dateOf, peopleOf: (id) => peopleRows.all(id), facesOf: (id) => faceRows.all(id) };
}

/** Pose les photos dans un livre. `doc` vient de bookLayout.createPages. */
function createFlow(doc, { isGroup, facesOf }) {
  let flip = false, scale = 1;
  /** Compose avec des photos un peu plus petites si cela évite une page presque vide ; sinon, elles gardent leur taille. */
  function compose(flow) {
    const start = doc.mark(), side0 = flip;
    let best = null;
    for (const s of [1, 0.92, 0.84, 0.76, 0.68]) {
      doc.back(start); flip = side0; scale = s; flow();
      if (!best || doc.count() < best.n) best = { s, n: doc.count() };
    }
    doc.back(start); flip = side0; scale = best.s; flow(); scale = 1;
  }
  function heading(t) { doc.put(box(PAGE.left, doc.y(), WIDTH, null, `<h1>${lines(wrap(t, WIDTH, 24, 2))}</h1>`, '', 'font-size:24pt'), 18); }

  function photosFlow(files) {
    let run = [];
    const flush = () => {
      if (run.length === 1) { const f = run[0], h = Math.min(98, 146 / f.ratio) * scale, w = h * f.ratio; flip = !flip; doc.row({ h, cells: [{ photo: f, x: flip ? 0 : WIDTH - w, w }] }); }
      else L.rows(run, { target: 62 * scale }).forEach((r) => doc.row(r));
      run = [];
    };
    for (const f of files) {
      const group = isGroup(f);
      if (!group && f.caption.text.length <= 170) { run.push(f); continue; }
      flush(); feature(f, group);
    }
    flush();
  }

  /** Photo en grand : un groupe avec « qui est qui », ou une photo accompagnée d'un long commentaire. */
  function feature(f, group) {
    const faces = group ? facesOf(f.id) : [];
    const byId = new Map((f.people || []).map((q) => [q.id, q]));
    const seen = faces.filter((x) => byId.has(x.id));
    const others = group ? f.people.filter((q) => !seen.some((x) => x.id === q.id)) : [];
    const nameOf = (q) => { const a = ageAt(q, f.from, f.to); return `${q.name}${a ? `, ${tr("{0} an{1}", a, plural(a))}` : ''}`; };
    const colW = (WIDTH - 10) / 2, key = seen.map((x) => wrap(nameOf(byId.get(x.id)), colW - 9, 10));
    const half = Math.ceil(key.length / 2), colH = (list) => list.reduce((n, l) => n + l.length * 5 + 1.2, 0);
    const keyH = key.length ? Math.max(colH(key.slice(0, half)), colH(key.slice(half))) + 3 : 0;
    const also = others.length ? wrap(tr("Aussi sur la photo : {0}", others.map((q) => q.name).join(', ')), WIDTH - 6, 9) : [];
    // Un commentaire très long suit la photo comme un texte courant, sans être coupé.
    const when = f.caption.text.slice(0, f.caption.bold);
    const long = !f.act && f.comment.length > 170;
    const cap = long ? { text: [when, f.place].filter(Boolean).join(' · '), bold: when.length } : group && !f.comment ? { text: [when, f.place].filter(Boolean).join(' · '), bold: when.length } : f.caption;
    const textH = L.caption(cap, 0, 0, WIDTH).h + 4 + keyH + also.length * 4.5;
    const max = PAGE.bottom - PAGE.top - textH - 6;
    let h = Math.min(140 * scale, max, WIDTH / f.ratio);
    if (doc.room() < h + textH) { if (doc.room() >= h * 0.75 + textH && h * 0.75 >= 60) h = doc.room() - textH; else doc.fresh(); }
    const w = h * f.ratio, y = doc.y(), S = 6.4;
    const tags = seen.map((x, i) => box(PAGE.left + Math.min(w - S, Math.max(0, (x.x + x.w / 2) * w - S / 2)), y + Math.min(h - S, (x.y + x.h) * h - 1), S, S, String(i + 1), 'tag')).join('');
    const c = L.caption(cap, PAGE.left, y + h + 2, WIDTH);
    let html = picture(f.src, PAGE.left, y, w, h) + tags + c.html;
    [key.slice(0, half), key.slice(half)].forEach((list, col) => {
      let ky = y + h + 2 + c.h + 3;
      list.forEach((l, i) => { const x = PAGE.left + col * (colW + 10); html += box(x, ky, 8, null, String(col * half + i + 1), '', 'font-size:10pt;line-height:5mm;font-weight:600') + box(x + 7, ky, colW, null, lines(l), '', 'font-size:10pt;line-height:5mm'); ky += l.length * 5 + 1.2; });
    });
    if (also.length) html += box(PAGE.left, y + h + 2 + c.h + 2 + keyH, WIDTH, null, lines(also), 'm', 'font-size:9pt;line-height:4.5mm');
    doc.put(html, h + textH + 5);
    if (long) { doc.text(f.comment, { pt: 10.5, lh: 5.7 }); doc.skip(4); }
  }
  return { photosFlow, compose, heading, scale: () => scale, side: () => (flip = !flip) };
}

module.exports = { yearOf, isExact, plural, readable, ageAt, ageText, photoCaption, createPhotoTools, createFlow };
