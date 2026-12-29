import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createGazetteer } = require("../gazetteer.cjs");
const { createArchiveGuide, createActSearch } = require("../archiveGuide.cjs");
const guide = createArchiveGuide(createGazetteer());
const dep = (s: string) => guide.locate(s)?.dep ?? null, NOW = 2026;
const st = (kind: string, y: number | null, where: any = { dep: "71" }) => guide.advise(kind, y, y, where, NOW);

describe("du lieu au département", () => {
  it("reconnaît les écritures courantes, y compris celles des autres logiciels et les anciens départements", () => {
    for (const [s, d] of [["Cluny, Saône-et-Loire, France", "71"], ["Cluny,71137,71250,Saône-et-Loire,Bourgogne,FRANCE", "71"], ["Cluny (71)", "71"], ["Cluny", "71"], ["Ajaccio, 2A", "2A"], ["Paris", "75"], ["Paris 11e, Seine", "75"],
      ["Rouen, Seine-Inférieure", "76"], ["Saint-Denis, La Réunion, France", "974"], ["Fort-de-France, 97200", "972"], ["Colmar, Haut-Rhin", "68"], ["Versailles, Seine-et-Oise", "78"]]) expect([s, dep(s!)]).toEqual([s, d]);
  });
  it("ne devine pas : homonymes, lieux inconnus et pays étrangers", () => {
    for (const s of ["Saint-Martin", "Vienne", "Nulle-Part-les-Bains", "", "la ferme"]) expect([s, dep(s)]).toEqual([s, null]);
    expect(guide.locate("Bruxelles, Belgique")).toEqual({ country: "Belgique" }); expect(guide.locate("Oran, Algérie")).toMatchObject({ algeria: true }); expect(guide.locate("Springfield, 71250, États-Unis")).toEqual({ country: "États-Unis" });
  });
});

describe("le conseil selon l'époque", () => {
  it("de « trop ancien » à « pas encore public »", () => {
    expect([1300, 1520, 1600, 1700, 1792, 1850, 1925, 1926, 1950, 1951, 1983].map((y) => st("birth", y).status)).toEqual(["none", "none", "old", "online", "online", "online", "online", "partial", "partial", "recent", "recent"]);
    expect(st("birth", 1983).links).toEqual([]); expect(st("birth", 1300).links).toEqual([]); expect(st("birth", 1700).advice).toMatch(/baptême/); expect(st("death", 1700).advice).toMatch(/sépulture/); expect(st("birth", 1792).notes[0]).toMatch(/septembre 1792/);
  });
  it("décès récent : matchID et mairie ; date inconnue : tables décennales ; lieu inconnu : où trouver le lieu", () => {
    expect(st("death", 1985)).toMatchObject({ status: "recent", links: [{ id: "matchid" }, { id: "dep:71" }] }); expect(st("birth", null).advice).toMatch(/tables décennales/); expect(st("birth", 1850, null).advice).toMatch(/acte de mariage/); expect(st("birth", null, null).status).toBe("unknown");
  });
  it("cas particuliers : Paris, Alsace-Moselle, Savoie, outre-mer, Algérie, étranger", () => {
    expect(st("birth", 1840, { dep: "75" }).notes[0]).toMatch(/1871/); expect(st("birth", 1865, { dep: "75" }).notes).toEqual([]); expect(st("birth", 1890, { dep: "57" }).notes[0]).toMatch(/allemand/); expect(st("birth", 1840, { dep: "73" }).notes[0]).toMatch(/1860/);
    expect(st("birth", 1850, { dep: "974" }).links.map((l: any) => l.id)).toEqual(["anom", "dep:974"]); expect(st("birth", 1890, guide.locate("Alger")).links[0].id).toBe("anom"); expect(st("birth", 1700, guide.locate("Gand, Belgique")).links).toEqual([]);
  });
  it("tous les départements ont un site en http(s), et rien d'autre ne peut être ouvert", () => {
    const { sites } = require("../data/archives.json"); expect(Object.keys(sites)).toHaveLength(100);
    for (const c of Object.keys(sites)) { expect(guide.urlOf(`dep:${c}`)).toMatch(/^https?:\/\/[\w.-]+\.\w+/); expect([c, guide.depName(c)]).not.toEqual([c, null]); }
    for (const bad of ["https://exemple.fr", "dep:99", "dep:__proto__", "constructor", "", null]) expect(guide.urlOf(bad)).toBeNull();
  });
});

describe("actes manquants", () => {
  let db: any, gen: any, s: any;
  beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); s = createActSearch(db, gen, guide); });
  const P = (name: string, o = {}) => gen.createPerson({ name, birth_date: "1850", birth_place: "Cluny, Saône-et-Loire, France", death_date: "1910", death_place: "Mâcon, Saône-et-Loire, France", ...o });
  const kinds = (id: string) => s.forPerson(id).items.map((i: any) => i.kind);
  it("un acte, une citation ou un document retire l'acte de la liste, et seulement celui-là", () => {
    const a = P("Louis Moreau", { gender: "M" }), b = P("Jeanne Roux"), c = P("Rose Garnier"), u = gen.addUnion(a.id, b.id, { start_date: "1875", place: "Lyon, Rhône, France" }); gen.addUnion(a.id, c.id);
    expect(kinds(a.id)).toEqual(["birth", "marriage", "marriage", "death"]); expect(s.forPerson(a.id).extras).toHaveLength(2);
    const src = (title: string) => gen.createSource({ title, kind: "acte" }).id;
    gen.addCitation({ source_id: src("Acte de naissance, AD71"), target_type: "person", target_id: a.id }); expect(kinds(a.id)).toEqual(["marriage", "marriage", "death"]);
    gen.addCitation({ source_id: src("Registre"), target_type: "union", target_id: u }); expect(s.forPerson(a.id).items.map((i: any) => [i.kind, i.partner ?? null])).toEqual([["marriage", "Rose Garnier"], ["death", null]]);
    expect(s.forPerson(a.id).items[1].maybe).toBe(false); gen.addCitation({ source_id: src("Généalogie de la famille"), target_type: "person", target_id: b.id }); expect(s.forPerson(b.id).items.every((i: any) => i.maybe)).toBe(true);
    const e = gen.createEvent({ person_id: a.id, event_type: "burial", event_date: "1910" }); gen.addCitation({ source_id: src("AD71"), target_type: "event", target_id: e.id }); expect(kinds(a.id)).toEqual(["marriage"]);
  });
  it("un acte scanné de la bibliothèque compte aussi", () => {
    const a = P("Louis Moreau"), b = P("Jeanne Roux"); gen.addUnion(a.id, b.id);
    db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run(); const f = db.prepare("INSERT INTO afiles (album_id, name, path, file_type) VALUES (1, 'm.jpg', '/p/m.jpg', 'image')").run().lastInsertRowid;
    db.prepare("INSERT INTO acts (file_id, type) VALUES (?, 'marriage')").run(f); for (const x of [a, b]) db.prepare("INSERT INTO act_people (file_id, person_id, main) VALUES (?, ?, 1)").run(f, x.id);
    expect(kinds(a.id)).toEqual(["birth", "death"]);
  });
  it("tout l'arbre par département : ni vivants, ni fiches privées, ni branches closes ; mariage compté une fois", () => {
    const a = P("Louis Moreau"), b = P("Jeanne Roux", { birth_place: "Lyon, Rhône, France" }); gen.addUnion(a.id, b.id, { start_date: "1875", place: "Lyon, Rhône, France" });
    P("Paul Secret", { private: true }); P("Nina Moreau", { birth_date: "1990", death_date: null, death_place: null, living: true }); P("Marc Vieux", { birth_date: "1400", death_date: "1450" }); const z = P("Hugo Clos"); gen.updatePerson(z.id, { dead_end: true });
    const t = s.byDepartment(); expect(t.departments.map((d: any) => [d.code, d.items.length])).toEqual([["71", 3], ["69", 2]]); expect(t.departments[0].link.id).toBe("dep:71"); expect(JSON.stringify(t)).not.toMatch(/Secret|Nina|Vieux|Clos/);
    expect(s.forPerson(gen.findByName("Nina Moreau")[0]).items.map((i: any) => i.kind)).toEqual(["birth"]);
  });
});
