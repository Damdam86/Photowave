import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createPublicDb } = require("../publicDb.cjs");
const { createReports, renderHtml } = require("../reports.cjs");
const { createFamilyReports } = require("../familyReports.cjs");
const { createBook } = require("../book.cjs");
const { createLifeBook } = require("../lifeBook.cjs");
const { createGenerationsBook } = require("../generationsBook.cjs");
const { createAlbumBook } = require("../albumBook.cjs");
const { createTreeChart } = require("../treeChart.cjs");
const { createTreeChat } = require("../ai/treeChat.cjs");
const gedcomMedia = require("../gedcomMedia.cjs");

let dir: string, db: any, gen: any, pub: any;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-priv-"));
  db = new Database(path.join(dir, "t.db")); db.pragma("journal_mode = WAL"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
  gen = createGenealogy(db); pub = createPublicDb(db, gen);
});
afterEach(() => { pub.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const photo = (name: string, ...people: string[]) => {
  const id = Number(db.prepare("INSERT INTO afiles (album_id, name, path, file_type, taken_date, date_source) VALUES (1, ?, ?, 'image', ?, 'exif')").run(name, `/p/${name}`, Date.parse("1950-06-01")).lastInsertRowid);
  people.forEach((p) => gen.linkFile({ file_id: id, person_id: p, status: "confirmed" }));
  return id;
};
/** Tout ce qui contient SECRET doit rester invisible ; tout ce qui contient VISIBLE doit rester là. */
function family() {
  db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run();
  const louis = gen.createPerson({ name: "Louis VISIBLE", gender: "M", birth_date: "1900", birth_place: "SECRETVILLE", death_date: "1970", death_place: "VISIBLEVILLE", profession: "SECRET métier", notes: "SECRET note", private_fields: ["birth", "profession", "notes", "inconnu"] });
  const anne = gen.createPerson({ name: "Anne VISIBLE", gender: "F", birth_date: "1905", death_date: "1980", notes: "note VISIBLE" });
  const paul = gen.createPerson({ name: "Paul SECRET", gender: "M", birth_date: "3 mars 1930", birth_place: "SECRETBOURG", death_date: "1999", profession: "SECRET boulanger", notes: "SECRET", private: true });
  const lea = gen.createPerson({ name: "Léa VISIBLE", gender: "F", birth_date: "1960", death_date: "2010" });
  gen.addName(paul.id, { given: "SECRET", surname: "surnom", kind: "alias" });
  gen.addParent(louis.id, paul.id); gen.addParent(anne.id, paul.id, "adoptive"); gen.addParent(paul.id, lea.id);
  const u = gen.addUnion(louis.id, anne.id, { start_date: "5 mai 1925", place: "SECRETMAIRIE" }); gen.updateUnion(u, { private: true });
  const ev = gen.createEvent({ person_id: louis.id, event_type: "military", event_date: "1939", description: "SECRET procès", private: true });
  gen.createEvent({ person_id: louis.id, event_type: "residence", event_date: "1945", description: "maison VISIBLE" });
  gen.createEvent({ person_id: louis.id, event_type: "birth", event_date: "1900", description: "SECRET acte" });
  gen.createEvent({ person_id: paul.id, event_type: "residence", event_date: "1955", description: "SECRET adresse" });
  gen.saveCustomField(louis.id, { label: "Matricule", value: "SECRET 12", private: true }); gen.saveCustomField(louis.id, { label: "Surnom", value: "VISIBLE" });
  const s1 = gen.createSource({ title: "SECRET registre" }), s2 = gen.createSource({ title: "Registre VISIBLE" });
  gen.addCitation({ source_id: s1.id, target_type: "event", target_id: ev.id }); gen.addCitation({ source_id: s2.id, target_type: "person", target_id: louis.id });
  const files = { both: photo("SECRET-groupe.jpg", louis.id, paul.id), ev: photo("SECRET-ev.jpg", louis.id), ok: photo("VISIBLE.jpg", louis.id, anne.id) };
  gen.linkEventFiles(ev.id, [files.ev]);
  return { louis, anne, paul, lea, files };
}

describe("ce qui est privé ne sort dans aucun document", () => {
  it("rapports, livres, arbres, GEDCOM, question à une IA : rien de secret ne passe, le reste est là", async () => {
    const f = family(), v = pub.open(); expect(v.redacted).toBe(true);
    const r = createReports(v.gen, v.sqlite), fam = createFamilyReports(v.gen, v.sqlite, r), out: Record<string, string> = {}, names = new Map(Object.entries(f.files).map(([k, id]) => [id, k === "ok" ? "VISIBLE" : "SECRET"]));
    const imageOf = async (id: number) => ({ src: `data:image/jpeg;base64,${names.get(id)}`, w: 300, h: 200 });
    for (const [k, p] of Object.entries({ louis: f.louis, anne: f.anne, lea: f.lea })) {
      for (const t of ["personSheet", "biography", "pedigree", ...(k === "lea" ? [] : ["familySheet"]), "ascendants", "descendants"]) out[`${t} ${k}`] = renderHtml(t === "familySheet" ? r.familySheet(p.id, null, {}) : r[t](p.id, {}));
      out[`timeline ${k}`] = renderHtml(fam.timeline(p.id, { scope: "all" })); out[`relationships ${k}`] = renderHtml(fam.relationships(p.id));
      out[`life ${k}`] = JSON.stringify(createLifeBook(v.gen, v.sqlite, r).prepare(p.id)) + (await createLifeBook(v.gen, v.sqlite, r).build(p.id, { imageOf })).html;
      for (const mode of ["ascendants", "descendants"]) {
        out[`book ${mode} ${k}`] = JSON.stringify(createBook(v.gen, v.sqlite, r).buildBook(p.id, { mode }));
        out[`generations ${mode} ${k}`] = JSON.stringify(createGenerationsBook(v.gen, v.sqlite, r).prepare(p.id, { mode })) + (await createGenerationsBook(v.gen, v.sqlite, r).build(p.id, { mode, imageOf })).html;
      }
      for (const type of ["ancestors", "descendants", "hourglass", "fan", "whole"]) out[`chart ${type} ${k}`] = createTreeChart(v.gen, v.sqlite, r).build(p.id, { type }).svg;
    }
    out.birthdays = renderHtml(fam.birthdays({ year: 2026, deceased: true }));
    const album = createAlbumBook(v.gen, v.sqlite, r, { albums: () => [{ id: 9, name: "Tous", file_count: 3 }], albumFiles: () => Object.values(f.files).map((id) => ({ id })) });
    out.albums = JSON.stringify(album.sources()) + JSON.stringify(album.prepare({ kind: "album", albumId: 9 })) + (await album.build({ kind: "album", albumId: 9 }, { imageOf })).html;
    out.chat = createTreeChat(v.sqlite, v.gen).buildContext("Paul Louis boulanger SECRET", { focusId: f.paul.id, includeLiving: true }).text;
    for (const version of [5, 7]) { const x = v.gen.exportGedcomReport({ version }); out[`gedcom ${version}`] = x.text; expect(x.stats.maskedPrivate).toBe(1); expect(x.text).toContain("Privé //"); }
    out.media = JSON.stringify(gedcomMedia.exportList(v.sqlite, { visible: new Set([f.louis.id, f.anne.id]), folder: "d" }).files.map((x: any) => x.name));
    for (const [k, t] of Object.entries(out)) expect(t.match(/.{0,60}(SECRET|3 mars 1930|5 mai 1925|1925|adoptive|adopté).{0,30}/i)?.[0], k).toBeUndefined();
    expect(out["personSheet louis"]).toContain("maison VISIBLE"); expect(out["personSheet louis"]).toContain("VISIBLEVILLE");
    expect(out["descendants louis"]).toContain("Personne non affichée"); expect(out["descendants louis"]).toContain("Léa VISIBLE");
    expect(out.media).toBe('["VISIBLE.jpg"]'); expect(out["gedcom 5"]).toContain("Registre VISIBLE"); expect(out["gedcom 5"]).toContain("Surnom");
  });
  it("sur demande, tout est inclus, et le GEDCOM garde les marques : réimporté, il redonne la même confidentialité", () => {
    family();
    const all = pub.open({ includePrivate: true }); expect(all.sqlite).toBe(db);
    for (const version of [5, 7]) {
      const text = all.gen.exportGedcom({ version });
      expect(text).toContain(version === 7 ? "RESN CONFIDENTIAL" : "RESN confidential"); expect(text).toContain("SECRETBOURG");
      const d2 = new Database(path.join(dir, `r${version}.db`)); d2.exec(PHOTO_DDL); migrate(d2);
      const g2 = createGenealogy(d2); g2.importGedcom(Buffer.from(text));
      const by = (n: string) => d2.prepare("SELECT * FROM people WHERE name LIKE ?").get(`${n}%`) as any;
      expect(by("Paul").private).toBe(1); expect(by("Louis").private).toBe(0); expect(by("Louis").private_fields).toBe("birth,profession,notes"); expect(by("Anne").private_fields).toBeNull();
      expect(d2.prepare("SELECT COUNT(*) FROM events WHERE private = 1").pluck().get()).toBe(1); expect(d2.prepare("SELECT COUNT(*) FROM unions WHERE private = 1").pluck().get()).toBe(1);
      expect(d2.prepare("SELECT COUNT(*) FROM custom_fields WHERE private = 1").pluck().get()).toBe(1);
      const p2 = createPublicDb(d2, g2); expect(p2.open().gen.exportGedcom()).not.toMatch(/SECRET(?! p)/); p2.close(); d2.close();
    }
  });
  it("une date cachée ne fait pas passer un vivant pour un défunt", () => {
    const p = gen.createPerson({ name: "Tom Moreau", birth_date: "1990", private_fields: ["birth"] }), v = pub.open();
    const seen = v.gen.getPerson(p.id); expect(seen.birth_date).toBeNull(); expect(v.gen.livingStatus(seen, new Date().getFullYear())).toBe("living");
  });
  it("sans rien de privé, la base habituelle est utilisée ; un changement est suivi tout de suite ; la copie est en lecture seule", () => {
    const p = gen.createPerson({ name: "Nina Moreau", notes: "x" });
    expect(pub.open().sqlite).toBe(db); expect(pub.counts().any).toBe(false);
    gen.updatePerson(p.id, { private: true }); const v = pub.open(); expect(v.gen.getPerson(p.id).name).toBe("Personne non affichée");
    expect(() => v.gen.updatePerson(p.id, { notes: "y" })).toThrow();
    gen.updatePerson(p.id, { private: false, private_fields: ["notes"] }); expect(pub.open().gen.getPerson(p.id)).toMatchObject({ name: "Nina Moreau", notes: null });
    gen.updatePerson(p.id, { private_fields: [] }); expect(pub.open().sqlite).toBe(db);
  });
});

describe("marques « privé » d'un GEDCOM", () => {
  const ged = (body: string) => `0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Rose /Garnier/\n${body}\n0 TRLR\n`;
  const read = (body: string) => { gen.importGedcom(Buffer.from(ged(body)), { force: true }); return db.prepare("SELECT * FROM people ORDER BY rowid DESC LIMIT 1").get(); };
  it("RESN confidential ou privacy, _PRIV… ; pas RESN locked ni « N »", () => {
    expect(read("1 RESN confidential").private).toBe(1); expect(read("1 RESN privacy").private).toBe(1); expect(read("1 RESN CONFIDENTIAL, LOCKED").private).toBe(1); expect(read("1 _PRIV Y").private).toBe(1);
    expect(read("1 RESN locked").private).toBe(0); expect(read("1 _PRIV N").private).toBe(0);
    expect(read("1 BIRT\n2 DATE 1900\n2 RESN privacy\n1 OCCU meunier\n2 _PRIVATE\n1 NOTE @N1@\n0 @N1@ NOTE secret\n1 RESN confidential").private_fields).toBe("birth,profession,notes");
  });
  it("l'aperçu les compte, et dit ce qui n'est pas repris", () => {
    const p = gen.previewGedcom(Buffer.from(ged("1 RESN privacy\n1 RESI\n2 NOTE chut\n3 _PRIV Y\n1 NAME Rosie //\n2 RESN privacy")));
    expect(p.privates).toBe(2); expect(p.warnings.join()).toContain("1 nom(s), source(s) ou photo(s)");
  });
});

it("les dates douteuses déjà enregistrées sont relues à la mise à jour", () => {
  const p = gen.createPerson({ name: "Marthe Petit" });
  db.prepare("UPDATE people SET birth_date = '1850 ?', birth_from = NULL, birth_to = NULL, death_date = 'jadis' WHERE id = ?").run(p.id);
  db.pragma("user_version = 12"); expect(migrate(db).applied[0].dates).toBe(1);
  const r = gen.getPerson(p.id); expect(Math.floor(r.birth_from / 10000)).toBeLessThanOrEqual(1850); expect(r.birth_date).toBe("1850 ?"); expect(r.death_from).toBeNull();
});
