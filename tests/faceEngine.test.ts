import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import path from "path";

// Teste la plomberie avec de minuscules modèles ONNX factices (voir tests/fixtures/make_fake_models.py) :
// ils « détectent » des carrés clairs. La précision des vrais modèles n'est PAS testée ici.
const require = createRequire(import.meta.url);
const { createEngine, planRegions } = require("../faces/faceEngine.cjs");
const fm = require("../faces/faceMath.cjs");

const fx = (f: string) => path.join(__dirname, "fixtures", f);

const image = (w: number, h: number, squares: { x: number; y: number; s: number; color: [number, number, number] }[]) => {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  for (const { x, y, s, color } of squares) {
    for (let j = y; j < y + s; j++) for (let i = x; i < x + s; i++) {
      const p = (j * w + i) * 4; data[p] = color[2]; data[p + 1] = color[1]; data[p + 2] = color[0];
    }
  }
  return { data, width: w, height: h, order: "BGRA" };
};
const near = (f: any, sq: { x: number; y: number; s: number }, tol = 50) => {
  const cx = f.box.x + f.box.w / 2, cy = f.box.y + f.box.h / 2;
  return Math.abs(cx - (sq.x + sq.s / 2)) < sq.s / 2 + tol && Math.abs(cy - (sq.y + sq.s / 2)) < sq.s / 2 + tol;
};

let engine: any;
beforeAll(async () => {
  engine = await createEngine({ detectorPath: fx("fake-detector.onnx"), embedderPath: fx("fake-embedder.onnx") });
});
afterAll(async () => { await engine?.dispose(); });

describe("moteur (modèles factices)", () => {
  it("lit les noms et formes des modèles", () => {
    expect(engine.info).toMatchObject({ detectorInput: [640, 640], detectorName: "input", embedderInput: "data", embedderOutput: "fc1" });
  });

  it("ne trouve rien dans une image sombre", async () => {
    expect(await engine.analyze(image(640, 480, []))).toEqual([]);
  });

  it("trouve un visage au bon endroit (image 640×480) avec boîte relative, repères et empreinte normalisée", async () => {
    const sq = { x: 200, y: 150, s: 96, color: [255, 255, 255] as [number, number, number] };
    const faces = await engine.analyze(image(640, 480, [sq]));
    expect(faces.length).toBeGreaterThanOrEqual(1);
    expect(faces.every((f: any) => near(f, sq))).toBe(true);
    const f = faces[0];
    expect(f.rel.x).toBeCloseTo(f.box.x / 640, 6);
    expect(f.rel.y).toBeCloseTo(f.box.y / 480, 6);
    expect(f.landmarks).toHaveLength(5);
    expect(f.embedding).toHaveLength(128);
    expect(fm.dot(f.embedding, f.embedding)).toBeCloseTo(1, 4);
    expect(f.quality).toBeGreaterThan(0);
  });

  it("grande image : pavage en tuiles, deux visages éloignés trouvés au bon endroit", async () => {
    const a = { x: 100, y: 100, s: 100, color: [255, 255, 255] as [number, number, number] };
    const b = { x: 1700, y: 1150, s: 100, color: [255, 255, 255] as [number, number, number] };
    const img = image(2000, 1500, [a, b]);
    expect(planRegions(img.width, img.height, { tileFrom: 1100, tileSize: 960, tileOverlap: 0.25 }).length).toBeGreaterThan(5);
    const faces = await engine.analyze(img);
    expect(faces.some((f: any) => near(f, a))).toBe(true);
    expect(faces.some((f: any) => near(f, b))).toBe(true);
    expect(faces.every((f: any) => near(f, a) || near(f, b))).toBe(true);
  });

  it("des visages de couleurs différentes ont des empreintes différentes", async () => {
    const lo = await createEngine({ detectorPath: fx("fake-detector.onnx"), embedderPath: fx("fake-embedder.onnx"), options: { scoreThreshold: 0.3 } });
    const warm = await lo.analyze(image(640, 480, [{ x: 200, y: 150, s: 160, color: [255, 230, 120] }]));
    const cold = await lo.analyze(image(640, 480, [{ x: 200, y: 150, s: 160, color: [120, 230, 255] }]));
    const same = await lo.analyze(image(640, 480, [{ x: 220, y: 160, s: 160, color: [255, 230, 120] }]));
    expect(warm.length && cold.length && same.length).toBeTruthy();
    expect(fm.dot(warm[0].embedding, same[0].embedding)).toBeGreaterThan(0.99);
    expect(fm.dot(warm[0].embedding, cold[0].embedding)).toBeLessThan(0.98);
    await lo.dispose();
  });

  it("ignore les visages plus petits que le minimum demandé", async () => {
    const strict = await createEngine({ detectorPath: fx("fake-detector.onnx"), embedderPath: fx("fake-embedder.onnx"), options: { minFacePx: 200 } });
    expect(await strict.analyze(image(640, 480, [{ x: 200, y: 150, s: 96, color: [255, 255, 255] }]))).toEqual([]);
    await strict.dispose();
  });
});
