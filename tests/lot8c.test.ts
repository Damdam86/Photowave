import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate, LATEST } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any, dir: string;
beforeEach(() => {
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-docs-"));
});

describe("documents joints", () => {
  it("migration v10 appliquée", () => { expect(LATEST).toBeGreaterThanOrEqual(10); });
  it("joint des fichiers courants, refuse exécutables, relatifs et fichiers absents", () => {
    const p = gen.createPerson({ name: "Marie Dupont" });
    const pdf = path.join(dir, "acte.pdf"), exe = path.join(dir, "virus.exe"), sh = path.join(dir, "x.sh");
    for (const f of [pdf, exe, sh]) fs.writeFileSync(f, "x");
    const r = gen.addDocuments("person", p.id, [pdf, exe, sh, "relatif.pdf", path.join(dir, "absent.pdf")]);
    expect(r.added).toHaveLength(1);
    expect(r.refused).toHaveLength(4);
    const list = gen.listDocuments("person", p.id);
    expect(list).toMatchObject([{ label: "acte.pdf", ext: "pdf", missing: false, isImage: false }]);
  });
  it("pas de doublon, signale un fichier déplacé, n'ouvre que le type autorisé", () => {
    const p = gen.createPerson({ name: "A B" });
    const f = path.join(dir, "scan.jpg"); fs.writeFileSync(f, "x");
    gen.addDocuments("person", p.id, [f]);
    expect(gen.addDocuments("person", p.id, [f]).refused[0].reason).toMatch(/Déjà/);
    const [d] = gen.listDocuments("person", p.id);
    expect(gen.openablePath(d.id)).toBe(f);
    fs.unlinkSync(f);
    expect(gen.listDocuments("person", p.id)[0].missing).toBe(true);
    expect(() => gen.openablePath(d.id)).toThrow(/déplacé/);
    db.prepare("UPDATE documents SET path = ?, ext = 'exe' WHERE id = ?").run(path.join(dir, "a.exe"), d.id);
    expect(() => gen.openablePath(d.id)).toThrow(/non pris en charge/);
  });
  it("la suppression de la pièce jointe ne touche pas au fichier ; celle de la personne la nettoie", () => {
    const p = gen.createPerson({ name: "A B" });
    const f = path.join(dir, "a.pdf"); fs.writeFileSync(f, "x");
    gen.addDocuments("person", p.id, [f]);
    const [d] = gen.listDocuments("person", p.id);
    expect(gen.documentCounts(p.id).person).toBe(1);
    gen.removeDocument(d.id);
    expect(fs.existsSync(f)).toBe(true);
    gen.addDocuments("person", p.id, [f]);
    db.prepare("DELETE FROM people WHERE id = ?").run(p.id);
    expect(db.prepare("SELECT COUNT(*) n FROM documents").get().n).toBe(0);
  });
  it("cible inconnue refusée", () => {
    expect(() => gen.addDocuments("person", "nope", [path.join(dir, "a.pdf")])).toThrow();
    expect(() => gen.listDocuments("hack", "x")).toThrow();
  });
});

describe("index des lieux", () => {
  it("compte naissances, décès, événements, unions et découpe la hiérarchie", () => {
    const a = gen.createPerson({ name: "A One", birth_date: "1900", birth_place: "Mâcon, Saône-et-Loire, France" });
    const b = gen.createPerson({ name: "B Two", death_date: "1980", death_place: "Mâcon, Saône-et-Loire, France" });
    gen.addUnion(a.id, b.id, { start_date: "1925", place: "Cluny, Saône-et-Loire, France" });
    const idx = gen.placeIndex();
    const macon = idx.find((p: any) => p.name.startsWith("Mâcon"));
    expect(macon).toMatchObject({ births: 1, deaths: 1, total: 2 });
    expect(macon.parts).toEqual(["France", "Saône-et-Loire", "Mâcon"]);
    const cluny = idx.find((p: any) => p.name.startsWith("Cluny"));
    expect(cluny.unions).toBe(1);
    const who = gen.placePeople(macon.id);
    expect(who.births[0].name).toBe("A One");
    expect(who.deaths[0].name).toBe("B Two");
    expect(gen.placePeople(cluny.id).unions[0]).toMatchObject({ a_name: expect.any(String) });
  });
});
