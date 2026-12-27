// Mise en page des livres illustrés : pages A4 fixes, tout est placé en millimètres. On sait donc toujours sur quelle page tombe
// chaque élément (indispensable pour une double page), et aucun texte ne peut déborder : les lignes sont coupées ici, pas par le navigateur.
const { getLang } = require('./i18n.cjs');

const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = { w: 210, h: 297, left: 20, right: 190, top: 24, bottom: 274 };
const WIDTH = PAGE.right - PAGE.left;
const mm = (v) => `${Math.round(v * 100) / 100}mm`;

// Largeur approchée (en em) d'un texte en Georgia, volontairement un peu généreuse.
const charW = (c) => (/[ijl.,;:'’!|()[\]]/.test(c) ? 0.31 : /[ftrs\s-]/.test(c) ? 0.41 : /[mwMW—]/.test(c) ? 0.9 : /[A-ZÀ-Þ0-9]/.test(c) ? 0.68 : c.charCodeAt(0) > 0x2e80 ? 1 : 0.55);
const textW = (t, pt) => [...t].reduce((n, c) => n + charW(c), 0) * pt * 0.3528;

/** Coupe un texte en lignes de `width` mm. Un mot plus long que la ligne est coupé ; `max` lignes au plus, avec « … ». */
function wrap(text, width, pt, max = Infinity) {
  const out = [];
  for (const block of String(text ?? '').split(/\n/)) {
    let line = '';
    for (let word of block.split(/\s+/).filter(Boolean)) {
      if (line && textW(`${line} ${word}`, pt) > width) { out.push(line); line = ''; }
      while (textW(word, pt) > width) {
        let n = word.length - 1;
        while (n > 1 && textW(word.slice(0, n), pt) > width) n--;
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  if (out.length <= max) return out;
  const cut = out.slice(0, max);
  cut[max - 1] = `${cut[max - 1].replace(/[\s,;:.]+$/, '')}…`;
  return cut;
}

/** Même nombre de lignes, mais de longueurs proches : pas de mot seul sur la dernière ligne d'un titre. */
function balance(text, width, pt, max) {
  const n = wrap(text, width, pt, max).length;
  let w = width;
  while (w > width * 0.45 && wrap(text, w - 4, pt).length === n) w -= 4;
  return wrap(text, w, pt, max);
}

const box = (x, y, w, h, html, cls = '', style = '') => `<div class="b ${cls}" style="left:${mm(x)};top:${mm(y)};width:${mm(w)};${h == null ? '' : `height:${mm(h)};`}${style}">${html}</div>`;
const lines = (list) => list.map((l) => `<span class="l">${E(l)}</span>`).join('');
const picture = (src, x, y, w, h) => `<img class="b" src="${E(src)}" alt="" style="left:${mm(x)};top:${mm(y)};width:${mm(w)};height:${mm(h)}">`;

/** Portrait : remplit son cadre (le visage est déjà centré dans l'image fournie). */
const portrait = (src, x, y, w, h) => `<img class="b fill" src="${E(src)}" alt="" style="left:${mm(x)};top:${mm(y)};width:${mm(w)};height:${mm(h)}">`;

// Légende : la date en gras au début, puis le texte. `bold` = nombre de caractères en gras.
const CAP = { pt: 8.5, lh: 3.9 };
function caption(c, x, y, w) {
  const list = wrap(c.text, w, CAP.pt);
  let left = c.bold || 0;
  const html = list.map((l) => {
    const n = Math.min(left, l.length);
    left = Math.max(0, left - l.length - 1);
    return `<span class="l">${n ? `<b>${E(l.slice(0, n))}</b>` : ''}${E(l.slice(n))}</span>`;
  }).join('');
  return { html: list.length ? box(x, y, w + 4, null, html, 'cap') : '', h: list.length * CAP.lh };
}

/** Rangées de photos de même hauteur, sans jamais recadrer. photos : { src, ratio, caption }. */
function rows(photos, { width = WIDTH, target = 62, max = 92, gap = 5 } = {}) {
  const out = [];
  let row = [], sum = 0;
  const close = (full) => {
    if (!row.length) return;
    const free = width - gap * (row.length - 1);
    const h = Math.min(full ? max : Math.min(max, target * 1.25), free / sum);
    let x = 0;
    const cells = row.map((p) => { const c = { photo: p, x, w: h * p.ratio }; x += c.w + gap; return c; });
    out.push({ h, cells }); row = []; sum = 0;
  };
  for (const p of photos) {
    row.push(p); sum += p.ratio;
    if ((width - gap * (row.length - 1)) / sum <= target) close(true);
  }
  close(false);
  return out;
}

/** Livre en cours de composition : une pile de pages et un curseur vertical. */
function createPages() {
  const pages = [];
  let y = PAGE.top, open = false;
  const add = (html, { bare = false } = {}) => { pages.push({ html, bare }); open = false; return pages.length; };
  const fresh = () => { pages.push({ html: '', bare: false }); y = PAGE.top; open = true; };
  const room = () => (open ? PAGE.bottom - y : 0);
  const need = (h) => { if (room() < h) fresh(); };
  const put = (html, h) => { pages[pages.length - 1].html += html; y += h; };
  /** Texte courant, coupé proprement d'une page à l'autre (jamais une ligne seule en bas). */
  function text(t, { pt = 11, lh = 6, width = 150, cls = 'txt', after = 4 } = {}) {
    for (const par of String(t ?? '').split(/\n+/).filter((s) => s.trim())) {
      let rest = wrap(par, width, pt);
      while (rest.length) {
        need(Math.min(rest.length, 2) * lh);
        const n = Math.max(1, Math.min(rest.length, Math.floor(room() / lh)));
        put(box(PAGE.left, y, WIDTH, null, lines(rest.slice(0, n)), cls, `font-size:${pt}pt;line-height:${mm(lh)}`), n * lh);
        rest = rest.slice(n);
      }
      y += after;
    }
  }
  /** Rangée de photos ; réduite un peu si cela évite de laisser un grand blanc en bas de page. */
  function row(r) {
    const measure = (k) => { const w = (c) => c.w * k; return r.h * k + 2 + Math.max(0, ...r.cells.map((c) => caption(c.photo.caption, 0, 0, w(c)).h)); };
    let k = 1;
    if (room() < measure(1)) { for (k = 0.95; k >= 0.72 && room() < measure(k); k -= 0.05); if (k < 0.72) { k = 1; fresh(); } }
    if (measure(k) > PAGE.bottom - y) k = Math.max(0.3, (PAGE.bottom - y - (measure(k) - r.h * k)) / r.h);
    const html = r.cells.map((c) => picture(c.photo.src, PAGE.left + c.x * k, y, c.w * k, r.h * k) + caption(c.photo.caption, PAGE.left + c.x * k, y + r.h * k + 2, c.w * k).html).join('');
    put(html, measure(k) + 6);
  }
  return {
    add, fresh, room, need, put, text, row, count: () => pages.length, set: (n, html) => { pages[n - 1].html = html; }, y: () => y, skip: (h) => { y += h; }, close: () => { open = false; },
    /** Repère pour revenir en arrière et recomposer autrement. */
    mark: () => ({ pages: pages.map((p) => ({ ...p })), y, open }), back: (m) => { pages.length = 0; pages.push(...m.pages.map((p) => ({ ...p }))); y = m.y; open = m.open; },
    html: () => pages.map((p, i) => `<section class="pg">${p.html}${p.bare ? '' : box(i % 2 ? PAGE.left : PAGE.right - 30, 283, 30, null, String(i + 1), `no ${i % 2 ? '' : 'r'}`)}</section>`).join(''),
  };
}

/** Pages 1 et 2 : la couverture (la photo garde ses proportions, elle n'est jamais recadrée), puis son verso avec la mention d'origine. */
function coverPages(doc, { cover, title, under, note }) {
  if (cover) {
    const r = cover.w / cover.h, h = Math.min(205, PAGE.w / r), w = h * r;
    const t = balance(title, WIDTH, 34, 3), y = Math.max(h + 16, h + (297 - h - t.length * 13.5 - 24) / 2);
    doc.add(picture(cover.src, 0, 0, w, h) + box(PAGE.left, y, WIDTH + 10, null, lines(t), '', 'font-size:34pt;font-weight:600;line-height:13.5mm')
      + box(PAGE.left, y + t.length * 13.5 + 4, WIDTH, null, lines(under), 'm', 'font-size:13pt;line-height:7mm'), { bare: true });
  } else {
    const t = balance(title, WIDTH, 42, 4);
    doc.add(box(PAGE.left, 90, WIDTH + 10, null, lines(t), '', 'font-size:42pt;font-weight:600;line-height:17mm') + box(PAGE.left, 90 + t.length * 17 + 5, WIDTH, null, lines(under), 'm', 'font-size:14pt;line-height:8mm'), { bare: true });
  }
  doc.add(box(PAGE.left, 262, 120, null, lines(wrap(note, 110, 8.5)), 'm', 'font-size:8.5pt;line-height:4.2mm'), { bare: true });
}

const CSS = `
  @page { size: 210mm 297mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, "Times New Roman", serif; color: #1f2422; -webkit-print-color-adjust: exact; }
  .pg { position: relative; width: 210mm; height: 296.9mm; overflow: hidden; break-after: page; }
  .pg:last-child { break-after: auto; }
  .b { position: absolute; } .l { display: block; white-space: pre; } img { display: block; }
  h1, h2 { font-size: inherit; font-weight: 600; }
  h1 .l { line-height: 1.12; }
  .m { color: #6b6456; } .r { text-align: right; } .no { font-size: 8.5pt; color: #8a8272; }
  .cap { font-size: ${CAP.pt}pt; line-height: ${mm(CAP.lh)}; font-style: italic; color: #5c5850; }
  .yr { font-size: 17pt; font-weight: 600; line-height: 1; }
  .fill { object-fit: cover; object-position: 50% 30%; }
  .tag { width: 6.4mm; height: 6.4mm; border-radius: 50%; background: #fffdf8; color: #1c1a17; font-size: 9pt; font-weight: 600; line-height: 6.4mm; text-align: center; border: .2mm solid #1c1a17; }
  .fam { color: #c23b22; border-bottom: .2mm solid #cfc4a8; padding-bottom: 1.5mm; }
  .init { background: #efe8d8; color: #b3a582; text-align: center; }
  .th { font-weight: 600; }
`;
const document = (title, body) => `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${E(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;

module.exports = { E, PAGE, WIDTH, mm, wrap, textW, box, lines, picture, portrait, caption, rows, createPages, coverPages, document };
