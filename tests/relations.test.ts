import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const P = (name: string) => gen.createPerson({ name });
const parentsOf = (id: string) => db.prepare("SELECT p.name FROM parent_child pc JOIN people p ON p.id = pc.parent_id WHERE pc.child_id = ? ORDER BY p.name").all(id).map((r: any) => r.name);

describe("corriger une relation", () => {
  it("retire un lien de parenté sans supprimer les personnes", () => {
    const josette = P("Josette"), andre = P("André");
    gen.addParent(josette.id, andre.id);                               // erreur : André serait l'enfant de Josette
    gen.removeRelationship({ a: { id: josette.id }, b: { id: andre.id }, type: "parent" });
    expect(parentsOf(andre.id)).toEqual([]);
    expect(gen.getPerson(josette.id)).toBeTruthy();
    expect(() => gen.removeRelationship({ a: { id: josette.id }, b: { id: andre.id }, type: "parent" })).toThrow(/n'existe pas/);
  });
  it("inverse un lien : « Josette est la mère d'André » devient « André est le père de Josette »", () => {
    const josette = P("Josette"), andre = P("André");
    gen.addParent(josette.id, andre.id);
    gen.reverseRelationship({ a: { id: josette.id }, b: { id: andre.id }, type: "parent" });
    expect(parentsOf(josette.id)).toEqual(["André"]);
    expect(parentsOf(andre.id)).toEqual([]);
  });
  it("refuse une inversion qui créerait un cycle, et ne change rien", () => {
    const a = P("A"), b = P("B"), c = P("C");
    gen.addParent(a.id, b.id); gen.addParent(b.id, c.id);               // A > B > C
    expect(() => gen.reverseRelationship({ a: { id: a.id }, b: { id: b.id }, type: "parent" })).not.toThrow();   // B > A ? A > ... : B devient parent de A, C reste enfant de B : pas de cycle
    expect(parentsOf(a.id)).toEqual(["B"]);
    gen.addParent(a.id, c.id);                                          // A est parent de C ; B parent de A, B parent de C... pas de cycle
    expect(() => gen.reverseRelationship({ a: { id: b.id }, b: { id: c.id }, type: "parent" })).toThrow();      // C deviendrait parent de B, qui est ancêtre de C
    expect(parentsOf(c.id)).toEqual(["A", "B"]);
  });
  it("retire une union et un lien de fratrie explicite ; explique pour une fratrie déduite des parents", () => {
    const a = P("A"), b = P("B"), c = P("C"), d = P("D"), p = P("Parent");
    gen.addUnion(a.id, b.id);
    gen.removeRelationship({ a: { id: b.id }, b: { id: a.id }, type: "spouse" });
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(0);
    gen.addSibling(c.id, d.id);
    gen.removeRelationship({ a: { id: c.id }, b: { id: d.id }, type: "sibling" });
    expect(db.prepare("SELECT COUNT(*) n FROM associations").get().n).toBe(0);
    gen.addParent(p.id, c.id); gen.addParent(p.id, d.id);
    expect(() => gen.removeRelationship({ a: { id: c.id }, b: { id: d.id }, type: "sibling" })).toThrow(/parent commun/);
  });
});

describe("parents communs à toute la fratrie", () => {
  it("propose le même parent aux frères et sœurs liés sans parent, mais pas à ceux déjà pourvus de deux parents", () => {
    const g = P("Grand-père"), s1 = P("Frère 1"), s2 = P("Soeur 2"), demi = P("Demi"), x = P("X"), y = P("Y");
    gen.addSibling(g.id, s1.id); gen.addSibling(g.id, s2.id); gen.addSibling(g.id, demi.id);
    gen.addParent(x.id, demi.id); gen.addParent(y.id, demi.id);          // déjà deux parents : à ne pas toucher
    const pere = gen.addRelative(g.id, "father", { name: "Arrière-grand-père" });
    const c = gen.siblingCandidates(g.id, pere.id);
    expect(c.map((p: any) => p.name)).toEqual(["Frère 1", "Soeur 2"]);
    gen.applyParent(pere.id, c.map((p: any) => p.id));
    expect(parentsOf(s1.id)).toEqual(["Arrière-grand-père"]);
    expect(parentsOf(s2.id)).toEqual(["Arrière-grand-père"]);
    expect(parentsOf(demi.id)).toEqual(["X", "Y"]);
    expect(gen.siblingCandidates(g.id, pere.id)).toEqual([]);            // plus rien à proposer
  });
  it("le second parent (mère) est proposé de la même façon et relie les parents en couple", () => {
    const g = P("G"), s = P("S");
    gen.addSibling(g.id, s.id);
    const pere = gen.addRelative(g.id, "father", { name: "Père" });
    gen.applyParent(pere.id, gen.siblingCandidates(g.id, pere.id).map((p: any) => p.id));
    const mere = gen.addRelative(g.id, "mother", { name: "Mère" });
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(1);               // Père et Mère forment un couple dès l'ajout
    gen.applyParent(mere.id, gen.siblingCandidates(g.id, mere.id).map((p: any) => p.id));
    expect(parentsOf(s.id)).toEqual(["Mère", "Père"]);
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(1);               // pas de doublon d'union
  });
  it("fonctionne aussi pour une fratrie déduite des parents", () => {
    const p = P("P"), a = P("A"), b = P("B");
    gen.addParent(p.id, a.id); gen.addParent(p.id, b.id);
    const gp = gen.addRelative(p.id, "father", { name: "Grand-père" });
    expect(gen.siblingCandidates(p.id, gp.id)).toEqual([]);              // A et B sont ses enfants, pas ses frères
  });
});
