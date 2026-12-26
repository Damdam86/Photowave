import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const count = (t: string) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;

describe("saisie à partir d'un acte de naissance", () => {
  it("crée l'enfant, ses parents (unis), la date, le lieu, le déclarant et la citation en un geste", () => {
    const r = gen.recordAct({
      type: "birth", date: "12 juin 1890", place: "Mâcon",
      people: { child: { given: "Marie", surname: "Dupont", gender: "F" }, father: { given: "Jean", surname: "Dupont" }, mother: { given: "Louise", surname: "Petit" } },
      witnesses: [{ person: { name: "Pierre Voisin" }, role: "déclarant" }],
      source: { title: "Naissances, Mâcon, 1890", kind: "acte", page: "acte n° 214" },
    });
    expect(r.created.sort()).toEqual(["Jean Dupont", "Louise Petit", "Marie Dupont", "Pierre Voisin"]);
    const marie = gen.getPerson(r.mainPersonId);
    expect(marie).toMatchObject({ birth_date: "12 juin 1890", birth_place: "Mâcon", gender: "F" });
    const parents = db.prepare("SELECT p.name, p.gender FROM parent_child pc JOIN people p ON p.id = pc.parent_id WHERE pc.child_id = ? ORDER BY p.name").all(marie.id);
    expect(parents).toEqual([{ name: "Jean Dupont", gender: "M" }, { name: "Louise Petit", gender: "F" }]);   // sexe déduit de la case
    expect(count("unions")).toBe(1);                                  // les parents sont unis
    const ev = gen.listEvents(marie.id).find((e: any) => e.event_type === "birth-registration");
    expect(ev.event_date).toBe("12 juin 1890");
    expect(gen.listEventPeople(ev.id).map((w: any) => [w.name, w.role])).toEqual([["Pierre Voisin", "déclarant"]]);
    const cites = gen.listCitations("person", marie.id);
    expect(cites).toHaveLength(1);
    expect(cites[0]).toMatchObject({ source_title: "Naissances, Mâcon, 1890", page: "acte n° 214", quality: 3 });
    expect(count("sources")).toBe(1);
  });
  it("réutilise une personne existante au lieu d'en créer un doublon", () => {
    const pere = gen.createPerson({ name: "Jean Dupont", birth_date: "1860" });
    const before = count("people");
    const r = gen.recordAct({ type: "birth", date: "1890", people: { child: { name: "Marie Dupont" }, father: { id: pere.id } } });
    expect(count("people")).toBe(before + 1);
    expect(r.created).toEqual(["Marie Dupont"]);
    expect(db.prepare("SELECT COUNT(*) n FROM parent_child WHERE parent_id = ?").get(pere.id).n).toBe(1);
  });
  it("une case laissée vide ne crée rien ; l'enfant est obligatoire", () => {
    const r = gen.recordAct({ type: "birth", people: { child: { name: "Seul" }, father: { name: "" }, mother: {} } });
    expect(r.created).toEqual(["Seul"]);
    expect(count("people")).toBe(1);
    expect(() => gen.recordAct({ type: "birth", people: { child: { name: "  " } } })).toThrow(/obligatoire/);
  });
});

describe("saisie à partir d'un acte de mariage", () => {
  it("époux, épouse, leurs parents, l'union datée, l'événement avec les témoins, la source citée", () => {
    const r = gen.recordAct({
      type: "marriage", date: "18 brumaire an VIII", place: "Dijon",
      people: { groom: { name: "Louis Durand" }, bride: { name: "Jeanne Petit" }, groomFather: { name: "Paul Durand" }, brideMother: { name: "Anne Martin" } },
      witnesses: [{ person: { name: "Luc Témoin" }, role: "témoin de l'époux" }, { person: { name: "Ami Proche" }, role: "témoin de l'épouse" }],
      source: { title: "Mariages, Dijon, an VIII", page: "acte 12", quality: 2 },
    });
    expect(r.created).toHaveLength(6);
    const u = db.prepare("SELECT * FROM unions").get();
    expect(u).toMatchObject({ start_date: "18 brumaire an VIII", kind: "marriage", start_from: 17991109 });
    const louis = gen.getPerson(r.mainPersonId);
    expect(louis.gender).toBe("M");
    const ev = gen.listEvents(louis.id).find((e: any) => e.event_type === "marriage");
    expect(gen.listEventPeople(ev.id).map((w: any) => w.role).sort()).toEqual(["témoin de l'-époux".replace("-", ""), "témoin de l'épouse", "épouse"].sort());
    expect(gen.listCitations("union", u.id)[0]).toMatchObject({ page: "acte 12", quality: 2 });
    expect(gen.listCitations("event", ev.id)).toHaveLength(1);
    expect(gen.listCitations("person", louis.id)).toHaveLength(1);
    expect(count("citations")).toBe(3);
    expect(db.prepare("SELECT COUNT(*) n FROM parent_child").get().n).toBe(2);
  });
  it("tout ou rien : une erreur n'enregistre rien (pas de personne à moitié créée)", () => {
    const a = gen.createPerson({ name: "Même Personne" });
    const before = [count("people"), count("unions"), count("events"), count("sources")];
    expect(() => gen.recordAct({ type: "marriage", people: { groom: { id: a.id }, bride: { id: a.id }, groomFather: { name: "Père Fantôme" } }, source: { title: "S" } })).toThrow(/même personne/);
    expect(() => gen.recordAct({ type: "marriage", people: { groom: { name: "Époux Seul" } } })).toThrow(/obligatoires/);
    expect(() => gen.recordAct({ type: "marriage", people: { groom: { name: "A" }, bride: { id: "inconnue" } } })).toThrow(/introuvable/);
    expect([count("people"), count("unions"), count("events"), count("sources")]).toEqual(before);
  });
  it("source déjà connue : réutilisée, pas dupliquée", () => {
    const s = gen.createSource({ title: "Registre commun" });
    gen.recordAct({ type: "marriage", people: { groom: { name: "A B" }, bride: { name: "C D" } }, source: { id: s.id } });
    gen.recordAct({ type: "marriage", people: { groom: { name: "E F" }, bride: { name: "G H" } }, source: { id: s.id } });
    expect(count("sources")).toBe(1);
    expect(gen.listSources()[0].usage).toBeGreaterThanOrEqual(4);
  });
});

describe("saisie à partir d'un acte de décès", () => {
  it("marque décédé, date et lieu, parents, conjoint, déclarants", () => {
    const vivant = gen.createPerson({ name: "Jean Défunt", living: true, birth_date: "1900" });
    const r = gen.recordAct({
      type: "death", date: "3 mars 1975", place: "Lyon",
      people: { deceased: { id: vivant.id }, father: { name: "Père Défunt" }, spouse: { name: "Veuve Défunt" } },
      witnesses: [{ person: { name: "Fils Déclarant" }, role: "déclarant" }],
      source: { title: "Décès, Lyon, 1975" },
    });
    const p = gen.getPerson(vivant.id);
    expect(p).toMatchObject({ death_date: "3 mars 1975", death_place: "Lyon", living: 0 });
    expect(gen.listUnionsFor(vivant.id).map((u: any) => u.partner_name)).toEqual(["Veuve Défunt"]);
    expect(gen.listEvents(vivant.id).some((e: any) => e.event_type === "death-registration")).toBe(true);
    expect(r.created).toEqual(expect.arrayContaining(["Père Défunt", "Veuve Défunt", "Fils Déclarant"]));
  });
  it("type d'acte inconnu refusé", () => {
    expect(() => gen.recordAct({ type: "divorce" })).toThrow();
    expect(() => gen.recordAct(null)).toThrow();
  });
});

describe("saisie de groupe", () => {
  it("lit « Nom, date », « Nom (date) » et « Nom » ; une ligne = une personne", () => {
    const { parseBulkLine } = gen;
    expect(parseBulkLine("Marie Dupont, 12 juin 1950")).toEqual({ name: "Marie Dupont", birth_date: "12 juin 1950" });
    expect(parseBulkLine("Paul Dupont (1952)")).toEqual({ name: "Paul Dupont", birth_date: "1952" });
    expect(parseBulkLine("Jean-Pierre")).toEqual({ name: "Jean-Pierre", birth_date: undefined });
    expect(parseBulkLine("   ")).toBeNull();
  });
  it("ajoute plusieurs enfants d'un coup, ou plusieurs frères et sœurs avec les parents connus", () => {
    const parent = gen.createPerson({ name: "Parent" });
    const added = gen.bulkAddRelatives(parent.id, "child", "Un Enfant, 1990\nDeux Enfant (1992)\n\nTrois Enfant");
    expect(added.map((a: any) => a.name)).toEqual(["Un Enfant", "Deux Enfant", "Trois Enfant"]);
    expect(gen.getPerson(added[1].id).birth_date).toBe("1992");
    const first = added[0];
    const sibs = gen.bulkAddRelatives(first.id, "sibling", "Soeur A\nSoeur B");
    for (const s of sibs) expect(db.prepare("SELECT COUNT(*) n FROM parent_child WHERE child_id = ?").get(s.id).n).toBe(1);   // héritent du parent
  });
  it("garde-fous : vide, trop long, type inconnu ; tout ou rien", () => {
    const p = gen.createPerson({ name: "P" });
    expect(() => gen.bulkAddRelatives(p.id, "child", " \n ")).toThrow();
    expect(() => gen.bulkAddRelatives(p.id, "child", Array.from({ length: 41 }, (_, i) => `N${i}`).join("\n"))).toThrow(/40/);
    expect(() => gen.bulkAddRelatives(p.id, "cousin", "X")).toThrow();
    expect(() => gen.bulkAddRelatives("inconnu", "child", "X")).toThrow();
    expect(count("people")).toBe(1);
  });
});

describe("recherche avancée de personnes", () => {
  const seed = () => {
    const a = gen.createPerson({ name: "Pierre Dupont", gender: "M", birth_date: "1850", birth_place: "Mâcon", death_date: "1920", profession: "cultivateur", notes: "ancêtre venu du Jura" });
    const b = gen.createPerson({ name: "Marie Dupond", gender: "F", birth_date: "vers 1860", birth_place: "Dijon", profession: "couturière", living: false });
    const c = gen.createPerson({ name: "Léa Durand", gender: "F", birth_date: "1990", living: true });
    gen.addParent(a.id, c.id);
    const ev = gen.createEvent({ person_id: b.id, event_type: "census", event_date: "1901", place_label: "Mâcon" });
    gen.updatePerson(a.id, { dead_end: true });
    const s = gen.createSource({ title: "S" }); gen.addCitation({ source_id: s.id, target_type: "person", target_id: a.id });
    return { a, b, c, ev };
  };
  const names = (c: any) => gen.searchPeople(c).people.map((p: any) => p.name);
  it("par nom, prénom, lieu (naissance, décès, événements), profession, notes", () => {
    seed();
    expect(names({ text: "dupon" })).toEqual(["Marie Dupond", "Pierre Dupont"].sort());
    expect(names({ text: "Pierre" })).toEqual(["Pierre Dupont"]);
    expect(names({ place: "Mâcon" })).toEqual(["Marie Dupond", "Pierre Dupont"]);          // Marie : lieu d'un recensement
    expect(names({ profession: "couturi" })).toEqual(["Marie Dupond"]);
    expect(names({ notes: "jura" })).toEqual(["Pierre Dupont"]);
  });
  it("par période (une date approximative compte si son intervalle recoupe), sexe, statut", () => {
    seed();
    expect(names({ birthFrom: 1855, birthTo: 1865 })).toEqual(["Marie Dupond"]);
    expect(names({ birthTo: 1855 })).toEqual(["Pierre Dupont"]);
    expect(names({ deathFrom: 1900, deathTo: 1930 })).toEqual(["Pierre Dupont"]);
    expect(names({ gender: "F" }).sort()).toEqual(["Léa Durand", "Marie Dupond"]);
    expect(names({ status: "living" })).toEqual(["Léa Durand"]);
    expect(names({ status: "dead" }).sort()).toEqual(["Marie Dupond", "Pierre Dupont"]);
  });
  it("critères de travail : sans parents, sans source, branche close, avec événement, avec photos", () => {
    seed();
    expect(names({ noParents: true }).sort()).toEqual(["Marie Dupond", "Pierre Dupont"]);
    expect(names({ noSources: true }).sort()).toEqual(["Léa Durand", "Marie Dupond"]);
    expect(names({ deadEnd: true })).toEqual(["Pierre Dupont"]);
    expect(names({ hasEvent: "census" })).toEqual(["Marie Dupond"]);
    expect(names({ hasPhotos: true })).toEqual([]);
  });
  it("critères cumulés ; vide = tout ; limite ; caractères spéciaux traités comme du texte", () => {
    seed();
    expect(names({ text: "Dupo", place: "Mâcon", noParents: true, gender: "M" })).toEqual(["Pierre Dupont"]);
    expect(names({})).toHaveLength(3);
    expect(gen.searchPeople({ limit: 2 })).toMatchObject({ truncated: true });
    expect(gen.searchPeople({ limit: 2 }).people).toHaveLength(2);
    expect(names({ text: "%" })).toEqual([]);
    expect(names({ text: "_" })).toEqual([]);
    expect(names({ text: "'; DROP TABLE people; --" })).toEqual([]);
    expect(count("people")).toBe(3);
    expect(names({ birthFrom: "abc" })).toHaveLength(3);                                    // année invalide ignorée
  });
});
