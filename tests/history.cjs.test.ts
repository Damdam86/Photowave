import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const history = require("../history.cjs");
let db: any, gen: any, h: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); h = history.install(db); });
const count = (t: string) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;

describe("historique et annulation", () => {
  it("annule un ajout, une modification et une suppression (avec ses liens en cascade)", () => {
    h.beginBatch("genealogy:add-relative");
    const a = gen.createPerson({ name: "Jean Martin", birth_date: "1900" });
    h.beginBatch("genealogy:add-relative");
    const b = gen.createPerson({ name: "Paul Martin" }); gen.addParent(a.id, b.id);
    h.beginBatch("pg:persons:update");
    gen.updatePerson(a.id, { profession: "tisserand" });
    expect(h.list().map((x: any) => x.label)).toEqual(["Fiche modifiée", "Ajout d’un proche", "Ajout d’un proche"]);

    expect(h.undoLast().label).toBe("Fiche modifiée");
    expect(gen.getPerson(a.id).profession ?? null).toBeNull();

    h.beginBatch("pg:persons:delete");
    gen.deletePerson(a.id);
    expect(count("parent_child")).toBe(0);
    h.undoLast();                                             // la personne ET son lien reviennent
    expect(gen.getPerson(a.id).name).toBe("Jean Martin");
    expect(count("parent_child")).toBe(1);

    h.undoLast();                                             // annule l'ajout de Paul + lien
    expect(count("people")).toBe(1); expect(count("parent_child")).toBe(0);
    h.undoFrom(1);
    expect(count("people")).toBe(0);
    expect(h.canUndo()).toBe(false);
    expect(() => h.undoLast()).toThrow();
  });
  it("revenir à un point : annule tous les lots suivants ; l'annulation ne s'enregistre pas elle-même", () => {
    h.beginBatch("a"); gen.createPerson({ name: "A" });
    const second = h.beginBatch("b"); gen.createPerson({ name: "B" });
    h.beginBatch("c"); gen.createPerson({ name: "C" });
    const r = h.undoFrom(second);
    expect(r.batches).toBe(2);
    expect(count("people")).toBe(1);
    expect(h.list()).toHaveLength(1);
  });
  it("les changements hors interface (lot 0) ne sont pas annulables", () => {
    gen.createPerson({ name: "Système" });
    expect(h.canUndo()).toBe(false);
  });
});
