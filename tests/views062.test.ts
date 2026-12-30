import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { layoutExtended, pathTo, type Kin } from "../src/lib/extended";
import { layoutPedigree } from "../src/lib/pedigree";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs"), createGenealogy = require("../genealogy.cjs"), { createActs } = require("../acts.cjs");
let db: any, gen: any;
const P = (name: string, birth_date = "", gender: string | null = "M", more: any = {}) => gen.createPerson({ name, birth_date, gender, ...more }).id;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const row = (id: string, key: string) => gen.personFacts(id).rows.find((r: any) => r.key === key);

describe("fiche : les faits d'une personne", () => {
  it("réunit naissance, union, événements et décès dans l'ordre de la vie, avec âge et preuve", () => {
    const a = P("Rose Garnier", "14 mars 1898", "F", { death_date: "3 octobre 1971" }), b = P("Jules Moreau", "1895"), u = gen.addUnion(a, b, { kind: "marriage", start_date: "8 octobre 1921", place: "Cluny" });
    gen.createEvent({ person_id: a, event_type: "education", event_date: "1910" });
    const f = gen.personFacts(a);
    expect(f.rows.map((r: any) => [r.kind, r.year, r.age, r.proof])).toEqual([["birth", 1898, null, "none"], ["event", 1910, 12, "none"], ["union", 1921, 23, "none"], ["death", 1971, 73, "none"]]);
    expect(f.rows[2]).toMatchObject({ key: `union:${u}`, partner: { id: b, name: "Jules Moreau" }, place: "Cluny" });
    expect(gen.personFacts(P("Léa Moreau", "2001", "F")).rows.map((r: any) => r.kind)).toEqual(["birth"]);
  });
  it("une source citée pour la fiche est « à préciser » ; citée pour la naissance, elle la prouve", () => {
    const a = P("Rose Garnier", "1898", "F"), s = gen.createSource({ title: "Registre de Cluny" }).id;
    gen.addCitation({ source_id: s, target_type: "person", target_id: a }); expect(row(a, "birth").proof).toBe("maybe");
    const ev = gen.factEvent(a, "birth"); expect(gen.factEvent(a, "birth")).toBe(ev);
    gen.addCitation({ source_id: s, target_type: "event", target_id: ev });
    expect(row(a, "birth")).toMatchObject({ proof: "source", eventId: ev }); expect(gen.personFacts(a).rows).toHaveLength(2);       // la déclaration ne fait pas une ligne de plus
    expect(gen.proofMap().birth).toEqual([a]);
  });
  it("enregistre un fait où qu'il soit rangé, et la déclaration suit sa date", () => {
    const a = P("Rose Garnier", "1898", "F"), b = P("Jules Moreau"), u = gen.addUnion(a, b), ev = gen.factEvent(a, "birth");
    gen.saveFact(a, "birth", { date: "14 mars 1898", place: "Cluny", text: "L'an mil huit cent…", type: "ignoré" });
    expect(gen.getPerson(a)).toMatchObject({ birth_date: "14 mars 1898", birth_place: "Cluny", birth_note: "L'an mil huit cent…" });
    expect(gen.listEvents(a).find((e: any) => e.id === ev)).toMatchObject({ event_date: "14 mars 1898", place_label: "Cluny" });
    gen.saveFact(a, `union:${u}`, { type: "marriage", date: "1921", text: "Contrat chez le notaire" }); expect(row(b, `union:${u}`)).toMatchObject({ year: 1921, text: "Contrat chez le notaire" });
    const k = gen.saveFact(a, null, { type: "census", date: "1926", place: "Cluny" }); gen.saveFact(a, k, { text: "Maison 12" }); expect(row(a, k)).toMatchObject({ type: "census", date: "1926", text: "Maison 12" });
    gen.saveFact(a, "death", { date: "1971" }); expect(gen.getPerson(a).living).toBe(0);
    gen.saveFact(a, "birth", { private: true }); expect(row(a, "birth").private).toBe(true); expect(gen.getPerson(a).private_fields).toBe("birth");
    expect(() => gen.saveFact(b, k, { text: "x" })).toThrow(); expect(() => gen.saveFact(a, "union:inconnue", {})).toThrow(); expect(() => gen.factEvent(a, "autre")).toThrow();
  });
  it("témoins : le mariage garde les siens, l'époux n'est pas compté comme témoin", () => {
    const a = P("Rose Garnier", "", "F"), b = P("Jules Moreau"), w = P("Hugo Petit"), u = gen.addUnion(a, b, { kind: "marriage", start_date: "1921" });
    const ev = gen.factEvent(a, `union:${u}`); gen.addEventPerson(ev, w, "témoin");
    for (const x of [a, b]) expect(row(x, `union:${u}`)).toMatchObject({ people: 1, eventId: ev });
    expect(gen.personFacts(b).rows.filter((r: any) => r.kind === "event")).toEqual([]);
    expect(gen.personFacts(w).rows.find((r: any) => r.kind === "event")).toMatchObject({ role: "témoin", owner: { id: a } });
  });
  it("montre l'acte classé dans la bibliothèque à côté du bon fait seulement", () => {
    const a = P("Rose Garnier", "1898", "F"), file = db.prepare("INSERT INTO albums (name, path) VALUES ('A','/a')").run() && db.prepare("INSERT INTO afiles (album_id, name, path, size, file_type) VALUES (1,'x.jpg','/a/x.jpg',1,'image')").run().lastInsertRowid;
    createActs(db, gen).save({ fileIds: [file], type: "birth", people: [a], date: "1898" });
    expect(row(a, "birth")).toMatchObject({ proof: "act", docs: [{ file }] }); expect(row(a, "death").docs).toEqual([]);
  });
});

describe("texte des actes", () => {
  it("passe par le GEDCOM aller et retour, et reste caché quand la naissance est privée", () => {
    const a = P("Rose Garnier", "1898", "F", { birth_note: "Texte de naissance", death_note: "Texte du décès" }), b = P("Jules Moreau"), u = gen.addUnion(a, b, { kind: "marriage", start_date: "1921" }); gen.updateUnion(u, { note: "Texte du mariage" });
    const text = gen.exportGedcom({ maskLiving: false }), ged = typeof text === "string" ? text : text.text ?? text.gedcom;
    const other = new Database(":memory:"); other.pragma("foreign_keys = ON"); other.exec(PHOTO_DDL); migrate(other); const g2 = createGenealogy(other); g2.importGedcom(Buffer.from(ged));
    expect(other.prepare("SELECT birth_note, death_note FROM people WHERE surname LIKE 'Garnier'").get()).toEqual({ birth_note: "Texte de naissance", death_note: "Texte du décès" });
    expect(other.prepare("SELECT note FROM unions").pluck().get()).toBe("Texte du mariage");
  });
  it("une fusion garde les deux textes", () => {
    const a = P("Tom Petit", "1900", "M", { birth_note: "Un" }), b = P("Tom Petit", "", "M", { birth_note: "Deux" }); expect(gen.mergePeople(a, b).birth_note).toBe("Un\n\nDeux");
  });
});

describe("vie et recherches", () => {
  it("raconte ce qui arrive aux proches, avec l'âge de la personne, et s'arrête à son décès", () => {
    const f = P("Émile Garnier", "1869", "M", { death_date: "1941" }), m = P("Blanche Faure", "1874", "F", { death_date: "1980" }), a = P("Rose Garnier", "1898", "F", { death_date: "1971" }), s = P("Marc Garnier", "1903");
    gen.addUnion(f, m, { kind: "marriage", start_date: "1895" }); for (const c of [a, s]) { gen.addParent(f, c); gen.addParent(m, c); }
    const k = P("Louis Moreau", "1922"); gen.addParent(a, k);
    expect(gen.personContext(a).items.map((i: any) => [i.label, i.year, i.age])).toEqual([["Mariage de ses parents", 1895, null], ["Naissance de son frère Marc", 1903, 5], ["Naissance de son fils Louis", 1922, 24], ["Décès de son père Émile", 1941, 43]]);
  });
  it("ne range que les photos dont la date est sûre", () => {
    const a = P("Rose Garnier", "1898", "F"); db.prepare("INSERT INTO albums (name, path) VALUES ('A','/a')").run();
    const add = (n: string, source: string | null, y: number) => { const id = db.prepare("INSERT INTO afiles (album_id, name, path, size, file_type, taken_date, date_source, modified_at) VALUES (1,?,?,1,'image',?,?,5)").run(n, `/a/${n}`, new Date(y, 6, 1).getTime(), source).lastInsertRowid; db.prepare("INSERT OR IGNORE INTO media_people (file_id, person_id, status) VALUES (?,?,'confirmed')").run(id, a); return id; };
    add("noel.jpg", "user", 1938); add("scan.jpg", "scan", 2020); add("fichier.jpg", "file", 2021);
    expect(gen.personContext(a).photos.map((p: any) => [p.name, p.year, p.age])).toEqual([["noel.jpg", 1938, 40]]); expect(Object.keys(gen.portraits([a]))).toEqual([a]);
  });
});

const tree = (spec: Record<string, [string[], string[], string?]>): Record<string, Kin> => {
  const t: Record<string, Kin> = Object.fromEntries(Object.entries(spec).map(([n, [parents, mates, gender]]) => [n, { parents, children: [], unions: mates.map((m) => ({ with: m })), gender: gender ?? "M" }]));
  for (const [n, p] of Object.entries(t)) for (const x of p.parents) t[x].children.push(n);
  return t;
};
describe("noms et fratries", () => {
  it("garde tous les prénoms, reconnaît le nom en capitales et la particule", () => {
    const { splitName } = require("../genealogy.cjs"), s = (n: string) => { const r = splitName(n); return [r.given, r.surname]; };
    expect(s("Rose Jeanne Marguerite MOREAU")).toEqual(["Rose Jeanne Marguerite", "MOREAU"]); expect(s("Rose Jeanne Moreau")).toEqual(["Rose Jeanne", "Moreau"]); expect(s("Jean de LA TOUR")).toEqual(["Jean", "de LA TOUR"]);
    expect(s("Jean Marie de la Tour")).toEqual(["Jean Marie", "de la Tour"]); expect(s("Anne PETIT ROUX")).toEqual(["Anne", "PETIT ROUX"]); expect(s("ROSE MOREAU")).toEqual(["ROSE", "MOREAU"]); expect(s("Papa")).toEqual(["Papa", null]);
  });
  it("la mise à jour répare les noms mal coupés, sans toucher aux autres", () => {
    const old = new Database(":memory:"); old.exec(PHOTO_DDL); migrate(old); const add = (n: string, g: string, s: string) => old.prepare("INSERT INTO people (id, name, given, surname) VALUES (?,?,?,?)").run(n, n, g, s);
    add("Rose Jeanne MOREAU", "Rose", "Jeanne MOREAU"); add("Jean de LA TOUR", "Jean", "de LA TOUR"); add("Anne Petit Roux", "Anne", "Petit Roux"); add("Autre", "Tom", "Paul ROUX"); old.pragma("user_version = 16"); migrate(old);
    expect(old.prepare("SELECT given, surname FROM people ORDER BY name").all().map((r: any) => `${r.given}|${r.surname}`)).toEqual(["Anne|Petit Roux", "Tom|Paul ROUX", "Jean|de LA TOUR", "Rose Jeanne|MOREAU"]);
  });
  it("les enfants sortent du plus âgé au plus jeune, à l'écran comme dans le GEDCOM", () => {
    const m = P("Rose Garnier", "1870", "F"); for (const [n, y] of [["Tom Petit", "1903"], ["Nina Petit", ""], ["Hugo Petit", "1899"], ["Marc Petit", "1901"]]) gen.addParent(m, P(n, y));
    const t = gen.exportGedcom({ maskLiving: false }), ged = typeof t === "string" ? t : t.text ?? t.gedcom, ids = [...ged.matchAll(/1 CHIL @(I\d+)@/g)].map((x: any) => x[1]);
    expect(ids.map((i) => ged.match(new RegExp(`0 @${i}@ INDI\\r?\\n1 NAME (\\w+)`))![1])).toEqual(["Hugo", "Marc", "Tom", "Nina"]);
  });
});
describe("famille élargie", () => {
  const t = tree({ GP1: [[], ["GP2"]], GP2: [[], ["GP1"], "F"], GM1: [[], ["GM2"]], GM2: [[], ["GM1"], "F"], Papa: [["GP1", "GP2"], ["Maman"]], Maman: [["GM1", "GM2"], ["Papa"], "F"], Oncle: [["GP1", "GP2"], ["Tante"]], Tante: [[], ["Oncle"], "F"], Cousin: [["Oncle", "Tante"], []], Marraine: [["GM1", "GM2"], [], "F"],
    Moi: [["Papa", "Maman"], ["Elle"]], Elle: [[], ["Moi"], "F"], Soeur: [["Papa", "Maman"], [], "F"], Fils: [["Moi", "Elle"], []], PetitFils: [["Fils"], []] });
  it("place cinq générations sans que deux cartes se touchent, oncles à gauche, côté maternel à droite", () => {
    const l = layoutExtended(t, "Moi"), at = Object.fromEntries(l.nodes.map((n) => [n.name, n]));
    expect(l.nodes).toHaveLength(15); expect([at.GP1.row, at.Papa.row, at.Moi.row, at.Fils.row, at.PetitFils.row]).toEqual([-2, -1, 0, 1, 2]);
    expect(at.Oncle.x).toBeLessThan(at.Papa.x); expect(at.Marraine.x).toBeGreaterThan(at.Maman.x);
    for (let r = l.minRow; r <= l.maxRow; r++) { const xs = l.nodes.filter((n) => n.row === r).map((n) => n.x).sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(1); }
    expect(l.nodes.filter((n) => n.direct).map((n) => n.name).sort()).toEqual(["Elle", "Fils", "GM1", "GM2", "GP1", "GP2", "Maman", "Moi", "Papa", "PetitFils"]);
    expect(l.edges.find((e) => e.to === at.Moi.key)!.from).toEqual([at.Papa.key, at.Maman.key]);
  });
  it("suit les filtres, accepte une personne seule et une boucle, et limite les très grandes familles", () => {
    expect(layoutExtended(t, "Moi", { sides: false }).nodes.map((n) => n.name)).not.toContain("Cousin"); expect(layoutExtended(t, "Moi", { mates: false }).nodes.map((n) => n.name)).not.toContain("Tante");
    expect(layoutExtended(t, "GP1").nodes[0].row).toBeDefined(); expect(layoutExtended(t, "Inconnu").nodes).toEqual([]);
    expect(layoutExtended({ A: { parents: ["B"], children: ["B"] }, B: { parents: ["A"], children: ["A"] } }, "A").nodes.length).toBeLessThan(10);
    const big = tree({ Pere: [[], []], ...Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`E${i}`, [["Pere"], []] as [string[], string[]]])), ...Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`F${i}`, [[`E${i}`], []] as [string[], string[]]])) });
    const l = layoutExtended(big, "Pere"); expect(l.cut).toBe(true); expect(l.nodes.length).toBeLessThan(1500);
  });
  it("trouve le chemin vers la personne de départ", () => { expect(pathTo(t, "GP1", "PetitFils")).toEqual(["Papa", "Moi", "Fils", "PetitFils"]); expect(pathTo({ ...t, Seul: { parents: [], children: [] } }, "Seul", "Moi")).toEqual([]); });
});

describe("ascendance : places à remplir", () => {
  const people = { Moi: { parents: ["Papa"], gender: "M" }, Papa: { parents: [], gender: "M", deadEnd: true } };
  it("propose le parent manquant, sauf dans une branche close ; rien sans l'option", () => {
    expect(layoutPedigree(people, "Moi", 4, { slots: true }).nodes.filter((n) => n.slot).map((n) => [n.name, n.slot, n.sosa])).toEqual([["Moi", "mother", 3]]);
    expect(layoutPedigree(people, "Moi", 4).nodes.some((n) => n.slot)).toBe(false);
  });
});
