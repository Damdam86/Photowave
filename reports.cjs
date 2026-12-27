// Rapports imprimables : fiche individuelle, fiche famille, liste d'ascendance (numéros Sosa), liste de descendance
// (numérotation d'Aboville ou Henry). Ce module construit un DOCUMENT (titres, tableaux, listes) puis le rend en HTML ;
// Electron transforme cette page en PDF. Tout texte saisi est échappé : un nom ne peut jamais injecter du code.

const { tr, getLang, locale } = require('./i18n.cjs');
const { describeDate, parseDate, toText } = require('./fuzzyDate.cjs');

const { renderFamilyBlock, FAMILY_CSS } = require('./familyReports.cjs');

const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ordinal = (n) => (getLang() === 'en' ? `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}` : `${n}ᵉ`);
const genLabel = (g) => [tr("Personne de départ"), tr("Parents"), tr("Grands-parents"), tr("Arrière-grands-parents"), tr("Arrière-arrière-grands-parents")][g] || tr("{0} génération", ordinal(g + 1));
const MAX_LINES = 5000;

function createReports(gen, db) {
  const nowYear = () => new Date().getFullYear();
  const SEX = { M: tr("Masculin"), F: tr("Féminin") };

  const fmtDate = (text) => {
    if (!text) return '';
    const d = describeDate(text);
    return d ? `${text} (${d.gregorian})` : text;
  };
  const place = (name) => (name ? ` ${tr("à {0}", name)}` : '');
  const isLiving = (p) => gen.livingStatus(p, nowYear()) === 'living';
  const fullName = (p, hide) => (hide && isLiving(p) ? tr("Personne vivante") : p.name);

  const birthLine = (p, hide) => (hide && isLiving(p) ? '' : [p.birth_date ? fmtDate(p.birth_date) : '', p.birth_place ? tr("à {0}", p.birth_place) : ''].filter(Boolean).join(' '));
  const deathLine = (p, hide) => (hide && isLiving(p) ? '' : [p.death_date ? fmtDate(p.death_date) : '', p.death_place ? tr("à {0}", p.death_place) : ''].filter(Boolean).join(' '));

  const parentRows = db.prepare(`SELECT parent_id, kind FROM parent_child WHERE child_id = ?
                                 ORDER BY CASE kind WHEN 'biological' THEN 0 WHEN 'adoptive' THEN 1 WHEN 'foster' THEN 2 ELSE 3 END, rowid`);
  const childRows = db.prepare(`SELECT c.child_id AS id FROM parent_child c JOIN people p ON p.id = c.child_id WHERE c.parent_id = ?
                                ORDER BY p.birth_from IS NULL, p.birth_from, p.name COLLATE NOCASE`);

  /** Père et mère d'une personne (le sexe place chacun, sinon l'ordre de saisie). */
  function parentsOf(personId) {
    const list = parentRows.all(personId).slice(0, 2).map((r) => gen.getPerson(r.parent_id)).filter(Boolean);
    if (list.length === 2) {
      const [a, b] = list;
      if ((a.gender === 'F' && b.gender !== 'F') || (b.gender === 'M' && a.gender !== 'M')) return { father: b, mother: a };
      return { father: a, mother: b };
    }
    if (list.length === 1) return list[0].gender === 'F' ? { mother: list[0] } : { father: list[0] };
    return {};
  }

  // ─── Fiche individuelle ────────────────────────────────────────────────────
  function personSheet(personId, { hideLiving = false } = {}) {
    const p = gen.getPerson(personId);
    if (!p) throw new Error(tr("Personne introuvable"));
    const hide = hideLiving && isLiving(p);
    const blocks = [];
    const state = [];
    if (SEX[p.gender]) state.push([tr("Sexe"), SEX[p.gender]]);
    if (!hide) {
      const b = birthLine(p, false), d = deathLine(p, false);
      if (b) state.push([tr("Naissance"), b]);
      if (d) state.push([tr("Décès"), d]);
      else if (p.living === 1) state.push([tr("Décès"), tr("Vivant(e)")]);
      if (p.profession) state.push([tr("Profession"), p.profession]);
      for (const n of gen.listNames(p.id)) state.push([n.kind ? tr("Autre nom ({0})", tr(n.kind)) : tr("Autre nom"), [n.given, n.surname].filter(Boolean).join(' ')]);
      for (const cf of gen.listCustomFields(p.id)) state.push([cf.label, cf.value]);
    } else state.push([tr("Information"), tr("Fiche masquée : personne vivante")]);
    blocks.push({ kind: 'kv', title: tr("État civil"), rows: state });

    if (!hide) {
      const { father, mother } = parentsOf(p.id);
      const parents = [];
      if (father) parents.push([tr("Père"), `${father.name}${father.birth_date ? tr(" · né(e) {0}", fmtDate(father.birth_date)) : ''}`]);
      if (mother) parents.push([tr("Mère"), `${mother.name}${mother.birth_date ? tr(" · né(e) {0}", fmtDate(mother.birth_date)) : ''}`]);
      if (parents.length) blocks.push({ kind: 'kv', title: tr("Parents"), rows: parents });

      const unions = gen.listUnionsFor(p.id);
      const sheets = gen.familySheets(p.id).sheets;
      for (const s of sheets) {
        const rows = [];
        if (s.partner) rows.push([tr("Conjoint(e)"), s.partner.name]);
        if (s.unionId) rows.push([{ marriage: tr("Mariage"), partnership: tr("Union libre"), pacs: 'PACS' }[s.kind] || tr("Union"), [s.start_date ? fmtDate(s.start_date) : tr("date inconnue"), s.place ? tr("à {0}", s.place) : ''].filter(Boolean).join(' ')]);
        if (s.end_date) rows.push([tr("Fin de l'union"), fmtDate(s.end_date)]);
        s.children.forEach((c, i) => rows.push([i === 0 ? tr("Enfants") : '', `${hideLiving && isLiving(gen.getPerson(c.id)) ? tr("Personne vivante") : c.name}${c.birth_date && !(hideLiving && isLiving(gen.getPerson(c.id))) ? ` · ${fmtDate(c.birth_date)}` : ''}`]));
        if (rows.length) blocks.push({ kind: 'kv', title: s.partner ? tr("Famille avec {0}", s.partner.name) : tr("Enfants"), rows });
      }
      void unions;

      const siblingIds = new Set();
      for (const r of parentRows.all(p.id)) for (const c of childRows.all(r.parent_id)) if (c.id !== p.id) siblingIds.add(c.id);
      if (siblingIds.size) blocks.push({ kind: 'list', title: tr("Frères et sœurs"), items: [...siblingIds].map((id) => gen.getPerson(id)).filter(Boolean).sort((a, b) => (a.birth_from ?? 1e9) - (b.birth_from ?? 1e9)).map((s) => `${fullName(s, hideLiving)}${s.birth_date && !(hideLiving && isLiving(s)) ? ` · ${fmtDate(s.birth_date)}` : ''}`) });

      const events = gen.listEvents(p.id);
      if (events.length) {
        blocks.push({ kind: 'list', title: tr("Événements"), items: events.map((e) => {
          const who = e.role ? tr(" — {0} chez {1}", tr(e.role), e.owner_name) : '';
          const witnesses = !e.role ? gen.listEventPeople(e.id).map((w) => `${w.name} (${tr(w.role)})`) : [];
          return `${e.event_type}${e.event_date ? ` · ${fmtDate(e.event_date)}` : ''}${e.place_label ? ` · ${e.place_label}` : ''}${who}${e.description ? ` — ${e.description}` : ''}${witnesses.length ? tr(" — avec {0}", witnesses.join(', ')) : ''}`;
        }) });
      }
      if (p.notes) blocks.push({ kind: 'text', title: tr("Notes"), text: p.notes });

      const cites = [...gen.listCitations('person', p.id), ...events.flatMap((e) => gen.listCitations('event', e.id))];
      if (cites.length) {
        const QUALITY = [tr("non évaluée"), tr("douteuse"), tr("plausible"), tr("certaine")];
        blocks.push({ kind: 'list', title: tr("Sources"), items: cites.map((c) => `${c.source_title}${c.page ? `, ${c.page}` : ''} · ${tr("fiabilité {0}", QUALITY[c.quality])}${c.source_reference ? ` · ${c.source_reference}` : ''}`) });
      }
    }
    return { title: fullName(p, hideLiving), subtitle: tr("Fiche individuelle"), blocks };
  }

  // ─── Fiche famille ─────────────────────────────────────────────────────────
  function familySheet(personId, partnerId = null, { hideLiving = false } = {}) {
    const p = gen.getPerson(personId);
    if (!p) throw new Error(tr("Personne introuvable"));
    const sheets = gen.familySheets(personId).sheets.filter((s) => (partnerId ? s.partner && s.partner.id === partnerId : true));
    if (!sheets.length) throw new Error(tr("Aucune famille à présenter pour cette personne"));
    const blocks = [];
    for (const s of sheets) {
      const partner = s.partner ? gen.getPerson(s.partner.id) : null;
      const person = (q, label) => {
        const hide = hideLiving && isLiving(q);
        return { kind: 'kv', title: label, rows: [[tr("Nom"), fullName(q, hideLiving)], ...(hide ? [] : [[tr("Naissance"), birthLine(q, false)], [tr("Décès"), deathLine(q, false)], [tr("Profession"), q.profession || '']].filter((r) => r[1]))] };
      };
      blocks.push(person(p, tr("Époux ou parent")));
      if (partner) blocks.push(person(partner, tr("Conjoint(e)")));
      if (s.unionId) blocks.push({ kind: 'kv', title: tr("Union"), rows: [[tr("Type"), { marriage: tr("Mariage"), partnership: tr("Union libre"), pacs: 'PACS' }[s.kind] || tr("Union")], [tr("Date"), s.start_date ? fmtDate(s.start_date) : ''], [tr("Lieu"), s.place || ''], [tr("Fin"), s.end_date ? fmtDate(s.end_date) : '']].filter((r) => r[1]) });
      blocks.push({ kind: 'table', title: tr("Enfants ({0})", s.children.length), head: [tr("Nom"), tr("Naissance"), tr("Décès")], rows: s.children.map((c) => { const q = gen.getPerson(c.id); return [fullName(q, hideLiving), hideLiving && isLiving(q) ? '' : fmtDate(c.birth_date), hideLiving && isLiving(q) ? '' : fmtDate(c.death_date)]; }) });
    }
    return { title: sheets.length === 1 && sheets[0].partner ? tr("{0} et {1}", p.name, sheets[0].partner.name) : p.name, subtitle: tr("Fiche famille"), blocks };
  }

  // ─── Ascendance : numérotation Sosa-Stradonitz ────────────────────────────
  /** Personne de départ = 1 ; père = 2n, mère = 2n + 1. */
  function ascendants(personId, { generations = 5, hideLiving = false } = {}) {
    const root = gen.getPerson(personId);
    if (!root) throw new Error(tr("Personne introuvable"));
    const max = Math.min(12, Math.max(1, Math.trunc(Number(generations)) || 5));
    const byGen = [];
    let count = 0;
    const visit = (p, sosa, g, path) => {
      if (g >= max || count >= MAX_LINES || path.has(p.id)) return;
      (byGen[g] = byGen[g] || []).push({ sosa, p });
      count++;
      const { father, mother } = parentsOf(p.id);
      const next = new Set(path).add(p.id);
      if (father) visit(father, sosa * 2, g + 1, next);
      if (mother) visit(mother, sosa * 2 + 1, g + 1, next);
    };
    visit(root, 1, 0, new Set());
    const blocks = byGen.map((rows, g) => ({
      kind: 'table', title: tr("Génération {0} · {1}", g + 1, genLabel(g)), head: [tr("N° Sosa"), tr("Nom"), tr("Naissance"), tr("Décès"), tr("Profession")],
      rows: rows.sort((a, b) => a.sosa - b.sosa).map(({ sosa, p }) => { const hide = hideLiving && isLiving(p); return [String(sosa), fullName(p, hideLiving), hide ? '' : birthLine(p, false), hide ? '' : deathLine(p, false), hide ? '' : p.profession || '']; }),
    }));
    return { title: tr("Ascendance de {0}", fullName(root, hideLiving)), subtitle: tr("Liste d'ascendance · numérotation Sosa · {0} personne{1} sur {2} génération{3}", count, count > 1 ? 's' : '', byGen.length, byGen.length > 1 ? 's' : ''), blocks };
  }

  // ─── Descendance : numérotation d'Aboville (1, 1.1, 1.2.1…) ou Henry (1, 11, 12, 121…) ────────
  const numberOf = (path, numbering) => (numbering === 'henry'
    ? path.map((n, i) => (i === 0 ? '1' : n < 10 ? String(n) : `(${n})`)).join('')
    : path.join('.'));

  function descendants(personId, { generations = 5, hideLiving = false, numbering = 'aboville' } = {}) {
    const root = gen.getPerson(personId);
    if (!root) throw new Error(tr("Personne introuvable"));
    const max = Math.min(12, Math.max(1, Math.trunc(Number(generations)) || 5));
    const lines = [];
    const spouseOf = (p) => gen.listUnionsFor(p.id).map((u) => `${hideLiving && isLiving(gen.getPerson(u.partner_id)) ? tr("Personne vivante") : u.partner_name}${u.start_date && !hideLiving ? ` (${u.kind === 'marriage' ? tr("mariage") : tr("union")} ${fmtDate(u.start_date)})` : ''}`);
    const walk = (p, path, depth, seen) => {
      if (lines.length >= MAX_LINES) return;
      const hide = hideLiving && isLiving(p);
      lines.push({ depth, num: numberOf(path, numbering), name: fullName(p, hideLiving), birth: hide ? '' : birthLine(p, false), death: hide ? '' : deathLine(p, false), spouses: hide ? [] : spouseOf(p) });
      if (depth + 1 >= max) return;
      const next = new Set(seen).add(p.id);
      let i = 0;
      for (const c of childRows.all(p.id)) {
        if (next.has(c.id)) continue;
        const child = gen.getPerson(c.id);
        if (child) walk(child, [...path, ++i], depth + 1, next);
      }
    };
    walk(root, [1], 0, new Set());
    return { title: tr("Descendance de {0}", fullName(root, hideLiving)), subtitle: tr("Liste de descendance · numérotation {0} · {1} personne{2}", numbering === 'henry' ? 'Henry' : tr("d'Aboville"), lines.length, lines.length > 1 ? 's' : ''), blocks: [{ kind: 'tree', lines }] };
  }


  // ─── Ascendance en graphique (arbre horizontal, A4 paysage) ────────────────
  const CARD_W = 214, CARD_H = 74, GAP_X = 46, GAP_Y = 12;
  function pedigree(personId, { generations = 4, hideLiving = false } = {}) {
    const root = gen.getPerson(personId);
    if (!root) throw new Error(tr("Personne introuvable"));
    const G = Math.min(5, Math.max(2, Math.trunc(Number(generations)) || 4));
    const cards = [], links = [];
    let deepest = 0;
    const place = (p, depth, sosa, top, trail) => {
      const { father, mother } = parentsOf(p.id);
      const fa = father && !trail.has(father.id) ? father : null, mo = mother && !trail.has(mother.id) ? mother : null;
      const make = (y) => {
        const hide = hideLiving && isLiving(p);
        const by = p.birth_from != null || p.birth_to != null ? Math.floor((p.birth_from ?? p.birth_to) / 10000) : null;
        const dy = p.death_to != null || p.death_from != null ? Math.floor((p.death_to ?? p.death_from) / 10000) : null;
        const lines = [fullName(p, hideLiving)];
        if (!hide) { if (by || dy) lines.push(`(${by ?? '?'}${dy ? ` – ${dy}` : ' –'})`); if (p.profession) lines.push(p.profession); else if (p.birth_place) lines.push(p.birth_place); }
        cards.push({ depth, sosa, y, lines });
        deepest = Math.max(deepest, depth);
      };
      if (depth + 1 >= G || (!fa && !mo)) { make(top + 0.5); return { height: 1, y: top + 0.5, sosa }; }
      const next = new Set(trail).add(p.id);
      const f = fa ? place(fa, depth + 1, sosa * 2, top, next) : null;
      const m = mo ? place(mo, depth + 1, sosa * 2 + 1, top + (f ? f.height : 1), next) : null;
      const ys = [f && f.y, m && m.y].filter((v) => v != null);
      const y = ys.reduce((a, b) => a + b, 0) / ys.length;
      make(y);
      for (const c of [f, m]) if (c) links.push({ from: [depth, y], to: [depth + 1, c.y] });
      return { height: (f ? f.height : 1) + (m ? m.height : 1), y, sosa };
    };
    const res = place(root, 0, 1, 0, new Set());
    const depth = deepest + 1, rows = res.height;
    const width = depth * (CARD_W + GAP_X) - GAP_X, height = rows * (CARD_H + GAP_Y) - GAP_Y;
    const X = (d) => d * (CARD_W + GAP_X), Y = (row) => (row - 0.5) * (CARD_H + GAP_Y);
    return {
      title: tr("Ascendance de {0}", fullName(root, hideLiving)), subtitle: tr("Arbre d'ascendance · {0} personne{1} sur {2} génération{3} · numéros Sosa en haut à droite de chaque carte", cards.length, cards.length > 1 ? 's' : '', depth, depth > 1 ? 's' : ''),
      landscape: true,
      blocks: [{
        kind: 'pedigree', width, height,
        cards: cards.map((c) => ({ x: X(c.depth), y: Y(c.y), w: CARD_W, h: CARD_H, sosa: c.sosa, lines: c.lines })),
        links: links.map((l) => { const x1 = X(l.from[0]) + CARD_W, y1 = Y(l.from[1]) + CARD_H / 2, x2 = X(l.to[0]), y2 = Y(l.to[1]) + CARD_H / 2; return `M ${x1} ${y1} H ${x1 + GAP_X / 2} V ${y2} H ${x2}`; }),
      }],
    };
  }

  // ─── Biographie rédigée à partir des données ──────────────────────────────
  /** « le 12 juin 1890 », « en juin 1890 », « en 1890 », « vers 1890 », « avant 1900 », « le 18 brumaire an VIII (9 novembre 1799) ». */
  function datePhrase(text) {
    if (!text) return '';
    const d = parseDate(text);
    if (!d.parts) return String(text);
    const body = toText(d);
    const eq = describeDate(d);
    const withEq = eq && d.kind === 'exact' ? `${body} (${eq.gregorian})` : body;
    if (d.kind === 'exact') return tr("le {0}", withEq);
    if (d.kind === 'month' || d.kind === 'year') return tr("en {0}", withEq);
    return withEq;
  }
  const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
  // Les phrases de la biographie : la grammaire diffère trop (genre, ordre, temps) pour une traduction mot à mot.
  const PHRASES = {
    fr: {
      verbs: {
        baptism: (g) => `est ${g('baptisé', 'baptisée', 'baptisé(e)')}`, christening: (g) => `est ${g('baptisé', 'baptisée', 'baptisé(e)')}`,
        census: () => 'figure au recensement', residence: () => 'habite', military: () => 'effectue son service militaire',
        migration: () => 'change de pays', emigration: () => 'émigre', immigration: () => 'immigre', education: () => 'fait ses études',
        graduation: () => 'obtient un diplôme', burial: (g) => `est ${g('inhumé', 'inhumée', 'inhumé(e)')}`, cremation: (g) => `est ${g('incinéré', 'incinérée', 'incinéré(e)')}`,
        occupation: () => 'exerce un métier', will: () => 'rédige son testament', adoption: (g) => `est ${g('adopté', 'adoptée', 'adopté(e)')}`,
        confirmation: (g) => `est ${g('confirmé', 'confirmée', 'confirmé(e)')}`, 'first-communion': () => 'fait sa première communion',
      },
      nouns: { marriage: 'du mariage', baptism: 'du baptême', christening: 'du baptême', census: 'du recensement', 'birth-registration': 'de la déclaration de naissance', 'death-registration': 'de la déclaration de décès', burial: 'des obsèques' },
      he: 'il', she: 'elle',
      born: (name, g) => `${name} est ${g('né', 'née', 'né(e)')}`,
      childOf: (g, parents) => `${g('fils', 'fille', 'enfant')} de ${parents.join(' et de ')}`,
      isChild: (name, f) => `${name} est ${f}.`,
      noBirth: (name) => `Les circonstances de la naissance de ${name} ne sont pas documentées.`,
      siblings: (S, b, s_, o, list) => `${S} a ${[b && `${b} frère${b > 1 ? 's' : ''}`, s_ && `${s_} sœur${s_ > 1 ? 's' : ''}`, o && `${o} frère${o > 1 ? 's' : ''} ou sœur${o > 1 ? 's' : ''}`].filter(Boolean).join(' et ')} : ${list}.`,
      job: (S, job) => `${S} exerce la profession de ${job}.`,
      role: (role, noun, owner) => `est ${role} lors ${noun || "d'un événement"} de ${owner}`,
      trade: (job) => `exerce le métier de ${job}`,
      other: (type, desc) => `fait l'objet d'un événement : ${type}${desc ? ` (${desc})` : ''}`,
      lives: (where) => `habite${where}`,
      married: (S, partner, tail) => `${S} épouse ${partner}${tail}.`,
      pacs: (S, partner, tail) => `${S} conclut un PACS avec ${partner}${tail}.`,
      couple: (S, partner, tail) => `${S} vit en couple avec ${partner}${tail}.`,
      unionEnd: (d) => ` L'union prend fin ${d}.`,
      kidsOfUnion: (n, list) => `De cette union ${n > 1 ? `naissent ${n} enfants` : 'naît 1 enfant'} : ${list}.`,
      kids: (S, n, list) => `${S} a ${n > 1 ? 'des enfants' : 'un enfant'} : ${list}.`,
      died: (S, d, where, age) => `${S} meurt${d ? ` ${d}` : ''}${where}${age != null ? `, à l'âge de ${age} an${age > 1 ? 's' : ''}` : ''}.`,
      alive: (S, g) => `${S} est ${g('vivant', 'vivante', 'vivant(e)')}.`,
    },
    en: {
      verbs: {
        baptism: () => 'was baptised', christening: () => 'was christened', census: () => 'appeared in the census', residence: () => 'lived', military: () => 'did military service',
        migration: () => 'moved to another country', emigration: () => 'emigrated', immigration: () => 'immigrated', education: () => 'studied',
        graduation: () => 'graduated', burial: () => 'was buried', cremation: () => 'was cremated', occupation: () => 'was working', will: () => 'made a will',
        adoption: () => 'was adopted', confirmation: () => 'was confirmed', 'first-communion': () => 'made a first communion',
      },
      nouns: { marriage: 'wedding', baptism: 'baptism', christening: 'christening', census: 'census entry', 'birth-registration': 'birth registration', 'death-registration': 'death registration', burial: 'funeral' },
      he: 'he', she: 'she',
      born: (name) => `${name} was born`,
      childOf: (g, parents) => `${g('son', 'daughter', 'child')} of ${parents.join(' and ')}`,
      isChild: (name, f) => `${name} was the ${f}.`,
      noBirth: (name) => `The circumstances of ${name}’s birth are not documented.`,
      siblings: (S, b, s_, o, list) => `${S} had ${[b && `${b} brother${b > 1 ? 's' : ''}`, s_ && `${s_} sister${s_ > 1 ? 's' : ''}`, o && `${o} sibling${o > 1 ? 's' : ''}`].filter(Boolean).join(' and ')}: ${list}.`,
      job: (S, job) => `${S} worked as: ${job}.`,
      role: (role, noun, owner) => `was recorded as ${role} at ${owner}’s ${noun || 'event'}`,
      trade: (job) => `was working as: ${job}`,
      other: (type, desc) => `was the subject of an event: ${type}${desc ? ` (${desc})` : ''}`,
      lives: (where) => `lived${where}`,
      married: (S, partner, tail) => `${S} married ${partner}${tail}.`,
      pacs: (S, partner, tail) => `${S} entered a civil partnership (PACS) with ${partner}${tail}.`,
      couple: (S, partner, tail) => `${S} lived with ${partner} as a couple${tail}.`,
      unionEnd: (d) => ` The union ended ${d}.`,
      kidsOfUnion: (n, list) => `They had ${n > 1 ? `${n} children` : '1 child'}: ${list}.`,
      kids: (S, n, list) => `${S} had ${n > 1 ? `${n} children` : 'one child'}: ${list}.`,
      died: (S, d, where, age) => `${S} died${d ? ` ${d}` : ''}${where}${age != null ? `, aged ${age}` : ''}.`,
      alive: (S) => `${S} is living.`,
    },
  };

  function biography(personId, { hideLiving = false } = {}) {
    const p = gen.getPerson(personId);
    if (!p) throw new Error(tr("Personne introuvable"));
    if (hideLiving && isLiving(p)) return { title: tr("Personne vivante"), subtitle: tr("Biographie"), blocks: [{ kind: 'text', title: '', text: tr("Cette personne est vivante : sa biographie est masquée.") }] };
    const g = (m, f, u) => (p.gender === 'M' ? m : p.gender === 'F' ? f : u);
    const P = PHRASES[getLang()];
    const first = (p.given || p.name.split(/\s+/)[0] || p.name);
    const subject = g(P.he, P.she, first);
    const Subject = cap(subject);
    const para = [];

    // Naissance et parents
    const { father, mother } = parentsOf(p.id);
    const nameOf = (q) => fullName(q, hideLiving);
    let birth = P.born(p.name, g);
    const bd = datePhrase(p.birth_date);
    if (bd) birth += ` ${bd}`;
    if (p.birth_place) birth += place(p.birth_place);
    const known = [father, mother].filter(Boolean).map(nameOf);
    const filiation = known.length ? P.childOf(g, known) : '';
    if (!bd && !p.birth_place) para.push(filiation ? P.isChild(p.name, filiation) : P.noBirth(p.name));
    else para.push(`${birth}${filiation ? `, ${filiation}` : ''}.`);

    // Fratrie
    const sibIds = new Set();
    for (const r of parentRows.all(p.id)) for (const c of childRows.all(r.parent_id)) if (c.id !== p.id) sibIds.add(c.id);
    if (sibIds.size) {
      const sibs = [...sibIds].map((id) => gen.getPerson(id)).filter(Boolean).sort((a, b) => (a.birth_from ?? 1e9) - (b.birth_from ?? 1e9));
      const brothers = sibs.filter((x) => x.gender === 'M').length, sisters = sibs.filter((x) => x.gender === 'F').length, others = sibs.length - brothers - sisters;
      para.push(P.siblings(Subject, brothers, sisters, others, sibs.map((x) => nameOf(x)).join(', ')));
    }
    if (p.profession) para.push(P.job(Subject, p.profession.toLowerCase()));

    // Événements de la vie (hors mariage, traité avec les unions)
    const events = gen.listEvents(p.id).filter((e) => (e.role || !['birth', 'death'].includes(e.event_type)) && (!(e.event_type === 'marriage' && !e.role) && e.event_type !== 'birth-registration' && e.event_type !== 'death-registration' || e.role));
    const sentences = [];
    for (const e of events) {
      const when = datePhrase(e.event_date);
      const where = place(e.place_label);
      let verbPhrase;
      if (e.role) verbPhrase = P.role(tr(e.role), P.nouns[e.event_type], e.owner_name);
      else if (e.event_type === 'occupation' && e.description) verbPhrase = P.trade(e.description.toLowerCase());
      else if (P.verbs[e.event_type]) verbPhrase = P.verbs[e.event_type](g);
      else verbPhrase = P.other(e.event_type, e.description);
      const body = e.event_type === 'residence' && !e.role ? P.lives(where) : `${verbPhrase}${where}`;
      sentences.push(when ? `${cap(when)}, ${subject} ${body}.` : `${Subject} ${body}.`);
    }
    if (sentences.length) para.push(sentences.join(' '));

    // Unions et enfants
    const sheets = gen.familySheets(p.id).sheets;
    const familyText = [];
    for (const sh of sheets) {
      const kids = sh.children.map((c) => { const q = gen.getPerson(c.id); const hid = hideLiving && isLiving(q); return hid ? tr("Personne vivante") : `${c.name}${c.birth_date ? ` (${toText(c.birth_date) || c.birth_date})` : ''}`; });
      let line = '';
      if (sh.partner) {
        const w = datePhrase(sh.start_date), tail = `${w ? ` ${w}` : ''}${place(sh.place)}`;
        const partnerName = fullName(gen.getPerson(sh.partner.id), hideLiving);
        line = (sh.kind === 'marriage' ? P.married : sh.kind === 'pacs' ? P.pacs : P.couple)(Subject, partnerName, tail);
        if (sh.end_date) line += P.unionEnd(datePhrase(sh.end_date));
      }
      if (kids.length) line += `${line ? ' ' : ''}${sh.partner ? P.kidsOfUnion(kids.length, kids.join(', ')) : P.kids(Subject, kids.length, kids.join(', '))}`;
      if (line) familyText.push(line);
    }
    if (familyText.length) para.push(familyText.join(' '));

    // Décès
    const dd = datePhrase(p.death_date);
    if (dd || p.death_place) {
      const by = p.birth_from != null ? Math.floor(p.birth_from / 10000) : null, dy = p.death_to != null ? Math.floor(p.death_to / 10000) : null;
      let age = by != null && dy != null && dy >= by ? dy - by : null;
      const exact = p.birth_from != null && p.birth_from === p.birth_to && p.death_from != null && p.death_from === p.death_to;
      if (exact && age != null && (p.death_from % 10000) < (p.birth_from % 10000)) age -= 1;
      para.push(P.died(Subject, dd, place(p.death_place), age));
    } else if (p.living === 1) para.push(P.alive(Subject, g));

    const blocks = [{ kind: 'text', title: tr("Biographie"), text: para.join('\n\n') }];
    if (p.notes) blocks.push({ kind: 'text', title: tr("Notes"), text: p.notes });
    const cites = [...gen.listCitations('person', p.id), ...gen.listEvents(p.id).flatMap((e) => gen.listCitations('event', e.id))];
    if (cites.length) blocks.push({ kind: 'list', title: tr("Sources"), items: [...new Set(cites.map((c) => `${c.source_title}${c.page ? `, ${c.page}` : ''}`))] });
    return { title: nameOf(p), subtitle: tr("Biographie"), blocks };
  }

  return { personSheet, familySheet, ascendants, descendants, pedigree, numberOf, biography, datePhrase, parentsOf, childIdsOf: (id) => childRows.all(id).map((r) => r.id), isLiving };
}

// ─── Rendu HTML ──────────────────────────────────────────────────────────────
const CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { font-family: "Georgia", "Times New Roman", serif; color: #1f2422; font-size: 10.5pt; line-height: 1.4; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 2pt; font-weight: 600; }
  .sub { color: #6b7570; font-size: 10pt; margin-bottom: 14pt; border-bottom: 1.5px solid #c9b88a; padding-bottom: 6pt; }
  h2 { font-size: 11pt; margin: 14pt 0 4pt; text-transform: uppercase; letter-spacing: .06em; color: #7a6a3a; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 4pt; }
  th { text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .05em; color: #6b7570; border-bottom: 1px solid #c9b88a; padding: 3pt 4pt; }
  td { padding: 3pt 4pt; border-bottom: 1px solid #ece7d8; vertical-align: top; }
  tr { break-inside: avoid; }
  .kv td:first-child { width: 28%; color: #6b7570; }
  ul { margin: 0; padding-left: 14pt; } li { margin: 1.5pt 0; }
  .tree div { padding: 2pt 0; break-inside: avoid; }
  .tree b { color: #7a6a3a; margin-right: 6pt; }
  .tree .d { color: #4b5550; font-size: 9.5pt; margin-left: 4pt; }
  .gen td:first-child { width: 11%; font-weight: 600; color: #7a6a3a; }
  .foot { margin-top: 18pt; font-size: 8pt; color: #98a09b; text-align: center; }
  p.text { white-space: pre-wrap; margin: 0; }
  .ped .pc { position: absolute; box-sizing: border-box; border: 1px solid #c9b88a; border-radius: 5px; padding: 4px 8px; background: #fffdf6; overflow: hidden; font-size: 10.5px; line-height: 1.3; }
  .ped .pc.root { background: #f3ecd4; border-color: #7a6a3a; }
  .ped .pc b { display: block; font-size: 12px; padding-right: 18px; } .ped .pc div { color: #4b5550; }
  .ped .sn { position: absolute; top: 3px; right: 6px; font-size: 8.5px; color: #98a09b; }
`;

/** Document → page HTML (sans aucun script, avec une politique de sécurité qui interdit tout chargement). */
function renderHtml(doc, { generatedOn = new Date() } = {}) {
  const body = doc.blocks.map((b) => {
    const head = b.title ? `<h2>${E(b.title)}</h2>` : '';
    if (b.kind === 'kv') return `${head}<table class="kv"><tbody>${b.rows.map(([k, v]) => `<tr><td>${E(k)}</td><td>${E(v)}</td></tr>`).join('')}</tbody></table>`;
    if (b.kind === 'list') return `${head}<ul>${b.items.map((i) => `<li>${E(i)}</li>`).join('')}</ul>`;
    if (b.kind === 'text') return `${head}<p class="text">${E(b.text)}</p>`;
    if (b.kind === 'table') return `${head}<table class="${b.head[0] === tr("N° Sosa") ? 'gen' : ''}"><thead><tr>${b.head.map((h) => `<th>${E(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${E(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    if (b.kind === 'pedigree') {
      // Le graphique est réduit pour tenir sur une page A4 paysage (zone utile ≈ 986 × 580 px).
      const s = Math.min(1, 986 / b.width, 580 / b.height);
      const n = (v) => Math.round(v * 100) / 100;
      return `<div style="width:${n(b.width * s)}px;height:${n(b.height * s)}px;position:relative"><div class="ped" style="width:${n(b.width)}px;height:${n(b.height)}px;transform:scale(${n(s * 1000) / 1000});transform-origin:0 0">
        <svg width="${n(b.width)}" height="${n(b.height)}" style="position:absolute;left:0;top:0">${b.links.map((d) => `<path d="${d.replace(/[^0-9MHV. -]/g, '')}" fill="none" stroke="#b9ae8a" stroke-width="1.4"/>`).join('')}</svg>
        ${b.cards.map((c) => `<div class="pc${c.sosa === 1 ? ' root' : ''}" style="left:${n(c.x)}px;top:${n(c.y)}px;width:${c.w}px;height:${c.h}px"><span class="sn">${E(c.sosa)}</span><b>${E(c.lines[0])}</b>${c.lines.slice(1).map((l) => `<div>${E(l)}</div>`).join('')}</div>`).join('')}
      </div></div>`;
    }
    const family = renderFamilyBlock(b, E);
    if (family != null) return family;
    if (b.kind === 'tree') return `<div class="tree">${b.lines.map((l) => {
      const detail = [l.birth && `✦ ${l.birth}`, l.death && `† ${l.death}`, ...l.spouses.map((s) => `⚭ ${s}`)].filter(Boolean).join('  ·  ');
      return `<div style="margin-left:${l.depth * 14}pt"><b>${E(l.num)}</b>${E(l.name)}${detail ? `<span class="d">${E(detail)}</span>` : ''}</div>`;
    }).join('')}</div>`;
    return '';
  }).join('\n');
  const date = generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  return `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${E(doc.title)}</title><style>${FAMILY_CSS}${doc.landscape ? CSS.replace('@page { size: A4; }', '@page { size: A4 landscape; }') : CSS}</style></head><body><h1>${E(doc.title)}</h1><div class="sub">${E(doc.subtitle)}</div>${body}<div class="foot">${E(tr("Établi le {0} avec PhotoWave Nexus", date))}</div></body></html>`;
}

module.exports = { ordinal, createReports, renderHtml, escapeHtml: E };
