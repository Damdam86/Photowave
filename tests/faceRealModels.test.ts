import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import zlib from "zlib";

// Test avec les VRAIS modèles. Il est ignoré tant que `npm run models:fetch` n'a pas été exécuté.
// Il vérifie que le moteur trouve un visage sur une vraie photo et que l'empreinte est stable
// quand la photo est légèrement modifiée — pas la précision de reconnaissance sur une bibliothèque réelle.
const require = createRequire(import.meta.url);
const { findModels } = require("../faces/faceModels.cjs");
const { createEngine } = require("../faces/faceEngine.cjs");
const fm = require("../faces/faceMath.cjs");

const root = path.resolve(__dirname, "..");
const models = findModels([process.env.PHOTOWAVE_MODELS_DIR, path.join(root, "models")]);
const run = models.ready ? describe : describe.skip;

const loadAstronaut = (gain = 1, shiftX = 0) => {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "fixtures", "astronaut-256.rgb.gz")));
  const W = 256, H = 256, data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(W - 1, Math.max(0, x + shiftX)), s = (y * W + sx) * 3, d = (y * W + x) * 4;
    data[d] = Math.min(255, raw[s + 2] * gain); data[d + 1] = Math.min(255, raw[s + 1] * gain); data[d + 2] = Math.min(255, raw[s] * gain); data[d + 3] = 255;
  }
  return { data, width: W, height: H, order: "BGRA" };
};

run("vrais modèles (YuNet + SFace)", () => {
  let engine: any;
  beforeAll(async () => {
    engine = await createEngine({
      detectorPath: models.files.find((f: any) => f.id === "detector").path,
      embedderPath: models.files.find((f: any) => f.id === "embedder").path,
    });
  });
  afterAll(async () => { await engine?.dispose(); });

  it("trouve le visage de la photo, avec 5 repères et une empreinte normalisée de 128 valeurs", async () => {
    const faces = await engine.analyze(loadAstronaut());
    expect(faces.length).toBeGreaterThanOrEqual(1);
    const f = faces[0];
    expect(f.score).toBeGreaterThan(0.75);
    expect(f.landmarks).toHaveLength(5);
    expect(f.embedding).toHaveLength(128);
    expect(fm.dot(f.embedding, f.embedding)).toBeCloseTo(1, 3);
  });

  it("la même personne reste reconnaissable après une retouche (luminosité, léger décalage)", async () => {
    const [a] = await engine.analyze(loadAstronaut());
    const [b] = await engine.analyze(loadAstronaut(0.85, 0));
    const [c] = await engine.analyze(loadAstronaut(1, 6));
    expect(fm.dot(a.embedding, b.embedding)).toBeGreaterThan(0.8);
    expect(fm.dot(a.embedding, c.embedding)).toBeGreaterThan(0.8);
  });

  it("un visage retourné reste du même côté du seuil d'identité (0,363) que l'original", async () => {
    const img = loadAstronaut();
    const flipped = { ...img, data: Buffer.from(img.data) };
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4, d = (y * img.width + (img.width - 1 - x)) * 4;
      for (let c = 0; c < 4; c++) flipped.data[d + c] = img.data[s + c];
    }
    const [a] = await engine.analyze(img);
    const [b] = await engine.analyze(flipped);
    expect(fm.dot(a.embedding, b.embedding)).toBeGreaterThan(0.363);
  });
});
