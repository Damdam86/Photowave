import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const require = createRequire(import.meta.url);
const fm = require("../faces/faceMath.cjs");

describe("orientation EXIF des photos", () => {
  it("le processus principal redresse miniatures et grande image, et échange largeur et hauteur des photos prises debout", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../electron.cjs"), "utf8");
    expect(src).toMatch(/fm\.applyOrientation\(\{ data: resized\.toBitmap\(\)/);        // miniatures et visionneuse redressées
    expect(src).toMatch(/const swap = orientation >= 5;/);                                // dimensions affichées
    expect(src).toMatch(/files:get-preview/);
    expect(src).toMatch(/db\.setOrientation\(fileId, orientation/);                      // enregistrée à chaque scan
  });

  it("une photo « couchée » avec orientation 6 est tournée de 90° dans le sens horaire (bande de gauche → en haut)", () => {
    // 3 pixels de large, 2 de haut : colonne de gauche rouge (1), le reste bleu (2)
    const px = (v: number) => [v, v, v, 255];
    const data = Buffer.from([px(1), px(2), px(2), px(1), px(2), px(2)].flat());
    const out = fm.applyOrientation({ data, width: 3, height: 2, order: "BGRA" }, 6);
    expect([out.width, out.height]).toEqual([2, 3]);
    const row = (y: number) => [out.data[(y * 2) * 4], out.data[(y * 2 + 1) * 4]];
    expect(row(0)).toEqual([1, 1]);   // la bande de gauche est maintenant en haut
    expect(row(1)).toEqual([2, 2]);
    expect(row(2)).toEqual([2, 2]);
  });
});
