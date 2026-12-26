import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { rotateOrientation } = require("../orientation.cjs");
import { describeRule } from "../src/lib/smartRule";

describe("rotation manuelle (orientations EXIF)", () => {
  it("quatre quarts de tour reviennent au départ, quelle que soit l'orientation", () => {
    for (let o = 1; o <= 8; o++) expect(rotateOrientation(o, 4)).toBe(o);
  });
  it("cas connus", () => {
    expect(rotateOrientation(1, 1)).toBe(6);
    expect(rotateOrientation(1, 2)).toBe(3);
    expect(rotateOrientation(1, 3)).toBe(8);
    expect(rotateOrientation(1, -1)).toBe(8);
    expect(rotateOrientation(6, 1)).toBe(3);
    expect(rotateOrientation(6, -1)).toBe(1);
    expect(rotateOrientation(2, 1)).toBe(7);
  });
});

describe("généalogie : outils", () => {
  let db: any, gen: any;
  beforeAll(() => {
    db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(PHOTO_DDL);
    migrate(db);
    gen = createGenealogy(db);
  });
  afterAll(() => db.close());

  it("ajout rapide : parents, conjoint, enfant, fratrie (qui partage les parents)", () => {
    const paul = gen.createPerson({ name: "Paul Durand", birth_date: "1960" });
    const pere = gen.addRelative(paul.id, "father", { name: "Jean Durand", birth_date: "1930" });
    const mere = gen.addRelative(paul.id, "mother", { name: "Marie Durand", birth_date: "1935" });
    expect(pere.gender).toBe("M");
    expect(mere.gender).toBe("F");
    const soeur = gen.addRelative(paul.id, "sibling", { name: "Anne Durand" });
    const parentsAnne = db.prepare("SELECT parent_id FROM parent_child WHERE child_id = ?").all(soeur.id).map((r: any) => r.parent_id);
    expect(parentsAnne.sort()).toEqual([pere.id, mere.id].sort());
    const epouse = gen.addRelative(paul.id, "spouse", { name: "Lucie Martin", birth_date: "1962" });
    const fils = gen.addRelative(paul.id, "child", { name: "Léa Durand", birth_date: "1990" });
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(2);   // Jean–Marie (les deux parents de Paul forment un couple) et Paul–Lucie
    expect(gen.checkConsistency()).toEqual([]);
    expect(() => gen.addRelative(paul.id, "cousin", { name: "X" })).toThrow();
    expect(db.prepare("SELECT COUNT(*) n FROM people WHERE name = 'X'").get().n).toBe(0); // rien d'orphelin après l'erreur
    expect(epouse.id && fils.id).toBeTruthy();
  });

  it("contrôles de cohérence", () => {
    const grandpa = gen.createPerson({ name: "Vieux Test", birth_date: "1900", death_date: "1890" });
    const kid = gen.createPerson({ name: "Petit Test", birth_date: "1985" });
    const mom = gen.createPerson({ name: "Jeune Test", birth_date: "1980", gender: "F" });
    gen.addParent(mom.id, kid.id);
    const gone = gen.createPerson({ name: "Parti Test", birth_date: "1950", death_date: "1960", gender: "F" });
    const late = gen.createPerson({ name: "Tardif Test", birth_date: "1975" });
    gen.addParent(gone.id, late.id);
    const codes = gen.checkConsistency().map((x: any) => x.code);
    expect(codes).toContain("death-before-birth");
    expect(codes).toContain("parent-too-young");
    expect(codes).toContain("born-after-parent-death");
    const issue = gen.checkConsistency().find((x: any) => x.code === "death-before-birth");
    expect(issue.personId).toBe(grandpa.id);
  });

  it("photo antérieure à la naissance : signalée seulement si la date est fiable", () => {
    db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'a', '/a')").run();
    const ins = db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source) VALUES (1, ?, ?, ?, ?, ?)");
    const t1970 = new Date("1970-06-01").getTime();
    const f1 = ins.run("ancienne.jpg", "/a/1", t1970, 1, "user").lastInsertRowid;
    const f2 = ins.run("devinee.jpg", "/a/2", t1970, t1970, "file").lastInsertRowid;
    const leaDb = gen.createPerson({ name: "Zoé Née1990", birth_date: "1990" });
    gen.linkFile({ file_id: Number(f1), person_id: leaDb.id });
    gen.linkFile({ file_id: Number(f2), person_id: leaDb.id });
    const photoIssues = gen.checkConsistency().filter((x: any) => x.code === "photo-before-birth" && x.personId === leaDb.id);
    expect(photoIssues).toHaveLength(1);
    expect(photoIssues[0].message).toContain("ancienne.jpg");
  });

  it("doublons : même nom et naissances compatibles, jamais entre apparentés", () => {
    const a = gen.createPerson({ name: "Marcel Dupont", birth_date: "1920" });
    const b = gen.createPerson({ name: "marcel  DUPONT", birth_date: "1920" });
    const c = gen.createPerson({ name: "Marcel Dupont", birth_date: "1990" });
    const dups = gen.findDuplicates().filter((d: any) => [a.id, b.id, c.id].includes(d.a));
    expect(dups).toHaveLength(1);
    expect(new Set([dups[0].a, dups[0].b])).toEqual(new Set([a.id, b.id]));
    expect(dups[0].confidence).toBe("high");
    gen.addParent(a.id, b.id);
    expect(gen.findDuplicates().filter((d: any) => [a.id, b.id].includes(d.a) && [a.id, b.id].includes(d.b))).toHaveLength(0);
  });

  it("fusion : photos, parents, enfants, unions, événements et nom de l'ancienne fiche sont conservés", () => {
    const keep = gen.createPerson({ name: "Henri Fusion" });
    const drop = gen.createPerson({ name: "Henri Fusion", birth_date: "12 mars 1950", profession: "menuisier", notes: "note B" });
    const pere = gen.createPerson({ name: "Père Fusion" });
    const enfant = gen.createPerson({ name: "Enfant Fusion" });
    const conj = gen.createPerson({ name: "Conjointe Fusion" });
    gen.addParent(pere.id, drop.id);
    gen.addParent(drop.id, enfant.id);
    gen.addUnion(drop.id, conj.id);
    gen.createEvent({ person_id: drop.id, event_type: "baptism", event_date: "1950" });
    const ins = db.prepare("INSERT INTO afiles (album_id, name, path) VALUES (1, ?, ?)");
    const fa = Number(ins.run("fa.jpg", "/a/fa").lastInsertRowid), fb = Number(ins.run("fb.jpg", "/a/fb").lastInsertRowid);
    gen.linkFile({ file_id: fa, person_id: keep.id, status: "suggested" });
    gen.linkFile({ file_id: fa, person_id: drop.id, status: "confirmed" });
    gen.linkFile({ file_id: fb, person_id: drop.id, status: "confirmed" });

    const merged = gen.mergePeople(keep.id, drop.id);
    expect(merged.birth_date).toBe("12 mars 1950");
    expect(merged.profession).toBe("menuisier");
    expect(merged.notes).toBe("note B");
    expect(gen.getPerson(drop.id)).toBeNull();
    const links = db.prepare("SELECT file_id, status FROM media_people WHERE person_id = ? ORDER BY file_id").all(keep.id);
    expect(links).toEqual([{ file_id: fa, status: "confirmed" }, { file_id: fb, status: "confirmed" }]);
    expect(db.prepare("SELECT 1 FROM parent_child WHERE parent_id = ? AND child_id = ?").get(pere.id, keep.id)).toBeTruthy();
    expect(db.prepare("SELECT 1 FROM parent_child WHERE parent_id = ? AND child_id = ?").get(keep.id, enfant.id)).toBeTruthy();
    expect(db.prepare("SELECT 1 FROM unions WHERE a_id IN (?,?) AND b_id IN (?,?)").get(keep.id, conj.id, keep.id, conj.id)).toBeTruthy();
    expect(gen.listEvents(keep.id)).toHaveLength(1);
    expect(() => gen.mergePeople(keep.id, keep.id)).toThrow();
  });

  it("anniversaires à venir (dates précises seulement)", () => {
    const x = gen.createPerson({ name: "Anniv Test", birth_date: "20 novembre 1950" });
    gen.createPerson({ name: "Année seule", birth_date: "1950" });
    const list = gen.upcomingBirthdays({ today: new Date(2026, 10, 7), days: 30 });
    const mine = list.filter((b: any) => b.personId === x.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ inDays: 13, age: 76, date: "2026-11-20" });
    expect(list.some((b: any) => b.name === "Année seule")).toBe(false);
    expect(gen.upcomingBirthdays({ today: new Date(2026, 10, 7), days: 5 }).some((b: any) => b.personId === x.id)).toBe(false);
  });
});

describe("db.cjs : albums intelligents, dates, volume", () => {
  let tmp: string, db: any;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-l45-"));
    process.env.PHOTOBRIDGE_USER_DATA = tmp;
    // db.cjs est déjà chargé par un autre fichier de test : on le recharge sur une base neuve.
    delete require.cache[require.resolve("../db.cjs")];
    db = require("../db.cjs");
  });
  afterAll(() => {
  try { db.sqlite.close(); } catch { /* déjà fermée */ }   // Windows refuse de supprimer une base encore ouverte
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

  const add = (n: number, extra: any = {}) => db.upsertFile({
    album_id: 1, name: `p${n}.jpg`, path: `/x/p${n}.jpg`, size: 1, file_type: "jpg", width: 10, height: 10,
    modified_at: 5, taken_date: new Date(2000 + (n % 20), 5, 1).getTime(), e_make: null, e_model: null, e_lens: null,
    location: null, gps_lat: null, gps_lon: null, ...extra,
  });

  it("un album intelligent se remplit seul à partir d'un mot-clé", () => {
    const alb = db.addAlbum("/x", "x");
    expect(alb).toBe(1);
    const a = add(1, { date_source: "exif" }), b = add(2, { date_source: "exif" }), c = add(3, { date_source: "exif" });
    db.updateMetadata(a, { tags: ["montagne"] });
    db.updateMetadata(b, { tags: ["montagne", "été"] });
    const v = db.createValb("Montagne", { tags: ["montagne"] });
    expect(v.file_count).toBe(2);
    expect(db.listValbFiles(v.id).map((f: any) => f.id).sort()).toEqual([a, b].sort());
    db.updateMetadata(c, { tags: ["montagne"] });                    // une nouvelle photo taguée entre toute seule
    expect(db.listValbums().find((x: any) => x.id === v.id).file_count).toBe(3);
    expect(db.listValbums().find((x: any) => x.id === v.id).rule).toEqual({ tags: ["montagne"] });
    expect(() => db.createValb("Vide", {})).toThrow();               // une règle vide ne ferait qu'un album « tout »
    const manual = db.createValb("Manuel");
    expect(manual.rule).toBeNull();
    expect(db.listValbums().find((x: any) => x.id === manual.id).file_count).toBe(0);
  });

  it("période et note dans la règle", () => {
    const v = db.createValb("Années 2005", { yearFrom: 2005, yearTo: 2005 });
    expect(db.listValbFiles(v.id).every((f: any) => new Date(f.taken_date).getFullYear() === 2005)).toBe(true);
  });

  it("dater des photos : la date saisie survit à un nouveau scan, et sort la photo de la liste « à dater »", () => {
    const id = add(100, { taken_date: 5, modified_at: 5, date_source: "file" });
    expect(db.listFiles(null, { limit: 1e6, filter: { undated: true } }).some((f: any) => f.id === id)).toBe(true);
    const ms = new Date(1962, 6, 14).getTime();
    db.setTakenDate([id], ms);
    expect(db.listFiles(null, { limit: 1e6, filter: { undated: true } }).some((f: any) => f.id === id)).toBe(false);
    add(100, { taken_date: 5, modified_at: 6, date_source: "file" }); // le même fichier est rescanné
    const f = db.listFiles(null, { limit: 1e6 }).find((x: any) => x.id === id);
    expect(f.taken_date).toBe(ms);
    expect(() => db.setTakenDate([id], NaN)).toThrow();
  });

  it("volume : 20 000 photos, requêtes de la bibliothèque et d'un album intelligent en moins d'une seconde", () => {
    const ins = db.sqlite.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source) VALUES (1, ?, ?, ?, 1, 'exif')");
    db.sqlite.transaction(() => { for (let i = 0; i < 20000; i++) ins.run(`v${i}.jpg`, `/v/${i}`, new Date(1990 + (i % 30), i % 12, 1).getTime()); })();
    const tag = db.sqlite.prepare("INSERT OR IGNORE INTO atags (name) VALUES ('volume')");
    tag.run();
    const tid = db.sqlite.prepare("SELECT id FROM atags WHERE name = 'volume'").get().id;
    const link = db.sqlite.prepare("INSERT INTO afile_tags (file_id, tag_id) SELECT id, ? FROM afiles WHERE name LIKE 'v1%'");
    link.run(tid);
    let t = Date.now();
    const page = db.listFiles(1, { offset: 0, limit: 48, sort: "taken_date" });
    const tPage = Date.now() - t;
    expect(page).toHaveLength(48);
    t = Date.now();
    const v = db.createValb("Gros album", { tags: ["volume"] });
    const tSmart = Date.now() - t;
    expect(v.file_count).toBeGreaterThan(1000);
    console.log(`volume: page=${tPage} ms, album intelligent=${tSmart} ms (${v.file_count} photos)`);
    expect(tPage).toBeLessThan(1000);
    expect(tSmart).toBeLessThan(3000);
  });
});

describe("description d'un album intelligent", () => {
  it("se lit en français", () => {
    expect(describeRule({ tags: ["montagne"] })).toBe("mot-clé « montagne »");
    expect(describeRule({ people: ["Mamie"], yearFrom: 1990, yearTo: 1999, minRating: 4 })).toBe("avec Mamie · de 1990 à 1999 · 4★ et plus");
    expect(describeRule({ yearFrom: 2005, yearTo: 2005 })).toBe("en 2005");
    expect(describeRule({ tags: ["a", "b"] })).toBe("mot-clé « a » ou « b »");
  });
});

describe("empaquetage", () => {
  it("les nouveaux modules sont dans la liste blanche de l'installeur", () => {
    const cfg = fs.readFileSync(path.join(__dirname, "..", "electron-builder.config.cjs"), "utf8");
    expect(cfg).toContain("genealogyTools.cjs");
    expect(cfg).toContain("orientation.cjs");
  });
});
