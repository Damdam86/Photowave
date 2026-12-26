import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { selectFrames } = require("../faces/evolution.cjs");
const fm = require("../faces/faceMath.cjs");
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const createFaceStore = require("../faces/faceStore.cjs");

const cand = (faceId: string, year: number, quality = 0.8, reliable = true) =>
  ({ faceId, year, takenDate: new Date(year, 5, 1).getTime(), quality, reliable, age: null });

describe("choix des photos pour l'évolution", () => {
  it("une image par année (la meilleure), dans l'ordre du temps", () => {
    const r = selectFrames([cand("a", 2000, 0.5), cand("b", 2000, 0.9), cand("c", 1995), cand("d", 2005)]);
    expect(r.frames).toEqual(["c", "b", "d"]);
  });
  it("écarte les dates devinées sauf demande explicite", () => {
    const list = [cand("a", 1990), cand("b", 2000, 0.8, false), cand("c", 2010)];
    expect(selectFrames(list).frames).toEqual(["a", "c"]);
    expect(selectFrames(list, { includeUncertain: true }).frames).toEqual(["a", "b", "c"]);
  });
  it("écarte les visages de mauvaise qualité, sauf s'il ne resterait presque rien", () => {
    expect(selectFrames([cand("a", 1990, 0.9), cand("b", 2000, 0.1), cand("c", 2010, 0.8)]).frames).toEqual(["a", "c"]);
    expect(selectFrames([cand("a", 1990, 0.1), cand("b", 2000, 0.2)]).frames).toEqual(["a", "b"]);
  });
  it("trop de photos : garde la première, la dernière, et répartit le reste", () => {
    const many = Array.from({ length: 60 }, (_, i) => cand(`f${i}`, 1950 + i));
    const r = selectFrames(many, { maxFrames: 10 });
    expect(r.frames).toHaveLength(10);
    expect(r.frames[0]).toBe("f0");
    expect(r.frames[9]).toBe("f59");
    const years = r.frames.map((f: string) => Number(f.slice(1)));
    expect([...years].sort((a, b) => a - b)).toEqual(years);
    const steps = years.slice(1).map((y: number, i: number) => y - years[i]);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(2);       // espacement régulier
  });
  it("signale les trous de plus de dix ans ; rien ne plante sans photo", () => {
    expect(selectFrames([cand("a", 1980), cand("b", 1985), cand("c", 2010)]).gaps).toEqual([{ fromYear: 1985, toYear: 2010 }]);
    expect(selectFrames([])).toEqual({ frames: [], gaps: [] });
    expect(selectFrames([cand("a", 2000)]).frames).toEqual(["a"]);
  });
});

describe("portrait aligné", () => {
  // Image de test : fond gris, deux repères lumineux (yeux) placés n'importe où, inclinés. Après alignement,
  // ils doivent retomber sur la position cible, à la même taille.
  const W = 400, H = 300;
  const make = (eyes: [number, number][]) => {
    const data = Buffer.alloc(W * H * 4, 60);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    for (const [ex, ey] of eyes) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const o = ((Math.round(ey) + dy) * W + Math.round(ex) + dx) * 4; data[o] = data[o + 1] = data[o + 2] = 255;
    }
    return { data, width: W, height: H };
  };
  const lm = (re: [number, number], le: [number, number]) => {
    const mid: [number, number] = [(re[0] + le[0]) / 2, (re[1] + le[1]) / 2];
    const d = [le[0] - re[0], le[1] - re[1]];
    const nose: [number, number] = [mid[0] - d[1] * 0.4, mid[1] + d[0] * 0.4];
    const ml: [number, number] = [mid[0] - d[1] * 0.9 - d[0] * 0.3, mid[1] + d[0] * 0.9 - d[1] * 0.3];
    const mr: [number, number] = [mid[0] - d[1] * 0.9 + d[0] * 0.3, mid[1] + d[0] * 0.9 + d[1] * 0.3];
    return [re, le, nose, ml, mr];
  };
  const bright = (buf: Buffer, size: number) => {
    const pts: [number, number][] = []; const sx = [0, 0], sy = [0, 0], n = [0, 0];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (buf[(y * size + x) * 4] > 200) { const k = x < size / 2 ? 0 : 1; sx[k] += x; sy[k] += y; n[k]++; }
    for (const k of [0, 1]) pts.push([sx[k] / n[k], sy[k] / n[k]]);
    return pts;
  };

  it("les yeux retombent au même endroit, grande ou petite, droite ou inclinée", () => {
    const size = 240;
    const a = fm.alignPortrait(make([[150, 120], [250, 120]]), lm([150, 120], [250, 120]), size);
    const b = fm.alignPortrait(make([[100, 200], [150, 160]]), lm([100, 200], [150, 160]), size);   // plus petit et incliné
    const pa = bright(a, size), pb = bright(b, size);
    for (let k = 0; k < 2; k++) {
      expect(Math.abs(pa[k][0] - pb[k][0])).toBeLessThan(3);
      expect(Math.abs(pa[k][1] - pb[k][1])).toBeLessThan(3);
    }
    expect(Math.abs(pa[0][1] - pa[1][1])).toBeLessThan(2);              // yeux de niveau
    expect(a.length).toBe(size * size * 4);
  });

  it("un visage au bord de la photo ne fait pas de bande noire (bords répétés)", () => {
    const img = make([[10, 20], [60, 20]]);
    const out = fm.alignPortrait(img, lm([10, 20], [60, 20]), 200);
    let dark = 0; for (let i = 0; i < out.length; i += 4) if (out[i] < 20) dark++;
    expect(dark).toBe(0);
  });
});

describe("candidats d'évolution dans la base", () => {
  it("visages confirmés avec date, âge et fiabilité ; les autres sont ignorés", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
    const gen = createGenealogy(db);
    const store = createFaceStore(db, gen, { modelId: "t" });
    db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'a', '/a')").run();
    const lea = gen.createPerson({ name: "Léa", birth_date: "1 janvier 1990" });
    const file = (n: number, date: Date, src: string) => Number(db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, date_source, modified_at) VALUES (1,?,?,?,?,1)").run(`p${n}`, `/a/${n}`, date.getTime(), src).lastInsertRowid);
    const lms = JSON.stringify([[0.4, 0.4], [0.6, 0.4], [0.5, 0.5], [0.42, 0.6], [0.58, 0.6]]);
    const face = (id: string, fileId: number, status: string, person: string | null, landmarks: string | null) =>
      db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, quality, landmarks, person_id, status, model) VALUES (?,?,0.3,0.3,0.4,0.4,0.9,0.8,?,?,?,'t')").run(id, fileId, landmarks, person, status);
    face("ok", file(1, new Date(2000, 0, 2), "exif"), "confirmed", lea.id, lms);
    face("guess", file(2, new Date(2005, 0, 2), "file"), "confirmed", lea.id, lms);
    face("unconfirmed", file(3, new Date(2006, 0, 2), "exif"), "suggested", null, lms);
    face("nolandmarks", file(4, new Date(2007, 0, 2), "exif"), "confirmed", lea.id, null);
    face("broken", file(5, new Date(2008, 0, 2), "exif"), "confirmed", lea.id, "[[1,2]]");
    const r = store.evolutionCandidates(lea.id);
    expect(r.person.name).toBe("Léa");
    expect(r.candidates.map((c: any) => c.faceId)).toEqual(["ok", "guess"]);
    expect(r.candidates[0]).toMatchObject({ year: 2000, age: 10, reliable: true });
    expect(r.candidates[1].reliable).toBe(false);
    expect(store.faceForPortrait("ok").landmarks).toHaveLength(5);
    expect(store.faceForPortrait("nope")).toBeNull();
    expect(store.evolutionCandidates("nope")).toEqual({ person: null, candidates: [] });
  });
});

import { timelineAt, captionOf, totalSeconds } from "../src/lib/evolutionRender";

describe("chronologie de la vidéo", () => {
  it("une image tenue, puis un fondu vers la suivante en fin de période", () => {
    expect(timelineAt(0, 3, 2, 0.5)).toEqual({ i: 0, j: null, alpha: 0 });
    expect(timelineAt(0.9, 3, 2, 0.5)).toEqual({ i: 0, j: null, alpha: 0 });       // avant le début du fondu (1.0 s)
    const mid = timelineAt(1.5, 3, 2, 0.5);
    expect(mid.i).toBe(0); expect(mid.j).toBe(1); expect(mid.alpha).toBeCloseTo(0.5);
    expect(timelineAt(2.0, 3, 2, 0.5).i).toBe(1);
  });
  it("le fondu progresse sans à-coup, de 0 à 1", () => {
    let prev = 0;
    for (let t = 1.0; t < 2.0; t += 0.05) { const a = timelineAt(t, 3, 2, 0.5).alpha; expect(a).toBeGreaterThanOrEqual(prev); prev = a; }
    expect(prev).toBeGreaterThan(0.95);
  });
  it("la dernière image est tenue sans fondu ; le temps hors limites est borné", () => {
    expect(timelineAt(5.9, 3, 2, 0.5)).toEqual({ i: 2, j: null, alpha: 0 });
    expect(timelineAt(999, 3, 2, 0.5).i).toBe(2);
    expect(timelineAt(-5, 3, 2, 0.5).i).toBe(0);
    expect(timelineAt(1.9, 3, 2, 0).j).toBeNull();                                  // fondu nul = coupure franche
    expect(timelineAt(1, 0, 2, 0.5)).toEqual({ i: 0, j: null, alpha: 0 });
    expect(totalSeconds(4, 1.8)).toBeCloseTo(7.2);
  });
  it("légende : âge et année, ou l'année seule", () => {
    expect(captionOf({ image: null as any, year: 2002, age: 12 })).toBe("12 ans · 2002");
    expect(captionOf({ image: null as any, year: 1991, age: 1 })).toBe("1 an · 1991");
    expect(captionOf({ image: null as any, year: 1980, age: null })).toBe("1980");
  });
});
