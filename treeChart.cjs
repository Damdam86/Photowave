// Grands arbres à imprimer : ascendance, descendance, sablier, éventail ou famille entière, avec les portraits, sur une seule page
// (à la taille voulue, de l'A4 au rouleau de plusieurs mètres) ou découpés en feuilles A4 à assembler.
const { tr, locale, getLang } = require('./i18n.cjs');
const { withoutLoops } = require('./familyLoops.cjs');
const { layoutTree } = require('./treeLayout.cjs');
const { E, wrap, textW } = require('./bookLayout.cjs');

const PAPER = { a4: [210, 297], a3: [297, 420], a2: [420, 594], a1: [594, 841], a0: [841, 1189] };
const MAX_SIDE = 5000;            // un PDF ne dépasse pas 200 pouces (5,08 m) de côté
const MARGIN = 12, PT = 0.3528, SERIF = 'Georgia, "Times New Roman", serif';
const INK = '#1f2422', SOFT = '#6b6456', RED = '#c23b22', LINE = '#8f8672';
const TINTS = ['#8f8672', '#a3563f', '#4d7a78', '#8a6d1f', '#6a6390', '#5d7d45', '#9a5b7c', '#4a6d95'];   // une couleur par famille quand des traits se croisent
const CARDS = { tall: { w: 34, h: 47 }, wide: { w: 58, h: 22 }, plainTall: { w: 34, h: 17 }, plainWide: { w: 50, h: 14 } };
const yearOf = (n) => (n == null ? null : Math.floor(n / 10000));
const r2 = (v) => Math.round(v * 100) / 100;

function createTreeChart(gen, db, reports) {
  const births = new Map(db.prepare('SELECT id, COALESCE(birth_from, birth_to) / 10000 AS y FROM people').all().map((p) => [p.id, p.y]));
  const { rows: parentRows, cut } = withoutLoops(db.prepare('SELECT parent_id, child_id, kind FROM parent_child').all(), (id) => births.get(id) ?? null);
  const unionRows = db.prepare('SELECT a_id, b_id FROM unions').all();
  const parentsOf = new Map(), childrenOf = new Map(), matesOf = new Map();
  const put = (m, k, v) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(v)) m.get(k).push(v); };
  // Deux parents par personne au plus : les parents biologiques d'abord. Les autres liens restent dans la fiche.
  const rank = { biological: 0, adoptive: 1 };
  for (const r of [...parentRows].sort((a, b) => (rank[a.kind] ?? 2) - (rank[b.kind] ?? 2))) if ((parentsOf.get(r.child_id) || []).length < 2) { put(parentsOf, r.child_id, r.parent_id); put(childrenOf, r.parent_id, r.child_id); }
  for (const u of unionRows) { put(matesOf, u.a_id, u.b_id); put(matesOf, u.b_id, u.a_id); }
  for (const list of parentsOf.values()) if (list.length === 2) { put(matesOf, list[0], list[1]); put(matesOf, list[1], list[0]); }
  const of = (m, id) => m.get(id) || [];

  function select(rootId, type, generations) {
    const ids = new Set([rootId]), spread = (next, limit) => { const seen = new Set([rootId]); let layer = [rootId]; for (let g = 1; g < limit && layer.length; g++) { const out = []; for (const id of layer) for (const n of next(id)) if (!seen.has(n)) { seen.add(n); out.push(n); } layer = out; } return seen; };
    if (type === 'whole') { for (const id of spread((x) => [...of(parentsOf, x), ...of(childrenOf, x), ...of(matesOf, x)], Infinity)) ids.add(id); return ids; }
    if (type !== 'descendants') for (const id of spread((x) => of(parentsOf, x), generations)) ids.add(id);
    if (type === 'descendants' || type === 'hourglass') for (const id of spread((x) => of(childrenOf, x), generations)) { ids.add(id); for (const m of of(matesOf, id)) ids.add(m); }
    return ids;
  }

  const describe = (id, hideLiving) => {
    const p = gen.getPerson(id), hidden = hideLiving && reports.isLiving(p);
    const by = yearOf(p.birth_from ?? p.birth_to), dy = yearOf(p.death_to ?? p.death_from);
    return { id, hidden, sex: p.gender, order: p.birth_from ?? p.birth_to ?? 99999999, name: hidden ? tr("Personne vivante") : p.name, years: hidden ? '' : by && dy ? `${by} – ${dy}` : by ? (reports.isLiving(p) ? `${by}` : `${by} –`) : dy ? `– ${dy}` : '',
      extra: hidden ? '' : p.profession || p.birth_place || '' };
  };
  const initials = (n) => n.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
  const text = (x, y, s, pt, o = '') => `<text x="${r2(x)}" y="${r2(y)}" font-size="${r2(pt * PT)}" ${o}>${E(s)}</text>`;
  const clip = (s, w, pt) => wrap(s, w, pt, 1)[0] || '';
  const face = (id, src, x, y, w, h, who, round) => {
    const shape = round ? `<circle cx="${r2(x + w / 2)}" cy="${r2(y + h / 2)}" r="${r2(w / 2)}"` : `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}"`;
    if (!src) return `${shape} fill="#efe8d8"/>${text(x + w / 2, y + h / 2 + w * 0.12, who.hidden ? '' : initials(who.name), w * 0.95, 'text-anchor="middle" fill="#b3a582"')}`;
    return `<clipPath id="${id}">${shape}/></clipPath><image href="${E(src)}" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" preserveAspectRatio="xMidYMin slice" clip-path="url(#${id})"/>`;
  };

  // ─── Cartes et traits ───────────────────────────────────────────────────────
  function cardChart(rootId, { type, generations, hideLiving, photos, horizontal }, faces) {
    const ids = [...select(rootId, type, generations)], who = new Map(ids.map((id) => [id, describe(id, hideLiving)]));
    const size = CARDS[photos ? (horizontal ? 'wide' : 'tall') : horizontal ? 'plainWide' : 'plainTall'];
    const fams = new Map();
    for (const c of ids) { const ps = of(parentsOf, c).filter((p) => who.has(p)); if (ps.length) { const k = [...ps].sort().join('|'); if (!fams.has(k)) fams.set(k, { parents: ps, children: [] }); fams.get(k).children.push(c); } }
    const unions = ids.flatMap((a) => of(matesOf, a).filter((b) => who.has(b) && a < b).map((b) => [a, b]));
    const lay = layoutTree({ people: [...who.values()], unions, families: [...fams.values()], rootId, cardW: horizontal ? size.h : size.w, cardH: horizontal ? size.w : size.h, gapSpouse: horizontal ? 2.5 : 4, gapSibling: horizontal ? 4 : 5, gapFamily: horizontal ? 8 : 11 });
    // Arbre couché : la personne de départ à gauche ; pour une ascendance on retourne, car elle est en bas de l'arbre debout.
    const back = horizontal && type === 'ancestors', H = lay.height;
    const at = ([x, y]) => (horizontal ? [back ? H - y : y, x] : [x, y]);
    const line = (pts) => `M${pts.map((p) => at(p).map(r2).join(' ')).join('L')}`;
    const color = (fam) => (lay.crossings ? TINTS[fam % TINTS.length] : LINE);
    let drawn = 0, out = `<g fill="none" stroke-width=".45" stroke-linejoin="round">`;
    for (const l of lay.links) for (const t of l.to) out += `<path stroke="${color(l.fam)}" d="${line(l.straight ? [[l.x0, l.y0], [t.x, t.y]] : [[l.x0, l.y0], [l.x0, l.bar], [t.x, l.bar], [t.x, t.y]])}"/>`;
    for (const c of lay.couples) out += `<path stroke="${LINE}"${c.kind === 'apart' ? ' stroke-dasharray="1.5 1.5"' : ''} d="${line(c.points)}"/>`;
    out += '</g>';
    for (const c of lay.cards) {
      const p = who.get(c.id), [a, b] = at([c.x, c.y]), x = back ? a - size.w : a, y = b, { w, h } = size, src = photos && !p.hidden ? faces.get(c.id) : null, root = c.id === rootId, n = drawn++;
      out += `<rect x="${r2(x)}" y="${r2(y)}" width="${w}" height="${h}" rx="1" fill="#fffdf8" stroke="${root ? RED : '#cfc4a8'}" stroke-width="${root ? 0.8 : 0.3}"/>`;
      if (photos && horizontal) {
        out += face(`c${n}`, src, x + 1.5, y + 1.5, 15.2, 19, p);
        const name = wrap(p.name, w - 21, 8.5, 2), l = [...name.map((s) => [s, 8.5, `font-weight="600" fill="${INK}"`]), ...(p.years ? [[p.years, 7.5, `fill="${SOFT}"`]] : []), ...(p.extra ? [[clip(p.extra, w - 21, 7), 7, `fill="${SOFT}" font-style="italic"`]] : [])];
        l.forEach(([s, pt, o], i) => { out += text(x + 19, y + h / 2 - (l.length - 1) * 1.9 + i * 3.8 + 1, s, pt, o); });
      } else {
        const mid = x + w / 2, t0 = photos ? y + 35.6 : y + 4.6;
        if (photos) out += face(`c${n}`, src, x + 5, y + 2, w - 10, 30, p);
        const pt = 8.5, name = wrap(p.name, w - 3, pt, 2), l = [...name.map((s) => [s, pt, `font-weight="600" fill="${INK}"`]), ...(p.years ? [[p.years, 7.5, `fill="${SOFT}"`]] : []), ...(name.length < 2 && p.extra ? [[clip(p.extra, w - 3, 7), 7, `fill="${SOFT}" font-style="italic"`]] : [])].slice(0, horizontal ? 3 : 4);
        const y0 = photos ? t0 : y + h / 2 - (l.length - 1) * 1.9 + 1;
        l.forEach(([s, pt2, o], i) => { out += text(mid, y0 + i * 3.8, s, pt2, `text-anchor="middle" ${o}`); });
      }
    }
    return { svg: out, w: horizontal ? lay.height : lay.width, h: horizontal ? lay.width : lay.height, people: ids.length, rows: lay.rows, pt: 8.5, crossings: lay.crossings };
  }

  // ─── Éventail d'ascendance ──────────────────────────────────────────────────
  function fanChart(rootId, { generations, hideLiving, photos }, faces) {
    const root = describe(rootId, hideLiving), rings = [];
    let prev = [rootId];
    for (let g = 1; g < generations; g++) { const row = prev.flatMap((id) => (id ? [0, 1].map((s) => { const ps = of(parentsOf, id), sex = (x) => gen.getPerson(x).gender, dad = ps.find((x) => sex(x) === 'M') ?? ps.find((x) => sex(x) !== 'F'), mum = ps.find((x) => x !== dad); return (s ? mum : dad) ?? null; }) : [null, null])); if (!row.some(Boolean)) break; rings.push(row); prev = row; }
    const R0 = 24, FANW = (g) => (photos && g <= 3 ? 40 : g <= 3 ? 24 : 34);
    // Chaque anneau s'élargit s'il le faut : un nom écrit en rayon demande au moins 4 mm d'arc.
    const radii = [R0];
    rings.forEach((row, i) => { const need = i + 1 > 3 ? (5.4 * row.length) / Math.PI : 0; const from = Math.max(radii[i], need); radii[i] = from; radii.push(from + FANW(i + 1)); });
    const R = radii[radii.length - 1], cx = R, cy = R, tint = ['#e8efe9', '#e6ecf3', '#f6ecd9', '#f5e4dd'], pol = (r, a) => [cx - r * Math.cos(a), cy - r * Math.sin(a)], xy = (p) => p.map(r2).join(' ');
    let out = '', people = 1, n = 0;
    rings.forEach((row, i) => {
      const g = i + 1, r1 = i ? radii[i] : R0, r2_ = radii[i + 1], step = Math.PI / row.length;
      row.forEach((id, k) => {
        const a = k * step, b = a + step, m = (a + b) / 2;
        if (!id) return;
        people++; n++;
        const p = describe(id, hideLiving), fill = tint[Math.floor((k * 4) / row.length)];
        out += `<path d="M${xy(pol(r1, a))}L${xy(pol(r2_, a))}A${r2(r2_)} ${r2(r2_)} 0 0 1 ${xy(pol(r2_, b))}L${xy(pol(r1, b))}A${r2(r1)} ${r2(r1)} 0 0 0 ${xy(pol(r1, a))}Z" fill="${fill}" stroke="#fffdf8" stroke-width=".8"/>`;
        if (g <= 3) {
          // Texte le long de l'arc : on tourne autour du milieu du secteur.
          const src = photos && !p.hidden ? faces.get(id) : null, deg = (m * 180) / Math.PI - 90, arc = (r1 + (photos ? 9 : 8)) * step - 4;
          const [tx, ty] = pol((r1 + r2_) / 2, m), pt = Math.min(10, 8 + (3 - g)), name = wrap(p.name, arc, pt, 2), l = [...name.map((s) => [s, pt, `font-weight="600" fill="${INK}"`]), ...(p.years ? [[p.years, 7.5, `fill="${SOFT}"`]] : [])];
          const ph = photos ? 20 : 0, tot = ph + (ph ? 4 : 0) + (l.length - 1) * 4;
          out += `<g transform="translate(${r2(tx)} ${r2(ty)}) rotate(${r2(deg)})">${ph ? face(`f${n}`, src, -ph / 2, -tot / 2 - 1, ph, ph, p, true) : ''}${l.map(([s, q, o], j) => text(0, -tot / 2 + ph + (ph ? 3.5 : 1) + j * 4, s, q, `text-anchor="middle" ${o}`)).join('')}</g>`;
        } else {
          const w = r2_ - r1 - 4, deg = (m * 180) / Math.PI, side = m <= Math.PI / 2, [tx, ty] = pol(r1 + 2, m), pt = Math.min(8, ((radii[i] * step) / PT) * 0.42), wide = radii[i] * step > pt * PT * 2.9;
          const both = p.years ? `${p.name}  ${p.years}` : p.name, l = wide && p.years ? [[clip(p.name, w, pt), `font-weight="600" fill="${INK}"`], [p.years, `fill="${SOFT}"`]] : [[textW(both, pt) <= w ? both : clip(p.name, w, pt), `fill="${INK}"`]];
          out += `<g transform="translate(${r2(tx)} ${r2(ty)}) rotate(${r2(side ? deg : deg - 180)})">${l.map(([s, o], j) => text(0, pt * PT * 0.35 + (j - (l.length - 1) / 2) * pt * PT * 1.2, s, pt, `text-anchor="${side ? 'end' : 'start'}" ${o}`)).join('')}</g>`;
        }
      });
    });
    const src = photos && !root.hidden ? faces.get(rootId) : null, name = wrap(root.name, 44, 11, 2);
    out += `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${R0 - 1.5}" fill="#fffdf8"/>${photos ? face('f0', src, cx - 14, cy - 17, 28, 28, root, true) : ''}<circle cx="${r2(cx)}" cy="${r2(cy - 3)}" r="14" fill="none" stroke="${RED}" stroke-width="${photos ? 0.8 : 0}"/>`;
    [...name.map((s) => [s, 11, `font-weight="600" fill="${INK}"`]), ...(root.years ? [[root.years, 8.5, `fill="${SOFT}"`]] : [])].forEach(([s, pt, o], i) => { out += text(cx, cy + (photos ? 16.5 : -4) + i * 5, s, pt, `text-anchor="middle" ${o}`); });
    const smallest = rings.length > 3 ? Math.min(8, ...rings.slice(3).map((row, i) => ((radii[i + 3] * Math.PI) / row.length / PT) * 0.42)) : 8;
    return { svg: out, w: 2 * R, h: R + 30, people, rows: rings.length + 1, pt: smallest, crossings: 0 };
  }

  /** Personnes à illustrer, pour ne lire que les photos utiles. */
  const peopleIn = (rootId, o) => [...select(rootId, o.type === 'fan' ? 'ancestors' : o.type, o.type === 'fan' ? Math.min(4, o.generations) : o.generations)].filter((id) => !(o.hideLiving && reports.isLiving(gen.getPerson(id))));

  /**
   * @param o.type    ancestors | descendants | hourglass | fan | whole
   * @param o.paper   'free' (une page à la taille de l'arbre), a4…a0 (une page) ou 'tiles' (feuilles A4 à assembler)
   * @returns { html, svg, stats }
   */
  function build(rootId, { type = 'ancestors', generations = 5, hideLiving = false, photos = true, horizontal = false, paper = 'free', title = '', faces = new Map(), generatedOn = new Date() } = {}) {
    const root = gen.getPerson(rootId);
    if (!root) throw new Error(tr("Personne introuvable"));
    const o = { type, generations, hideLiving, photos, horizontal }, chart = type === 'fan' ? fanChart(rootId, o, faces) : cardChart(rootId, o, faces);
    const who = describe(rootId, hideLiving).name;
    const name = title.trim() || { ancestors: tr("Les ancêtres de {0}", who), fan: tr("Les ancêtres de {0}", who), descendants: tr("Les descendants de {0}", who), hourglass: tr("La famille de {0}", who), whole: tr("Toute la famille") }[type];
    // Le titre grandit avec l'arbre, pour rester lisible de loin sans l'écraser.
    const tpt = Math.min(90, Math.max(18, Math.min(chart.w, chart.h * 2.2) / 14)), inner = Math.max(chart.w, 120), t = wrap(name, inner, tpt, 2), head = t.length * tpt * PT * 1.25 + tpt * PT * 0.55, foot = 7;
    const W = inner + 2 * MARGIN, H = chart.h + head + foot + 2 * MARGIN;
    const day = generatedOn.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
    const body = `<rect width="${r2(W)}" height="${r2(H)}" fill="#fffdf8"/>${t.map((s, i) => text(W / 2, MARGIN + tpt * PT * (0.85 + i * 1.25), s, tpt, `text-anchor="middle" font-weight="600" fill="${INK}"`)).join('')}<g transform="translate(${r2(MARGIN + (inner - chart.w) / 2)} ${r2(MARGIN + head)})">${chart.svg}</g>${text(W / 2, H - MARGIN + 2, tr("Arbre établi le {0} avec PhotoWave Nexus", day), 7, `text-anchor="middle" fill="${SOFT}"`)}`;
    const svg = (w, h, view = `0 0 ${r2(W)} ${r2(H)}`, inside = body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(w)}mm" height="${r2(h)}mm" viewBox="${view}" font-family='${SERIF}'>${inside}</svg>`;
    let page, html, scale = 1, sheets = null;
    if (paper === 'tiles') {
      // Feuilles A4 : 10 mm de marge pour l'imprimante, 10 mm qui se répètent sur la feuille voisine pour coller.
      const tile = (pw, ph) => { const uw = pw - 20, uh = ph - 20, nx = Math.max(1, Math.ceil((W - 10) / (uw - 10))), ny = Math.max(1, Math.ceil((H - 10) / (uh - 10))); return { pw, ph, uw, uh, nx, ny, n: nx * ny }; };
      const a = tile(210, 297), b = tile(297, 210), s = a.n <= b.n ? a : b;
      if (s.n > 400) throw new Error(tr("Il faudrait {0} feuilles A4 : choisissez moins de générations, ou une seule grande page.", s.n));
      sheets = { x: s.nx, y: s.ny, n: s.n }; page = [s.pw, s.ph];
      const out = [];
      for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nx; i++) {
        const x = i * (s.uw - 10), y = j * (s.uh - 10), marks = `<g fill="none" stroke="#999" stroke-width=".15" stroke-dasharray="1.5 1.5">${i ? `<path d="M${r2(x + 10)} ${r2(y)}v${s.uh}"/>` : ''}${j ? `<path d="M${r2(x)} ${r2(y + 10)}h${s.uw}"/>` : ''}</g>`;
        out.push(`<section style="padding:10mm">${svg(s.uw, s.uh, `${r2(x)} ${r2(y)} ${s.uw} ${s.uh}`, `<use href="#t"/>${marks}`)}<p>${E(tr("Rangée {0}, feuille {1} sur {2}", j + 1, i + 1, s.nx))}</p></section>`);
      }
      html = `<svg width="0" height="0" style="position:absolute" font-family='${SERIF}'><defs><g id="t">${body}</g></defs></svg>${out.join('')}`;
    } else {
      const size = PAPER[paper];
      if (size) { const [a, b] = size, fit = (w, h) => Math.min(w / W, h / H); page = fit(a, b) >= fit(b, a) ? [a, b] : [b, a]; scale = Math.min(1.6, fit(...page)); }
      else { scale = Math.min(1, MAX_SIDE / W, MAX_SIDE / H); page = [W * scale, H * scale]; }
      html = `<section style="display:flex;align-items:center;justify-content:center">${svg(W * scale, H * scale)}</section>`;
    }
    const inside = cut.length ? select(rootId, type === 'fan' ? 'ancestors' : type, generations) : new Set();
    const loops = cut.filter((r) => inside.has(r.child_id)).map((r) => ({ parent: describe(r.parent_id, hideLiving).name, child: describe(r.child_id, hideLiving).name }));
    const [pw, ph] = page.map(r2);
    const css = `@page{size:${pw}mm ${ph}mm;margin:0}*{box-sizing:border-box;margin:0;padding:0}body{background:#fffdf8;-webkit-print-color-adjust:exact}section{position:relative;width:${pw}mm;height:${r2(ph - 0.1)}mm;overflow:hidden;break-after:page}section:last-child{break-after:auto}svg{display:block;flex:none}p{position:absolute;left:10mm;bottom:3mm;font:7pt ${SERIF};color:#999}`;
    return {
      title: name, svg: svg(W, H),
      html: `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${E(name)}</title><style>${css}</style></head><body>${html}</body></html>`,
      stats: { people: chart.people, generations: chart.rows, width: Math.round(page[0]), height: Math.round(page[1]), whole: [Math.round(W), Math.round(H)], textPt: Math.round(chart.pt * scale * 10) / 10, sheets, crossings: chart.crossings, loops },
    };
  }
  return { build, peopleIn };
}

module.exports = { createTreeChart, PAPER };
