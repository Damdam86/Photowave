// Mathématiques de la reconnaissance faciale : décodage du détecteur, alignement, qualité,
// similarité, regroupement. Fonctions pures (aucune dépendance), entièrement testées.
//
// Images : { data: Uint8Array|Buffer, width, height, order: 'BGRA' } (format de nativeImage.toBitmap()).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ─── Détecteur YuNet ──────────────────────────────────────────────────────────

const STRIDES = [8, 16, 32];

/**
 * Décode les 12 sorties de YuNet (cls/obj/bbox/kps × 3 échelles).
 * @returns visages dans le repère de l'entrée : { x, y, w, h, score, landmarks:[[x,y]×5] }
 *   landmarks : œil droit du sujet (à gauche sur l'image), œil gauche, nez, coin droit de la bouche, coin gauche.
 */
function decodeYuNet(outputs, inW, inH, { scoreThreshold = 0.75, nmsThreshold = 0.3, topK = 200 } = {}) {
  const faces = [];
  for (const stride of STRIDES) {
    const cls = outputs[`cls_${stride}`], obj = outputs[`obj_${stride}`];
    const bbox = outputs[`bbox_${stride}`], kps = outputs[`kps_${stride}`];
    if (!cls || !obj || !bbox || !kps) throw new Error(`Sortie du détecteur manquante pour le pas ${stride}`);
    const cols = Math.floor(inW / stride), rows = Math.floor(inH / stride);
    if (cls.length < rows * cols) throw new Error('Dimensions de sortie du détecteur inattendues');
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(clamp(cls[i], 0, 1) * clamp(obj[i], 0, 1));
        if (score < scoreThreshold) continue;
        const cx = (c + bbox[i * 4]) * stride, cy = (r + bbox[i * 4 + 1]) * stride;
        const w = Math.exp(bbox[i * 4 + 2]) * stride, h = Math.exp(bbox[i * 4 + 3]) * stride;
        const landmarks = [];
        for (let k = 0; k < 5; k++) landmarks.push([(kps[i * 10 + 2 * k] + c) * stride, (kps[i * 10 + 2 * k + 1] + r) * stride]);
        faces.push({ x: cx - w / 2, y: cy - h / 2, w, h, score, landmarks });
      }
    }
  }
  return nms(faces, nmsThreshold).slice(0, topK);
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Suppression des détections qui se recouvrent : on garde la plus sûre. */
function nms(boxes, threshold) {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept = [];
  for (const b of sorted) if (kept.every((k) => iou(k, b) <= threshold)) kept.push(b);
  return kept;
}

/** Fusionne les détections de plusieurs passes (image entière + tuiles) : doublons et visages coupés par une tuile. */
function mergeDetections(faces, { iouThreshold = 0.4, containment = 0.7 } = {}) {
  const kept = [];
  for (const f of [...faces].sort((a, b) => b.score - a.score)) {
    const dup = kept.some((k) => {
      if (iou(k, f) > iouThreshold) return true;
      const ix = Math.max(0, Math.min(k.x + k.w, f.x + f.w) - Math.max(k.x, f.x));
      const iy = Math.max(0, Math.min(k.y + k.h, f.y + f.h) - Math.max(k.y, f.y));
      return (ix * iy) / Math.min(k.w * k.h, f.w * f.h) > containment;
    });
    if (!dup) kept.push(f);
  }
  return kept;
}

// ─── Images ───────────────────────────────────────────────────────────────────

const CHANNEL = { BGR: [0, 1, 2], RGB: [2, 1, 0] }; // position de (c0,c1,c2) dans un pixel BGRA

/**
 * Redimensionne une région en la posant en haut à gauche d'un canevas outW×outH (le reste = 0),
 * moyenne par zones (bon pour les fortes réductions). Retourne un tenseur CHW Float32 (0..255).
 */
function regionToTensor(img, region, outW, outH, order = 'BGR') {
  const scale = Math.min(outW / region.w, outH / region.h);
  const dw = Math.max(1, Math.min(outW, Math.round(region.w * scale)));
  const dh = Math.max(1, Math.min(outH, Math.round(region.h * scale)));
  const plane = outW * outH;
  const out = new Float32Array(3 * plane);
  const ch = CHANNEL[order];
  const { data, width, height } = img;
  const x0 = Math.round(region.x), y0 = Math.round(region.y);
  const xs0 = new Int32Array(dw), xs1 = new Int32Array(dw);
  for (let ox = 0; ox < dw; ox++) {
    xs0[ox] = clamp(x0 + Math.floor(ox / scale), 0, width - 1);
    xs1[ox] = clamp(Math.max(xs0[ox] + 1, x0 + Math.ceil((ox + 1) / scale)), xs0[ox] + 1, width);
  }
  for (let oy = 0; oy < dh; oy++) {
    const sy0 = clamp(y0 + Math.floor(oy / scale), 0, height - 1);
    const sy1 = clamp(Math.max(sy0 + 1, y0 + Math.ceil((oy + 1) / scale)), sy0 + 1, height);
    for (let ox = 0; ox < dw; ox++) {
      let a = 0, b = 0, c = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        let p = (sy * width + xs0[ox]) * 4;
        for (let sx = xs0[ox]; sx < xs1[ox]; sx++, p += 4) { a += data[p + ch[0]]; b += data[p + ch[1]]; c += data[p + ch[2]]; n++; }
      }
      const o = oy * outW + ox;
      out[o] = a / n; out[plane + o] = b / n; out[2 * plane + o] = c / n;
    }
  }
  return { tensor: out, scale };
}

// ─── Alignement ───────────────────────────────────────────────────────────────

/** Points de référence ArcFace pour un visage 112×112 (utilisés par SFace). */
const ARCFACE_TEMPLATE = [
  [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041],
];

/** Transformation de similarité (échelle + rotation + translation) src → dst, moindres carrés (Umeyama). */
function similarityTransform(src, dst) {
  const n = src.length;
  let msx = 0, msy = 0, mdx = 0, mdy = 0;
  for (let i = 0; i < n; i++) { msx += src[i][0]; msy += src[i][1]; mdx += dst[i][0]; mdy += dst[i][1]; }
  msx /= n; msy /= n; mdx /= n; mdy /= n;
  let a = 0, b = 0, varS = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i][0] - msx, sy = src[i][1] - msy, dx = dst[i][0] - mdx, dy = dst[i][1] - mdy;
    a += sx * dx + sy * dy; b += sx * dy - sy * dx; varS += sx * sx + sy * sy;
  }
  if (varS < 1e-9) throw new Error('Points de repère dégénérés');
  const s = Math.hypot(a, b) / varS, th = Math.atan2(b, a);
  const m00 = s * Math.cos(th), m01 = -s * Math.sin(th), m10 = s * Math.sin(th), m11 = s * Math.cos(th);
  return [[m00, m01, mdx - (m00 * msx + m01 * msy)], [m10, m11, mdy - (m10 * msx + m11 * msy)]];
}

/** Extrait le visage aligné 112×112 (interpolation bilinéaire, bords noirs) en tenseur CHW + niveaux de gris. */
function alignFace(img, landmarks, { size = 112, order = 'RGB' } = {}) {
  const k = size / 112;
  const M = similarityTransform(landmarks, ARCFACE_TEMPLATE.map(([x, y]) => [x * k, y * k]));
  const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
  // matrice inverse : (u,v) du visage aligné -> (x,y) dans l'image
  const i00 = M[1][1] / det, i01 = -M[0][1] / det, i10 = -M[1][0] / det, i11 = M[0][0] / det;
  const i02 = -(i00 * M[0][2] + i01 * M[1][2]), i12 = -(i10 * M[0][2] + i11 * M[1][2]);
  const plane = size * size;
  const tensor = new Float32Array(3 * plane), gray = new Uint8Array(plane);
  const ch = CHANNEL[order];
  const { data, width, height } = img;
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const x = i00 * u + i01 * v + i02, y = i10 * u + i11 * v + i12;
      const fx = Math.floor(x), fy = Math.floor(y);
      if (fx < -1 || fy < -1 || fx >= width || fy >= height) continue; // hors image : noir
      const tx = x - fx, ty = y - fy;
      const px = (xx, yy, c) => (xx < 0 || yy < 0 || xx >= width || yy >= height) ? 0 : data[(yy * width + xx) * 4 + c];
      const sample = (c) =>
        px(fx, fy, c) * (1 - tx) * (1 - ty) + px(fx + 1, fy, c) * tx * (1 - ty) +
        px(fx, fy + 1, c) * (1 - tx) * ty + px(fx + 1, fy + 1, c) * tx * ty;
      const o = v * size + u;
      const c0 = sample(ch[0]), c1 = sample(ch[1]), c2 = sample(ch[2]);
      tensor[o] = c0; tensor[plane + o] = c1; tensor[2 * plane + o] = c2;
      // luminance (l'ordre des canaux est connu : ch indique où est R)
      const r = order === 'RGB' ? c0 : c2, g = c1, b = order === 'RGB' ? c2 : c0;
      gray[o] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }
  return { tensor, gray, transform: M };
}

/**
 * Portrait aligné pour la vidéo d'évolution : les yeux, le nez et la bouche tombent toujours aux mêmes endroits, quelle que
 * soit la photo (taille du visage, inclinaison de la tête). `zoom` < 1 laisse plus de place autour du visage (front, cheveux).
 * Bords répétés plutôt que noirs : un visage près du bord de la photo ne crée pas de bande noire.
 * @param img { data: BGRA|RGBA, width, height }  @param landmarks 5 points en pixels de `img`
 * @returns Buffer BGRA/RGBA (même ordre que l'entrée), size × size
 */
function alignPortrait(img, landmarks, size = 480, { zoom = 0.62 } = {}) {
  const k = size / 112;
  const c = 56;
  const dst = ARCFACE_TEMPLATE.map(([x, y]) => [(c + (x - c) * zoom) * k, (c + (y - c) * zoom) * k]);
  const M = similarityTransform(landmarks, dst);
  const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
  const i00 = M[1][1] / det, i01 = -M[0][1] / det, i10 = -M[1][0] / det, i11 = M[0][0] / det;
  const i02 = -(i00 * M[0][2] + i01 * M[1][2]), i12 = -(i10 * M[0][2] + i11 * M[1][2]);
  const out = Buffer.alloc(size * size * 4);
  const { data, width, height } = img;
  const px = (xx, yy, ch) => data[(clamp(yy, 0, height - 1) * width + clamp(xx, 0, width - 1)) * 4 + ch];
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const x = i00 * (u + 0.5) + i01 * (v + 0.5) + i02 - 0.5, y = i10 * (u + 0.5) + i11 * (v + 0.5) + i12 - 0.5;
      const fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy;
      const d = (v * size + u) * 4;
      for (let ch = 0; ch < 3; ch++) {
        out[d + ch] = px(fx, fy, ch) * (1 - tx) * (1 - ty) + px(fx + 1, fy, ch) * tx * (1 - ty) +
                      px(fx, fy + 1, ch) * (1 - tx) * ty + px(fx + 1, fy + 1, ch) * tx * ty;
      }
      out[d + 3] = 255;
    }
  }
  return out;
}

/** Rotation / miroir EXIF (orientations 1 à 8) : renvoie une image dans le sens où on la voit. */
function applyOrientation(img, orientation) {
  const o = Number(orientation) || 1;
  if (o === 1 || o < 1 || o > 8) return img;
  const { data, width: W, height: H } = img;
  const swap = o >= 5;
  const w = swap ? H : W, h = swap ? W : H;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sx, sy;
      switch (o) {
        case 2: sx = W - 1 - x; sy = y; break;
        case 3: sx = W - 1 - x; sy = H - 1 - y; break;
        case 4: sx = x; sy = H - 1 - y; break;
        case 5: sx = y; sy = x; break;
        case 6: sx = y; sy = H - 1 - x; break;
        case 7: sx = W - 1 - y; sy = H - 1 - x; break;
        default: sx = W - 1 - y; sy = x; break; // 8
      }
      const s = (sy * W + sx) * 4, d = (y * w + x) * 4;
      out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
    }
  }
  return { data: out, width: w, height: h, order: img.order };
}

/** Vignette carrée autour d'un visage (marge incluse), en BGRA, bords répliqués. */
function cropSquareBgra(img, box, outSize = 96, margin = 1.5) {
  const side = Math.max(box.w, box.h) * margin;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const x0 = cx - side / 2, y0 = cy - side / 2, step = side / outSize;
  const out = Buffer.alloc(outSize * outSize * 4);
  const { data, width, height } = img;
  for (let v = 0; v < outSize; v++) {
    for (let u = 0; u < outSize; u++) {
      const x = x0 + (u + 0.5) * step - 0.5, y = y0 + (v + 0.5) * step - 0.5;
      const fx = Math.floor(x), fy = Math.floor(y), tx = x - fx, ty = y - fy;
      const px = (xx, yy, c) => data[(clamp(yy, 0, height - 1) * width + clamp(xx, 0, width - 1)) * 4 + c];
      const d = (v * outSize + u) * 4;
      for (let c = 0; c < 3; c++) {
        out[d + c] = px(fx, fy, c) * (1 - tx) * (1 - ty) + px(fx + 1, fy, c) * tx * (1 - ty) +
                     px(fx, fy + 1, c) * (1 - tx) * ty + px(fx + 1, fy + 1, c) * tx * ty;
      }
      out[d + 3] = 255;
    }
  }
  return out;
}

// ─── Qualité ──────────────────────────────────────────────────────────────────

/** Netteté : variance du laplacien sur le visage aligné (grand = net). */
function sharpness(gray, size = 112) {
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      const l = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - size] - gray[i + size];
      sum += l; sum2 += l * l; n++;
    }
  }
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

/** Décalage du nez par rapport au milieu des yeux, en distance inter-oculaire : ~0 de face, grand de profil. */
function yawRatio(landmarks) {
  const [re, le, nose] = landmarks;
  const eye = Math.hypot(le[0] - re[0], le[1] - re[1]);
  if (eye < 1e-6) return 1;
  return Math.abs(nose[0] - (re[0] + le[0]) / 2) / eye;
}

/** Qualité globale 0..1 (taille, netteté, pose de face, confiance du détecteur). */
function qualityScore({ widthPx, sharp, yaw, detScore }) {
  const size = clamp(widthPx / 90, 0, 1);
  const sharpS = clamp((sharp - 15) / (120 - 15), 0, 1);
  const pose = 1 - clamp(yaw / 0.6, 0, 1);
  const det = clamp((detScore - 0.6) / 0.4, 0, 1);
  return 0.35 * size + 0.3 * sharpS + 0.2 * pose + 0.15 * det;
}

// ─── Vecteurs ─────────────────────────────────────────────────────────────────

function l2normalize(v) {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n);
  const out = new Float32Array(v.length);
  if (n > 1e-12) for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const embeddingToBlob = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const blobToEmbedding = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

// ─── Seuils ───────────────────────────────────────────────────────────────────
// Cosinus entre empreintes SFace : 0,363 est le seuil « même personne » recommandé par OpenCV.
// On reste plus prudent pour regrouper (une erreur de regroupement coûte plus cher qu'un oubli).
const SENSITIVITY = {
  strict: { cluster: 0.55, suggest: 0.5, minQuality: 0.4 },
  balanced: { cluster: 0.46, suggest: 0.42, minQuality: 0.3 },
  permissive: { cluster: 0.4, suggest: 0.37, minQuality: 0.2 },
};

/** Cosinus → pourcentage lisible (0,25 → 0 %, 0,75 → 100 %). */
const toPercent = (cos) => Math.round(clamp((cos - 0.25) / 0.5, 0, 1) * 100);

// ─── Regroupement et suggestions ─────────────────────────────────────────────

/**
 * Regroupe des empreintes proches (leader + recentrage). items : [{ id, vec(normalisé), quality }].
 * @returns Map id -> numéro de groupe (0..k-1), les plus gros groupes d'abord.
 */
function clusterEmbeddings(items, threshold) {
  const order = [...items].sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0));
  let centroids = []; // { sum: Float32Array, vec: Float32Array }
  const assign = new Map();
  const place = (it) => {
    let best = -1, bestSim = threshold;
    for (let k = 0; k < centroids.length; k++) {
      const s = dot(it.vec, centroids[k].vec);
      if (s >= bestSim) { bestSim = s; best = k; }
    }
    if (best < 0) { centroids.push({ sum: Float32Array.from(it.vec), vec: Float32Array.from(it.vec) }); best = centroids.length - 1; }
    else { const c = centroids[best]; for (let i = 0; i < c.sum.length; i++) c.sum[i] += it.vec[i]; c.vec = l2normalize(c.sum); }
    assign.set(it.id, best);
  };
  order.forEach(place);
  // 2e passe : on réaffecte chacun au meilleur centre final, puis on fusionne les centres trop proches.
  for (let pass = 0; pass < 2; pass++) {
    const fresh = centroids.map((c) => ({ sum: new Float32Array(c.sum.length), vec: c.vec }));
    for (const it of order) {
      let best = 0, bestSim = -2;
      for (let k = 0; k < fresh.length; k++) { const s = dot(it.vec, fresh[k].vec); if (s > bestSim) { bestSim = s; best = k; } }
      for (let i = 0; i < it.vec.length; i++) fresh[best].sum[i] += it.vec[i];
      assign.set(it.id, best);
    }
    centroids = fresh.map((c) => ({ sum: c.sum, vec: l2normalize(c.sum) }));
  }
  // fusion des groupes dont les centres se ressemblent
  const parent = centroids.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let a = 0; a < centroids.length; a++) {
    for (let b = a + 1; b < centroids.length; b++) {
      if (dot(centroids[a].vec, centroids[b].vec) >= threshold + 0.05) parent[find(b)] = find(a);
    }
  }
  const sizes = new Map();
  for (const [, k] of assign) sizes.set(find(k), (sizes.get(find(k)) || 0) + 1);
  const ranking = [...sizes.entries()].sort((x, y) => y[1] - x[1]).map(([root], rank) => [root, rank]);
  const rankOf = new Map(ranking);
  const result = new Map();
  for (const [id, k] of assign) result.set(id, rankOf.get(find(k)));
  return result;
}

/** Garde k exemplaires variés (échantillonnage du plus éloigné) : un portrait de chaque « époque » d'une personne. */
function diverseSample(vectors, k) {
  if (vectors.length <= k) return vectors;
  const chosen = [0];
  const best = vectors.map((v) => dot(v, vectors[0])); // similarité maximale à l'ensemble choisi
  while (chosen.length < k) {
    let idx = -1, low = 2;
    for (let i = 0; i < vectors.length; i++) if (best[i] < low) { low = best[i]; idx = i; }
    chosen.push(idx);
    for (let i = 0; i < vectors.length; i++) best[i] = Math.max(best[i], dot(vectors[i], vectors[idx]));
  }
  return chosen.map((i) => vectors[i]);
}

/** Similarité d'un visage à une personne : moyenne des m meilleures similarités avec ses exemplaires confirmés. */
function personSimilarity(vec, exemplars, m = 3) {
  const sims = exemplars.map((e) => dot(vec, e)).sort((a, b) => b - a);
  const top = sims.slice(0, Math.max(1, Math.min(m, sims.length)));
  return top.reduce((s, x) => s + x, 0) / top.length;
}

module.exports = {
  decodeYuNet, nms, iou, mergeDetections, regionToTensor, alignFace, alignPortrait, similarityTransform, applyOrientation, cropSquareBgra,
  sharpness, yawRatio, qualityScore, l2normalize, dot, embeddingToBlob, blobToEmbedding,
  clusterEmbeddings, diverseSample, personSimilarity, toPercent, SENSITIVITY, ARCFACE_TEMPLATE,
};
