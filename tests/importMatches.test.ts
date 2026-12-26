import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); db.prepare("INSERT INTO albums (id, name, path) VALUES (1,'x','/x')").run(); });
let n = 0;
const photo = () => { n++; db.prepare("INSERT INTO afiles (id, album_id, name, path) VALUES (?,1,?,?)").run(n + 100, `p${n}.jpg`, `/x/p${n}.jpg`); return n + 100; };
const mine = (name: string, photos = 1, extra: any = {}) => { const p = gen.createPerson({ name, ...extra }); for (let i = 0; i < photos; i++) gen.linkFile({ file_id: photo(), person_id: p.id, status: "confirmed" }); return p; };
const imported = (name: string, extra: any = {}) => { const p = gen.createPerson({ name, ...extra }); db.prepare("INSERT INTO external_refs (person_id, source, ref) VALUES (?, 'h1', ?)").run(p.id, `@I${p.id}@`); return p; };
const parentsOf = (id: string) => db.prepare("SELECT p.name FROM parent_child pc JOIN people p ON p.id = pc.parent_id WHERE pc.child_id = ? ORDER BY p.name").all(id).map((r: any) => r.name);

describe("rapprochement après import GEDCOM", () => {
  it("rapproche une fiche d'avant (étiquette de photo) de la personne importée de même nom, ignorant casse et accents", () => {
    const a = mine("Édouard ACHARD", 3);
    const b = imported("Edouard Achard", { birth_date: "1921" });
    imported("Autre Personne");
    const r = gen.importMatches();
    expect(r.stats).toMatchObject({ imported: 2, mine: 1 });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ confidence: "high", recommended: b.id, a: { id: a.id, photos: 3 } });
  });
  it("ne propose rien automatiquement quand plusieurs homonymes importés sont possibles", () => {
    mine("Jean FABRE", 2);
    imported("Jean FABRE", { birth_date: "1900" }); imported("Jean FABRE", { birth_date: "1901" });
    const [g] = gen.importMatches().groups;
    expect(g.confidence).toBe("ambiguous");
    expect(g.recommended).toBeNull();
    expect(g.candidates).toHaveLength(2);
  });
  it("départage par l'année de naissance, et écarte un homonyme né des décennies plus tôt ou plus tard", () => {
    mine("Paul DURAND", 1, { birth_date: "1960" });
    const bon = imported("Paul DURAND", { birth_date: "1960" });
    imported("Paul DURAND", { birth_date: "1890" });
    const [g] = gen.importMatches().groups;
    expect(g.candidates.map((c: any) => c.id)).toEqual([bon.id]);
    expect(g.recommended).toBe(bon.id);
  });
  it("un nom contenu dans l'autre (« Jean FABRE » / « Jean André FABRE ») est proposé avec moins d'assurance", () => {
    mine("Jean FABRE", 1);
    const b = imported("Jean André FABRE");
    const [g] = gen.importMatches().groups;
    expect(g).toMatchObject({ recommended: b.id, confidence: "medium" });
    expect(g.candidates[0].score).toBeLessThan(100);
  });
  it("un exact l'emporte sur un nom simplement contenu", () => {
    mine("Jean FABRE", 1);
    const exact = imported("Jean FABRE");
    imported("Jean André FABRE");
    const [g] = gen.importMatches().groups;
    expect(g.recommended).toBe(exact.id);
  });
  it("écarte les sexes différents et les fiches déjà issues de l'import", () => {
    mine("Camille MARTIN", 1, { gender: "F" }); imported("Camille MARTIN", { gender: "M" });
    imported("Déjà Importé");
    expect(gen.importMatches().groups).toHaveLength(0);
  });
  it("un prénom seul (« Éloi ») est proposé « à vérifier », jamais comme sûr, et seulement s'il y a peu de choix", () => {
    mine("Éloi", 1);
    const eloi = imported("Éloi MOREAU");
    const [g] = gen.importMatches().groups;
    expect(g).toMatchObject({ recommended: eloi.id, confidence: "medium" });
    expect(g.candidates[0].score).toBeLessThan(80);
    // trop de personnes importées portent ce prénom : on n'ose rien proposer
    mine("Louis", 1);
    for (let i = 0; i < 4; i++) imported(`Louis NOM${i}`);
    const r = gen.importMatches();
    expect(r.groups.some((x: any) => x.a.name === "Louis")).toBe(false);
    expect(r.stats.tooShort).toBe(1);
  });
  it("sans import, rien à proposer", () => { mine("Seul Avant", 1); expect(gen.importMatches().groups).toEqual([]); });

  it("la fusion en lot garde la fiche importée et lui rattache photos, visages, notes et liens ; les parents en double se confondent", () => {
    // avant : arbre saisi à la main avec photos ; après : même famille importée
    const coA = mine("Éloi MOREAU", 2, { notes: "né un dimanche" }), daA = mine("Julien MOREAU", 4);
    gen.addParent(daA.id, coA.id);
    const coB = imported("Éloi MOREAU", { birth_date: "2016-06-14" }), daB = imported("Julien MOREAU", { birth_date: "1978" });
    gen.addParent(daB.id, coB.id);
    const r = gen.importMatches();
    expect(r.groups.map((g: any) => g.confidence)).toEqual(["high", "high"]);
    const res = gen.mergeMany(r.groups.map((g: any) => ({ keepId: g.recommended, dropId: g.a.id })));
    expect(res).toEqual({ merged: 2, errors: [] });
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(2);                              // plus de doublons
    expect(parentsOf(coB.id)).toEqual(["Julien MOREAU"]);                                                // un seul père, pas deux
    expect(db.prepare("SELECT COUNT(*) n FROM media_people WHERE person_id = ?").get(daB.id).n).toBe(4);  // photos de l'ancienne fiche
    expect(gen.getPerson(coB.id).notes).toContain("né un dimanche");
    expect(gen.getPerson(coB.id).birth_date).toBe("2016-06-14");                                      // données importées conservées
    expect(gen.importMatches().groups).toEqual([]);                                                     // rejouable : plus rien à rapprocher
  });
  it("une fusion impossible n'empêche pas les autres", () => {
    const a = mine("Ana MARTIN", 1), b = imported("Ana MARTIN");
    const res = gen.mergeMany([{ keepId: b.id, dropId: b.id }, { keepId: b.id, dropId: a.id }, { keepId: "x", dropId: "y" }]);
    expect(res.merged).toBe(1);
    expect(res.errors).toHaveLength(2);
  });
});
