// Trois rapports sur toute une famille : la frise (une barre par vie, puis les faits datés), les liens de parenté
// avec une personne, et le calendrier des anniversaires. Même forme de document que reports.cjs, qui les met en page.
const { tr, locale, getLang } = require('./i18n.cjs');

const MAX_PEOPLE = 3000;
const yearOf = (n) => (n == null ? null : Math.floor(n / 10000));
const exactDay = (from, to) => from != null && from === to && from % 100 !== 0 && Math.floor(from / 100) % 100 !== 0;
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** « père de Émile » → « père d'Émile » (en français seulement). */
const elide = (text) => (getLang() === 'en' ? text : text.replace(/ de (?=[AÀÂEÉÈÊËIÎÏOÔUÛH])/g, " d'"));

function createFamilyReports(gen, db, reports, { today = new Date() } = {}) {
  const thisYear = today.getFullYear();
  const everyone = () => new Map(db.prepare(`SELECT p.*, b.name AS birth_place, d.name AS death_place FROM people p
    LEFT JOIN places b ON b.id = p.birth_place_id LEFT JOIN places d ON d.id = p.death_place_id ORDER BY p.name COLLATE NOCASE, p.id`).all().map((p) => [p.id, p]));
  const allUnions = () => db.prepare(`SELECT u.*, pl.name AS place FROM unions u LEFT JOIN places pl ON pl.id = u.place_id ORDER BY u.start_from IS NULL, u.start_from, u.rowid`).all();
  const born = (p) => yearOf(p.birth_from ?? p.birth_to), died = (p) => yearOf(p.death_from ?? p.death_to);
  const status = (p) => gen.livingStatus(p, thisYear);
  const years = (p) => { const b = born(p), d = died(p); return b == null && d == null ? '' : `${b ?? '?'} – ${d ?? (status(p) === 'living' ? '' : '?')}`.trim(); };
  const by = (gender, m, f, n) => (gender === 'M' ? m : gender === 'F' ? f : n);
  const couple = (a, b) => { const [x, y] = [a.name, b.name].sort((m, n) => m.localeCompare(n)); return tr("{0} et {1}", x, y); };     // l'ordre enregistré n'a pas de sens
  const mustRoot = (people, id) => { const p = people.get(id); if (!p) throw new Error(tr("Personne introuvable")); return p; };

  // ─── Liens de parenté ──────────────────────────────────────────────────────
  function relationships(rootId, { hideLiving = false } = {}) {
    const people = everyone(), root = mustRoot(people, rootId), up = new Map(), partners = new Map();
    const push = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    for (const r of db.prepare('SELECT parent_id, child_id FROM parent_child').all()) push(up, r.child_id, r.parent_id);
    for (const u of allUnions()) { push(partners, u.a_id, u.b_id); push(partners, u.b_id, u.a_id); }
    const nameOf = (p) => (hideLiving && status(p) === 'living' ? tr("Personne vivante") : p.name);
    const depths = (id) => {
      const seen = new Map([[id, 0]]); let layer = [id];
      for (let d = 1; layer.length; d++) { const next = []; for (const x of layer) for (const q of up.get(x) || []) if (!seen.has(q)) { seen.set(q, d); next.push(q); } layer = next; }
      return seen;
    };
    const mine = depths(rootId), blood = new Map();
    for (const p of people.values()) {
      if (p.id === rootId) continue;
      let best = null;
      for (const [anc, dp] of depths(p.id)) {
        const dr = mine.get(anc); if (dr == null) continue;
        const t = dp + dr;
        if (!best || t < best.t) best = { t, dp, dr, via: [anc] };
        else if (t === best.t && dp === best.dp) best.via.push(anc);
      }
      if (best) blood.set(p.id, best);
    }
    const term = (p, l) => {
      const a = up.get(p.id) || [], b = up.get(rootId) || [];
      if (l.dp === 1 && l.dr === 1 && l.via.length === 1 && a.length > 1 && b.length > 1) return by(p.gender, tr("demi-frère"), tr("demi-sœur"), tr("demi-frère ou demi-sœur"));
      return gen.kinTerm(l.dp, l.dr, p.gender);
    };
    // Par alliance : d'abord les liens qui ont un nom (beau-père, gendre…), puis les conjoints des autres parents.
    const allied = new Map(), ally = (id, text, order) => { if (id !== rootId && !blood.has(id) && !allied.has(id)) allied.set(id, { text: elide(text), order }); };
    const g = (id) => people.get(id).gender;
    for (const s of partners.get(rootId) || []) ally(s, by(g(s), tr("conjoint"), tr("conjointe"), tr("conjoint(e)")), 0);
    const inLaw = { parent: (id) => by(g(id), tr("beau-père"), tr("belle-mère"), tr("beau-parent")), sibling: (id) => by(g(id), tr("beau-frère"), tr("belle-sœur"), tr("beau-frère ou belle-sœur")) };
    for (const s of partners.get(rootId) || []) for (const q of up.get(s) || []) ally(q, inLaw.parent(q), 1);
    for (const s of partners.get(rootId) || []) { const theirs = new Set(up.get(s) || []); if (theirs.size) for (const [child, list] of up) if (child !== s && list.some((q) => theirs.has(q))) ally(child, inLaw.sibling(child), 2); }
    for (const [id, l] of blood) for (const s of partners.get(id) || []) {
      if (l.dp === 0 && l.dr === 1) ally(s, inLaw.parent(s), 1);
      else if (l.dp === 1 && l.dr === 1) ally(s, inLaw.sibling(s), 2);
      else if (l.dp === 1 && l.dr === 0) ally(s, by(g(s), tr("gendre"), tr("belle-fille"), tr("gendre ou belle-fille")), 1);
    }
    for (const [id, l] of [...blood].sort((a, b) => a[1].t - b[1].t)) for (const s of partners.get(id) || []) {
      const p = people.get(id); ally(s, tr("{0} de {1} ({2})", by(g(s), tr("conjoint"), tr("conjointe"), tr("conjoint(e)")), nameOf(p), term(p, l)), 2 + l.t);
    }
    // Parents d'un même enfant sans union enregistrée : on dit ce qu'on sait, sans les supposer en couple.
    for (const [child, list] of up) if (list.some((q) => q === rootId || blood.has(q))) for (const q of list) ally(q, by(g(q), tr("père de {0}", nameOf(people.get(child))), tr("mère de {0}", nameOf(people.get(child))), tr("parent de {0}", nameOf(people.get(child)))), 3);
    const line = (p, link, common = '') => [nameOf(p), link, hideLiving && status(p) === 'living' ? '' : years(p), common];
    const groups = [[tr("Ancêtres"), (l) => l.dp === 0], [tr("Descendants"), (l) => l.dr === 0], [tr("Frères, sœurs et leurs descendants"), (l) => l.dr === 1], [tr("Oncles et tantes"), (l) => l.dp === 1], [tr("Cousins"), () => true]];
    const rows = groups.map(() => []);
    for (const [id, l] of blood) rows[groups.findIndex(([, test]) => test(l))].push([people.get(id), l]);
    const head = [tr("Nom"), tr("Lien"), tr("Années"), tr("Ancêtres communs")];
    const blocks = groups.map(([title], i) => ({
      kind: 'table', title, head: i < 2 ? head.slice(0, 3) : head,
      rows: rows[i].sort(([a, x], [b, y]) => x.t - y.t || x.dp - y.dp || (born(a) ?? 9999) - (born(b) ?? 9999)).map(([p, l]) => line(p, term(p, l), l.via.map((v) => nameOf(people.get(v))).join(', ')).slice(0, i < 2 ? 3 : 4)),
    })).filter((b) => b.rows.length);
    if (allied.size) blocks.push({ kind: 'table', title: tr("Par alliance"), head: head.slice(0, 3), rows: [...allied].sort((a, b) => a[1].order - b[1].order).map(([id, a]) => line(people.get(id), a.text).slice(0, 3)) });
    const total = blood.size + allied.size;
    if (!total) blocks.push({ kind: 'text', text: tr("Personne d'autre n'est encore relié à cette personne.") });
    return { title: elide(tr("La parenté de {0}", nameOf(root))), subtitle: tr("Liens de parenté · {0} personne{1}", total, total > 1 ? 's' : ''), blocks };
  }

  // ─── Anniversaires ─────────────────────────────────────────────────────────
  function birthdays({ year = thisYear, deceased = false } = {}) {
    const people = everyone(), months = Array.from({ length: 12 }, () => []);
    const alive = (p) => status(p) === 'living';
    const add = (n, name, text) => { const m = Math.floor(n / 100) % 100, d = n % 100; if (m >= 1 && m <= 12) months[m - 1].push({ d, name, text }); };
    for (const p of people.values()) {
      if (!exactDay(p.birth_from, p.birth_to) || born(p) > year || !(alive(p) || deceased)) continue;
      const age = year - born(p);
      if (alive(p)) add(p.birth_from, p.name, age ? tr("{0} an{1}", age, age > 1 ? 's' : '') : tr("naissance"));
      else add(p.birth_from, p.name, by(p.gender, tr("né en {0}, décédé", born(p)), tr("née en {0}, décédée", born(p)), tr("né(e) en {0}, décédé(e)", born(p))));
    }
    for (const u of allUnions()) {
      const a = people.get(u.a_id), b = people.get(u.b_id), y = yearOf(u.start_from);
      if (u.kind !== 'marriage' || !exactDay(u.start_from, u.start_to) || y >= year || (u.end_from ?? u.end_to ?? u.end_date) != null) continue;
      if (alive(a) && alive(b)) add(u.start_from, couple(a, b), tr("{0} an{1} de mariage", year - y, year - y > 1 ? 's' : ''));
      else if (deceased) add(u.start_from, couple(a, b), tr("mariés en {0}", y));
    }
    const count = months.reduce((s, m) => s + m.length, 0);
    const day = (m, d) => (m === 1 && d === 29 && !isLeap(year) ? '29' : new Date(year, m, d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' }));
    const blocks = months.map((list, m) => {
      const title = new Date(year, m, 1).toLocaleDateString(locale(), { month: 'long' });
      return { kind: 'days', title, rows: list.sort((a, b) => a.d - b.d || a.name.localeCompare(b.name)).map((r) => [day(m, r.d), r.name, r.text]) };
    });
    return { title: tr("Anniversaires {0}", year), subtitle: tr("{0} date{1} · seules les dates connues au jour près y figurent", count, count > 1 ? 's' : ''), blocks: [{ kind: 'calendar', months: blocks }] };
  }

  // ─── Frise familiale ───────────────────────────────────────────────────────
  const PER_PAGE = 25;
  function timeline(rootId, { scope = 'both', hideLiving = false } = {}) {
    const people = everyone(), root = mustRoot(people, rootId);
    const ids = scope === 'all' ? new Set(people.keys()) : gen.branchIds({ rootId, mode: ['ancestors', 'descendants'].includes(scope) ? scope : 'both' });
    const shown = [...people.values()].filter((p) => ids.has(p.id) && !(hideLiving && status(p) === 'living')), known = new Set(shown.map((p) => p.id));
    if (shown.length > MAX_PEOPLE) throw new Error(tr("La frise se limite à {0} personnes : choisissez une branche.", MAX_PEOPLE));
    const dated = shown.filter((p) => born(p) != null || died(p) != null).sort((a, b) => (born(a) ?? died(a)) - (born(b) ?? died(b)) || a.name.localeCompare(b.name));
    const weddings = new Map(), unions = allUnions().filter((u) => known.has(u.a_id) && known.has(u.b_id));
    for (const u of unions) { const y = yearOf(u.start_from ?? u.start_to); if (y != null) for (const id of [u.a_id, u.b_id]) weddings.set(id, [...(weddings.get(id) || []), y]); }
    const blocks = [];
    for (let i = 0; i < dated.length; i += PER_PAGE) {
      const bars = dated.slice(i, i + PER_PAGE).map((p) => {
        const b = born(p), d = died(p), alive = status(p) === 'living';
        return { name: p.name, root: p.id === rootId, birth: b, death: d, from: b ?? d, to: d ?? (alive ? thisYear : b), open: d == null && !alive, unknownStart: b == null, alive, label: years(p) + (b != null && d != null && d >= b ? ` (${tr("{0} an{1}", d - b, d - b > 1 ? 's' : '')})` : ''), unions: weddings.get(p.id) || [] };
      });
      blocks.push({ kind: 'lifelines', bars, from: Math.min(...bars.map((b) => b.from)), to: Math.max(...bars.map((b) => b.to)) });
    }
    const facts = [], fact = (from, to, text, what, place) => { const y = yearOf(from ?? to); if (y != null) facts.push({ n: from ?? to, y, row: [text || String(y), what, place || ''] }); };
    for (const p of shown) {
      fact(p.birth_from, p.birth_to, p.birth_date, tr("Naissance : {0}", p.name), p.birth_place);
      fact(p.death_from, p.death_to, p.death_date, tr("Décès : {0}", p.name), p.death_place);
      for (const e of db.prepare(`SELECT e.type, e.date_text, e.date_from, e.date_to, e.description, pl.name AS place FROM events e LEFT JOIN places pl ON pl.id = e.place_id
        WHERE e.person_id = ? AND e.type NOT IN ('birth', 'death', 'marriage') AND COALESCE(e.date_from, e.date_to) IS NOT NULL`).all(p.id)) fact(e.date_from, e.date_to, e.date_text, `${p.name} · ${gen.eventLabel(e.type)}${e.description ? ` : ${e.description}` : ''}`, e.place);
    }
    for (const u of unions) {
      const both = couple(people.get(u.a_id), people.get(u.b_id));
      fact(u.start_from, u.start_to, u.start_date, u.kind === 'marriage' ? tr("Mariage : {0}", both) : tr("Union : {0}", both), u.place);
    }
    facts.sort((a, b) => a.n - b.n);
    const decades = new Map();
    for (const f of facts) { const k = Math.floor(f.y / 10) * 10; decades.set(k, [...(decades.get(k) || []), f.row]); }
    for (const [k, rows] of decades) blocks.push({ kind: 'table', title: tr("Années {0}", k), head: [tr("Date"), tr("Événement"), tr("Lieu")], rows });
    if (!blocks.length) blocks.push({ kind: 'text', text: tr("Aucune date n'est encore connue dans cette partie de l'arbre.") });
    const missing = shown.length - dated.length, rootName = hideLiving && status(root) === 'living' ? tr("Personne vivante") : root.name;
    return {
      title: scope === 'all' ? tr("Frise de toute la famille") : elide(tr("Frise de la famille de {0}", rootName)), landscape: true, blocks,
      subtitle: [tr("{0} personne{1}", dated.length, dated.length > 1 ? 's' : ''), missing ? tr("sans aucune date, donc absentes : {0}", missing) : ''].filter(Boolean).join(' · '),
    };
  }
  return { relationships, birthdays, timeline };
}

// ─── Rendu des blocs propres à ces rapports ─────────────────────────────────
function renderFamilyBlock(b, E) {
  if (b.kind === 'calendar') {
    return `<div class="cal">${b.months.map((m) => `<section><h2>${E(m.title)}</h2>${m.rows.length ? `<table>${m.rows.map(([d, n, t]) => `<tr><td class="dd">${E(d)}</td><td>${E(n)}<div class="dt">${E(t)}</div></td></tr>`).join('')}</table>` : '<div class="dt">—</div>'}</section>`).join('')}</div>`;
  }
  if (b.kind !== 'lifelines') return null;
  const W = 980, LEFT = 210, RIGHT = 20, ROW = 21, TOP = 20, span = Math.max(1, b.to - b.from), step = [10, 20, 25, 50, 100, 200, 500].find((s) => span / s <= 12) || 1000;
  const min = Math.floor(b.from / step) * step, max = Math.max(min + step, Math.ceil(b.to / step) * step), X = (y) => Math.round((LEFT + ((y - min) / (max - min)) * (W - LEFT - RIGHT)) * 10) / 10, H = TOP + b.bars.length * ROW + 4;
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  let out = '';
  for (let y = min; y <= max; y += step) out += `<line x1="${X(y)}" x2="${X(y)}" y1="${TOP - 4}" y2="${H}" stroke="#e4dcc4" stroke-width="1"/><text x="${X(y)}" y="11" text-anchor="middle" font-size="10" fill="#6b7570">${y}</text>`;
  b.bars.forEach((p, i) => {
    const y = TOP + i * ROW, x0 = X(p.from), x1 = Math.max(x0 + 3, X(p.to)), ink = p.root ? '#b8432a' : '#a8925a';
    out += `<text x="${LEFT - 10}" y="${y + 13}" text-anchor="end" font-size="11.5"${p.root ? ' font-weight="700"' : ''} fill="#1f2422">${E(cut(p.name, 34))}</text>`;
    if (p.open || p.unknownStart) { const a = p.open ? x1 : Math.max(LEFT, x0 - 40), z = p.open ? Math.min(W - 2, x1 + 40) : x0; out += `<line x1="${a}" x2="${z}" y1="${y + 9}" y2="${y + 9}" stroke="${ink}" stroke-width="2" stroke-dasharray="3 4"/>`; }
    out += `<rect x="${x0}" y="${y + 1}" width="${Math.round((x1 - x0) * 10) / 10}" height="16" rx="3" fill="${ink}" fill-opacity="${p.alive ? '.45' : '.8'}"/>`;
    for (const u of p.unions) if (u >= p.from && u <= p.to) out += `<circle cx="${X(u)}" cy="${y + 9}" r="3.6" fill="#fff" stroke="#1f2422" stroke-width="1.2"/>`;
    const w = p.label.length * 5.4, after = x1 + (p.open ? 46 : 6);          // les années : à droite de la barre, sinon à gauche, sinon dedans
    const [lx, anchor] = after + w < W ? [after, 'start'] : x0 - (p.unknownStart ? 46 : 6) - w > LEFT ? [x0 - (p.unknownStart ? 46 : 6), 'end'] : [x0 + 6, 'start'];
    out += `<text x="${lx}" y="${y + 13}" text-anchor="${anchor}" font-size="10" fill="#39423e" stroke="#fff" stroke-width="3" paint-order="stroke">${E(p.label)}</text>`;
  });
  return `<div class="life"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" font-family="Georgia, 'Times New Roman', serif">${out}</svg><div class="dt">${E(tr("Une barre par vie ; rond : mariage ou union ; barre claire : personne vivante ; pointillés : date inconnue."))}</div></div>`;
}
const FAMILY_CSS = `
  .cal { columns: 2; column-gap: 26pt; } .cal section { break-inside: avoid-column; margin-bottom: 8pt; } .cal h2 { margin-top: 0; }
  .cal .dd { width: 25%; font-weight: 600; color: #7a6a3a; white-space: nowrap; } .dt { font-size: 9pt; color: #6b7570; }
  .life { break-after: page; break-inside: avoid; } .life:last-of-type { break-after: auto; }
`;
module.exports = { createFamilyReports, renderFamilyBlock, FAMILY_CSS };
