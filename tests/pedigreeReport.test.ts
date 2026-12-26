import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports, renderHtml } = require("../reports.cjs");

let db: any, gen: any, reports: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); reports = createReports(gen, db); });
const P = (o: any) => gen.createPerson(o);

const fam = () => {
  const moi = P({ name: "Léa Durand", birth_date: "1990" });
  const pere = P({ name: "Paul Durand", gender: "M", birth_date: "1960", profession: "agriculteur" });
  const mere = P({ name: "Anne Martin", gender: "F", birth_date: "1962", birth_place: "Dijon" });
  const gp = P({ name: "Louis Durand", gender: "M", birth_date: "1930", death_date: "2001" });
  gen.addParent(pere.id, moi.id); gen.addParent(mere.id, moi.id); gen.addParent(gp.id, pere.id);
  return { moi, pere, mere, gp };
};

describe("arbre d'ascendance en graphique (PDF)", () => {
  it("place chaque ancêtre en Sosa, centré entre ses parents, et relie les cartes", () => {
    const { moi } = fam();
    const doc = reports.pedigree(moi.id, { generations: 4 });
    expect(doc.landscape).toBe(true);
    const b = doc.blocks[0];
    expect(b.cards.map((c: any) => c.sosa).sort()).toEqual([1, 2, 3, 4]);
    expect(b.links).toHaveLength(3);
    const by = Object.fromEntries(b.cards.map((c: any) => [c.sosa, c]));
    expect(by[2].y).toBeLessThan(by[3].y);                              // père au-dessus de la mère
    expect(by[1].x).toBeLessThan(by[2].x);                              // la personne à gauche
    expect(by[2].lines).toEqual(["Paul Durand", "(1960 –)", "agriculteur"]);
    expect(by[3].lines[2]).toBe("Dijon");                               // sans profession : le lieu de naissance
  });
  it("limite à 5 générations et tient dans la page : réduction du graphique", () => {
    let c = P({ name: "R" }); const root = c;
    for (let i = 0; i < 8; i++) { const a = P({ name: `A${i}`, gender: "M" }), b = P({ name: `B${i}`, gender: "F" }); gen.addParent(a.id, c.id); gen.addParent(b.id, c.id); c = a; }
    const doc = reports.pedigree(root.id, { generations: 9 });
    expect(Math.max(...doc.blocks[0].cards.map((x: any) => x.sosa))).toBeLessThan(32);
    const html = renderHtml(doc);
    expect(html).toMatch(/transform:scale\(0\.\d+\)/);
  });
  it("masque les personnes vivantes, échappe les noms piégés, ne contient aucun script", () => {
    const moi = P({ name: "Léa Durand", birth_date: "1990" });
    const evil = P({ name: "<script>alert(1)</script> Piège", gender: "M", birth_date: "1900", death_date: "1970" });
    gen.addParent(evil.id, moi.id);
    const html = renderHtml(reports.pedigree(moi.id, { generations: 3, hideLiving: true }));
    expect(html).not.toContain("<script>"); expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("Léa Durand"); expect(html).toContain("Personne vivante");
  });
  it("sans parent connu : une seule carte (le graphique reste valide)", () => {
    const solo = P({ name: "Seul" });
    const doc = reports.pedigree(solo.id, {});
    expect(doc.blocks[0].cards).toHaveLength(1);
    expect(doc.blocks[0].links).toEqual([]);
  });
});
