// Retouches simples d'une photo : redresser, recadrer, raviver, régler la lumière et les couleurs, accentuer la netteté.
// Aucun modèle d'IA : rien n'est inventé dans l'image, on ne fait que déplacer et recalculer les pixels existants.
// Le même code sert à l'aperçu et à l'enregistrement : ce qu'on voit est ce qu'on obtient. L'original n'est jamais modifié.

const LIMITS = { angle: [-15, 15], fade: [0, 100], cast: [0, 100], light: [-100, 100], contrast: [-100, 100], color: [-100, 100], warmth: [-100, 100], sharp: [0, 100] };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Réglages reçus de l'interface → valeurs sûres. */
function cleanEdits(input) {
  const o = input && typeof input === 'object' ? input : {}, out = {};
  for (const [k, [a, b]] of Object.entries(LIMITS)) { const n = Number(o[k]); out[k] = Number.isFinite(n) ? clamp(n, a, b) : 0; }
  out.bw = o.bw === true;
  const c = o.crop && typeof o.crop === 'object' ? o.crop : {}, n = (v, d) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : d);
  const x = clamp(n(c.x, 0), 0, 0.98), y = clamp(n(c.y, 0), 0, 0.98);
  out.crop = { x, y, w: clamp(n(c.w, 1), 0.02, 1 - x), h: clamp(n(c.h, 1), 0.02, 1 - y) };
  return out;
}
const isNeutral = (e) => !e.bw && Object.keys(LIMITS).every((k) => !e[k]) && e.crop.x < 0.001 && e.crop.y < 0.001 && e.crop.w > 0.998 && e.crop.h > 0.998;

/** En tournant, on agrandit juste assez pour que l'image remplisse toujours le cadre : jamais de coin vide. */
function coverScale(w, h, angle) { const a = Math.abs(angle) * Math.PI / 180; return Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a); }

/** Point du cadre redressé (0..1) → point de l'image d'origine (0..1), et l'inverse. */
function mapper(w, h, angle) {
  const t = angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), k = coverScale(w, h, angle);
  return {
    toSource: (u, v) => { const x = ((u - 0.5) * w) / k, y = ((v - 0.5) * h) / k; return [(x * c + y * s) / w + 0.5, (-x * s + y * c) / h + 0.5]; },
    toFrame: (u, v) => { const x = (u - 0.5) * w, y = (v - 0.5) * h; return [((x * c - y * s) * k) / w + 0.5, ((x * s + y * c) * k) / h + 0.5]; },
  };
}

/** Boîte relative dans l'original → boîte relative dans la photo retouchée, ou null si elle en est sortie. */
function moveBox(b, w, h, e) {
  const m = mapper(w, h, e.angle), [cx, cy] = m.toFrame(b.x + b.w / 2, b.y + b.h / 2), k = coverScale(w, h, e.angle);
  const x = (cx - e.crop.x) / e.crop.w, y = (cy - e.crop.y) / e.crop.h, bw = (b.w * k) / e.crop.w, bh = (b.h * k) / e.crop.h;
  if (x <= 0 || x >= 1 || y <= 0 || y >= 1) return null;
  const x0 = Math.max(0, x - bw / 2), y0 = Math.max(0, y - bh / 2);
  return { x: x0, y: y0, w: Math.min(1, x + bw / 2) - x0, h: Math.min(1, y + bh / 2) - y0 };
}

/** L'inverse de moveBox : boîte dans la photo retouchée → boîte dans l'original. */
function unmoveBox(b, w, h, e) {
  const k = coverScale(w, h, e.angle), [cx, cy] = mapper(w, h, e.angle).toSource(e.crop.x + (b.x + b.w / 2) * e.crop.w, e.crop.y + (b.y + b.h / 2) * e.crop.h), bw = (b.w * e.crop.w) / k, bh = (b.h * e.crop.h) / k;
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}

const pause = () => new Promise((r) => setImmediate(r));

/** Redresse et recadre. img : { data (4 octets par pixel), width, height }. */
async function geometry(img, e) {
  const { data: src, width: W, height: H } = img, k = coverScale(W, H, e.angle), { crop } = e;
  const w = Math.max(1, Math.round((crop.w * W) / k)), h = Math.max(1, Math.round((crop.h * H) / k)), out = Buffer.allocUnsafe(w * h * 4);
  if (!e.angle) {
    const x0 = Math.min(W - w, Math.round(crop.x * W)), y0 = Math.min(H - h, Math.round(crop.y * H));
    for (let y = 0; y < h; y++) src.copy(out, y * w * 4, ((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4);
    return { data: out, width: w, height: h };
  }
  const { toSource } = mapper(W, H, e.angle), at = (u, v) => { const [a, b] = toSource(crop.x + u * crop.w, crop.y + v * crop.h); return [a * W - 0.5, b * H - 0.5]; };
  const [ox, oy] = at(0.5 / w, 0.5 / h), [ax, ay] = at(1.5 / w, 0.5 / h), [bx, by] = at(0.5 / w, 1.5 / h), dxx = ax - ox, dxy = ay - oy, dyx = bx - ox, dyy = by - oy;
  for (let y = 0; y < h; y++) {
    if (y % 256 === 255) await pause();
    let sx = ox + y * dyx, sy = oy + y * dyy, d = y * w * 4;
    for (let x = 0; x < w; x++, sx += dxx, sy += dxy, d += 4) {
      const px = sx < 0 ? 0 : sx > W - 1 ? W - 1 : sx, py = sy < 0 ? 0 : sy > H - 1 ? H - 1 : sy, x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
      const a = (y0 * W + x0) * 4, b = x0 < W - 1 ? a + 4 : a, c = y0 < H - 1 ? a + W * 4 : a, f = c + (b - a);
      for (let i = 0; i < 3; i++) out[d + i] = (src[a + i] * (1 - fx) + src[b + i] * fx) * (1 - fy) + (src[c + i] * (1 - fx) + src[f + i] * fx) * fy + 0.5;
      out[d + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/** Points noir et blanc de chaque couleur, sans tenir compte des 0,5 % extrêmes (poussières, reflets, bord blanc du tirage). */
function levels({ data, width, height }, c) {
  const x0 = Math.floor(c.x * width), y0 = Math.floor(c.y * height), cw = Math.max(1, Math.min(width - x0, Math.round(c.w * width))), ch = Math.max(1, Math.min(height - y0, Math.round(c.h * height)));
  const n = cw * ch, step = Math.max(1, Math.floor(n / 200000)), hist = [0, 1, 2, 3].map(() => new Uint32Array(256));
  let count = 0;
  for (let i = 0; i < n; i += step, count++) { const p = ((y0 + ((i / cw) | 0)) * width + x0 + (i % cw)) * 4, a = data[p], b = data[p + 1], c = data[p + 2]; hist[0][a]++; hist[1][b]++; hist[2][c]++; hist[3][(a * 0.114 + b * 0.587 + c * 0.299) | 0]++; }
  return hist.map((h) => {
    const cut = count * 0.005; let lo = 0, hi = 255, s = 0;
    for (; lo < 255 && (s += h[lo]) <= cut; lo++); s = 0;
    for (; hi > 0 && (s += h[hi]) <= cut; hi--);
    return [lo, hi];
  });
}

/** Une table de 256 valeurs par couleur (ordre bleu, vert, rouge). */
function tables(img, e, region) {
  const lv = levels(img, region), [Llo, Lhi] = lv[3], flat = Lhi - Llo < 12;       // image unie : rien à étirer
  return [0, 1, 2].map((ch) => {
    const [lo, hi] = lv[ch], cast = e.cast / 100, fade = e.fade / 100, gain = 2 ** (-e.light / 100), con = e.contrast / 100, warm = (ch === 0 ? -1 : ch === 2 ? 1 : 0) * e.warmth / 100 * 0.18;
    const t = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      let x = v;
      if (!flat && hi - lo >= 12 && cast) x += cast * (Llo + ((v - lo) / (hi - lo)) * (Lhi - Llo) - v);
      if (!flat && fade) x += fade * (4 + ((x - Llo) / (Lhi - Llo)) * 247 - x);
      x = clamp(x / 255, 0, 1) ** gain;
      if (con > 0) { const c = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x); x += con * (c - x); } else if (con < 0) x = 0.5 + (x - 0.5) * (1 + con * 0.6);
      t[v] = clamp(x * (1 + warm), 0, 1) * 255;
    }
    return t;
  });
}

async function tone(img, e, region) {
  const { data, width: w, height: h } = img, [tb, tg, tr] = tables(img, e, region), sat = e.bw ? 0 : 1 + e.color / 100;
  for (let y = 0; y < h; y++) {
    if (y % 512 === 511) await pause();
    for (let p = y * w * 4, end = p + w * 4; p < end; p += 4) {
      let b = tb[data[p]], g = tg[data[p + 1]], r = tr[data[p + 2]];
      if (sat !== 1) { const l = b * 0.114 + g * 0.587 + r * 0.299; b = l + (b - l) * sat; g = l + (g - l) * sat; r = l + (r - l) * sat; }
      data[p] = clamp(b, 0, 255) + 0.5; data[p + 1] = clamp(g, 0, 255) + 0.5; data[p + 2] = clamp(r, 0, 255) + 0.5;
    }
  }
}

/** Netteté : on renforce les contours (masque flou sur la lumière seule, sans liseré coloré), en épargnant le grain. */
async function sharpen(img, amount) {
  const { data, width: w, height: h } = img, r = Math.max(1, Math.round(Math.max(w, h) / 1600)), n = w * h, L = new Uint8Array(n), tmp = new Float32Array(n), size = 2 * r + 1;
  for (let i = 0, p = 0; i < n; i++, p += 4) L[i] = (data[p] * 0.114 + data[p + 1] * 0.587 + data[p + 2] * 0.299 + 0.5) | 0;
  for (let y = 0; y < h; y++) { const o = y * w; let s = 0; for (let k = -r; k <= r; k++) s += L[o + clamp(k, 0, w - 1)]; for (let x = 0; x < w; x++) { tmp[o + x] = s / size; s += L[o + Math.min(w - 1, x + r + 1)] - L[o + Math.max(0, x - r)]; } }
  await pause();
  const sum = new Float32Array(w), k = (amount / 100) * 1.6;
  for (let j = -r; j <= r; j++) { const o = clamp(j, 0, h - 1) * w; for (let x = 0; x < w; x++) sum[x] += tmp[o + x]; }
  for (let y = 0; y < h; y++) {
    if (y % 512 === 511) await pause();
    const o = y * w, add = Math.min(h - 1, y + r + 1) * w, sub = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) {
      const d = L[o + x] - sum[x] / size, m = Math.abs(d), g = m < 2 ? 0 : clamp(d * k * Math.min(1, (m - 2) / 6), -60, 60), p = (o + x) * 4;
      if (g) for (let i = 0; i < 3; i++) data[p + i] = clamp(data[p + i] + g, 0, 255);
      sum[x] += tmp[add + x] - tmp[sub + x];
    }
  }
}

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
/**
 * Applique tous les réglages. img : pixels BGRA à l'endroit ; renvoie une nouvelle image.
 * `whole` : pour l'aperçu, garde tout le cadre, mais avec les couleurs qu'aura la photo recadrée.
 */
async function applyEdits(img, edits, { whole = false } = {}) {
  const out = await geometry(img, whole ? { ...edits, crop: WHOLE } : edits);
  if (edits.bw || ['fade', 'cast', 'light', 'contrast', 'color', 'warmth'].some((k) => edits[k])) await tone(out, edits, whole ? edits.crop : WHOLE);
  if (edits.sharp) await sharpen(out, edits.sharp);
  return out;
}

// ─── Informations de prise de vue (EXIF) ────────────────────────────────────
/** Recopie le bloc EXIF d'un JPEG dans un autre : l'image est déjà à l'endroit, et l'ancienne miniature intégrée est retirée. */
function copyExif(from, to) {
  const isJpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8;
  if (!isJpeg(from) || !isJpeg(to)) return to;
  for (let p = 2; p + 4 < from.length && from[p] === 0xff;) {
    const mark = from[p + 1], len = from.readUInt16BE(p + 2);
    if (mark === 0xda || len < 2) break;
    if (mark === 0xe1 && from.toString('latin1', p + 4, p + 10) === 'Exif\0\0' && p + 2 + len <= from.length) {
      const seg = Buffer.from(from.subarray(p, p + 2 + len)), t = seg.subarray(10);
      try {
        const le = t.toString('latin1', 0, 2) === 'II', u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)), u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o)), w16 = (v, o) => (le ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
        if (u16(2) !== 42) return to;
        const ifd = u32(4), n = u16(ifd);
        for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12; if (u16(o) === 0x0112) w16(1, o + 8); }
        t.writeUInt32LE(0, ifd + 2 + n * 12);
      } catch { return to; }                                     // EXIF abîmé : la photo est enregistrée sans lui
      return Buffer.concat([to.subarray(0, 2), seg, to.subarray(2)]);
    }
    p += 2 + len;
  }
  return to;
}

module.exports = { cleanEdits, isNeutral, coverScale, moveBox, unmoveBox, applyEdits, copyExif };
