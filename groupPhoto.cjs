// Photo de groupe avec les noms : un numéro près de chaque visage, la liste des noms dessous, et des lignes à compléter pour les inconnus.
// Rendu en SVG (millimètres) : le même dessin sert à l'aperçu, au PDF à imprimer et à l'image à envoyer.
const { tr, getLang } = require('./i18n.cjs');
const { E, wrap, textW } = require('./bookLayout.cjs');
const { createPhotoTools, ageAt, yearOf } = require('./bookPhotos.cjs');
const { PAPER } = require('./treeChart.cjs');

const SERIF = 'Georgia, "Times New Roman", serif', INK = '#1f2422', SOFT = '#6b6456', PT = 0.3528, MARGIN = 12, GAP = 8;
const r2 = (v) => Math.round(v * 100) / 100;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Ordre de lecture : le rang du fond d'abord, puis de gauche à droite. Deux visages sont sur le même rang si leur hauteur diffère peu. */
function readingOrder(faces) {
  if (!faces.length) return [];
  const step = median(faces.map((f) => f.h)) * 0.8, rows = [];
  for (const f of [...faces].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const cy = f.y + f.h / 2, row = rows[rows.length - 1];
    if (row && cy - row.sum / row.items.length < step) { row.items.push(f); row.sum += cy; } else rows.push({ items: [f], sum: cy });
  }
  return rows.flatMap((r) => r.items.sort((a, b) => a.x + a.w / 2 - b.x - b.w / 2));
}

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Place d'un numéro de diamètre `d` : sous le menton, sinon à côté, là où il couvre le moins les visages et les autres numéros. */
function placeBadges(boxes, d, W, H) {
  const done = [];
  return boxes.map((f) => {
    const cx = f.x + f.w / 2 - d / 2, mid = f.y + f.h / 2 - d / 2;
    const spots = [[cx, f.y + f.h + d * 0.1], [f.x - d * 0.6, f.y + f.h - d * 0.2], [f.x + f.w - d * 0.4, f.y + f.h - d * 0.2], [f.x + f.w, mid], [f.x - d, mid], [cx, f.y - d * 1.1]]
      .map(([x, y]) => ({ x: Math.min(W - d, Math.max(0, x)), y: Math.min(H - d, Math.max(0, y)), w: d, h: d }));
    let best = null;
    spots.forEach((s, i) => { const cost = boxes.reduce((n, b) => n + overlap(s, b), 0) + done.reduce((n, b) => n + 3 * overlap(s, b), 0) + i * d * d * 0.02; if (!best || cost < best.cost) best = { ...s, cost }; });
    done.push(best);
    return { x: best.x + d / 2, y: best.y + d / 2 };
  });
}

function createGroupPhoto(gen, db) {
  const tools = createPhotoTools(db);
  const file = (id) => { const f = db.prepare('SELECT * FROM afiles WHERE id = ?').get(id); if (!f) throw new Error(tr("Photo introuvable")); return f; };

  /** Visages reconnus (sauf ceux que l'utilisateur a ignorés) et cadres dessinés à la main, sans doublon. */
  function facesOf(f, people) {
    const out = db.prepare("SELECT x, y, w, h, CASE WHEN status = 'confirmed' THEN person_id END AS id FROM faces WHERE file_id = ? AND status <> 'ignored'").all(f.id);
    let tags = []; try { tags = JSON.parse(f.face_tags || '[]'); } catch (_) { /* étiquettes illisibles : on s'en passe */ }
    for (const t of Array.isArray(tags) ? tags : []) {
      if (!t || !String(t.id).startsWith('tag_') || ![t.x, t.y, t.width, t.height].every(Number.isFinite)) continue;
      const box = { x: t.x / 100, y: t.y / 100, w: t.width / 100, h: t.height / 100 }, name = String(t.person || '').trim().toLowerCase();
      const id = name ? people.find((p) => p.name.toLowerCase() === name)?.id ?? null : null, twin = out.find((x) => overlap(x, box) > 0.4 * Math.min(x.w * x.h, box.w * box.h));
      if (twin) twin.id ??= id; else out.push({ ...box, id });
    }
    return readingOrder(out);
  }

  /**
   * @param o.after  'age' (âge sur la photo) | 'years' (années de vie) | 'none' ; @param o.blanks  ligne à compléter pour les inconnus
   * @returns { faces:[{x,y,w,h,label,blank}], also, defaults, count }
   */
  function read(fileId, { after = 'age', blanks = true, hideLiving = false, includePrivate = false } = {}) {
    const f = file(fileId), when = tools.dateOf(f), thisYear = new Date().getFullYear();
    const people = db.prepare("SELECT p.* FROM media_people mp JOIN people p ON p.id = mp.person_id WHERE mp.file_id = ? AND mp.status = 'confirmed' ORDER BY p.name COLLATE NOCASE").all(fileId);
    const byId = new Map(people.map((p) => [p.id, p])), found = facesOf(f, people);
    const nameOf = (p) => {
      if (p.private && !includePrivate) return tr("Personne non affichée");
      if (hideLiving && gen.livingStatus(p, thisYear) === 'living') return tr("Personne vivante");
      const secret = includePrivate ? '' : p.private_fields || '', noBirth = secret.includes('birth'), noDeath = secret.includes('death');
      if (after === 'age' && !noBirth) { const a = ageAt(p, when.from, when.to); return a ? tr("{0}, {1} an{2}", p.name, a, a > 1 ? 's' : '') : p.name; }
      if (after === 'years') { const b = noBirth ? null : yearOf(p.birth_from ?? p.birth_to), d = noDeath ? null : yearOf(p.death_from ?? p.death_to); return b || d ? `${p.name} (${b ?? '?'}–${d ?? (gen.livingStatus(p, thisYear) === 'living' ? '' : '?')})` : p.name; }
      return p.name;
    };
    const faces = found.map((x) => { const p = x.id && byId.get(x.id); return { x: x.x, y: x.y, w: x.w, h: x.h, label: p ? nameOf(p) : null }; }).filter((x) => x.label || blanks);
    const placed = new Set(found.map((x) => x.id).filter(Boolean));
    const place = String(f.location || '').trim(), comment = String(f.comments || '').trim();
    return {
      faces, also: people.filter((p) => !placed.has(p.id)).map(nameOf), subtitle: [when.date, place].filter(Boolean).join(' · '),
      defaults: { title: comment.length <= 90 && !comment.includes('\n') ? comment : '' },
      count: { faces: found.length, named: found.filter((x) => byId.has(x.id)).length, unknown: found.filter((x) => !byId.has(x.id)).length, dated: when.from != null, secret: people.some((p) => p.private || p.private_fields) },
    };
  }

  /** @param photo { src, ratio } ; `ratio` = largeur / hauteur telles qu'on voit la photo. @returns { title, svg, html, width, height, textPt, count, defaults } */
  function build(fileId, photo, o = {}) {
    const d = read(fileId, o), title = String(o.title ?? '').trim(), size = PAPER[o.paper === 'a3' ? 'a3' : 'a4'], zoom = size[0] / 210;
    const items = d.faces.map((f) => f.label), fit = [];
    for (const [W, H] of [size, [size[1], size[0]]]) for (let pt = 12; pt >= 6.5; pt -= 0.5) {
      const inner = W - 2 * MARGIN, p = pt * zoom, lh = p * PT * (d.faces.some((f) => !f.label) ? 1.6 : 1.4), num = p * PT * 2;
      const longest = Math.max(35 * zoom, ...items.map((t) => (t ? textW(t, p) : 0))), cols = Math.max(1, Math.min(items.length || 1, Math.floor((inner + GAP) / (num + longest + GAP)))), colW = (inner - (cols - 1) * GAP) / cols;
      const lines = items.map((t) => (t ? wrap(t, colW - num, p, 3) : [null])), per = Math.ceil(lines.length / cols);
      const columns = Array.from({ length: cols }, (_, c) => lines.slice(c * per, (c + 1) * per)), keyH = Math.max(0, ...columns.map((c) => c.reduce((n, l) => n + l.length * lh + lh * 0.15, 0)));
      const also = d.also.length ? wrap(tr("Aussi sur la photo : {0}", d.also.join(', ')), inner, p) : [];
      const tpt = 20 * zoom, head = title ? wrap(title, inner, tpt, 2) : [], headH = head.length * tpt * PT * 1.2 + (d.subtitle ? 11 * zoom * PT * 1.6 : 0) + (head.length || d.subtitle ? 3 * zoom : 0);
      const room = H - 2 * MARGIN - headH - keyH - also.length * lh - 6 * zoom;
      if (room < 40) continue;
      const h = Math.min(room, inner / photo.ratio), w = h * photo.ratio;
      fit.push({ W, H, inner, p, pt, lh, num, colW, per, columns, keyH, also, tpt, head, headH, w, h, score: w * h * Math.min(1, pt / 11) });
    }
    if (!fit.length) throw new Error(tr("Il y a trop de noms pour une feuille de cette taille : choisissez l'A3."));
    const L = fit.reduce((a, b) => (b.score > a.score ? b : a)), used = L.headH + L.h + 6 * zoom + L.keyH + L.also.length * L.lh;
    const text = (x, y, s, pt, more = '') => `<text x="${r2(x)}" y="${r2(y)}" font-size="${r2(pt * PT)}" fill="${INK}" ${more}>${E(s)}</text>`;
    const top = MARGIN + Math.max(0, (L.H - 2 * MARGIN - used) / 3), px = (L.W - L.w) / 2, py = top + L.headH;
    let y = top, out = `<rect width="${L.W}" height="${L.H}" fill="#fff"/>`;
    L.head.forEach((s) => { y += L.tpt * PT * 1.2; out += text(L.W / 2, y - L.tpt * PT * 0.25, s, L.tpt, 'text-anchor="middle" font-weight="600"'); });
    if (d.subtitle) out += text(L.W / 2, y + 11 * zoom * PT * 1.15, d.subtitle, 11 * zoom, `text-anchor="middle" style="fill:${SOFT}"`);
    out += `<image x="${r2(px)}" y="${r2(py)}" width="${r2(L.w)}" height="${r2(L.h)}" preserveAspectRatio="none" href="${photo.src}"/>`;
    if (d.faces.length) {
      const boxes = d.faces.map((f) => ({ x: f.x * L.w, y: f.y * L.h, w: f.w * L.w, h: f.h * L.h }));
      const dia = Math.min(8 * zoom, Math.max(3.6 * zoom, median(boxes.map((b) => b.w)) * 0.5)), fs = dia / PT;
      placeBadges(boxes, dia, L.w, L.h).forEach((b, i) => {
        out += `<circle cx="${r2(px + b.x)}" cy="${r2(py + b.y)}" r="${r2(dia / 2)}" fill="#fff" stroke="${INK}" stroke-width="${r2(dia * 0.05)}"/>${text(px + b.x, py + b.y + dia * 0.21, i + 1, fs * (i >= 98 ? 0.45 : 0.58), 'text-anchor="middle" font-weight="600"')}`;
      });
    }
    let n = 0;
    const ky = py + L.h + 6 * zoom;
    L.columns.forEach((col, c) => {
      const x = MARGIN + c * (L.colW + GAP); let cy = ky;
      for (const l of col) {
        n++;
        out += text(x + L.num * 0.72, cy + L.lh * 0.72, n, L.p, 'text-anchor="end" font-weight="600"');
        if (l[0] === null) out += `<path d="M${r2(x + L.num)} ${r2(cy + L.lh * 0.8)}h${r2(Math.min(L.colW - L.num, 70 * zoom))}" stroke="${SOFT}" stroke-width="${r2(0.2 * zoom)}"/>`;
        else l.forEach((s, i) => { out += text(x + L.num, cy + L.lh * (0.72 + i), s, L.p); });
        cy += l.length * L.lh + L.lh * 0.15;
      }
    });
    L.also.forEach((s, i) => { out += text(MARGIN, ky + L.keyH + L.lh * (0.72 + i), s, L.p, `style="fill:${SOFT}"`); });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L.W}mm" height="${L.H}mm" viewBox="0 0 ${L.W} ${L.H}" font-family='${SERIF}'>${out}</svg>`;
    const name = title || tr("Photo avec les noms"), css = `@page{size:${L.W}mm ${L.H}mm;margin:0}*{margin:0;padding:0}body{-webkit-print-color-adjust:exact}svg{display:block;height:${r2(L.H - 0.1)}mm}`;
    return {
      title: name, svg, width: L.W, height: L.H, textPt: r2(L.p), count: d.count, defaults: d.defaults,
      html: `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${E(name)}</title><style>${css}</style></head><body>${svg}</body></html>`,
    };
  }
  return { read, build };
}

module.exports = { createGroupPhoto, readingOrder, placeBadges };
