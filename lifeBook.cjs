// « Une vie » : le livre d'une seule personne. Couverture en photo, présentation, frise en double page, puis les moments de sa vie
// dans l'ordre, chacun avec ses photos et ses actes. Rien n'est inventé : tout vient de l'arbre et des photos reliées à la personne.
const { tr, locale } = require('./i18n.cjs');
const { parseDate } = require('./fuzzyDate.cjs');
const { actLabels } = require('./acts.cjs');
const L = require('./bookLayout.cjs');
const { NOT_REPLACED, yearOf, isExact, plural, readable, ageAt, ageText, photoCaption, createPhotoTools, createFlow } = require('./bookPhotos.cjs');
const { E, PAGE, WIDTH, mm, wrap, box, lines, picture } = L;

const MAX_PHOTOS = 200, SUGGESTED = 80, FRIEZE_MAX = 12;
function createLifeBook(gen, db, reports) {
  const tools = createPhotoTools(db), { dateOf, isGroup } = tools;
  /** Les moments datés de sa vie. Avec hideLiving, ceux qui concernent une autre personne vivante sont retirés. */
  function momentsOf(p, hideLiving) {
    const raw = gen.lifeTimeline(p.id).items;
    const unions = raw.filter((i) => i.kind === 'union');
    const out = [];
    for (const i of raw) {
      if (hideLiving && i.otherId && reports.isLiving(gen.getPerson(i.otherId))) continue;
      const m = { kind: i.kind, label: i.label, from: i.from, year: i.year, date: i.date, place: i.place || null, otherId: i.otherId, eventIds: i.eventId ? [i.eventId] : [], type: i.type || null };
      if ((i.type === 'occupation' || i.type === 'graduation') && i.label.includes(' : ')) { const d = i.label.slice(i.label.indexOf(' : ') + 3); m.label = d.charAt(0).toUpperCase() + d.slice(1); }
      // Le mariage peut exister à la fois comme union et comme événement : un seul moment.
      if (i.type === 'marriage') {
        const u = unions.find((x) => x.year === i.year);
        if (u) { const same = out.find((x) => x.kind === 'union' && x.otherId === u.otherId && x.year === u.year); if (same) { same.eventIds.push(i.eventId); same.place ??= m.place; } else if (!(hideLiving && reports.isLiving(gen.getPerson(u.otherId)))) out.push({ ...m, kind: 'union', label: u.label, otherId: u.otherId, from: u.from, date: u.date }); continue; }
      }
      if (i.kind === 'union' && out.some((x) => x.kind === 'union' && x.otherId === i.otherId && x.year === i.year)) continue;
      if (i.kind === 'birth') m.place = p.birth_place;
      if (i.kind === 'death') m.place = p.death_place;
      if (i.kind === 'union') m.place = (gen.listUnionsFor(p.id).find((u) => u.partner_id === i.otherId) || {}).place || null;
      if (i.kind === 'child') m.place = (gen.getPerson(i.otherId) || {}).birth_place || null;
      out.push(m);
    }
    const eventsOf = db.prepare('SELECT id, type, date_from FROM events WHERE person_id = ?');
    out.forEach((m) => {
      m.key = `${m.kind}-${m.eventIds[0] || m.otherId || ''}-${m.year}`;
      const { from, to } = parseDate(m.date);
      m.exact = isExact(from, to); m.date = readable(m.date);
      m.age = m.kind === 'birth' ? null : ageAt(p, from ?? m.from, to);
      // Photos rattachées au même moment depuis la fiche d'un proche : la naissance d'un enfant, le mariage vu par le conjoint.
      const near = m.kind === 'child' ? [m.otherId, 'birth'] : m.kind === 'union' && m.otherId ? [m.otherId, 'marriage'] : m.kind === 'birth' || m.kind === 'death' ? [p.id, m.kind] : null;
      if (near) for (const e of eventsOf.all(near[0])) if (e.type === near[1] && (e.date_from == null || yearOf(e.date_from) === m.year)) m.eventIds.push(e.id);
    });
    return out;
  }

  const photoRows = db.prepare(`SELECT DISTINCT f.id, f.name, f.taken_date, f.date_text, f.date_source, f.modified_at, f.comments, f.location, f.rating, f.is_favorite, f.width, f.height
    FROM afiles f WHERE f.id NOT IN (SELECT file_id FROM acts) AND COALESCE(f.file_type, '') <> 'pdf' AND ${NOT_REPLACED}
      AND (f.id IN (SELECT file_id FROM media_people WHERE person_id = ? AND status = 'confirmed') OR f.id IN (SELECT ef.file_id FROM event_files ef JOIN json_each(?) j ON j.value = ef.event_id))`);
  const linkRows = db.prepare('SELECT event_id FROM event_files WHERE file_id = ?');

  /** Toutes les photos utilisables, avec leur moment, leur date fiable et leur légende. */
  function photosOf(p, moments, hideLiving) {
    const eventIds = [...new Set(moments.flatMap((m) => m.eventIds))];
    const out = [];
    for (const f of photoRows.all(p.id, JSON.stringify(eventIds))) {
      const people = tools.peopleOf(f.id);
      if (hideLiving && people.some((q) => q.id !== p.id && reports.isLiving(gen.getPerson(q.id)))) continue;
      const links = linkRows.all(f.id).map((r) => r.event_id);
      let { from, to, date } = dateOf(f);
      const linked = moments.find((m) => m.eventIds.some((id) => links.includes(id)));
      const moment = linked || (isExact(from, to) && moments.find((m) => m.exact && m.from === from)) || null;
      if (linked && from == null) { from = to = linked.from; date = linked.date || String(linked.year); }
      const y = yearOf(from), by = yearOf(p.birth_from ?? p.birth_to), dy = yearOf(p.death_to ?? p.death_from);
      const odd = y != null && ((by != null && y < by) || (dy != null && y > dy));
      const age = ageAt(p, from, to);
      out.push({ id: f.id, name: f.name, from, to, year: y, date, age, moment: moment?.key ?? null, comment: (f.comments || '').trim(), place: (f.location || '').trim(), favorite: !!f.is_favorite, rating: f.rating || 0,
        people, others: people.filter((q) => q.id !== p.id).map((q) => q.name), shown: people.some((q) => q.id === p.id), odd: odd && !linked, ratio: f.width > 0 && f.height > 0 ? f.width / f.height : 1.5, score: (f.is_favorite ? 10 : 0) + (f.rating || 0) * 2 + (linked ? 6 : 0) + (y != null ? 1 : 0) });
    }
    return out.sort((a, b) => (a.from == null) - (b.from == null) || (a.from ?? 0) - (b.from ?? 0) || a.id - b.id);
  }

  function actsOf(p, moments, hideLiving) {
    const labels = actLabels();
    return db.prepare(`SELECT a.file_id AS id, a.type, a.title, a.date_text, a.place, f.width, f.height FROM acts a JOIN act_people ap ON ap.file_id = a.file_id AND ap.main = 1 JOIN afiles f ON f.id = a.file_id WHERE ap.person_id = ?`).all(p.id)
      .filter((a) => !hideLiving || !db.prepare('SELECT person_id FROM act_people WHERE file_id = ?').all(a.id).some((r) => r.person_id !== p.id && reports.isLiving(gen.getPerson(r.person_id))))
      .map((a) => {
        const kind = { birth: 'birth', baptism: 'baptism', marriage: 'union', contract: 'union', death: 'death', burial: 'burial', military: 'military' }[a.type];
        const { from, to } = parseDate(a.date_text), y = yearOf(from ?? to);
        const fits = moments.filter((m) => m.kind === kind || m.type === kind);
        const m = fits.find((x) => y != null && x.year === y) || (y == null && fits.length === 1 ? fits[0] : null);
        return { id: a.id, act: true, from: from ?? to ?? m?.from ?? null, year: y ?? m?.year ?? null, moment: m?.key ?? null, ratio: a.width > 0 && a.height > 0 ? a.width / a.height : 0.7, label: a.title || labels[a.type] || tr("Autre document"), date: readable(a.date_text), place: a.place || '' };
      });
  }

  /** Découpe la vie en chapitres stables : ils dépendent de ce qui est connu, pas des photos cochées. */
  function chaptersOf(p, items) {
    const by = yearOf(p.birth_from ?? p.birth_to);
    const dated = items.filter((i) => i.year != null);
    if (!dated.length) return [];
    const first = Math.min(...dated.map((i) => i.year)), last = Math.max(...dated.map((i) => i.year));
    const starts = by != null ? [0, 18, 40, 65].map((a) => by + a) : Array.from({ length: Math.ceil((last - first + 1) / 20) }, (_, i) => first + i * 20);
    let list = starts.map((s, i) => ({ key: String(s), from: i ? s : -Infinity, to: (starts[i + 1] ?? Infinity) - 1 }));
    const count = (c) => dated.filter((i) => i.year >= c.from && i.year <= c.to).length;
    // Un chapitre presque vide rejoint son voisin.
    for (let i = 0; i < list.length && list.length > 1;) {
      if (count(list[i]) >= 4) { i++; continue; }
      const j = i + 1 < list.length ? i : i - 1;
      list.splice(j, 2, { key: list[j].key, from: list[j].from, to: list[j + 1].to });
      i = j;
    }
    list = list.filter((c) => count(c));
    return list.map((c) => {
      const ys = dated.filter((i) => i.year >= c.from && i.year <= c.to).map((i) => i.year), a = Math.min(...ys), b = Math.max(...ys);
      return { ...c, years: a === b ? String(a) : `${a} – ${b}` };
    });
  }

  const suggest = (photos) => new Set([...photos].filter((f) => !f.odd).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, SUGGESTED).map((f) => f.id));
  const WEIGHT = { birth: 9, death: 9, union: 7, child: 6, event: 5, photo: 4, loss: 3 };
  /** Photos datées qui racontent quelque chose (commentaire ou proches reconnus) : elles peuvent aussi jalonner la frise. */
  const photoMoments = (photos) => photos.filter((f) => !f.moment && !f.odd && f.year != null && !isGroup(f) && ((f.comment && f.comment.length <= 70) || f.others.length))
    .sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 30).sort((a, b) => a.from - b.from)
    .map((f) => ({ key: `photo-${f.id}`, kind: 'photo', label: f.comment && f.comment.length <= 70 ? f.comment.replace(/\.$/, '') : tr("Avec {0}", f.others.slice(0, 3).join(', ')), from: f.from, year: f.year, date: f.date, age: f.age, place: f.place, photoId: f.id, score: f.score }));
  /** Moments proposés pour la frise : les plus importants d'abord, et de préférence ceux qui ont une photo. */
  function suggestFrieze(moments, photos) {
    const has = new Set(photos.map((f) => f.moment));
    const set = [...moments].sort((a, b) => (WEIGHT[b.kind] + (has.has(b.key) ? 2 : 0)) - (WEIGHT[a.kind] + (has.has(a.key) ? 2 : 0)) || a.from - b.from).slice(0, FRIEZE_MAX);
    // Les années vides sont comblées par les photos les plus parlantes, les plus éloignées des moments déjà choisis d'abord.
    let pool = photoMoments(photos);
    while (set.length < FRIEZE_MAX && pool.length) {
      const gap = (c) => Math.min(99, ...set.map((m) => Math.abs(m.year - c.year)));
      pool = pool.filter((c) => gap(c) >= 3).sort((a, b) => Math.min(12, gap(b)) + b.score / 4 - Math.min(12, gap(a)) - a.score / 4);
      if (pool.length) set.push(pool.shift());
    }
    return new Set(set.map((m) => m.key));
  }

  function gather(personId, hideLiving) {
    const p = gen.getPerson(personId);
    if (!p) throw new Error(tr("Personne introuvable"));
    if (hideLiving && reports.isLiving(p)) throw new Error(tr("Cette personne est vivante : décochez « Masquer les autres personnes vivantes » pour faire son livre."));
    const moments = momentsOf(p, hideLiving), photos = photosOf(p, moments, hideLiving), acts = actsOf(p, moments, hideLiving);
    return { p, moments, photos, acts, chapters: chaptersOf(p, [...moments, ...photos.filter((f) => !f.odd), ...acts]) };
  }

  /** Ce que l'écran montre avant de créer le livre : photos proposées, moments, chapitres, et ce qui manque. */
  function prepare(personId, { hideLiving = false } = {}) {
    const { p, moments, photos, acts, chapters } = gather(personId, hideLiving);
    const chosen = suggest(photos), frieze = suggestFrieze(moments, photos);
    const best = [...photos].filter((f) => f.shown && !f.odd).sort((a, b) => b.score - a.score || a.people.length - b.people.length || a.id - b.id)[0];
    return {
      name: p.name, coverId: best?.id ?? null, maxPhotos: MAX_PHOTOS, friezeMax: FRIEZE_MAX,
      photos: photos.map((f) => ({ id: f.id, name: f.name, year: f.year, date: f.date, age: f.age, favorite: f.favorite, odd: f.odd, selected: chosen.has(f.id), moment: f.moment })),
      moments: [...moments, ...photoMoments(photos)].sort((a, b) => a.from - b.from).map((m) => ({ key: m.key, label: m.label, year: m.year, age: m.age, selected: frieze.has(m.key), photo: m.photoId ?? null })),
      chapters: chapters.map((c) => ({ key: c.key, years: c.years })),
      acts: acts.length, undated: photos.filter((f) => f.year == null).length,
      missing: [p.birth_from == null && p.birth_to == null && 'birth', moments.length < 4 && 'moments', !photos.length && 'photos'].filter(Boolean),
    };
  }

  const actCaption = (a) => { const parts = [a.label, a.date, a.place].filter(Boolean); return { text: parts.join(' · '), bold: a.label.length }; };

  /**
   * Compose le livre. `imageOf(id, px)` rend { src, w, h } ou null (fichier absent ou illisible) ; il peut être asynchrone.
   * @returns { html, title, stats }
   */
  async function build(personId, { photoIds = null, friezeKeys = null, coverId = null, titles = {}, title = '', author = '', hideLiving = false, imageOf = () => null, portrait = null, generatedOn = new Date() } = {}) {
    const { p, moments, photos, acts, chapters } = gather(personId, hideLiving);
    const wanted = new Set(photoIds ?? suggest(photos));
    let missing = 0;
    const load = async (list) => {
      const out = [];
      for (const f of list) {
        const im = await imageOf(f.id, 1400);
        if (!im) { missing++; continue; }
        out.push({ ...f, src: im.src, ratio: Math.min(4, Math.max(0.25, im.w / im.h)), px: Math.max(im.w, im.h), caption: f.act ? actCaption(f) : photoCaption(f) });
      }
      return out;
    };
    const cover = coverId != null && photos.some((f) => f.id === coverId) ? await imageOf(coverId, 2400) : null;
    const pics = await load(photos.filter((f) => wanted.has(f.id)).slice(0, MAX_PHOTOS)), docs = await load(acts.slice(0, 40));
    const doc = L.createPages(), { photosFlow, compose, heading, scale, side: turn } = createFlow(doc, tools);
    const born = yearOf(p.birth_from ?? p.birth_to), died = yearOf(p.death_to ?? p.death_from);
    const life = born == null && died == null ? '' : died == null ? (p.gender === 'M' ? tr("Né en {0}", born) : p.gender === 'F' ? tr("Née en {0}", born) : tr("Naissance en {0}", born)) : `${born ?? '?'} – ${died}`;
    const bookTitle = title.trim() || p.name;

    const day = generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
    L.coverPages(doc, { cover, title: bookTitle, under: [life, author.trim()].filter(Boolean), note: tr("Livre établi le {0} avec PhotoWave Nexus, à partir de l'arbre et des photos de son auteur.", day) });

    // Page 3 : présentation.
    doc.fresh();
    const side = portrait ? 46 : 0, head = wrap(p.name, WIDTH - side, 26, 3);
    doc.put((portrait ? L.portrait(portrait, PAGE.left, doc.y(), 36, 45) : '') + box(PAGE.left + side, doc.y(), WIDTH - side + 8, null, `<h1>${lines(head)}</h1>`, '', 'font-size:26pt')
      + (life ? box(PAGE.left + side, doc.y() + head.length * 10.3 + 3, WIDTH - side, null, E(life), 'm', 'font-size:12.5pt') : ''), Math.max(portrait ? 45 : 0, head.length * 10.3 + 10) + 12);
    const bio = reports.biography(p.id, { hideLiving }).blocks;
    const block = (name) => bio.find((b) => b.title === name);
    doc.text((block(tr("Biographie")) || {}).text);
    if (p.notes) { doc.skip(4); doc.text(p.notes, { cls: 'm', pt: 10.5, lh: 5.7 }); }

    // Frise : toujours sur une page de gauche et la page de droite qui lui fait face.
    const onFrieze = new Set(friezeKeys ?? suggestFrieze(moments, photos));
    const cards = [...moments, ...photoMoments(pics)].filter((m) => onFrieze.has(m.key)).map((m) => ({ ...m, weight: WEIGHT[m.kind], photo: [...pics].filter((f) => (m.photoId ? f.id === m.photoId : f.moment === m.key)).sort((a, b) => b.score - a.score)[0] || null }));
    let friezeAt = null, dropped = 0;
    if (cards.length >= 3) {
      if (doc.count() % 2 === 0) doc.add('', { bare: true });
      const fr = frieze(p, cards, reports.isLiving(p) ? new Date().getFullYear() : null);
      friezeAt = doc.count() + 1; dropped = fr.dropped;
      doc.add(fr.left); doc.add(fr.right);
    }

    // Chapitres.
    const used = new Set();
    const all = [...moments.map((m) => ({ m, from: m.from, year: m.year })), ...pics.filter((f) => !f.moment && f.year != null).map((f) => ({ f, from: f.from, year: f.year })), ...docs.filter((a) => !a.moment && a.year != null).map((f) => ({ f, from: f.from ?? f.year * 10000, year: f.year }))]
      .sort((a, b) => a.from - b.from || (a.m ? 0 : 1) - (b.m ? 0 : 1));
    for (const c of chapters) {
      const items = all.filter((i) => i.year >= c.from && i.year <= c.to);
      if (!items.length) continue;
      const own = String(titles[c.key] || '').trim(), big = own || c.years;
      const free = items.filter((i) => i.f && !i.f.act).map((i) => i.f).concat(items.filter((i) => i.m).flatMap((i) => pics.filter((f) => f.moment === i.m.key).slice(1)));
      const hero = free.filter((f) => f.px >= 1000 && !isGroup(f)).sort((a, b) => b.score - a.score || b.ratio - a.ratio)[0];
      const t = wrap(big, WIDTH, 28, 2);
      const headHtml = (y) => (own ? box(PAGE.left, y, WIDTH, null, E(c.years), 'm', 'font-size:12.5pt;line-height:6mm') : '') + box(PAGE.left, y + (own ? 8 : 0), WIDTH + 8, null, `<h1>${lines(t)}</h1>`, '', 'font-size:28pt');
      const headH = (own ? 8 : 0) + t.length * 11.1;
      if (hero && free.length >= 3) {
        used.add(hero.id);
        const big2 = (await imageOf(hero.id, 2400)) || hero;
        const h = Math.min(205, PAGE.w / hero.ratio), w = h * hero.ratio, y = h + 14;
        doc.add(picture(big2.src, 0, 0, w, h) + headHtml(y) + L.caption(hero.caption, PAGE.left, y + headH + 4, WIDTH).html);
        doc.fresh();
      } else { doc.fresh(); doc.put(headHtml(doc.y()), headH + 10); }
      const flow = () => {
        let loose = [];
        const flush = () => { photosFlow(loose); loose = []; };
        for (const i of items) {
          if (i.f) { if (!used.has(i.f.id)) loose.push(i.f); continue; }
          flush();
          moment(i.m, pics.filter((f) => f.moment === i.m.key && !used.has(f.id)).concat(docs.filter((a) => a.moment === i.m.key)));
        }
        flush();
      };
      compose(flow); doc.close();
    }

    const rest = pics.filter((f) => !f.moment && f.year == null).concat(docs.filter((a) => !a.moment && a.year == null));
    if (rest.length) { doc.fresh(); heading(tr("Sans date")); compose(() => photosFlow(rest)); }
    const sources = (block(tr("Sources")) || {}).items || [];
    if (sources.length) { if (doc.room() < 40) doc.fresh(); heading(tr("Sources")); for (const s of sources) doc.text(s, { pt: 9.5, lh: 5, cls: 'm', after: 1.5 }); }

    return { html: L.document(bookTitle, doc.html()), title: bookTitle, stats: { pages: doc.count(), photos: pics.length, acts: docs.length, moments: moments.length, missing, friezeAt, friezeDropped: dropped } };

    /** Un moment et sa photo côte à côte, une fois à gauche, une fois à droite. */
    function beside(m, f) {
      const w = Math.min(108, 92 * f.ratio) * scale(), h = w / f.ratio, col = WIDTH - w - 9, right = turn();
      const label = wrap(m.label, col, 14), detail = wrap([m.date && m.date !== String(m.year) ? m.date : '', ageText(m.age), m.place].filter(Boolean).join(' · '), col, 10);
      // Sous la photo, seulement ce que le moment ne dit pas déjà.
      const cap = f.act ? f.caption : { text: [f.comment || (f.others.length && !m.otherId ? tr("Avec {0}", f.others.join(', ')) : ''), m.place ? '' : f.place].filter(Boolean).join(' · '), bold: 0 };
      const capH = L.caption(cap, 0, 0, w).h, total = Math.max(h + 2 + capH, 9 + label.length * 6.3 + detail.length * 5);
      doc.need(total);
      const y = doc.y(), px = right ? PAGE.left : PAGE.right - w, tx = right ? PAGE.left + w + 9 : PAGE.left;
      doc.put(picture(f.src, px, y, w, h) + L.caption(cap, px, y + h + 2, w).html + box(tx, y, col, null, String(m.year), 'yr') + box(tx, y + 9, col + 4, null, `<h2>${lines(label)}</h2>`, '', 'font-size:14pt;line-height:6.3mm')
        + (detail.length ? box(tx, y + 9 + label.length * 6.3 + 0.7, col + 4, null, lines(detail), 'm', 'font-size:10pt;line-height:5mm') : ''), total + 10);
    }

    function moment(m, files) {
      const lead = files.find((f) => !isGroup(f) && f.caption.text.length <= 170);
      if (lead) { beside(m, lead); photosFlow(files.filter((f) => f !== lead)); return; }
      const label = wrap(m.label, WIDTH - 26, 13), detail = [m.date && m.date !== String(m.year) ? m.date : '', ageText(m.age), m.place].filter(Boolean).join(' · ');
      const sub = detail ? wrap(detail, WIDTH - 26, 10) : [];
      const h = Math.max(7, label.length * 6 + sub.length * 5) + 5;
      const first = files.length ? Math.min(60, 40) : 0;
      doc.need(h + first);
      doc.put(box(PAGE.left, doc.y(), 24, null, String(m.year), 'yr') + box(PAGE.left + 24, doc.y(), WIDTH - 20, null, `<h2>${lines(label)}</h2>`, '', 'font-size:13pt;line-height:6mm')
        + (sub.length ? box(PAGE.left + 24, doc.y() + label.length * 6, WIDTH - 20, null, lines(sub), 'm', 'font-size:10pt;line-height:5mm') : ''), h);
      photosFlow(files);
      doc.skip(4);
    }

  }

  return { prepare, build };
}

// ─── Frise en double page ───────────────────────────────────────────────────
// L'axe du temps traverse les deux pages. Il saute la pliure (28 mm) pour qu'aucun moment ne s'y perde, et chaque carte
// tient entièrement sur une page, au-dessus ou au-dessous de l'axe, reliée à sa date.
const AXIS = 152, SPAN = [[18, 196], [14, 192]], GAP = 5, SLACK = 9;

function frieze(p, cards, nowYear) {
  const years = cards.map((c) => c.year);
  const born = yearOf(p.birth_from ?? p.birth_to), died = yearOf(p.death_to ?? p.death_from);
  const a = Math.min(born ?? Infinity, ...years), b = Math.max(a + 1, died ?? nowYear ?? -Infinity, ...years);
  const len = SPAN[0][1] - SPAN[0][0], at = (y) => { const d = (y - a) / (b - a) * 2 * len; return d <= len ? [0, SPAN[0][0] + d] : [1, SPAN[1][0] + d - len]; };
  const placed = [[], []];
  let dropped = 0;
  for (const side of [0, 1]) {
    let list = cards.filter((c) => at(c.year)[0] === side).map((c) => ({ ...c, x: at(c.year)[1] })).sort((m, n) => m.from - n.from);
    for (;;) {
      const fit = arrange(list, side);
      if (fit) { placed[side] = fit; break; }
      // Trop serré : d'abord moins de photos, puis on retire le moment le moins important.
      const light = [...list].filter((c) => c.photo).sort((m, n) => m.weight - n.weight || m.photo.score - n.photo.score)[0];
      if (light && list.filter((c) => c.photo).length > 2) light.photo = null;
      else { const least = [...list].sort((m, n) => m.weight - n.weight || !!m.photo - !!n.photo)[0]; list = list.filter((c) => c !== least); dropped++; }
    }
  }
  const step = b - a > 60 ? 10 : b - a > 25 ? 5 : 2;
  const ticks = [];
  for (let y = Math.ceil(a / step) * step; y <= b; y += step) ticks.push({ y, at: at(y) });
  const page = (side) => {
    const [x0, x1] = side ? [0, SPAN[1][1]] : [SPAN[0][0], 210];
    let html = box(x0, AXIS - 0.35, x1 - x0, 0.7, '', '', 'background:#1f2422');
    for (const t of ticks) if (t.at[0] === side && !placed[side].some((c) => Math.abs(c.x - t.at[1]) < 6)) html += box(t.at[1], AXIS, 0.25, 2, '', '', 'background:#8a8272') + box(t.at[1] - 8, AXIS + 2.4, 16, null, String(t.y), 'm', 'font-size:7.5pt;text-align:center');
    if (side === 0) {
      const t = wrap(p.name, 170, 28, 1);
      html += box(18, 20, 180, null, `<h1>${lines(t)}</h1>`, '', 'font-size:28pt') + box(18, 33, 170, null, E(died == null ? String(born ?? '') : `${born ?? '?'} – ${died}`), 'm', 'font-size:12.5pt');
    }
    for (const c of placed[side]) html += card(c);
    return html;
  };
  return { left: page(0), right: page(1), dropped };
}

/** Répartit les cartes d'une page entre le dessus et le dessous de l'axe. Rend null si elles ne tiennent pas. */
function arrange(list, side) {
  if (!list.length) return [];
  const [lo, hi] = SPAN[side];
  let best = null;
  const width = (c, k) => (c.photo ? Math.min(62, Math.max(38, 44 * Math.sqrt(c.photo.ratio))) : 42) * k;
  for (const k of [1.6, 1.35, 1.12, 1, 0.88]) {
    for (let mask = 0; mask < 1 << Math.min(list.length, 12); mask++) {
      const out = []; let cost = 0, ok = true;
      for (const lane of [0, 1]) {
        const row = list.filter((_, i) => ((mask >> i) & 1) === lane).map((c) => ({ ...c, lane, w: width(c, k) }));
        // De droite à gauche : chaque carte commence à sa date, ou plus à gauche si la place manque.
        let limit = hi;
        for (let i = row.length - 1; i >= 0 && ok; i--) { row[i].left = Math.min(row[i].x, limit - row[i].w); limit = row[i].left - GAP; if (row[i].left < lo) ok = false; }
        for (const c of row) { const off = Math.max(0, c.x - c.left - c.w); if (off > SLACK) ok = false; cost += off * 3 + (c.x - c.left) * 0.15; }
        cost += row.length ? 0 : 60;
        cost += row.filter((c) => c.photo).length ** 2 * 1.5 + row.length ** 2;
        out.push(...row);
      }
      for (let i = 1; i < list.length; i++) if (((mask >> i) & 1) === ((mask >> (i - 1)) & 1)) cost += 6;
      if (mask & 1) cost += 4;
      if (ok && (!best || cost < best.cost)) best = { cost, out };
    }
    if (best) return best.out;
  }
  return null;
}

function card(c) {
  const label = wrap(c.label, c.w, 11, 3);
  const detail = wrap([c.date && c.date !== String(c.year) ? c.date : '', c.age ? tr("à {0} an{1}", c.age, plural(c.age)) : '', c.place].filter(Boolean).join(', '), c.w, 8.5, 2);
  const textH = 7.5 + label.length * 5 + detail.length * 4;
  const up = c.lane === 0, top = up ? AXIS - 13 - textH : AXIS + 13;
  let html = box(c.left, top, c.w + 5, null, String(c.year), 'yr') + box(c.left, top + 7.5, c.w + 5, null, `<b>${lines(label)}</b>`, '', 'font-size:11pt;line-height:5mm') + (detail.length ? box(c.left, top + 7.5 + label.length * 5, c.w + 5, null, lines(detail), 'm', 'font-size:8.5pt;line-height:4mm') : '');
  if (c.photo) {
    const room = up ? top - 4 - 46 : 276 - (top + textH + 4);
    const h = Math.min(room, c.w / c.photo.ratio), w = h * c.photo.ratio;
    html += picture(c.photo.src, c.left, up ? top - 4 - h : top + textH + 4, w, h);
  }
  // Trait entre la date et sa carte (oblique si la carte est un peu décalée).
  const end = Math.min(c.left + c.w - 1, Math.max(c.left + 0.4, c.x)), y0 = up ? AXIS - 11 : AXIS, yDot = up ? 11 : 0, yEnd = up ? 0 : 11, minX = Math.min(end, c.x) - 1, w = Math.abs(end - c.x) + 2;
  html += `<svg class="b" style="left:${mm(minX)};top:${mm(y0)};width:${mm(w)};height:11mm" viewBox="0 0 ${w} 11"><path d="M${c.x - minX} ${yDot}L${end - minX} ${yEnd}" stroke="#1f2422" stroke-width=".35"/></svg>`;
  return html + box(c.x - 1.6, AXIS - 1.6, 3.2, 3.2, '', '', 'background:#c23b22;border-radius:50%;border:.5mm solid #fff');
}

module.exports = { createLifeBook, frieze, MAX_PHOTOS };
