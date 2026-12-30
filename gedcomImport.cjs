// Import GEDCOM 5.5 / 5.5.1 / 7 : individus, familles, noms, événements, lieux, notes.
// Les données sont toujours AJOUTÉES (jamais fusionnées) ; un même fichier n'est importé qu'une fois.
const { tr } = require('./i18n.cjs');
const crypto = require('crypto');
const { parseDate, toText } = require('./fuzzyDate.cjs');
const { readMedia } = require('./gedcomMedia.cjs');

const MAX_WARNINGS = 50;

/** Décode le fichier : UTF-8 (avec/sans BOM), UTF-16, sinon Windows-1252 (« ANSI »). */
function decodeGedcom(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/** Texte -> arbre de nœuds { level, xref, tag, value, children }. CONC/CONT sont fusionnés dans leur parent. */
function parseTree(text) {
  const roots = [];
  const stack = [];
  let ignored = 0;
  for (const raw of String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    if (!raw.trim()) continue;
    const m = raw.match(/^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?(\S+)(?:[ \t](.*))?$/);
    if (!m) { ignored++; continue; }
    const node = { level: Number(m[1]), xref: m[2] || null, tag: m[3].toUpperCase(), value: m[4] ?? '', children: [] };
    if (node.tag === 'CONC' || node.tag === 'CONT') {
      const parent = stack[node.level - 1];
      if (parent) parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value;
      continue;
    }
    stack.length = node.level;
    if (node.level === 0) roots.push(node);
    else if (stack[node.level - 1]) stack[node.level - 1].children.push(node);
    else { ignored++; continue; }
    stack[node.level] = node;
  }
  return { roots, ignored };
}

const kids = (n, tag) => (n ? n.children.filter((c) => c.tag === tag) : []);
const kid = (n, tag) => kids(n, tag)[0] || null;
const val = (n, tag) => { const c = kid(n, tag); return c ? c.value.trim() : ''; };

/** Marque « privé » d'une ligne : RESN (GEDCOM), ou les étiquettes propres à certains logiciels. RESN locked = « ne pas modifier », rien de secret. */
const isPrivate = (n) => !!n && n.children.some((c) => (c.tag === 'RESN' && /confidential|privacy/i.test(c.value)) || (/^_PRI(V|VE|VATE)$/.test(c.tag) && !/^(n|no|non|0|false)$/i.test(c.value.trim())));

function convertDate(raw) {
  let t = String(raw || '').trim();
  if (!t) return null;
  t = t.replace(/@#DGREGORIAN@\s*/gi, '').replace(/^\((.*)\)$/, '$1').replace(/^(EST|CAL)\b\.?\s*/i, 'ABT ');
  const p = parseDate(t);
  if (p.parts && /[?±]|\+\s*\/?\s*-|\bou\b/i.test(t)) return t;   // doute écrit à la main (« 1850 ? », « 1850 ou 1851 ») : compris, et gardé tel quel
  return p.parts ? toText(p) : String(raw).trim(); // non interprétable : texte d'origine conservé
}

function coord(s) {
  const m = String(s || '').trim().match(/^([NSEW])?\s*(-?\d+(?:[.,]\d+)?)\s*([NSEW])?$/i);
  if (!m) return null;
  const n = Number(m[2].replace(',', '.'));
  const hemi = (m[1] || m[3] || '').toUpperCase();
  return hemi === 'S' || hemi === 'W' ? -Math.abs(n) : n;
}

function parsePlace(node) {
  const plac = kid(node, 'PLAC');
  if (!plac) return {};
  const map = kid(plac, 'MAP');
  return { place: plac.value.trim() || null, lat: coord(val(map, 'LATI')), lon: coord(val(map, 'LONG')) };
}

function parseName(node) {
  const v = node.value || '';
  const m = v.match(/^(.*?)\s*\/(.*?)\/\s*(.*)$/);
  let given = m ? m[1] : v, surname = m ? m[2] : '';
  const suffix = m ? m[3] : '';
  given = val(node, 'GIVN') || given;
  surname = val(node, 'SURN') || surname;
  const nick = val(node, 'NICK');
  given = [given.trim(), suffix.trim()].filter(Boolean).join(' ');
  surname = surname.trim();
  return { given: given || null, surname: surname || null, nick, type: val(node, 'TYPE').toLowerCase() };
}

const NAME_KIND = { birth: 'naissance', married: 'mariage', aka: 'alias', maiden: 'naissance', religious: 'religieux', immigrant: 'immigration' };

const EVENT_TAGS = {
  CHR: 'christening', BAPM: 'baptism', BARM: 'bar-mitzvah', BASM: 'bas-mitzvah', BLES: 'blessing', CONF: 'confirmation',
  FCOM: 'first-communion', ORDN: 'ordination', BURI: 'burial', CREM: 'cremation', RESI: 'residence', EMIG: 'emigration',
  IMMI: 'immigration', NATU: 'naturalization', CENS: 'census', PROB: 'probate', WILL: 'will', GRAD: 'graduation',
  RETI: 'retirement', ADOP: 'adoption', EVEN: 'event',
};
const ATTR_TAGS = {
  RELI: 'religion', EDUC: 'education', TITL: 'title', PROP: 'property', NATI: 'nationality', CAST: 'caste',
  DSCR: 'description', IDNO: 'id-number', NCHI: 'children-count', NMR: 'marriages-count', FACT: 'fact',
};
const PEDI = { birth: 'biological', adopted: 'adoptive', foster: 'foster', sealing: 'sealing' };

// GEDCOM 7 : le rôle d'un témoin est une valeur normalisée (ROLE WITN, GODP…), précisée par PHRASE si OTHER.
const ROLE7 = { WITN: 'témoin', GODP: 'parrain', FATH: 'père', MOTH: 'mère', SPOU: 'conjoint', CHIL: 'enfant', HUSB: 'époux', FRND: 'ami', NGHBR: 'voisin', CLERGY: 'officiant', OFFICIATOR: 'officiant', PARENT: 'parent', MULT: 'multiple' };
function assocRole7(assoc) {
  const role = kid(assoc, 'ROLE');
  if (!role) return 'témoin';
  const code = role.value.trim().toUpperCase();
  return (code === 'OTHER' ? val(role, 'PHRASE') : ROLE7[code]) || 'témoin';
}

function noteText(node, notes) {
  return [...kids(node, 'NOTE'), ...kids(node, 'SNOTE')].map((n) => {
    const m = n.value.trim().match(/^@[^@\s]+@$/);
    return (m ? notes.get(n.value.trim()) : n.value) || '';
  }).map((s) => s.trim()).filter(Boolean).join('\n\n');
}

/** Citations d'un nœud : `SOUR @S1@` (source nommée) ou `SOUR texte libre`, avec PAGE, QUAY et NOTE. */
function citesOf(node, notes) {
  return kids(node, 'SOUR').map((s) => {
    const v = s.value.trim();
    const named = /^@[^@\s]+@$/.test(v);
    const q = Math.trunc(Number(val(s, 'QUAY')));
    return { xref: named ? v : null, inline: named ? null : v || null, page: val(s, 'PAGE') || null,
             quality: Number.isFinite(q) ? Math.min(3, Math.max(0, q)) : 0, note: noteText(s, notes) || null };
  }).filter((c) => c.xref || c.inline);
}

/** Lit un fichier GEDCOM déjà décodé. Ne touche pas à la base. */
function parseGedcom(text) {
  const { roots, ignored } = parseTree(text);
  const warnings = [];
  const warn = (m) => { if (warnings.length < MAX_WARNINGS) warnings.push(m); };
  if (ignored) warn(tr("{0} ligne(s) illisible(s) ignorée(s)", ignored));

  const head = roots.find((r) => r.tag === 'HEAD');
  const charset = val(head, 'CHAR').toUpperCase();
  if (charset === 'ANSEL') warn(tr("Encodage ANSEL : les caractères accentués peuvent être incorrects (réexportez en UTF-8 si possible)"));

  const notes = new Map(roots.filter((r) => (r.tag === 'NOTE' || r.tag === 'SNOTE') && r.xref).map((r) => [r.xref, r.value]));
  const privateNotes = new Set(roots.filter((r) => (r.tag === 'NOTE' || r.tag === 'SNOTE') && isPrivate(r)).map((r) => r.xref));
  const privateNote = (n) => [...kids(n, 'NOTE'), ...kids(n, 'SNOTE')].some((x) => isPrivate(x) || privateNotes.has(x.value.trim()));
  let unmarked = roots.filter((r) => (r.tag === 'SOUR' || r.tag === 'OBJE') && isPrivate(r)).length;      // PhotoWave n'a pas de marque pour elles : on le dira
  const individuals = [];
  const families = [];
  const sources = new Map(roots.filter((r) => r.tag === 'SOUR' && r.xref).map((r) => [r.xref, {
    title: val(r, 'TITL') || val(r, 'ABBR') || null, author: val(r, 'AUTH') || null, reference: val(r, 'PUBL') || null, notes: noteText(r, notes) || null,
  }]));

  for (const r of roots) {
    if (r.tag === 'INDI') {
      const names = kids(r, 'NAME').map(parseName);
      const main = names[0] || { given: null, surname: null };
      const display = [main.given, main.surname].filter(Boolean).join(' ').trim();
      const birth = kid(r, 'BIRT'), death = kid(r, 'DEAT');
      const sex = val(r, 'SEX').toUpperCase();
      const events = [], facts = [];
      for (const c of r.children) {
        if (EVENT_TAGS[c.tag]) {
          const pl = parsePlace(c);
          const note = noteText(c, notes);
          const value = c.value.trim();
          const typeLabel = c.tag === 'EVEN' ? (val(c, 'TYPE').toLowerCase() || 'event') : EVENT_TAGS[c.tag];
          events.push({
            private: isPrivate(c) || privateNote(c),
            type: typeLabel, date: convertDate(val(c, 'DATE')), place: pl.place, lat: pl.lat, lon: pl.lon,
            description: [value && value.toUpperCase() !== 'Y' ? value : '', note].filter(Boolean).join('\n') || null,
            cites: citesOf(c, notes),
            assoc: kids(c, 'ASSO').map((a) => ({ xref: a.value.trim(), role: val(a, 'RELA') || assocRole7(a) })),
          });
        } else if (c.tag === 'FACT' && val(c, 'TYPE')) {
          facts.push({ label: val(c, 'TYPE'), value: c.value.trim(), private: isPrivate(c) });      // rubrique personnelle (exportée par PhotoWave ou d'autres logiciels)
        } else if (ATTR_TAGS[c.tag]) {
          events.push({ private: isPrivate(c), type: ATTR_TAGS[c.tag], date: convertDate(val(c, 'DATE')), ...(({ place, lat, lon }) => ({ place, lat, lon }))(parsePlace(c)), description: c.value.trim() || null });
        }
      }
      unmarked += r.children.filter((c) => ['NAME', 'SOUR', 'OBJE', 'SEX'].includes(c.tag) && isPrivate(c)).length;
      individuals.push({
        xref: r.xref,
        private: isPrivate(r),
        privateFields: [(isPrivate(birth) || privateNote(birth)) && 'birth', (isPrivate(death) || privateNote(death)) && 'death', kids(r, 'OCCU').some(isPrivate) && 'profession', privateNote(r) && 'notes'].filter(Boolean),
        name: display || tr("Sans nom ({0})", r.xref),
        given: main.given, surname: main.surname,
        gender: sex === 'M' || sex === 'F' ? sex : null,
        birth: birth ? { date: convertDate(val(birth, 'DATE')), ...parsePlace(birth), note: noteText(birth, notes) || null } : null,
        death: death ? { date: convertDate(val(death, 'DATE')), ...parsePlace(death), note: noteText(death, notes) || null } : null,
        profession: kids(r, 'OCCU').map((o) => o.value.trim()).filter(Boolean).join(', ') || null,
        notes: noteText(r, notes) || null,
        altNames: names.slice(1).concat(names[0] && names[0].nick ? [{ given: names[0].nick, surname: null, type: 'surnom' }] : [])
          .map((n) => ({ kind: NAME_KIND[n.type] || n.type || 'alias', given: n.given, surname: n.surname })),
        events, facts,
        cites: citesOf(r, notes),
        famc: kids(r, 'FAMC').map((f) => ({ xref: f.value.trim(), pedi: PEDI[val(f, 'PEDI').toLowerCase()] || 'biological' })),
      });
      if (!display) warn(tr("Personne sans nom ({0})", r.xref));
    } else if (r.tag === 'FAM') {
      const marr = kid(r, 'MARR'), div = kid(r, 'DIV');
      const mp = marr ? parsePlace(marr) : {};
      families.push({
        xref: r.xref,
        private: isPrivate(r) || isPrivate(marr) || privateNote(marr) || isPrivate(div),
        husb: val(r, 'HUSB') || null, wife: val(r, 'WIFE') || null,
        children: kids(r, 'CHIL').map((c) => c.value.trim()),
        marriage: marr ? { date: convertDate(val(marr, 'DATE')), place: mp.place || null, note: noteText(marr, notes) || null, cites: citesOf(marr, notes) } : null,
        divorce: div ? { date: convertDate(val(div, 'DATE')) } : null,
      });
    }
  }
  if (unmarked) warn(tr("{0} nom(s), source(s) ou photo(s) sont marqués « privé » dans ce fichier : PhotoWave ne reprend pas cette marque pour eux, vérifiez-les après l'import.", unmarked));
  // Même parcours que ci-dessus : le rang d'un événement dans la fiche désigne events[rang].
  const isEvent = (c) => !!EVENT_TAGS[c.tag] || (!!ATTR_TAGS[c.tag] && !(c.tag === 'FACT' && val(c, 'TYPE')));
  const media = readMedia(roots, { convertDate, isEvent });
  const privates = individuals.reduce((n, p) => n + (p.private ? 1 : 0) + p.privateFields.length + [...p.events, ...p.facts].filter((e) => e.private).length, families.filter((f) => f.private).length);
  return { individuals, families, sources, media, privates, version: val(kid(head, 'GEDC'), 'VERS') || null, warnings, charset, source: val(head, 'SOUR') };
}

/** Importe dans la base. Retourne un rapport, ou { skipped } si ce fichier a déjà été importé. */
function importGedcom(gen, db, buffer, { force = false, onMedia = null } = {}) {
  const text = Buffer.isBuffer(buffer) ? decodeGedcom(buffer) : String(buffer);
  const sourceHash = crypto.createHash('sha256').update(text).digest('hex');
  if (!force && db.prepare('SELECT 1 FROM external_refs WHERE source = ? LIMIT 1').get(sourceHash)) {
    return { skipped: 'already-imported' };
  }
  const parsed = parseGedcom(text);
  if (!parsed.individuals.length) throw new Error(tr("Aucune personne trouvée : ce fichier ne ressemble pas à un GEDCOM."));

  const report = { people: 0, unions: 0, parentChild: 0, events: 0, names: 0, sources: 0, citations: 0, skipped: 0, warnings: [...parsed.warnings], source: parsed.source || null };
  const warn = (m) => { if (report.warnings.length < MAX_WARNINGS) report.warnings.push(m); };

  db.transaction(() => {
    const ids = new Map();
    const pendingAssoc = [];
    const eventIds = new Map();      // fiche du fichier -> identifiants de ses événements, dans l'ordre du fichier
    // Sources : une seule fois chacune, même citée cent fois.
    const srcIds = new Map();
    const sourceFor = (c) => {
      const key = c.xref || `inline:${c.inline}`;
      if (srcIds.has(key)) return srcIds.get(key);
      const def = c.xref ? parsed.sources.get(c.xref) : null;
      const title = (def && def.title) || c.inline || (c.xref ? `Source ${c.xref}` : null);
      if (!title) return null;
      const created = gen.createSource({ title, author: def?.author, reference: def?.reference, notes: def?.notes, kind: 'autre' });
      report.sources++;
      srcIds.set(key, created.id);
      return created.id;
    };
    const cite = (cites, type, id) => {
      for (const c of cites || []) {
        const sid = sourceFor(c);
        if (!sid) continue;
        try { gen.addCitation({ source_id: sid, target_type: type, target_id: id, page: c.page, quality: c.quality, note: c.note }); report.citations++; }
        catch (e) { warn(tr("Citation ignorée : {0}", e.message)); }
      }
    };
    const addRef = db.prepare('INSERT OR IGNORE INTO external_refs (person_id, source, ref) VALUES (?,?,?)');
    for (const p of parsed.individuals) {
      const patch = { name: p.name, gender: p.gender };
      if (p.given || p.surname) { patch.given = p.given; patch.surname = p.surname; }
      if (p.birth) {
        if (p.birth.note) patch.birth_note = p.birth.note;
        if (p.birth.date) patch.birth_date = p.birth.date;
        if (p.birth.place) Object.assign(patch, { birth_place: p.birth.place, birth_lat: p.birth.lat ?? undefined, birth_lon: p.birth.lon ?? undefined });
      }
      if (p.death) {
        patch.living = false;
        if (p.death.note) patch.death_note = p.death.note;
        if (p.death.date) patch.death_date = p.death.date;
        if (p.death.place) Object.assign(patch, { death_place: p.death.place, death_lat: p.death.lat ?? undefined, death_lon: p.death.lon ?? undefined });
      }
      if (p.profession) patch.profession = p.profession;
      if (p.notes) patch.notes = p.notes;
      if (p.private) patch.private = true;
      if (p.privateFields.length) patch.private_fields = p.privateFields;
      const person = gen.createPerson(patch);
      report.people++;
      if (p.xref) { ids.set(p.xref, person.id); addRef.run(person.id, sourceHash, p.xref); }
      cite(p.cites, 'person', person.id);
      for (const f of p.facts || []) { try { gen.saveCustomField(person.id, f); } catch (e) { warn(tr("Rubrique « {0} » ignorée : {1}", f.label, e.message)); } }
      for (const n of p.altNames) {
        if (!n.given && !n.surname) continue;
        gen.addName(person.id, n); report.names++;
      }
      for (const e of p.events) {
        const ev = gen.createEvent({ person_id: person.id, event_type: e.type, event_date: e.date, place_label: e.place, description: e.description, private: e.private });
        cite(e.cites, 'event', ev.id);
        if (!eventIds.has(p.xref)) eventIds.set(p.xref, []);
        eventIds.get(p.xref).push(ev.id);
        if (e.assoc && e.assoc.length) pendingAssoc.push({ eventId: ev.id, owner: person.id, assoc: e.assoc });
        report.events++;
      }
    }

    for (const pa of pendingAssoc) {          // témoins : possibles seulement une fois toutes les personnes créées
      for (const a of pa.assoc) {
        const pid = ids.get(a.xref);
        if (!pid || pid === pa.owner) continue;
        try { gen.addEventPerson(pa.eventId, pid, a.role); report.witnesses = (report.witnesses || 0) + 1; } catch (e) { warn(tr("Témoin ignoré : {0}", e.message)); }
      }
    }

    const pediOf = new Map(); // `${enfant}|${famille}` -> type de filiation
    for (const p of parsed.individuals) for (const f of p.famc) pediOf.set(`${p.xref}|${f.xref}`, f.pedi);

    for (const f of parsed.families) {
      const parents = [f.husb, f.wife].filter(Boolean).map((x) => ids.get(x)).filter(Boolean);
      if ([f.husb, f.wife].filter(Boolean).length !== parents.length) warn(tr("Famille {0} : parent introuvable", f.xref));
      if (parents.length === 2) {
        try {
          const uid = gen.addUnion(parents[0], parents[1], {
            kind: f.marriage ? 'marriage' : 'partnership',
            start_date: f.marriage?.date, end_date: f.divorce?.date, place: f.marriage?.place,
          });
          if (uid && (f.private || f.marriage?.note)) gen.updateUnion(uid, { ...(f.private ? { private: true } : {}), ...(f.marriage?.note ? { note: f.marriage.note } : {}) });
          if (uid) { report.unions++; cite(f.marriage?.cites, 'union', uid); }
        } catch (e) { report.skipped++; warn(tr("Union {0} ignorée : {1}", f.xref, e.message)); }
      }
      for (const c of f.children) {
        const child = ids.get(c);
        if (!child) { warn(tr("Famille {0} : enfant {1} introuvable", f.xref, c)); continue; }
        for (const parent of parents) {
          try { gen.addParent(parent, child, pediOf.get(`${c}|${f.xref}`) || 'biological'); report.parentChild++; }
          catch (e) { report.skipped++; warn(tr("Filiation ignorée ({0}) : {1}", f.xref, e.message)); }
        }
      }
    }
    if (onMedia) report.media = onMedia({ personOf: (x) => ids.get(x) || null, eventOf: (x, rank) => (eventIds.get(x) || [])[rank] || null });
  })();
  return report;
}

/** Fiches créées par un import précédent de ce même fichier : permet d'y rattacher les photos après coup. */
function importedPeople(db, buffer) {
  const hash = crypto.createHash('sha256').update(Buffer.isBuffer(buffer) ? decodeGedcom(buffer) : String(buffer)).digest('hex');
  return new Map(db.prepare('SELECT ref, person_id FROM external_refs WHERE source = ?').all(hash).map((r) => [r.ref, r.person_id]));
}


/** Ce que le fichier contient et comment il sera lu — sans rien écrire dans la base. */
function previewGedcom(db, buffer) {
  const text = Buffer.isBuffer(buffer) ? decodeGedcom(buffer) : String(buffer);
  const { roots } = parseTree(text);
  const parsed = parseGedcom(text);
  const walk = (n, fn) => { fn(n); for (const c of n.children) walk(c, fn); };
  let dates = 0, unreadable = 0;
  const dateSamples = new Map(), places = new Map();
  for (const r of roots) walk(r, (n) => {
    if (n.tag === 'DATE' && n.value.trim()) {
      dates++;
      const raw = n.value.trim(), read = convertDate(raw);
      if (read === raw && !parseDate(raw.replace(/@#DGREGORIAN@\s*/gi, '')).parts) unreadable++;
      if (dateSamples.size < 6 && !dateSamples.has(raw)) dateSamples.set(raw, read);
    } else if (n.tag === 'PLAC' && n.value.trim()) places.set(n.value.trim(), (places.get(n.value.trim()) || 0) + 1);
  });
  const head = roots.find((r) => r.tag === 'HEAD');
  const gedc = head ? kid(head, 'GEDC') : null;
  const hash = crypto.createHash('sha256').update(text).digest('hex');
  const ind = parsed.individuals;
  const topPlaces = [...places.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p]) => p);
  const commas = topPlaces.length ? Math.round(topPlaces.reduce((s, p) => s + p.split(',').length, 0) / topPlaces.length) : 0;
  return {
    version: gedc ? val(gedc, 'VERS') || null : null, generator: parsed.source || null, charset: parsed.charset || null,
    individuals: ind.length, families: parsed.families.length, sources: parsed.sources.size,
    men: ind.filter((p) => p.gender === 'M').length, women: ind.filter((p) => p.gender === 'F').length, noSex: ind.filter((p) => !p.gender).length,
    withBirth: ind.filter((p) => p.birth && (p.birth.date || p.birth.place)).length, withDeath: ind.filter((p) => p.death && (p.death.date || p.death.place)).length,
    withNames: ind.filter((p) => p.given || p.surname).length, noName: ind.filter((p) => !p.given && !p.surname).length,
    events: ind.reduce((s, p) => s + p.events.length, 0), dates, unreadableDates: unreadable,
    dateSamples: [...dateSamples.entries()].map(([raw, read]) => ({ raw, read })), placeSamples: topPlaces, placeLevels: commas,
    mediaRefs: parsed.media.length, privates: parsed.privates, warnings: parsed.warnings,
    alreadyImported: !!db.prepare('SELECT 1 FROM external_refs WHERE source = ? LIMIT 1').get(hash),
  };
}

module.exports = { decodeGedcom, parseGedcom, importGedcom, previewGedcom, importedPeople };
