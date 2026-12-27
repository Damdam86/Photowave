import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createActs } = require("../acts.cjs");
const { parseGedcom } = require("../gedcomImport.cjs");
const media = require("../gedcomMedia.cjs");

const EXTS = new Set(["jpg", "jpeg", "png", "pdf"]);
let dir: string, db: any, gen: any, acts: any;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-ged-"));
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
  gen = createGenealogy(db); acts = createActs(db, gen);
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'x', '/x')").run();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (rel: string) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, rel); return p; };
const index = (located: any[]) => {
  const ids = new Map();
  for (const m of located) if (m.state === "found" && !ids.has(m.path)) ids.set(m.path, db.prepare("INSERT INTO afiles (album_id, name, path, file_type) VALUES (1, ?, ?, ?)").run(path.basename(m.path), m.path, path.extname(m.path).slice(1)).lastInsertRowid);
  return ids;
};
const find = (ged: string, o = {}) => { const p = parseGedcom(ged); return media.locate(p.media, { gedcomPath: path.join(dir, "arbre.ged"), exts: EXTS, version: p.version, ...o }); };
const run = (ged: string, o = {}) => { const located = find(ged, o), ids = index(located); return gen.importGedcom(ged, { onMedia: (r: any) => media.attach({ db, gen, acts }, located, ids, r) }); };
const links = () => db.prepare("SELECT p.name AS who, f.name AS file FROM media_people mp JOIN people p ON p.id = mp.person_id JOIN afiles f ON f.id = mp.file_id ORDER BY file, who").all();

const GED = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Louis /Moreau/
1 SEX M
1 OBJE
2 FILE C:\\Users\\quelquun\\Photos\\1941\\portrait.jpg
2 FORM jpg
2 TITL Louis à neuf ans
2 _DATE 1941
1 OBJE @M1@
1 FACT Vélo
2 TYPE Loisir
1 GRAD
2 DATE 1946
1 RESI
2 DATE 1961
2 OBJE
3 FILE maison.jpg
1 BIRT
2 DATE 3 MAR 1932
2 SOUR @S1@
3 OBJE
4 FILE naissance.pdf
0 @I2@ INDI
1 NAME Jeanne /Roux/
1 SEX F
1 OBJE @M1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 20 JUN 1959
2 OBJE @M2@
0 @S1@ SOUR
1 TITL Registre
0 @M1@ OBJE
1 FILE https://exemple.invalid/couple.jpg
0 @M2@ OBJE
1 FILE noces/couple.jpg
2 FORM jpg
2 TITL Le mariage
0 TRLR
`;

describe("photos d'un GEDCOM", () => {
  it("lit les liens intégrés et les enregistrements, une seule fois par fichier", () => {
    const m = parseGedcom(GED).media;
    expect(m).toHaveLength(5);
    expect(m[0]).toMatchObject({ title: "Louis à neuf ans", date: "1941", act: null, links: [{ person: "@I1@", event: null }] });
    expect(m.find((x: any) => x.file.startsWith("https")).links.map((l: any) => l.person)).toEqual(["@I1@", "@I2@"]);
    expect(m.find((x: any) => x.file === "naissance.pdf").act).toBe("birth");
  });
  it("retrouve les fichiers, les rattache aux personnes, à l'événement et aux actes", () => {
    put("scans/1941/portrait.jpg"); put("maison.jpg"); put("noces/couple.jpg"); put("naissance.pdf");
    const r = run(GED);
    expect(r.media).toMatchObject({ photos: 3, documents: 1 });
    expect(links()).toEqual([{ who: "Jeanne Roux", file: "couple.jpg" }, { who: "Louis Moreau", file: "couple.jpg" }, { who: "Louis Moreau", file: "maison.jpg" }, { who: "Louis Moreau", file: "portrait.jpg" }]);
    // La rubrique personnelle (FACT) placée avant ne décale pas les événements.
    expect(db.prepare("SELECT e.type FROM event_files ef JOIN events e ON e.id = ef.event_id").all()).toEqual([{ type: "residence" }]);
    expect(db.prepare("SELECT comments, date_text, date_source FROM afiles WHERE name = 'portrait.jpg'").get()).toMatchObject({ comments: "Louis à neuf ans", date_source: "user" });
    expect(db.prepare("SELECT type FROM acts").all()).toEqual([{ type: "birth" }]);
  });
  it("rattache les photos après coup, sans recréer les personnes", () => {
    gen.importGedcom(GED);
    put("portrait.jpg");
    expect(gen.importGedcom(GED)).toEqual({ skipped: "already-imported" });
    const located = find(GED), ids = index(located), people = gen.importedPeople(GED);
    const again = () => media.attach({ db, gen, acts }, located, ids, { personOf: (x: string) => people.get(x) || null });
    expect(again().links).toBe(1); expect(again().links).toBe(0);
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(2);
  });
  it("ne ressuscite pas un lien refusé et n'écrase ni commentaire ni date saisis", () => {
    gen.importGedcom(GED); put("portrait.jpg");
    const located = find(GED), ids = index(located), people = gen.importedPeople(GED), id = [...ids.values()][0];
    gen.linkFile({ file_id: id, person_id: people.get("@I1@"), status: "rejected" });
    db.prepare("UPDATE afiles SET comments = 'à moi', date_source = 'user', date_text = 'été 1940' WHERE id = ?").run(id);
    media.attach({ db, gen, acts }, located, ids, { personOf: (x: string) => people.get(x) || null });
    expect(db.prepare("SELECT status FROM media_people").all()).toEqual([{ status: "rejected" }]);
    expect(db.prepare("SELECT comments, date_text FROM afiles WHERE id = ?").get(id)).toEqual({ comments: "à moi", date_text: "été 1940" });
  });
});

describe("retrouver un fichier", () => {
  const one = (file: string, o = {}) => find(`0 HEAD\n0 @I1@ INDI\n1 NAME A /B/\n1 OBJE\n2 FILE ${file}\n0 TRLR\n`, o)[0];
  it("choisit entre deux noms identiques grâce aux dossiers, sinon ne devine pas", () => {
    put("a/1941/img.jpg"); put("a/1950/img.jpg");
    expect(one("D:\\Photos\\1950\\IMG.JPG").path).toBe(path.join(dir, "a/1950/img.jpg"));
    expect(one("D:\\Photos\\img.jpg").state).toBe("ambiguous");
  });
  it("cherche dans le dossier indiqué et la bibliothèque", () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "pw-ged2-"));
    try {
      const p = path.join(other, "loin.jpg"); fs.writeFileSync(p, "x");
      expect(one("loin.jpg").state).toBe("missing");
      expect(one("loin.jpg", { folder: other }).path).toBe(p);
      expect(one("loin.jpg", { known: [p] }).path).toBe(p);
      expect(one("loin.jpg", { known: [path.join(other, "efface", "loin.jpg")] }).state).toBe("missing");
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });
  it("n'ouvre jamais un chemin réseau, une adresse web ou un autre type de fichier", () => {
    expect(media.readPath("\\\\serveur\\partage\\a.jpg").full).toBeNull();
    expect(media.readPath("//serveur/partage/a.jpg").full).toBeNull();
    expect(media.readPath("file://serveur/partage/a.jpg").full).toBeNull();
    expect(one("https://exemple.invalid/a.jpg").state).toBe("online");
    expect(one("/etc/passwd").state).toBe("unsupported");
    expect(one("son.mp3").state).toBe("unsupported");
  });
  it("lit les adresses file: et les espaces encodés", () => {
    const p = put("été 1962.jpg");
    expect(one(`file://${encodeURI(p)}`).path).toBe(p);
    expect(one("100%25.jpg").state).toBe("missing");
  });
});

describe("photos jointes à l'export", () => {
  const seed = () => {
    const a = gen.createPerson({ name: "Louis Moreau", gender: "M", birth_date: "1932", death_date: "2009" }).id, b = gen.createPerson({ name: "Léa Moreau", gender: "F", birth_date: "1992", living: true }).id;
    const f = (n: string, sub: string) => db.prepare("INSERT INTO afiles (album_id, name, path, file_type, date_text) VALUES (1, ?, ?, 'jpg', '1941')").run(n, path.join(dir, sub, n)).lastInsertRowid;
    const p1 = f("img 1.jpg", "a"), p2 = f("img 1.jpg", "b"), p3 = f("ensemble.jpg", "a");
    for (const [x, y] of [[p1, a], [p2, a], [p3, a], [p3, b]]) gen.linkFile({ file_id: x, person_id: y });
    return { a, b };
  };
  it("sépare les noms identiques et n'écrit jamais les chemins de l'ordinateur", () => {
    seed();
    const r = gen.exportGedcomReport(), l = media.exportList(db, { visible: r.shown, folder: "arbre_photos" });
    expect(l.files.map((f: any) => f.name)).toEqual(["img 1.jpg", "img 1 (2).jpg", "ensemble.jpg"]);
    const t5 = gen.exportGedcomReport({ media: l.files }).text, t7 = gen.exportGedcomReport({ version: 7, media: l.files }).text;
    expect(t5).toContain("1 FILE arbre_photos/img 1.jpg\n2 FORM jpg"); expect(t5).toContain("1 _DATE 1941"); expect(t5).not.toContain(dir);
    expect(t7).toContain("1 FILE arbre_photos/img%201.jpg\n2 FORM image/jpeg");
  });
  it("retient les photos où figure une personne vivante masquée", () => {
    seed();
    const r = gen.exportGedcomReport({ living: "hide" }), l = media.exportList(db, { visible: r.shown, refused: (id: string) => r.livingIds.has(id), folder: "p" });
    expect(l.files).toHaveLength(2); expect(l.withheld).toBe(1);
  });
  it("se réimporte à l'identique (5.5.1 et 7.0)", () => {
    for (const version of [5, 7]) {
      db.exec("DELETE FROM media_people; DELETE FROM afiles; DELETE FROM people");
      seed();
      const before = links(), l = media.exportList(db, { visible: gen.exportGedcomReport().shown, folder: "ph" });
      const text = gen.exportGedcomReport({ version, media: l.files }).text;
      l.files.forEach((f: any) => put(f.rel));
      db.exec("DELETE FROM media_people; DELETE FROM afiles; DELETE FROM people");
      expect(run(text).media.photos).toBe(3);
      expect(links().map((x: any) => x.who)).toEqual(before.map((x: any) => x.who));
    }
  });
});

it("annuler l'import retire aussi les liens des photos, pas les photos", () => {
  const history = require("../history.cjs").install(db);
  put("maison.jpg"); put("noces/couple.jpg"); put("naissance.pdf");
  const batch = history.beginBatch("genealogy:import-gedcom");
  run(GED);
  history.undoFrom(batch);
  expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(0);
  expect(links()).toEqual([]);
  expect(db.prepare("SELECT COUNT(*) n FROM afiles").get().n).toBe(3);
  expect(db.pragma("foreign_key_check")).toEqual([]);
});

it("un import annulé peut être refait", () => {
  const history = require("../history.cjs").install(db), batch = history.beginBatch("genealogy:import-gedcom");
  gen.importGedcom(GED); history.undoFrom(batch); history.beginBatch("genealogy:import-gedcom");
  expect(gen.importGedcom(GED).people).toBe(2);
});
