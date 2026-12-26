import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const fm = require("../faces/faceMath.cjs");

const bgra = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [b, g, r] = f(x, y); const i = (y * w + x) * 4;
    data[i] = b; data[i + 1] = g; data[i + 2] = r; data[i + 3] = 255;
  }
  return { data, width: w, height: h, order: "BGRA" };
};

// PRNG déterministe
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const randVec = (r: () => number, n = 128) => fm.l2normalize(Float32Array.from({ length: n }, () => r() - 0.5));
const noisy = (v: Float32Array, r: () => number, amp: number) => fm.l2normalize(v.map((x: number) => x + (r() - 0.5) * amp));

describe("détecteur : décodage", () => {
  const outputsFor = (inW: number, inH: number) => {
    const o: Record<string, Float32Array> = {};
    for (const s of [8, 16, 32]) {
      const n = (inW / s) * (inH / s);
      o[`cls_${s}`] = new Float32Array(n); o[`obj_${s}`] = new Float32Array(n);
      o[`bbox_${s}`] = new Float32Array(n * 4); o[`kps_${s}`] = new Float32Array(n * 10);
    }
    return o;
  };

  it("retrouve la boîte et les 5 points d'un visage", () => {
    const o = outputsFor(128, 128);
    const cols = 128 / 16, i = 3 * cols + 4; // pas 16, ligne 3, colonne 4
    o.cls_16[i] = 0.9; o.obj_16[i] = 0.9;
    o.bbox_16.set([0.5, 0.25, Math.log(2), Math.log(3)], i * 4);
    for (let k = 0; k < 5; k++) o.kps_16.set([0.1 * k, -0.1 * k], i * 10 + 2 * k);
    const [f, ...rest] = fm.decodeYuNet(o, 128, 128, { scoreThreshold: 0.5 });
    expect(rest).toHaveLength(0);
    // centre = ((4+0.5)*16, (3+0.25)*16) = (72, 52) ; w = 2*16 = 32 ; h = 3*16 = 48
    expect([f.x, f.y, f.w, f.h].map((v: number) => Math.round(v))).toEqual([56, 28, 32, 48]);
    expect(f.score).toBeCloseTo(0.9, 5);
    expect(f.landmarks[2]).toEqual([(0.2 + 4) * 16, (-0.2 + 3) * 16].map((v) => expect.closeTo(v, 4)));
  });

  it("ignore les scores faibles et fusionne les doublons", () => {
    const o = outputsFor(128, 128);
    const cols = 16;
    for (const [i, s] of [[5 * cols + 5, 0.95], [5 * cols + 6, 0.9], [1, 0.4]] as const) {
      o.cls_8[i] = s; o.obj_8[i] = s; o.bbox_8.set([0.5, 0.5, Math.log(4), Math.log(4)], i * 4);
    }
    const faces = fm.decodeYuNet(o, 128, 128, { scoreThreshold: 0.6 });
    expect(faces).toHaveLength(1);
    expect(faces[0].score).toBeCloseTo(0.95, 5);
  });

  it("signale une sortie manquante", () => {
    expect(() => fm.decodeYuNet({}, 64, 64)).toThrow(/manquante/);
  });
});

describe("alignement", () => {
  it("retrouve une similarité connue", () => {
    const th = 0.4, s = 1.7, t = [30, -12];
    const src = fm.ARCFACE_TEMPLATE;
    const dst = src.map(([x, y]: number[]) => [s * (Math.cos(th) * x - Math.sin(th) * y) + t[0], s * (Math.sin(th) * x + Math.cos(th) * y) + t[1]]);
    const M = fm.similarityTransform(dst, src); // dst -> src
    dst.forEach(([x, y]: number[], i: number) => {
      expect(M[0][0] * x + M[0][1] * y + M[0][2]).toBeCloseTo(src[i][0], 4);
      expect(M[1][0] * x + M[1][1] * y + M[1][2]).toBeCloseTo(src[i][1], 4);
    });
    expect(() => fm.similarityTransform([[1, 1], [1, 1]], [[0, 0], [1, 1]])).toThrow();
  });

  it("extrait le visage aligné (échelle 2, décalage connu) dans le bon ordre de canaux", () => {
    // pixel (x,y) de l'image : B = x/2, G = y/2, R = 200
    const img = bgra(400, 300, (x, y) => [x / 2, y / 2, 200]);
    const landmarks = fm.ARCFACE_TEMPLATE.map(([x, y]: number[]) => [2 * x + 50, 2 * y + 40]);
    const rgb = fm.alignFace(img, landmarks, { order: "RGB" });
    const bgr = fm.alignFace(img, landmarks, { order: "BGR" });
    const at = (t: Float32Array, c: number, u: number, v: number) => t[c * 112 * 112 + v * 112 + u];
    // pixel aligné (u,v) <- image (2u+50, 2v+40)
    const [u, v] = [30, 60];
    expect(at(rgb.tensor, 0, u, v)).toBeCloseTo(200, 0);              // R en premier
    expect(at(rgb.tensor, 2, u, v)).toBeCloseTo((2 * u + 50) / 2, 0); // B en dernier
    expect(at(bgr.tensor, 0, u, v)).toBeCloseTo((2 * u + 50) / 2, 0); // B en premier
    expect(at(bgr.tensor, 1, u, v)).toBeCloseTo((2 * v + 40) / 2, 0);
    expect(rgb.gray[v * 112 + u]).toBeGreaterThan(0);
  });

  it("hors image = noir", () => {
    const img = bgra(20, 20, () => [255, 255, 255]);
    const lm = fm.ARCFACE_TEMPLATE.map(([x, y]: number[]) => [x / 4, y / 4]); // visage minuscule en haut à gauche
    const { tensor } = fm.alignFace(img, lm);
    expect(tensor[111 * 112 + 111]).toBe(0);
  });
});

describe("orientation EXIF", () => {
  //  a b c
  //  d e f
  const img = () => ({ data: Buffer.from([1, 2, 3, 4, 5, 6].flatMap((v) => [v, v, v, 255])), width: 3, height: 2, order: "BGRA" });
  const grid = (i: any) => {
    const rows: number[][] = [];
    for (let y = 0; y < i.height; y++) rows.push(Array.from({ length: i.width }, (_, x) => i.data[(y * i.width + x) * 4]));
    return rows;
  };
  it.each([
    [1, [[1, 2, 3], [4, 5, 6]]],
    [2, [[3, 2, 1], [6, 5, 4]]],
    [3, [[6, 5, 4], [3, 2, 1]]],
    [4, [[4, 5, 6], [1, 2, 3]]],
    [5, [[1, 4], [2, 5], [3, 6]]],
    [6, [[4, 1], [5, 2], [6, 3]]],
    [7, [[6, 3], [5, 2], [4, 1]]],
    [8, [[3, 6], [2, 5], [1, 4]]],
  ])("orientation %i", (o, expected) => {
    expect(grid(fm.applyOrientation(img(), o))).toEqual(expected);
  });
});

describe("images", () => {
  it("redimensionne par moyenne de zones, en haut à gauche d'un canevas, canaux dans l'ordre demandé", () => {
    const img = bgra(4, 2, (x) => [x < 2 ? 0 : 100, 50, x < 2 ? 200 : 40]); // B, G, R
    const { tensor, scale } = fm.regionToTensor(img, { x: 0, y: 0, w: 4, h: 2 }, 4, 4, "BGR"); // sans mise à l'échelle
    expect(scale).toBe(1);
    expect(tensor[0]).toBe(0); expect(tensor[3]).toBe(100);           // B
    expect(tensor[16]).toBe(50);                                       // G
    expect(tensor[2 * 16]).toBe(200);                                  // R
    expect(tensor[2 * 4]).toBe(0);                                     // ligne 2 : remplissage
    const half = fm.regionToTensor(img, { x: 0, y: 0, w: 4, h: 2 }, 2, 2, "RGB");
    expect(half.scale).toBe(0.5);
    expect(half.tensor[0]).toBe(200); expect(half.tensor[1]).toBe(40); // R en premier
  });

  it("vignette carrée au bon format", () => {
    const img = bgra(100, 100, () => [10, 20, 30]);
    const t = fm.cropSquareBgra(img, { x: 40, y: 40, w: 20, h: 20 }, 16);
    expect(t.length).toBe(16 * 16 * 4);
    expect([t[0], t[1], t[2], t[3]]).toEqual([10, 20, 30, 255]);
  });
});

describe("qualité", () => {
  it("netteté : un damier est plus net qu'un aplat", () => {
    const flat = new Uint8Array(112 * 112).fill(128);
    const checker = new Uint8Array(112 * 112).map((_, i) => ((i % 112) + Math.floor(i / 112)) % 2 ? 255 : 0);
    expect(fm.sharpness(flat)).toBe(0);
    expect(fm.sharpness(checker)).toBeGreaterThan(1000);
  });
  it("pose : de face < de profil", () => {
    const face = [[40, 50], [72, 50], [56, 70], [42, 90], [70, 90]];
    const side = [[40, 50], [72, 50], [74, 70], [42, 90], [70, 90]];
    expect(fm.yawRatio(face)).toBeLessThan(0.05);
    expect(fm.yawRatio(side)).toBeGreaterThan(0.4);
  });
  it("score croissant avec taille, netteté, pose et confiance", () => {
    const base = { widthPx: 60, sharp: 60, yaw: 0.2, detScore: 0.8 };
    const q = (o: object) => fm.qualityScore({ ...base, ...o });
    expect(q({ widthPx: 100 })).toBeGreaterThan(q({}));
    expect(q({ sharp: 200 })).toBeGreaterThan(q({}));
    expect(q({ yaw: 0 })).toBeGreaterThan(q({}));
    expect(q({ detScore: 0.99 })).toBeGreaterThan(q({}));
    expect(q({ widthPx: 1000, sharp: 1e5, yaw: 0, detScore: 1 })).toBeLessThanOrEqual(1);
  });
});

describe("empreintes", () => {
  it("normalisation, aller-retour binaire, pourcentage", () => {
    const v = fm.l2normalize(Float32Array.from([3, 4]));
    expect(v[0]).toBeCloseTo(0.6); expect(fm.dot(v, v)).toBeCloseTo(1);
    expect(Array.from(fm.blobToEmbedding(fm.embeddingToBlob(v)))).toEqual(Array.from(v));
    expect([fm.toPercent(0.2), fm.toPercent(0.5), fm.toPercent(0.9)]).toEqual([0, 50, 100]);
  });

  it("regroupe des visages d'une même personne et sépare les autres", () => {
    const r = rng(7);
    const people = [randVec(r), randVec(r), randVec(r)];
    const items: any[] = [];
    people.forEach((p, k) => { for (let i = 0; i < [12, 7, 4][k]; i++) items.push({ id: `p${k}-${i}`, vec: noisy(p, r, 0.15), quality: r() }); });
    const groups = fm.clusterEmbeddings(items, 0.5);
    const of = (k: number) => new Set(items.filter((it) => it.id.startsWith(`p${k}-`)).map((it) => groups.get(it.id)));
    expect(of(0).size).toBe(1); expect(of(1).size).toBe(1); expect(of(2).size).toBe(1);
    expect(new Set([...of(0), ...of(1), ...of(2)]).size).toBe(3);
    expect([...of(0)][0]).toBe(0);               // le plus gros groupe porte le numéro 0
    expect([...of(1)][0]).toBe(1);
  });

  it("un visage inconnu reste seul", () => {
    const r = rng(11);
    const a = randVec(r), items = [0, 1, 2].map((i) => ({ id: `a${i}`, vec: noisy(a, r, 0.1), quality: 1 })).concat([{ id: "x", vec: randVec(r), quality: 1 }]);
    const g = fm.clusterEmbeddings(items, 0.5);
    expect(g.get("x")).not.toBe(g.get("a0"));
  });

  it("échantillon varié et similarité par personne", () => {
    const r = rng(3);
    const a = randVec(r), b = randVec(r);
    const vectors = [a, noisy(a, r, 0.05), noisy(a, r, 0.05), b, noisy(b, r, 0.05)];
    const sample = fm.diverseSample(vectors, 2);
    expect(sample).toHaveLength(2);
    expect(Math.abs(fm.dot(sample[0], sample[1]))).toBeLessThan(0.5); // un de chaque
    expect(fm.diverseSample(vectors, 10)).toHaveLength(5);
    expect(fm.personSimilarity(noisy(a, r, 0.1), [a, b])).toBeGreaterThan(fm.personSimilarity(randVec(r), [a, b]));
  });
});
