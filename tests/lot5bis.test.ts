import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  gen = createGenealogy(db);
});

describe("fiches famille", () => {
  it("une fiche par union, avec les enfants communs ; les autres à part", () => {
    const paul = gen.createPerson({ name: "Paul Durand", birth_date: "1960" });
    const anne = gen.createPerson({ name: "Anne Martin" });
    const lucie = gen.createPerson({ name: "Lucie Bernard" });
    const inconnue = gen.createPerson({ name: "Mère Inconnue" });
    gen.addUnion(paul.id, anne.id, { start_date: "18 juin 1985", place: "Dijon" });
    gen.addUnion(paul.id, lucie.id, { kind: "partnership" });
    const lea = gen.createPerson({ name: "Léa", birth_date: "1990" });
    const theo = gen.createPerson({ name: "Théo", birth_date: "1992" });
    const max = gen.createPerson({ name: "Max", birth_date: "2001" });
    const sam = gen.createPerson({ name: "Sam", birth_date: "2005" });
    const solo = gen.createPerson({ name: "Solo", birth_date: "1970" });
    for (const k of [lea, theo]) { gen.addParent(paul.id, k.id); gen.addParent(anne.id, k.id); }
    gen.addParent(paul.id, max.id); gen.addParent(lucie.id, max.id);
    gen.addParent(paul.id, sam.id); gen.addParent(inconnue.id, sam.id);   // autre parent connu, sans union
    gen.addParent(paul.id, solo.id);                                      // autre parent inconnu

    const { sheets } = gen.familySheets(paul.id);
    const byPartner = (n: string) => sheets.find((s: any) => s.partner?.name === n);
    expect(byPartner("Anne Martin")).toMatchObject({ kind: "marriage", start_date: "18 juin 1985", place: "Dijon" });
    expect(byPartner("Anne Martin").children.map((c: any) => c.name)).toEqual(["Léa", "Théo"]);
    expect(byPartner("Lucie Bernard").children.map((c: any) => c.name)).toEqual(["Max"]);
    const noUnion = byPartner("Mère Inconnue");
    expect(noUnion.unionId).toBeNull();
    expect(noUnion.children.map((c: any) => c.name)).toEqual(["Sam"]);
    const alone = sheets.find((s: any) => s.partner === null);
    expect(alone.children.map((c: any) => c.name)).toEqual(["Solo"]);
    expect(() => gen.familySheets("nope")).toThrow();
  });
});

describe("sources et citations", () => {
  it("créer, citer, compter, modifier, supprimer", () => {
    const p = gen.createPerson({ name: "Jean Source" });
    const ev = gen.createEvent({ person_id: p.id, event_type: "marriage", event_date: "1950" });
    const s = gen.createSource({ title: "Acte de mariage, Dijon 1950", kind: "acte", reference: "AD21 4E 123" });
    expect(() => gen.createSource({ title: "  " })).toThrow();
    expect(gen.createSource({ title: "Autre", kind: "inconnu" }).kind).toBe("autre");

    const c1 = gen.addCitation({ source_id: s.id, target_type: "person", target_id: p.id, page: "vue 12", quality: 3 });
    const c2 = gen.addCitation({ source_id: s.id, target_type: "event", target_id: ev.id, quality: 9 });
    expect(c1.source_title).toBe("Acte de mariage, Dijon 1950");
    expect(c2.quality).toBe(3);                                                   // plafonné à 3
    expect(gen.addCitation({ source_id: s.id, target_type: "person", target_id: p.id, page: "vue 12" }).id).toBe(c1.id); // pas de doublon
    expect(() => gen.addCitation({ source_id: s.id, target_type: "person", target_id: "nope" })).toThrow();
    expect(() => gen.addCitation({ source_id: s.id, target_type: "autre", target_id: p.id })).toThrow();
    expect(() => gen.addCitation({ source_id: "nope", target_type: "person", target_id: p.id })).toThrow();

    expect(gen.citationCounts(p.id)).toMatchObject({ person: 1, event: { [ev.id]: 1 } });
    expect(gen.listSources().find((x: any) => x.id === s.id).usage).toBe(2);
    expect(gen.updateCitation(c1.id, { quality: 1, page: "vue 13" })).toMatchObject({ quality: 1, page: "vue 13" });
    expect(gen.updateSource(s.id, { title: "Mariage Dijon" }).title).toBe("Mariage Dijon");
  });

  it("supprimer une personne ou un événement emporte ses citations ; supprimer une source aussi", () => {
    const p = gen.createPerson({ name: "A" }), q = gen.createPerson({ name: "B" });
    const ev = gen.createEvent({ person_id: q.id, event_type: "baptism" });
    const s = gen.createSource({ title: "S" }), s2 = gen.createSource({ title: "S2" });
    gen.addCitation({ source_id: s.id, target_type: "person", target_id: p.id });
    gen.addCitation({ source_id: s.id, target_type: "event", target_id: ev.id });
    gen.addCitation({ source_id: s2.id, target_type: "person", target_id: q.id });
    gen.deletePerson(p.id);
    expect(db.prepare("SELECT COUNT(*) n FROM citations").get().n).toBe(2);
    gen.deleteEvent(ev.id);
    expect(db.prepare("SELECT COUNT(*) n FROM citations").get().n).toBe(1);
    gen.deleteSource(s2.id);
    expect(db.prepare("SELECT COUNT(*) n FROM citations").get().n).toBe(0);
  });

  it("la fusion de deux fiches conserve leurs citations", () => {
    const a = gen.createPerson({ name: "Henri X" }), b = gen.createPerson({ name: "Henri X" });
    const s = gen.createSource({ title: "Registre" });
    gen.addCitation({ source_id: s.id, target_type: "person", target_id: b.id, page: "p. 4" });
    gen.mergePeople(a.id, b.id);
    expect(gen.listCitations("person", a.id).map((c: any) => c.page)).toEqual(["p. 4"]);
  });

  it("GEDCOM : les sources survivent à l'export puis à l'import", () => {
    const p = gen.createPerson({ name: "Marie Export", birth_date: "1900" });
    const ev = gen.createEvent({ person_id: p.id, event_type: "baptism", event_date: "1900" });
    const q = gen.createPerson({ name: "Pierre Export" });
    gen.addUnion(p.id, q.id, { start_date: "1925" });
    const uid = db.prepare("SELECT id FROM unions").get().id;
    const s = gen.createSource({ title: "Registre paroissial", author: "Curé de Saint-Jean", reference: "AD21" });
    gen.addCitation({ source_id: s.id, target_type: "person", target_id: p.id, page: "folio 3", quality: 2, note: "écriture difficile" });
    gen.addCitation({ source_id: s.id, target_type: "event", target_id: ev.id, quality: 3 });
    gen.addCitation({ source_id: s.id, target_type: "union", target_id: uid, quality: 1 });
    const text = gen.exportGedcom();
    expect(text).toContain("0 @S1@ SOUR");
    expect(text).toContain("1 TITL Registre paroissial");
    expect(text).toContain("2 PAGE folio 3");

    const db2 = new Database(":memory:");
    db2.pragma("foreign_keys = ON"); db2.exec(PHOTO_DDL); migrate(db2);
    const gen2 = createGenealogy(db2);
    const report = gen2.importGedcom(text);
    expect(report.sources).toBe(1);                 // une seule source, citée trois fois
    expect(report.citations).toBe(3);
    const marie = gen2.listPeople().find((x: any) => x.name.startsWith("Marie"));
    const cs = gen2.listCitations("person", marie.id);
    expect(cs[0]).toMatchObject({ source_title: "Registre paroissial", source_author: "Curé de Saint-Jean", page: "folio 3", quality: 2, note: "écriture difficile" });
    expect(gen2.listEvents(marie.id).map((e: any) => gen2.listCitations("event", e.id).length)).toEqual([1]);
    expect(db2.prepare("SELECT COUNT(*) n FROM citations WHERE target_type = 'union'").get().n).toBe(1);
  });
});

import { layoutLineage } from "../src/components/family/lineage";

describe("arbres de descendants et sablier", () => {
  const map = {
    Louis: { children: ["Paul", "Rose"], spouse: "Jeanne" },
    Paul: { parents: ["Louis", "Jeanne"], children: ["Léa", "Théo", "Max"], spouse: "Anne" },
    Rose: { parents: ["Louis", "Jeanne"], children: ["Zoé"] },
    Anne: { parents: ["Pierre", "Marie"], children: ["Léa", "Théo", "Max"] },
    Léa: { parents: ["Paul", "Anne"], children: [] }, Théo: { parents: ["Paul", "Anne"] }, Max: { parents: ["Paul", "Anne"], children: ["Bébé"] },
    Zoé: { parents: ["Rose"] }, Bébé: { parents: ["Max"] }, Jeanne: { children: ["Paul", "Rose"] }, Pierre: {}, Marie: {},
  } as any;

  it("descendants : rangées croissantes, parent centré sur ses enfants, aucun chevauchement", () => {
    const l = layoutLineage(map, "Louis", "descendants", { down: 4 });
    const at = (n: string) => l.nodes.find((x) => x.name === n)!;
    expect(at("Louis").row).toBe(0);
    expect(at("Paul").row).toBe(1);
    expect(at("Bébé").row).toBe(3);
    expect(at("Louis").spouse).toBe("Jeanne");
    expect(at("Paul").x).toBeCloseTo((at("Léa").x + at("Max").x) / 2);
    expect(at("Louis").x).toBeCloseTo((at("Paul").x + at("Rose").x) / 2);
    const seen = new Set<string>();
    for (const n of l.nodes) { const k = `${n.row}:${n.x}`; expect(seen.has(k)).toBe(false); seen.add(k); }
    expect(l.edges.length).toBe(l.nodes.length - 1);                       // un arbre : n nœuds, n-1 liens
  });

  it("limite de générations", () => {
    const l = layoutLineage(map, "Louis", "descendants", { down: 1 });
    expect(l.nodes.map((n) => n.name).sort()).toEqual(["Louis", "Paul", "Rose"]);
  });

  it("sablier : ascendants au-dessus, descendants en dessous, tous deux centrés sur la personne", () => {
    const l = layoutLineage(map, "Paul", "hourglass", { up: 2, down: 2 });
    const at = (n: string) => l.nodes.find((x) => x.name === n)!;
    expect(l.nodes.filter((n) => n.name === "Paul")).toHaveLength(1);       // la personne n'est pas dupliquée
    expect(at("Paul").row).toBe(0);
    expect(at("Louis").row).toBe(-1);
    expect(at("Léa").row).toBe(1);
    expect(at("Bébé").row).toBe(2);
    expect(at("Paul").x).toBeCloseTo((at("Louis").x + at("Jeanne").x) / 2);
    expect(at("Paul").x).toBeCloseTo((at("Léa").x + at("Max").x) / 2);
    const seen = new Set<string>();
    for (const n of l.nodes) { const k = `${n.row}:${n.x.toFixed(6)}`; expect(seen.has(k)).toBe(false); seen.add(k); }
    for (const e of l.edges) { expect(l.nodes.some((n) => n.key === e.from)).toBe(true); expect(l.nodes.some((n) => n.key === e.to)).toBe(true); }
  });

  it("une boucle dans les données ne fait pas planter la mise en page", () => {
    const loop = { A: { children: ["B"] }, B: { children: ["A"] } } as any;
    expect(layoutLineage(loop, "A", "descendants", { down: 6 }).nodes.map((n) => n.name)).toEqual(["A", "B"]);
  });

  it("personne isolée : un seul nœud", () => {
    expect(layoutLineage({ Seul: {} } as any, "Seul", "hourglass").nodes).toHaveLength(1);
  });
});
