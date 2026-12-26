import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const P = (o: any) => gen.createPerson(o);

describe("frise de vie", () => {
  it("rassemble naissance, union, enfants, décès des proches et événements, avec l'âge, dans l'ordre", () => {
    const moi = P({ name: "Julien", gender: "M", birth_date: "5 mai 1978" });
    const nadia = P({ name: "Nadia", gender: "F", birth_date: "1979" });
    const papa = P({ name: "Gérard", gender: "M", birth_date: "1950", death_date: "2012" });
    const maman = P({ name: "Monique", gender: "F", birth_date: "1950", death_date: "3 mars 2016" });
    const lucie = P({ name: "Lucie", gender: "F", birth_date: "8 octobre 2010" }), eloi = P({ name: "Éloi", gender: "M", birth_date: "14 juin 2016" });
    gen.addParent(papa.id, moi.id); gen.addParent(maman.id, moi.id); gen.addParent(moi.id, lucie.id); gen.addParent(moi.id, eloi.id);
    gen.addUnion(moi.id, nadia.id, { start_date: "2008" });
    gen.createEvent({ person_id: moi.id, event_type: "graduation", event_date: "1997" });
    const t = gen.lifeTimeline(moi.id);
    expect(t.person).toMatchObject({ name: "Julien", birthYear: 1978, deathYear: null });
    expect(t.items.map((i: any) => [i.year, i.label])).toEqual([
      [1978, "Naissance"], [1997, "Diplôme"], [2008, "Mariage avec Nadia"], [2010, "Naissance de sa fille Lucie"],
      [2012, "Décès de son père Gérard"], [2016, "Décès de sa mère Monique"], [2016, "Naissance de son fils Éloi"],
    ].sort((a, b) => (a[0] as number) - (b[0] as number)));
    expect(t.items.find((i: any) => i.label === "Diplôme").age).toBe(19);
    expect(t.items[0].age).toBeNull();                                   // la naissance n'a pas d'âge
  });
  it("sans date, rien n'est inventé ; personne inconnue : erreur ; décès du conjoint signalé", () => {
    const a = P({ name: "Sans date" });
    expect(gen.lifeTimeline(a.id).items).toEqual([]);
    expect(() => gen.lifeTimeline("x")).toThrow();
    const m = P({ name: "Marie", gender: "F", birth_date: "1900" }), j = P({ name: "Jean", gender: "M", birth_date: "1898", death_date: "1950" });
    gen.addUnion(m.id, j.id);
    const labels = gen.lifeTimeline(m.id).items.map((i: any) => i.label);
    expect(labels).toContain("Décès de son époux Jean");
  });
});

describe("totaux du dossier", () => {
  it("compte individus, unions, noms et prénoms distincts", () => {
    const a = P({ name: "Jean DUPONT", given: "Jean", surname: "DUPONT" }), b = P({ name: "Marie DUPONT", given: "Marie", surname: "Dupont" });
    gen.addUnion(a.id, b.id);
    expect(gen.folderCounts()).toMatchObject({ people: 2, unions: 1, surnames: 1, givenNames: 2, sources: 0 });
  });
});

describe("« est-ce lui ? »", () => {
  it("propose la personne déjà présente, relie sans doublon, écarte les proches directs et les naissances incompatibles", () => {
    const moi = P({ name: "Julien MOREAU", gender: "M", birth_date: "1978" });
    const pere = P({ name: "Gérard MOREAU", gender: "M", birth_date: "1950" });
    P({ name: "Gérard MOREAU", gender: "M", birth_date: "1900" });          // même nom, autre époque
    const l = gen.lookalikes(moi.id, "father", { name: "moreau gérard", birth_date: "1950" });
    expect(l.map((c: any) => c.id)).toEqual([pere.id]);
    expect(l[0].sure).toBe(true);
    const n = db.prepare("SELECT COUNT(*) n FROM people").get().n;
    gen.addRelative(moi.id, "father", { existingId: pere.id });
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(n);
    expect(gen.lookalikes(moi.id, "father", { name: "Gérard Moreau", birth_date: "1950" })).toEqual([]); // déjà son père
    expect(gen.lookalikes(moi.id, "mother", { name: "Gérard Moreau" })).toEqual([]);                       // sexe incompatible
  });
});
