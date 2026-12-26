import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const P = (name: string, gender?: string) => gen.createPerson({ name, gender });
const child = (parents: any[], c: any) => parents.forEach((p) => gen.addParent(p.id, c.id));

// Aïeul → deux fils (Paul, Luc) → Léa (fille de Paul), Tom (fils de Luc) → Zoé (fille de Tom)
const tree = () => {
  const aieul = P("Aïeul", "M"), paul = P("Paul", "M"), luc = P("Luc", "M"), lea = P("Léa", "F"), tom = P("Tom", "M"), zoe = P("Zoé", "F");
  child([aieul], paul); child([aieul], luc); child([paul], lea); child([luc], tom); child([tom], zoe);
  return { aieul, paul, luc, lea, tom, zoe };
};

describe("lien de parenté", () => {
  it("parent, grand-parent, fratrie, oncle, cousin", () => {
    const { aieul, paul, luc, lea, tom, zoe } = tree();
    expect(gen.kinship(paul.id, lea.id).text).toBe("Paul est le père de Léa.");
    expect(gen.kinship(lea.id, paul.id).text).toBe("Léa est la fille de Paul.");
    expect(gen.kinship(aieul.id, lea.id).text).toBe("Aïeul est le grand-père de Léa.");
    expect(gen.kinship(paul.id, luc.id).text).toBe("Paul est le frère de Luc.");
    expect(gen.kinship(luc.id, lea.id).text).toBe("Luc est l'oncle de Léa.");
    expect(gen.kinship(lea.id, luc.id).text).toBe("Léa est la nièce de Luc.");
    expect(gen.kinship(lea.id, tom.id).text).toBe("Léa est la cousine germaine de Tom.");
    expect(gen.kinship(lea.id, zoe.id).text).toMatch(/cousine germaine, avec 1 génération d'écart/);
    expect(gen.kinship(aieul.id, zoe.id).text).toBe("Aïeul est l'arrière-grand-père de Zoé.");
  });
  it("alliance sans ancêtre commun ; personnes sans lien", () => {
    const { lea } = tree();
    const x = P("Étienne", "M"); gen.addUnion(lea.id, x.id);
    const k = gen.kinship(lea.id, x.id);
    expect(k.byMarriage).toBe(true); expect(k.path.map((s: any) => s.via)).toEqual([null, "conjoint"]);
    const seul = P("Seul");
    expect(gen.kinship(lea.id, seul.id)).toMatchObject({ related: false, path: [] });
    expect(gen.kinship(lea.id, lea.id).same).toBe(true);
  });
  it("liens cachés : un mariage entre cousins est repéré, avec l'ancêtre commun", () => {
    const { lea, tom, aieul } = tree();
    gen.addUnion(lea.id, tom.id);
    const h = gen.hiddenLinks();
    expect(h).toHaveLength(1);
    expect(h[0].ancestors[0]).toMatchObject({ id: aieul.id, da: 2, db: 2 }); expect(h[0].term).toMatch(/cousin/);
  });
  it("implexe : un ancêtre qui apparaît deux fois", () => {
    const { lea, tom, zoe, aieul } = tree();
    gen.addUnion(lea.id, tom.id);
    const enfant = P("Enfant"); child([lea, tom], enfant);
    const r = gen.implexe(enfant.id, 4);
    expect(r.rows[0]).toMatchObject({ generation: 1, known: 2, distinct: 2, repeated: 0 });
    expect(r.rows[1]).toMatchObject({ generation: 2, known: 2, distinct: 2, repeated: 0 });
    expect(r.rows[2]).toMatchObject({ generation: 3, known: 2, distinct: 1, repeated: 1 });   // Aïeul occupe deux places
    expect(r.implexe).toBeGreaterThan(0);
    void zoe; void aieul;
  });
});

describe("film de la famille (données)", () => {
  it("ne garde que les faits datés ET placés avec coordonnées ; liste les lieux sans coordonnées", () => {
    const a = gen.createPerson({ name: "Jean", birth_date: "1900", birth_place: "Lyon", death_date: "1970", death_place: "Inconnueville" });
    const lyon = db.prepare("SELECT id FROM places WHERE name = 'Lyon'").get().id;
    const inc = db.prepare("SELECT id FROM places WHERE name = 'Inconnueville'").get().id;
    gen.setPlaceCoords(lyon, 45.76, 4.84);
    gen.createEvent({ person_id: a.id, event_type: "residence", event_date: "1930", place_label: "Lyon", description: "Maison" });
    const m = gen.lifeMap();
    expect(m.points.map((p: any) => [p.kind, p.year])).toEqual([["birth", 1900], ["event", 1930]]);
    expect(m.years).toEqual([1900, 1930]);
    expect(m.missingPlaces).toEqual([{ id: inc, name: "Inconnueville" }]);
    expect(() => gen.setPlaceCoords(lyon, 95, 0)).toThrow();
    expect(() => gen.setPlaceCoords("x", 1, 1)).toThrow();
  });
});
