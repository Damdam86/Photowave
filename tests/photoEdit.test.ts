import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { cropToRatio, dragCrop, FULL } from "../src/lib/crop";
const require = createRequire(import.meta.url);
const E = require("../photoEdit.cjs");
const { copyPhotoInfo } = require("../photoCopy.cjs");
const { migrate } = require("../migrations.cjs");
const { NOT_REPLACED } = require("../bookPhotos.cjs");

const image = (w: number, h: number, f: (x: number, y: number) => number[]) => {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x, y), 255], (y * w + x) * 4);
  return { data, width: w, height: h };
};
const px = (i: any, x: number, y: number) => [...i.data.subarray((y * i.width + x) * 4, (y * i.width + x) * 4 + 3)];
const range = (i: any, c = 0) => { let lo = 255, hi = 0; for (let p = c; p < i.data.length; p += 4) { lo = Math.min(lo, i.data[p]); hi = Math.max(hi, i.data[p]); } return [lo, hi]; };

describe("retouches", () => {
  it("assainit les réglages", () => {
    const e = E.cleanEdits({ angle: 999, fade: "abc", crop: { x: -4, y: 0.5, w: 9, h: 9 }, bw: "oui" });
    expect(e).toMatchObject({ angle: 15, fade: 0, bw: false, crop: { x: 0, y: 0.5, w: 1, h: 0.5 } });
    expect(E.isNeutral(E.cleanEdits(null))).toBe(true); expect(E.isNeutral(e)).toBe(false);
  });
  it("sans réglage, rend les mêmes pixels, et ne touche jamais l'image reçue", async () => {
    const i = image(40, 30, (x, y) => [x * 3, y * 5, 90]), before = Buffer.from(i.data);
    expect((await E.applyEdits(i, E.cleanEdits({}))).data.equals(before)).toBe(true);
    await E.applyEdits(i, E.cleanEdits({ fade: 100, sharp: 100, angle: 4, contrast: 60 }));
    expect(i.data.equals(before)).toBe(true);
  });
  it("recadre au bon endroit", async () => {
    const o = await E.applyEdits(image(100, 50, (x, y) => [x, y, 0]), E.cleanEdits({ crop: { x: 0.2, y: 0.4, w: 0.5, h: 0.5 } }));
    expect([o.width, o.height]).toEqual([50, 25]); expect(px(o, 0, 0)).toEqual([20, 20, 0]); expect(px(o, 49, 24)).toEqual([69, 44, 0]);
  });
  it("redresse sans jamais laisser de coin vide, et les visages suivent", async () => {
    const W = 240, H = 160, dot = { x: 0.3, y: 0.35, w: 0.05, h: 0.075 };
    const inDot = (x: number, y: number) => x >= W * dot.x && x < W * (dot.x + dot.w) && y >= H * dot.y && y < H * (dot.y + dot.h);
    for (const angle of [-15, -3, 7, 15]) {
      const e = E.cleanEdits({ angle, crop: { x: 0.1, y: 0.05, w: 0.8, h: 0.9 } }), o = await E.applyEdits(image(W, H, (x, y) => (inDot(x, y) ? [250, 250, 250] : [100, 100, 100])), e);
      expect(range(o)[0]).toBeGreaterThanOrEqual(100);
      let sx = 0, sy = 0, n = 0; for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) if (px(o, x, y)[0] > 175) { sx += x; sy += y; n++; }
      const b = E.moveBox(dot, W, H, e);
      expect(sx / n / o.width).toBeCloseTo(b.x + b.w / 2, 1); expect(sy / n / o.height).toBeCloseTo(b.y + b.h / 2, 1);
      const m = E.moveBox({ x: 0, y: 0, w: 1, h: 1 }, W, H, e); expect(m.x).toBeGreaterThanOrEqual(0); expect(m.x + m.w).toBeLessThanOrEqual(1);
    }
    expect(E.moveBox({ x: 0, y: 0, w: 0.1, h: 0.1 }, W, H, E.cleanEdits({ crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }))).toBeNull();
  });
  it("ravive une photo pâlie, corrige un voile, laisse une image unie tranquille", async () => {
    const pale = image(200, 100, (x) => [90 + x * 0.3, 110 + x * 0.35, 130 + x * 0.4].map(Math.round));
    const o = await E.applyEdits(pale, E.cleanEdits({ fade: 100, cast: 100 })), m = px(o, 100, 50);
    expect(range(o)[0]).toBeLessThan(15); expect(range(o)[1]).toBeGreaterThan(240); expect(Math.max(...m) - Math.min(...m)).toBeLessThan(6);
    expect(px(await E.applyEdits(image(20, 20, () => [80, 90, 100]), E.cleanEdits({ fade: 100, cast: 100 })), 5, 5)).toEqual([80, 90, 100]);
  });
  it("noir et blanc, lumière, chaleur, netteté vont dans le bon sens", async () => {
    const i = image(60, 40, (x) => (x < 30 ? [100, 100, 100] : [160, 160, 160])), one = async (o: object, x = 5) => px(await E.applyEdits(i, E.cleanEdits(o)), x, 20);
    expect((await one({ light: 40 }))[0]).toBeGreaterThan(100); expect((await one({ light: -40 }))[0]).toBeLessThan(100);
    const [b, , r] = await one({ warmth: 60 }); expect(r).toBeGreaterThan(b);
    expect((await one({ sharp: 100 }, 29))[0]).toBeLessThan(100); expect((await one({ sharp: 100 }, 30))[0]).toBeGreaterThan(160); expect(await one({ sharp: 100 })).toEqual([100, 100, 100]);
    const g = px(await E.applyEdits(image(9, 9, () => [10, 200, 90]), E.cleanEdits({ bw: true })), 4, 4); expect(Math.max(...g) - Math.min(...g)).toBeLessThanOrEqual(1);
  });
  it("recopie l'EXIF en remettant l'orientation à zéro", () => {
    const t = Buffer.alloc(26); t.write("II"); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4); t.writeUInt16LE(1, 8); t.writeUInt16LE(0x112, 10); t.writeUInt16LE(3, 12); t.writeUInt32LE(1, 14); t.writeUInt16LE(6, 18); t.writeUInt32LE(99, 22);
    const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t]), head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
    const from = Buffer.concat([Buffer.from([0xff, 0xd8]), head, body, Buffer.from([0xff, 0xda, 0, 2, 0])]), to = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2]);
    const out = E.copyExif(from, to);
    expect(out.readUInt16LE(12 + 18)).toBe(1); expect(out.readUInt32LE(12 + 22)).toBe(0); expect(out.subarray(-6).equals(to.subarray(2))).toBe(true);
    expect(E.copyExif(Buffer.alloc(0), to)).toBe(to); expect(E.copyExif(from.subarray(0, 20), to)).toBe(to);
  });
});

describe("cadre", () => {
  const inside = (c: any) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9;
  it("reste dans l'image et garde son format", () => {
    for (const k of [null, 0.7, 1, 2.2]) for (const h of ["move", "nw", "ne", "sw", "se"] as const) for (const dx of [-2, -0.2, 0.3, 2]) for (const dy of [-2, 0.1, 2]) {
      const c = dragCrop(k ? cropToRatio({ x: 0.3, y: 0.3, w: 0.4, h: 0.4 }, k) : { x: 0.3, y: 0.3, w: 0.4, h: 0.4 }, h, dx, dy, k);
      expect(inside(c)).toBe(true); if (k) expect(c.w / c.h).toBeCloseTo(k, 5);
    }
    expect(cropToRatio(FULL, 1)).toEqual(FULL);
  });
});

describe("copie des informations", () => {
  it("garde les personnes visibles, enlève celles qui ont été coupées, et remplace l'original dans les livres seulement si personne ne manque", () => {
    const db: any = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
    db.exec("INSERT INTO albums(id,name,path) VALUES(1,'a','/a')");
    const file = (n: string) => Number(db.prepare("INSERT INTO afiles(album_id,name,path) VALUES(1,?,?)").run(n, `/a/${n}`).lastInsertRowid), a = file("a.jpg"), b = file("b.jpg"), c = file("c.jpg");
    db.prepare("UPDATE afiles SET taken_date=5, comments='Noces', date_source='user' WHERE id=?").run(a);
    for (const p of ["louis", "jeanne", "paul"]) { db.prepare("INSERT INTO people(id,name) VALUES(?,?)").run(p, p); db.prepare("INSERT INTO media_people(file_id,person_id,status) VALUES(?,?,'confirmed')").run(a, p); }
    db.prepare("INSERT INTO faces(id,file_id,x,y,w,h,score,person_id,status,model) VALUES('f1',?,.1,.1,.1,.1,1,'louis','confirmed','t'),('f2',?,.8,.1,.1,.1,1,'jeanne','confirmed','t')").run(a, a);
    const crop = E.cleanEdits({ crop: { x: 0, y: 0, w: 0.5, h: 1 } });
    copyPhotoInfo(db, a, b, { move: (x: any) => E.moveBox(x, 300, 200, crop) });
    expect(db.prepare("SELECT person_id FROM media_people WHERE file_id=? ORDER BY 1").pluck().all(b)).toEqual(["louis", "paul"]);
    expect(db.prepare("SELECT x, w FROM faces WHERE file_id=?").get(b)).toEqual({ x: expect.closeTo(0.2, 5), w: expect.closeTo(0.2, 5) });
    expect(db.prepare("SELECT taken_date, comments, edited_from FROM afiles WHERE id=?").get(b)).toEqual({ taken_date: 5, comments: "Noces", edited_from: a });
    const offered = () => db.prepare(`SELECT f.id FROM afiles f WHERE ${NOT_REPLACED} ORDER BY 1`).pluck().all();
    expect(offered()).toContain(a);
    copyPhotoInfo(db, a, c, { move: (x: any) => x });
    expect(offered()).not.toContain(a); expect(offered()).toContain(c);
    db.prepare("DELETE FROM afiles WHERE id=?").run(c); expect(offered()).toContain(a);
  });
});
