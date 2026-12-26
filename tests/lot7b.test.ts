import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
const mk = () => { const d = new Database(":memory:"); d.pragma("foreign_keys = ON"); d.exec(PHOTO_DDL); migrate(d); return { d, g: createGenealogy(d) }; };
beforeEach(() => { ({ d: db, g: gen } = mk()); });

describe("événements partagés et témoins", () => {
  it("un recensement lie plusieurs personnes ; chacune le voit avec son rôle", () => {
    const chef = gen.createPerson({ name: "Pierre Martin" });
    const epouse = gen.createPerson({ name: "Marie Martin" });
    const fils = gen.createPerson({ name: "Paul Martin" });
    const ev = gen.createEvent({ person_id: chef.id, event_type: "census", event_date: "1901", place_label: "Dijon" });
    gen.addEventPerson(ev.id, epouse.id, "épouse");
    gen.addEventPerson(ev.id, fils.id, "fils");
    const vu = gen.listEvents(fils.id);
    expect(vu).toHaveLength(1);
    expect(vu[0]).toMatchObject({ id: ev.id, event_type: "census", role: "fils", owner_name: "Pierre Martin", event_date: "1901", place_label: "Dijon" });
    const proprio = gen.listEvents(chef.id)[0];
    expect(proprio.role).toBeNull();
    expect(proprio.participants).toBe(2);
    expect(gen.listEventPeople(ev.id).map((p: any) => [p.name, p.role])).toEqual([["Marie Martin", "épouse"], ["Paul Martin", "fils"]]);
  });
  it("règles : pas de doublon, pas le propriétaire, pas d'inconnu ; le rôle se corrige", () => {
    const a = gen.createPerson({ name: "A" }), b = gen.createPerson({ name: "B" });
    const ev = gen.createEvent({ person_id: a.id, event_type: "marriage" });
    expect(() => gen.addEventPerson(ev.id, a.id, "témoin")).toThrow();
    expect(() => gen.addEventPerson(ev.id, "nope", "témoin")).toThrow();
    expect(() => gen.addEventPerson("nope", b.id, "témoin")).toThrow();
    expect(() => gen.addEventPerson(ev.id, b.id, "x".repeat(41))).toThrow();
    gen.addEventPerson(ev.id, b.id, "témoin");
    gen.addEventPerson(ev.id, b.id, "parrain");
    expect(gen.listEventPeople(ev.id)).toHaveLength(1);
    expect(gen.listEventPeople(ev.id)[0].role).toBe("parrain");
    expect(gen.removeEventPerson(ev.id, b.id)).toBe(true);
    expect(gen.listEvents(b.id)).toHaveLength(0);
  });
  it("supprimer un témoin ou l'événement ne supprime ni l'événement ni les personnes", () => {
    const a = gen.createPerson({ name: "A" }), b = gen.createPerson({ name: "B" });
    const ev = gen.createEvent({ person_id: a.id, event_type: "baptism" });
    gen.addEventPerson(ev.id, b.id, "parrain");
    gen.deletePerson(b.id);
    expect(gen.listEvents(a.id)[0].participants).toBe(0);
    gen.addEventPerson(ev.id, gen.createPerson({ name: "C" }).id, "marraine");
    gen.deleteEvent(ev.id);
    expect(db.prepare("SELECT COUNT(*) n FROM event_people").get().n).toBe(0);
    expect(gen.getPerson(a.id)).not.toBeNull();
  });
  it("la fusion de deux fiches garde les rôles de témoin et ne laisse pas un propriétaire témoin de son événement", () => {
    const keep = gen.createPerson({ name: "Henri X" }), drop = gen.createPerson({ name: "Henri X" }), other = gen.createPerson({ name: "Autre" });
    const ev1 = gen.createEvent({ person_id: other.id, event_type: "marriage" });
    gen.addEventPerson(ev1.id, drop.id, "témoin");
    const ev2 = gen.createEvent({ person_id: drop.id, event_type: "census" });
    gen.addEventPerson(ev2.id, keep.id, "fils");
    gen.mergePeople(keep.id, drop.id);
    expect(gen.listEvents(keep.id).map((e: any) => [e.event_type, e.role])).toEqual(expect.arrayContaining([["marriage", "témoin"], ["census", null]]));
    expect(gen.listEventPeople(ev2.id)).toEqual([]);                               // keep est devenu propriétaire de ev2 : plus témoin de lui-même
  });
  it("GEDCOM : les témoins font l'aller-retour (ASSO / RELA)", () => {
    const a = gen.createPerson({ name: "Jean Mariage" }), b = gen.createPerson({ name: "Luc Témoin" });
    const ev = gen.createEvent({ person_id: a.id, event_type: "marriage", event_date: "1950" });
    gen.addEventPerson(ev.id, b.id, "témoin");
    const ged = gen.exportGedcom();
    expect(ged).toMatch(/2 ASSO @I\d+@\n3 RELA témoin/);
    const { g: g2 } = mk();
    const report = g2.importGedcom(ged);
    expect(report.witnesses).toBe(1);
    const jean = g2.listPeople().find((p: any) => p.name === "Jean Mariage"), luc = g2.listPeople().find((p: any) => p.name === "Luc Témoin");
    expect(g2.listEvents(luc.id)).toHaveLength(1);
    expect(g2.listEvents(luc.id)[0]).toMatchObject({ role: "témoin", owner_name: "Jean Mariage" });
    expect(g2.listEvents(jean.id)[0].role).toBeNull();
  });
});

describe("rubriques personnelles", () => {
  it("créer, modifier, supprimer, limites", () => {
    const p = gen.createPerson({ name: "Jean" });
    const id = gen.saveCustomField(p.id, { label: "Matricule", value: "1234" });
    gen.saveCustomField(p.id, { label: "Surnom au village", value: "Le Grand" });
    gen.saveCustomField(p.id, { id, label: "Matricule", value: "5678" });
    expect(gen.listCustomFields(p.id).map((f: any) => [f.label, f.value])).toEqual([["Matricule", "5678"], ["Surnom au village", "Le Grand"]]);
    expect(() => gen.saveCustomField(p.id, { label: "", value: "x" })).toThrow();
    expect(() => gen.saveCustomField(p.id, { label: "x", value: "y".repeat(501) })).toThrow();
    expect(() => gen.saveCustomField(p.id, { id: "nope", label: "a", value: "b" })).toThrow();
    expect(gen.deleteCustomField(id)).toBe(true);
    expect(gen.listCustomFields(p.id)).toHaveLength(1);
  });
  it("GEDCOM : exportées en FACT / TYPE et relues comme rubriques, pas comme événements", () => {
    const p = gen.createPerson({ name: "Jean Rubrique" });
    gen.saveCustomField(p.id, { label: "Numéro matricule", value: "1234" });
    const ged = gen.exportGedcom();
    expect(ged).toContain("1 FACT 1234\n2 TYPE Numéro matricule");
    const { g: g2 } = mk();
    g2.importGedcom(ged);
    const q = g2.listPeople().find((x: any) => x.name === "Jean Rubrique");
    expect(g2.listCustomFields(q.id).map((f: any) => [f.label, f.value])).toEqual([["Numéro matricule", "1234"]]);
    expect(g2.listEvents(q.id).filter((e: any) => e.event_type === "fact")).toHaveLength(0);
  });
  it("supprimer la personne emporte ses rubriques", () => {
    const p = gen.createPerson({ name: "Jean" });
    gen.saveCustomField(p.id, { label: "a", value: "b" });
    gen.deletePerson(p.id);
    expect(db.prepare("SELECT COUNT(*) n FROM custom_fields").get().n).toBe(0);
  });
});

describe("branches mortes et ancêtres à rechercher", () => {
  it("liste les bouts de lignée sans parents connus, sauf branches closes ou recherche terminée", () => {
    const lea = gen.createPerson({ name: "Léa", birth_date: "1990" });
    const paul = gen.createPerson({ name: "Paul", birth_date: "1960" });
    const louis = gen.createPerson({ name: "Louis", birth_date: "1930" });
    const seule = gen.createPerson({ name: "Isolée" });
    gen.addParent(paul.id, lea.id); gen.addParent(louis.id, paul.id);
    const names = () => gen.researchTargets().map((t: any) => t.name);
    expect(names()).toEqual(["Louis"]);                     // Léa et Paul ont des parents connus ; l'isolée n'est pas dans l'arbre
    expect(names()).not.toContain("Isolée");
    gen.updatePerson(louis.id, { dead_end: true });
    expect(names()).toEqual([]);
    expect(gen.loadTreeModel().details["Louis"].deadEnd).toBe(true);
    gen.updatePerson(louis.id, { dead_end: false, research_done: true });
    expect(names()).toEqual([]);
    gen.updatePerson(louis.id, { research_done: false });
    gen.addParent(gen.createPerson({ name: "Père de Louis" }).id, louis.id);
    expect(names()).toEqual(["Père de Louis"]);             // la recherche avance : le bout de lignée remonte d'un cran
    void seule;
  });
});

describe("journal des recherches", () => {
  it("ajouter, cocher, lister, supprimer ; une recherche générale n'a pas de personne", () => {
    const p = gen.createPerson({ name: "Jean Journal" });
    const a = gen.addResearch({ person_id: p.id, text: "Acte de naissance aux AD21, registre 1890" });
    const b = gen.addResearch({ text: "Vérifier la cote du fonds paroissial" });
    expect(a.status).toBe("todo");
    expect(gen.openResearchCount()).toBe(2);
    const done = gen.updateResearch(a.id, { status: "done" });
    expect(done.status).toBe("done");
    expect(done.done_at).toBeGreaterThan(0);
    expect(gen.openResearchCount()).toBe(1);
    expect(gen.listResearch({ personId: p.id }).map((r: any) => r.id)).toEqual([a.id]);
    expect(gen.listResearch({ status: "todo" }).map((r: any) => r.id)).toEqual([b.id]);
    expect(gen.listResearch()[0].id).toBe(b.id);            // les recherches ouvertes d'abord
    expect(gen.updateResearch(a.id, { status: "todo" }).done_at).toBeNull();
    expect(() => gen.addResearch({ text: "  " })).toThrow();
    expect(() => gen.addResearch({ text: "x".repeat(1001) })).toThrow();
    expect(() => gen.updateResearch(a.id, { status: "fini" })).toThrow();
    expect(gen.deleteResearch(b.id)).toBe(true);
    gen.deletePerson(p.id);
    expect(gen.listResearch()).toHaveLength(0);              // les recherches d'une personne supprimée disparaissent avec elle
  });
});

describe("rechercher / remplacer", () => {
  const people = () => {
    gen.createPerson({ name: "Pierre Dupont", profession: "cultivateur", notes: "né à St Etienne" });
    gen.createPerson({ name: "Marie Dupond", profession: "Cultivatrice" });
    gen.createPerson({ name: "Jean Durand", birth_place: "St Etienne", death_place: "Saint-Étienne" });
    gen.createPerson({ name: "Luc Dupontel", profession: "menuisier" });
  };
  it("prévisualise sans rien changer", () => {
    people();
    const r = gen.findReplace({ field: "profession", find: "cultivat", replace: "agricult", dryRun: true });
    expect(r.matches).toBe(2);
    expect(r.applied).toBe(0);
    expect(r.samples.map((s: any) => [s.before, s.after])).toEqual(expect.arrayContaining([["cultivateur", "agriculteur"], ["Cultivatrice", "agricultrice"]]));
    expect(db.prepare("SELECT COUNT(*) n FROM people WHERE profession LIKE 'agric%'").get().n).toBe(0);
  });
  it("applique, en tenant compte de la casse et des mots entiers", () => {
    people();
    expect(gen.findReplace({ field: "profession", find: "cultivat", replace: "agricult", matchCase: true, dryRun: true }).matches).toBe(1);
    const r = gen.findReplace({ field: "profession", find: "cultivat", replace: "agricult", dryRun: false });
    expect(r.applied).toBe(2);
    expect(gen.findReplace({ field: "profession", find: "agricult", replace: "x", dryRun: true }).matches).toBe(2);
    expect(gen.findReplace({ field: "surname", find: "Dupont", replace: "Dupond", wholeWord: true, dryRun: true }).matches).toBe(1);     // pas « Dupontel »
    const s = gen.findReplace({ field: "surname", find: "Dupont", replace: "Dupond", wholeWord: true, dryRun: false });
    expect(s.applied).toBe(1);
    expect(gen.listPeople().map((p: any) => p.name)).toContain("Pierre Dupond");
    expect(gen.listPeople().map((p: any) => p.name)).toContain("Luc Dupontel");
  });
  it("lieux : corriger une abréviation, fusionner avec un lieu qui existe déjà sans rien perdre", () => {
    people();
    const r = gen.findReplace({ field: "place", find: "St ", replace: "Saint-", dryRun: false });
    expect(r.applied).toBe(1);
    const jean = gen.listPeople().find((p: any) => p.name === "Jean Durand");
    const full = gen.getPerson(jean.id);
    expect(full.birth_place).toBe("Saint-Etienne");
    expect(db.prepare("SELECT COUNT(*) n FROM places").get().n).toBe(2);
    const m = gen.findReplace({ field: "place", find: "Saint-Etienne", replace: "Saint-Étienne", dryRun: false });     // existe déjà : fusion
    expect(m.applied).toBe(1);
    expect(db.prepare("SELECT COUNT(*) n FROM places").get().n).toBe(1);
    const after = gen.getPerson(jean.id);
    expect(after.birth_place).toBe("Saint-Étienne");
    expect(after.death_place).toBe("Saint-Étienne");
  });
  it("garde-fous : champ inconnu, texte vide, caractères spéciaux traités comme du texte", () => {
    people();
    expect(() => gen.findReplace({ field: "password", find: "a" })).toThrow();
    expect(() => gen.findReplace({ field: "notes", find: "  " })).toThrow();
    expect(() => gen.findReplace({ field: "notes", find: "x".repeat(201) })).toThrow();
    expect(gen.findReplace({ field: "notes", find: ".*", replace: "!", dryRun: true }).matches).toBe(0);             // « .* » n'est pas une expression régulière
    gen.createPerson({ name: "X Y", notes: "coût (env.) 5€" });
    expect(gen.findReplace({ field: "notes", find: "(env.)", replace: "", dryRun: false }).applied).toBe(1);
  });
  it("un nom d'usage personnalisé n'est pas écrasé quand on corrige le nom de famille", () => {
    const p = gen.createPerson({ name: "Dr Dupont", given: "Pierre", surname: "Dupont" });
    gen.findReplace({ field: "surname", find: "Dupont", replace: "Dupond", dryRun: false });
    const q = gen.getPerson(p.id);
    expect(q.surname).toBe("Dupond");
    expect(q.name).toBe("Dr Dupont");
  });
});
