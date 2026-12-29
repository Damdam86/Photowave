import { describe, it, expect, afterEach, vi } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
const require = createRequire(import.meta.url);
const { createImageFiles, kindOf, exifBlock } = require("../imageFiles.cjs");
const FIX = path.join(__dirname, "fixtures/images");

type Px = { data: Buffer; width: number; height: number };
const made: Px[] = [];
const nativeImage = { createFromPath: (p: string) => ({ p }), createEmpty: () => ({ p: null }), createFromBitmap: (data: Buffer, s: { width: number; height: number }) => ({ toJPEG: () => { made.push({ data, ...s }); return Buffer.alloc(1000, 1); } }) };
const dirs: string[] = [], opened: { stop: () => void }[] = [];
const setup = (o = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pw-img-")); dirs.push(root);
  const decodePage = vi.fn(async () => Buffer.alloc(1000, 2));
  const im = createImageFiles({ dir: path.join(root, "cache"), nativeImage, decodePage, ...o }); opened.push(im);
  const put = (name: string, data: string | Buffer) => { const p = path.join(root, name); fs.writeFileSync(p, data); return p; };
  return { root, im, decodePage, put, cache: () => fs.readdirSync(path.join(root, "cache")) };
};
afterEach(() => { made.length = 0; opened.splice(0).forEach((i) => i.stop()); dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });
const at = (p: Px, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
const isRed = ([b, g, r, a]: number[]) => r > 170 && g < 70 && b < 70 && a === 255;

describe("formats de photos", () => {
  it("reconnaît le format au contenu, pas à l'extension", () => {
    const k = (s: string) => kindOf(Buffer.from(s, "latin1"));
    expect(k("\xff\xd8\xff\xe0")).toBe("direct"); expect(k("\x89PNG\r\n\x1a\n")).toBe("direct");
    expect(k("\0\0\0\x18ftypheic\0\0\0\0mif1heic")).toBe("heif"); expect(k("\0\0\0\x18ftypmif1\0\0\0\0avifmif1")).toBe("page");
    expect(k("II*\0abcd")).toBe("tiff"); expect(k("MM\0*abcd")).toBe("tiff"); expect(k("RIFF\x01\0\0\0WEBPVP8 ")).toBe("page"); expect(k("GIF89a")).toBe("page");
    expect(k("\0\0\0\x18ftypisom\0\0\0\0mp42")).toBeNull(); expect(k("bonjour")).toBeNull(); expect(k("")).toBeNull();
  });
  it.each(["iphone-vertical.heic", "scan-couche.tif"])("%s est rendue à l'endroit, une seule fois", async (name) => {
    const { im, cache } = setup(), file = path.join(FIX, name);
    expect(im.resolve(file)).toBeNull(); expect(im.isConverted(file)).toBe(true);
    const [a, b] = await Promise.all([im.prepare(file), im.prepare(file)]);
    expect(a).toBe(b); expect(im.resolve(file)).toBe(a); await im.prepare(file);
    expect(made).toHaveLength(1); expect(cache()).toHaveLength(1);
    expect([made[0].width, made[0].height]).toEqual([80, 120]);
    expect(isRed(at(made[0], 70, 10))).toBe(true); expect(isRed(at(made[0], 10, 10))).toBe(false);       // coin rouge passé en haut à droite
  });
  it("la date de prise de vue d'un HEIC est lisible", async () => {
    const { default: exifr } = await import("exifr");
    const d = await exifr.parse(exifBlock(path.join(FIX, "iphone-vertical.heic")), { pick: ["DateTimeOriginal"] });
    expect(d.DateTimeOriginal.getFullYear()).toBe(2021); expect(exifBlock(path.join(FIX, "scan-couche.tif"))).toBeNull();
  });
  it("JPEG et PNG restent lus directement ; un fichier abîmé ou absent ne bloque rien", async () => {
    const { im, put, decodePage } = setup();
    const jpg = put("a.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0])); expect(await im.prepare(jpg)).toBe(jpg); expect(im.isConverted(jpg)).toBe(false);
    const bad = put("b.heic", fs.readFileSync(path.join(FIX, "iphone-vertical.heic")).subarray(0, 300)), log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await im.prepare(bad)).toBeNull(); expect(await im.prepare(bad)).toBeNull(); expect(log).toHaveBeenCalledTimes(1); log.mockRestore();
    expect(await im.prepare(put("c.txt", "rien"))).toBeNull(); expect(await im.prepare("/nulle/part.heic")).toBeNull(); expect(im.open("/nulle/part.heic").p).toBeNull();
    expect(await im.prepare(put("d.webp", "RIFF\x01\0\0\0WEBPVP8 "))).toMatch(/\.jpg$/); expect(decodePage).toHaveBeenCalledTimes(1);
  });
  it("une photo modifiée est reconvertie, et le dossier de travail reste sous sa limite", async () => {
    const { im, put, cache } = setup({ maxBytes: 3500 }), p = put("0.gif", "GIF89a");
    const first = await im.prepare(p); put("0.gif", "GIF89a plus long"); expect(await im.prepare(p)).not.toBe(first);
    for (let i = 1; i < 8; i++) { const f = await im.prepare(put(`${i}.gif`, "GIF89a" + "x".repeat(i))); expect(fs.existsSync(f!)).toBe(true); }
    expect(cache().length).toBeLessThanOrEqual(3);
  });
});
