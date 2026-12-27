// « L'album » : un livre de photos, très peu de texte. On choisit une période, un album, un événement ou une branche.
// Chaque page est composée en cherchant la disposition qui remplit le mieux la feuille, sans jamais recadrer une photo.
const { tr, locale } = require('./i18n.cjs');
const { eventLabels } = require('./photoRename.cjs');
const L = require('./bookLayout.cjs');
const { NOT_REPLACED, yearOf, isExact, readable, namesCaption, featureCaption, isLong, whoIsWho, createPhotoTools } = require('./bookPhotos.cjs');
const { E, PAGE, mm, wrap, textW, box, lines, picture } = L;

const MAX_PHOTOS = 200, SUGGESTED = 80, PER_DAY = 4, LISTED = 1500, MIN_CHAPTER = 4;
const AREA = { left: 12, w: 186, top: 14, bottom: 276 }, HEIGHT = AREA.bottom - AREA.top, GAP = 4;
const label = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** `albumFiles(id)` rend les photos d'un album de l'application (y compris un album intelligent). */
function createAlbumBook(gen, db, reports, { albumFiles = () => [], albums = () => [] } = {}) {
  const tools = createPhotoTools(db);
  const FIELDS = 'f.id, f.name, f.taken_date, f.date_text, f.date_source, f.modified_at, f.comments, f.location, f.rating, f.is_favorite, f.width, f.height, f.sha256, f.faces_scanned';
  const PHOTOS = "f.id NOT IN (SELECT file_id FROM acts) AND COALESCE(f.file_type, '') <> 'pdf'";
  const all = db.prepare(`SELECT ${FIELDS} FROM afiles f WHERE ${PHOTOS} AND ${NOT_REPLACED}`), byIds = db.prepare(`SELECT ${FIELDS} FROM afiles f JOIN json_each(?) j ON j.value = f.id WHERE ${PHOTOS}`);
  const ofPeople = db.prepare(`SELECT ${FIELDS} FROM afiles f WHERE ${PHOTOS} AND ${NOT_REPLACED} AND f.id IN (SELECT mp.file_id FROM media_people mp JOIN json_each(?) j ON j.value = mp.person_id WHERE mp.status = 'confirmed')`);
  const anyFaces = db.prepare('SELECT x, w FROM faces WHERE file_id = ?');

  // ─── Ce que l'on peut mettre en album ───────────────────────────────────────
  const eventRows = db.prepare(`SELECT e.id, e.type, e.date_text, e.date_from, e.date_to, e.person_id, (SELECT COUNT(*) FROM event_files ef WHERE ef.event_id = e.id AND ef.file_id NOT IN (SELECT file_id FROM acts)) AS n FROM events e`);
  const eventGuests = db.prepare('SELECT person_id FROM event_people WHERE event_id = ?');
  const partners = db.prepare('SELECT CASE WHEN a_id = ? THEN b_id ELSE a_id END AS id FROM unions WHERE (a_id = ? OR b_id = ?) AND start_from IS NOT NULL AND start_from = ?');
  /** Personnes au centre de l'événement : les deux mariés, sinon la personne concernée. */
  const heroes = (e) => [e.person_id, ...(e.type === 'marriage' ? partners.all(e.person_id, e.person_id, e.person_id, e.date_from).map((r) => r.id) : [])];
  const nameOf = (id) => gen.getPerson(id)?.name || '';
  const eventName = (e) => { const t = eventLabels()[e.type] || label(e.type); return tr("{0} : {1}", t, [...new Set(heroes(e).map(nameOf))].sort((a, b) => a.localeCompare(b)).join(', ')); };

  function sources() {
    const years = all.all().map((f) => yearOf(tools.dateOf(f).from)).filter((y) => y != null);
    const events = new Map();                                      // un mariage noté sur les deux fiches n'apparaît qu'une fois
    for (const e of eventRows.all()) {
      if (!e.n) continue;
      const name = eventName(e), key = `${name}|${e.date_from}`, seen = events.get(key);
      if (!seen || e.n > seen.count) events.set(key, { id: e.id, name: [name, readable(e.date_text)].filter(Boolean).join(', '), from: e.date_from ?? Infinity, count: e.n });
    }
    return {
      from: years.length ? years.reduce((a, b) => Math.min(a, b)) : null, to: years.length ? years.reduce((a, b) => Math.max(a, b)) : null,
      albums: albums().filter((a) => a.file_count > 0).map((a) => ({ id: a.id, name: a.name, count: a.file_count })),
      events: [...events.values()].sort((a, b) => a.from - b.from).map(({ id, name, count }) => ({ id, name, count })),
    };
  }

  /** Photos et titre proposé pour un choix. `source` : { kind: 'period' | 'album' | 'event' | 'branch', … }. */
  function pick(source) {
    if (source.kind === 'album') {
      const a = albums().find((x) => x.id === source.albumId);
      if (!a) throw new Error(tr("Album introuvable"));
      return { rows: byIds.all(JSON.stringify(albumFiles(a.id).map((f) => f.id))), title: a.name, whole: true };
    }
    if (source.kind === 'event') {
      const e = eventRows.all().find((x) => x.id === source.eventId);
      if (!e) throw new Error(tr("Événement introuvable"));
      const main = heroes(e), twins = eventRows.all().filter((x) => x.type === e.type && x.date_from === e.date_from && main.includes(x.person_id));
      const ids = new Set(twins.flatMap((x) => db.prepare('SELECT file_id FROM event_files WHERE event_id = ?').all(x.id).map((r) => r.file_id)));
      // Les photos du même jour où l'on reconnaît l'une de ces personnes en font partie aussi.
      const people = [...main, ...twins.flatMap((x) => eventGuests.all(x.id).map((r) => r.person_id))];
      if (isExact(e.date_from, e.date_to)) for (const f of ofPeople.all(JSON.stringify(people))) if (tools.dateOf(f).from === e.date_from && tools.dateOf(f).to === e.date_from) ids.add(f.id);
      return { rows: byIds.all(JSON.stringify([...ids])), title: eventName(e), whole: true };
    }
    if (source.kind === 'branch') {
      const p = gen.getPerson(source.personId);
      if (!p) throw new Error(tr("Personne introuvable"));
      const ids = [...gen.branchIds({ rootId: p.id, mode: ['ancestors', 'descendants'].includes(source.mode) ? source.mode : 'both' })];
      return { rows: ofPeople.all(JSON.stringify(ids)), title: source.mode === 'ancestors' ? tr("Les ancêtres de {0}", p.name) : source.mode === 'descendants' ? tr("Les descendants de {0}", p.name) : tr("La famille autour de {0}", p.name) };
    }
    const from = Number.isInteger(source.from) ? source.from : null, to = Number.isInteger(source.to) ? source.to : null;
    if (from != null && to != null && from > to) throw new Error(tr("La première année doit être avant la dernière."));
    const rows = from == null && to == null ? all.all() : all.all().filter((f) => { const d = tools.dateOf(f); return d.from != null && (from == null || yearOf(d.from) >= from) && (to == null || yearOf(d.to) <= to); });
    return { rows, title: tr("Album de famille") };
  }

  function load(source, hideLiving) {
    const { rows, title, whole = false } = pick(source), seen = new Set(), out = [];
    for (const f of rows) {
      if (f.sha256 && seen.has(f.sha256)) continue;                  // copie exacte d'une photo déjà prise
      const people = tools.peopleOf(f.id);
      if (hideLiving && people.some((q) => reports.isLiving(gen.getPerson(q.id)))) continue;
      if (f.sha256) seen.add(f.sha256);
      const { from, to, date } = tools.dateOf(f), comment = (f.comments || '').trim();
      out.push({ id: f.id, name: f.name, from, to, year: yearOf(from), date, age: null, comment, place: (f.location || '').trim(), people, favorite: !!f.is_favorite, star: !!f.is_favorite || f.rating >= 4,
        scanned: !!f.faces_scanned && !f.faces_scanned.startsWith('error:'), side: Math.max(f.width || 0, f.height || 0),
        score: (f.is_favorite ? 10 : 0) + (f.rating || 0) * 2 + (comment ? 3 : 0) + Math.min(3, people.length) + (from != null ? 2 : 0) - (f.width && Math.max(f.width, f.height) < 700 ? 4 : 0) });
    }
    out.sort((a, b) => (a.from == null) - (b.from == null) || (a.from ?? 0) - (b.from ?? 0) || (a.to ?? 0) - (b.to ?? 0) || a.id - b.id);
    return { photos: out, title, whole };
  }

  const best = (a, b) => b.score - a.score || a.id - b.id;
  /** Un album ou un événement est pris en entier. Sinon, chaque époque est représentée, sans suite de photos du même jour. */
  function suggest(photos, whole) {
    if (whole && photos.length <= MAX_PHOTOS) return new Set(photos.map((f) => f.id));
    const buckets = new Map(), days = new Map(), out = new Set();
    for (const f of [...photos].sort(best)) { const k = f.year ?? 'none'; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(f); }
    const queues = [...buckets.values()];
    while (out.size < SUGGESTED && queues.some((q) => q.length)) {
      for (const q of queues) {
        while (q.length) {
          const f = q.shift(), d = isExact(f.from, f.to) ? f.from : null, n = days.get(d) || 0;
          if (d && n >= PER_DAY) continue;
          days.set(d, n + 1); out.add(f.id); break;
        }
        if (out.size >= SUGGESTED) break;
      }
    }
    return out;
  }

  /** Chapitres : une année ou une décennie chacun ; ceux qui auraient trop peu de photos sont réunis au suivant. */
  function chaptersOf(photos) {
    const dated = photos.filter((f) => f.year != null), undated = photos.filter((f) => f.year == null), out = [];
    if (dated.length) {
      const span = dated.at(-1).year - dated[0].year, unit = (y) => (span > 12 ? Math.floor(y / 10) * 10 : y);
      if (span < 2) out.push({ units: [dated[0].year], photos: dated });
      else for (const f of dated) {
        const u = unit(f.year), last = out.at(-1);
        if (last && last.units.at(-1) === u) last.photos.push(f);
        else if (last && last.photos.length < MIN_CHAPTER) { last.units.push(u); last.photos.push(f); } else out.push({ units: [u], photos: [f] });
      }
      if (out.length > 1 && out.at(-1).photos.length < MIN_CHAPTER) { const c = out.pop(); out.at(-1).units.push(...c.units); out.at(-1).photos.push(...c.photos); }
      for (const c of out) {
        const a = c.photos[0].year, b = c.photos.at(-1).year;
        c.key = String(c.units[0]); c.name = c.units.length === 1 && span > 12 ? tr("Les années {0}", c.units[0]) : a === b ? String(a) : `${a} – ${b}`;
      }
    }
    if (undated.length) out.push({ key: 'undated', name: out.length ? tr("Sans date") : tr("Photos"), photos: undated });
    return out;
  }

  function prepare(source, { hideLiving = false } = {}) {
    const { photos, title, whole } = load(source, hideLiving), chosen = suggest(photos, whole);
    const cover = [...photos].filter((f) => chosen.has(f.id)).sort((a, b) => b.score + b.people.length - a.score - a.people.length || a.id - b.id)[0];
    // Une très grande bibliothèque n'est pas affichée en entier : les photos proposées, puis les mieux notées.
    const listed = new Set([...chosen, ...[...photos].sort(best).map((f) => f.id)].slice(0, photos.length <= LISTED ? undefined : LISTED));
    return { title, coverId: cover?.id ?? null, maxPhotos: MAX_PHOTOS, total: photos.length, undated: photos.filter((f) => f.from == null).length,
      photos: photos.filter((f) => listed.has(f.id)).map((f) => ({ id: f.id, name: f.name, year: f.year, date: f.date, age: null, favorite: f.favorite, odd: false, selected: chosen.has(f.id) })) };
  }
  /** Chapitres pour les photos cochées, afin de pouvoir leur donner un titre. */
  function chapters(source, { hideLiving = false, photoIds = [] } = {}) {
    const wanted = new Set(photoIds);
    return chaptersOf(load(source, hideLiving).photos.filter((f) => wanted.has(f.id))).map((c) => ({ key: c.key, name: c.name, count: c.photos.length }));
  }

  /** Compose l'album. `imageOf(id, px)` rend { src, w, h } ou null. */
  async function build(source, { photoIds = null, coverId = null, titles = {}, title = '', author = '', hideLiving = false, spreads = true, imageOf = () => null, generatedOn = new Date() } = {}) {
    const { photos, title: proposed, whole } = load(source, hideLiving), wanted = new Set(photoIds ?? suggest(photos, whole));
    const cover = coverId != null && photos.some((f) => f.id === coverId) ? await imageOf(coverId, 2400) : null;
    let missing = 0;
    const ready = [];
    for (const f of photos.filter((x) => wanted.has(x.id)).slice(0, MAX_PHOTOS)) {
      const im = await imageOf(f.id, 1800);
      if (!im) { missing++; continue; }
      ready.push({ ...f, src: im.src, ratio: Math.min(4, Math.max(0.25, im.w / im.h)), caption: namesCaption(f), group: tools.isGroup(f) });
    }
    if (!ready.length) throw new Error(tr("Aucune photo à mettre dans l'album."));
    const list = chaptersOf(ready), dated = ready.filter((f) => f.year != null);
    const name = title.trim() || proposed, years = dated.length ? [...new Set([dated[0].year, dated.at(-1).year])].join(' – ') : '';

    const doc = L.createPages(), where = new Map(), contents = [];
    let doubles = 0;
    const seen = (f, n) => { for (const q of f.people) { if (!where.has(q.id)) where.set(q.id, { name: q.name, pages: new Set() }); where.get(q.id).pages.add(n); } };
    L.coverPages(doc, { cover, title: name, under: [years, author.trim()].filter(Boolean), note: tr("Album établi le {0} avec PhotoWave Nexus.", generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })) });
    const contentsPage = list.length >= 3 ? doc.add('') : null;

    for (const c of list) {
      const chapterTitle = String(titles[c.key] || '').trim() || (list.length > 1 ? c.name : '');
      const t = chapterTitle ? wrap(chapterTitle, AREA.w, 30, 2) : [], head = t.length ? t.length * 12.5 + 7 : 0;
      const wide = spreads && c.photos.length >= MIN_CHAPTER ? c.photos.filter(opens).sort(best)[0] : null;
      const pages = compose(c.photos.filter((f) => f !== wide), head);
      // Une double page commence toujours à gauche : on la glisse à l'endroit le plus proche de sa date où cela tombe juste.
      let at = -1;
      if (wide) {
        const after = pages.findIndex((p) => p.photos.some((f) => c.photos.indexOf(f) > c.photos.indexOf(wide)));
        const ideal = Math.max(1, after < 0 ? pages.length : after), fits = (k) => k >= 1 && k <= pages.length && (doc.count() + k) % 2 === 1;
        at = [ideal, ideal + 1, ideal - 1].find(fits) ?? -1;
      }
      const final = wide && at < 0 ? compose(c.photos, head) : pages;
      const big = at >= 0 ? await imageOf(wide.id, 3400) : null;
      if (chapterTitle) contents.push({ label: chapterTitle, page: doc.count() + 1 });
      final.forEach((p, i) => {
        if (i === at) spread();
        const n = doc.add((i === 0 && t.length ? box(AREA.left, AREA.top, AREA.w, null, `<h1>${lines(t)}</h1>`, '', 'font-size:30pt') : '') + p.html(i === 0 ? head : 0));
        p.photos.forEach((f) => seen(f, n));
        for (const more of p.next || []) doc.add(more);
      });
      if (at === final.length) spread();

      function spread() {
        const wd = Math.min(420, 280 * wide.ratio), hd = wd / wide.ratio, x = (420 - wd) / 2, y = hd > 262 ? 0 : (297 - hd - 10) / 2, src = (big || wide).src;
        const n = doc.add(picture(src, x, y, wd, hd) + L.caption(wide.caption, Math.max(x, AREA.left), y + hd + 3, AREA.w).html, { bare: true });
        doc.add(picture(src, x - 210, y, wd, hd), { bare: true });
        doubles++; seen(wide, n);
      }
    }

    if (where.size) { contents.push({ label: tr("Qui est dans l'album"), page: doc.count() + 1 }); index([...where.values()]); }
    if (contentsPage) {
      const step = Math.min(9.4, 225 / contents.length), pt = step < 7 ? 9 : 12;
      doc.set(contentsPage, box(PAGE.left, PAGE.top, 170, null, `<h1>${E(tr("Sommaire"))}</h1>`, '', 'font-size:24pt') + contents.map((c, i) => { const y = PAGE.top + 18 + i * step; return box(PAGE.left, y, 150, null, lines(wrap(c.label, 146, pt, 1)), '', `font-size:${pt}pt;line-height:${mm(step - 2.4)}`) + box(PAGE.right - 20, y, 20, null, String(c.page), 'r', `font-size:${pt}pt;line-height:${mm(step - 2.4)}`) + box(PAGE.left, y + step - 1.8, 170, 0.2, '', '', 'background:#ddd5c3'); }).join(''));
    }
    return { html: L.document(name, doc.html()), title: name, stats: { pages: doc.count(), photos: ready.length, chapters: list.length, doubles, people: where.size, missing } };

    /** Une photo peut s'ouvrir sur deux pages si elle est belle, assez grande, et si aucun visage ne tombe dans la pliure. */
    function opens(f) {
      return f.star && f.scanned && !f.group && !isLong(f) && f.side >= 2400 && f.ratio >= 1.4 && f.ratio <= 2.8 && anyFaces.all(f.id).every((x) => x.x > 0.53 || x.x + x.w < 0.47);
    }

    function index(people) {
      const items = people.map((p) => { const n = [...p.pages].sort((a, b) => a - b).join(', '); const beside = textW(n, 9) <= 26; return { name: wrap(p.name, beside ? 50 : 78, 10), n: wrap(n, 76, 9), beside }; }).sort((a, b) => a.name.join(' ').localeCompare(b.name.join(' ')));
      let col = 0, y = Infinity, page = 0, top = 0, html = '';
      const flush = () => { if (page) doc.set(page, html); };
      for (const it of items) {
        const h = it.name.length * 4.8 + (it.beside ? 0 : it.n.length * 4.4) + 2.4;
        if (y + h > PAGE.bottom) {
          if (page && col === 0) { col = 1; y = top; } else {
            flush(); page = doc.add(''); col = 0; const first = !html;
            html = first ? box(PAGE.left, PAGE.top, 170, null, `<h1>${E(tr("Qui est dans l'album"))}</h1>`, '', 'font-size:24pt') : ' ';
            y = top = first ? PAGE.top + 18 : PAGE.top;
          }
        }
        html += box(PAGE.left + col * 88, y, 82, null, lines(it.name), '', 'font-size:10pt;line-height:4.8mm') + box(PAGE.left + col * 88, y + (it.beside ? 0 : it.name.length * 4.8), it.beside ? 78 : 82, null, lines(it.n), it.beside ? 'm r' : 'm', `font-size:9pt;line-height:${it.beside ? 4.8 : 4.4}mm`);
        y += h;
      }
      flush();
    }
  }

  // ─── Composition des pages ──────────────────────────────────────────────────
  /** Découpe une suite de photos en pages. Les photos de groupe et celles qui ont un long récit ont leur page. */
  function compose(photos, head) {
    const out = [];
    let run = [];
    const flush = () => { if (run.length) out.push(...split(run, out.length ? 0 : head)); run = []; };
    for (const f of photos) { if (f.group || isLong(f)) { flush(); out.push(alone(f, out.length ? 0 : head)); } else run.push(f); }
    flush();
    return out;
  }

  /** Meilleur découpage : des pages bien remplies, des photos assez grandes, et pas deux fois de suite la même disposition. */
  function split(photos, head) {
    let states = [new Map([['', { cost: 0, pages: [] }]])];
    for (let i = 0; i < photos.length; i++) {
      for (const [sig, st] of states[i] || []) for (let k = 1; k <= 5 && i + k <= photos.length; k++) {
        const p = arrange(photos.slice(i, i + k), i ? 0 : head);
        const cost = st.cost + p.cost + 0.17 + (p.sig === sig ? 0.12 : 0), to = (states[i + k] ||= new Map()), old = to.get(p.sig);
        if (!old || cost < old.cost) to.set(p.sig, { cost, pages: [...st.pages, p] });
      }
    }
    return [...states[photos.length].values()].sort((a, b) => a.cost - b.cost)[0].pages;
  }

  const SPLITS = { 1: [[1]], 2: [[1, 1], [2]], 3: [[1, 2], [2, 1], [1, 1, 1], [3]], 4: [[2, 2], [1, 2, 1], [1, 3], [3, 1], [2, 1, 1], [1, 1, 2]], 5: [[2, 1, 2], [1, 2, 2], [2, 2, 1], [2, 3], [3, 2]] };
  function arrange(photos, head) {
    let top = null;
    for (const form of SPLITS[photos.length]) {
      let at = 0;
      const rows = form.map((n) => photos.slice(at, (at += n)));
      const full = rows.map((r) => (AREA.w - GAP * (r.length - 1)) / r.reduce((s, f) => s + f.ratio, 0));
      const notes = (k) => rows.map((r, i) => 2 + Math.max(0, ...r.map((f) => L.caption(f.caption, 0, 0, full[i] * k * f.ratio).h)));
      // Les légendes s'allongent quand les photos rétrécissent : quelques passes suffisent pour que tout tienne.
      let k = 1, cap = notes(1);
      const free = () => HEIGHT - head - 5 * (rows.length - 1) - cap.reduce((a, b) => a + b, 0), sum = full.reduce((a, b) => a + b, 0);
      for (let i = 0; i < 8 && sum * k > free() + 0.01; i++) { k = Math.max(0.05, Math.min(k * 0.98, free() / sum)); cap = notes(k); }
      const areas = rows.flatMap((r, i) => r.map((f) => ({ f, a: ((full[i] * k) ** 2 * f.ratio) / (AREA.w * HEIGHT), h: full[i] * k })));
      const cover = areas.reduce((s, x) => s + x.a, 0) + (head / HEIGHT);
      const cost = (1 - Math.min(1, cover)) ** 2 + (1 - k) * 0.35 + areas.reduce((s, x) => s + (x.h < 55 ? 0.25 : 0) + (x.f.favorite && x.a < 0.25 ? 0.08 : 0), 0);
      if (!top || cost < top.cost) top = { cost, rows, full, k, cap, sig: form.join('') };
    }
    const { rows, full, k, cap } = top, used = full.reduce((s, h, i) => s + h * k + cap[i], 0) + 5 * (rows.length - 1);
    return { cost: top.cost, sig: top.sig, photos, html(offset) {
      let y = AREA.top + offset + Math.max(0, (HEIGHT - offset - used) / (offset ? 6 : 2)), out = '';
      rows.forEach((r, i) => {
        const h = full[i] * k, w = r.reduce((s, f) => s + f.ratio * h, 0) + GAP * (r.length - 1);
        let x = AREA.left + (AREA.w - w) / 2;
        for (const f of r) { out += picture(f.src, x, y, f.ratio * h, h) + L.caption(f.caption, x, y + h + 2, f.ratio * h).html; x += f.ratio * h + GAP; }
        y += h + cap[i] + 5;
      });
      return out;
    } };
  }

  /** Une seule photo sur la page : un groupe avec « qui est qui », ou une photo et son récit (qui continue au besoin). */
  function alone(f, head) {
    const cap = featureCaption(f, f.group), key = whoIsWho(f, f.group ? tools.facesOf(f.id) : [], AREA.w), LH = 5.9, PT = 11, MAX = Math.floor(HEIGHT / LH);
    let story = isLong(f) ? wrap(f.comment, 150, PT) : [];
    const textH = L.caption(cap, 0, 0, AREA.w).h + 5 + key.h, room = HEIGHT - head - textH;
    const h = Math.max(40, Math.min(AREA.w / f.ratio, Math.max(room - (story.length ? story.length * LH + 5 : 0), Math.min(room, story.length ? 120 : room)))), w = h * f.ratio;
    const fit = Math.max(0, Math.floor((room - h - 5) / LH)), first = story.slice(0, fit), rest = story.slice(fit), next = [];
    const text = (l, y) => box(AREA.left, y, AREA.w, null, lines(l), 'txt', `font-size:${PT}pt;line-height:${mm(LH)}`);
    for (let i = 0; i < rest.length; i += MAX) next.push(text(rest.slice(i, i + MAX), AREA.top));
    return { photos: [f], next, html(offset) {
      const total = h + textH + (first.length ? first.length * LH + 5 : 0), x = AREA.left + (AREA.w - w) / 2, y = AREA.top + offset + Math.max(0, (HEIGHT - offset - total) / (offset ? 6 : 2));
      const c = L.caption(cap, AREA.left, y + h + 2, AREA.w), end = y + h + 2 + c.h;
      return picture(f.src, x, y, w, h) + key.tags(x, y, w, h) + c.html + key.html(AREA.left, end) + (first.length ? text(first, end + key.h + 5) : '');
    } };
  }

  return { sources, prepare, chapters, build };
}

module.exports = { createAlbumBook };
