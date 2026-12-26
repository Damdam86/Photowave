import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL, LEGACY_PEOPLE_DDL, LEGACY_DATA } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate, LATEST } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { parseDate, toGedcom, yearOf } = require("../fuzzyDate.cjs");

const fresh = () => {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  return db;
};

describe("dates floues", () => {
  it.each([
    ["1987", "year", 19870101, 19871231],
    ["12 juin 1987", "exact", 19870612, 19870612],
    ["12/06/1987", "exact", 19870612, 19870612],
    ["juin 1987", "month", 19870601, 19870630],
    ["vers 1950", "about", 19500101, 19501231],
    ["ABT 1950", "about", 19500101, 19501231],
    ["entre 1940 et 1945", "between", 19400101, 19451231],
    ["avant 1900", "before", null, 18991231],
    ["après 1900", "after", 19010101, null],
    ["été 1987", "season", 19870601, 19870831],
  ])("%s", (text, kind, from, to) => {
    const d = parseDate(text);
    expect([d.kind, d.from, d.to]).toEqual([kind, from, to]);
  });
  it("conserve toujours le texte, même non interprétable", () => {
    const d = parseDate("31/02/1987");
    expect(d.kind).toBe("text");
    expect(d.text).toBe("31/02/1987");
    expect(d.from).toBeNull();
  });
  it("gère les années bissextiles et exporte en GEDCOM", () => {
    expect(parseDate("29/02/2000").kind).toBe("exact");
    expect(parseDate("29/02/1900").kind).toBe("text");
    expect(toGedcom("vers 1950")).toBe("ABT 1950");
    expect(toGedcom("avant 1900")).toBe("BEF 1900");
    expect(toGedcom("entre 1940 et 12 mars 1945")).toBe("BET 1940 AND 12 MAR 1945");
    expect(yearOf("12 juin 1987")).toBe(1987);
  });
});

describe("migrations", () => {
  it("base neuve : schéma créé, pas de sauvegarde", () => {
    const db = new Database(":memory:");
    db.exec(PHOTO_DDL);
    let backups = 0;
    const r = migrate(db, { backup: () => backups++ });
    expect(r.to).toBe(LATEST);
    expect(backups).toBe(0);
    expect(db.pragma("user_version", { simple: true })).toBe(LATEST);
  });

  it("reprend toutes les données de l'ancien schéma, après sauvegarde", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(PHOTO_DDL + LEGACY_PEOPLE_DDL + LEGACY_DATA);
    let backups = 0;
    migrate(db, { backup: () => backups++ });
    expect(backups).toBe(1);

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t: any) => t.name);
    for (const t of ["persons", "afile_persons", "pg_media_links", "pg_suggestions", "pg_life_events"]) expect(tables).not.toContain(t);

    const people: any[] = db.prepare("SELECT * FROM people ORDER BY name").all();
    expect(people).toHaveLength(4);
    expect(people.every((p) => /^[0-9a-f-]{36}$/.test(p.id))).toBe(true);
    const jeanne = people.find((p) => p.name === "Jeanne Martin");
    expect([jeanne.given, jeanne.surname, jeanne.gender, jeanne.birth_from]).toEqual(["Jeanne", "Martin", "F", 19200501]);
    const papa = people.find((p) => p.name === "Papa");
    expect([papa.given, papa.surname]).toEqual(["Papa", null]);

    const status = (file: number, name: string) =>
      (db.prepare("SELECT mp.status s FROM media_people mp JOIN people p ON p.id = mp.person_id WHERE mp.file_id = ? AND p.name = ?").get(file, name) as any)?.s;
    expect(status(1, "Jeanne Martin")).toBe("confirmed");   // afile_persons
    expect(status(1, "Papa")).toBe("confirmed");
    expect(status(2, "Paul Durand")).toBe("confirmed");     // pg_media_links
    expect(status(3, "Jeanne Martin")).toBe("suggested");
    expect(status(2, "Jeanne Martin")).toBe("suggested");   // pg_suggestions pending
    expect(status(3, "Léa")).toBe("rejected");
    expect(status(3, "Papa")).toBe("confirmed");            // accepted

    const ev: any = db.prepare("SELECT e.*, pl.name AS place FROM events e JOIN places pl ON pl.id = e.place_id").get();
    expect([ev.type, ev.date_text, ev.date_from, ev.place]).toEqual(["marriage", "vers 1945", 19450101, "Lyon"]);
  });

  it("est idempotente", () => {
    const db = new Database(":memory:");
    db.exec(PHOTO_DDL + LEGACY_PEOPLE_DDL + LEGACY_DATA);
    migrate(db);
    let backups = 0;
    const r = migrate(db, { backup: () => backups++ });
    expect(r.applied).toEqual([]);
    expect(backups).toBe(0);
  });
});

describe("personnes et relations", () => {
  let db: any, g: any;
  beforeEach(() => { db = fresh(); g = createGenealogy(db); });

  it("autorise les homonymes et leur donne des libellés distincts", () => {
    const a = g.createPerson({ name: "Jean Martin", birth_date: "1900" });
    const b = g.createPerson({ name: "Jean Martin", birth_date: "1930" });
    expect(a.id).not.toBe(b.id);
    const kid = g.createPerson({ name: "Marie" });
    g.addRelationship({ a: { id: a.id }, b: { id: kid.id }, type: "parent" });
    g.addRelationship({ a: { id: b.id }, b: { id: kid.id }, type: "parent" });
    const m = g.loadTreeModel();
    expect(Object.keys(m.details).sort()).toEqual(["Jean Martin (1900)", "Jean Martin (1930)", "Marie"]);
    expect(m.relationships.filter((r: any) => r.personB === "Marie")).toHaveLength(2);
  });

  it("refuse un cycle de filiation", () => {
    const [a, b, c] = ["A", "B", "C"].map((name) => g.createPerson({ name }));
    g.addParent(a.id, b.id); g.addParent(b.id, c.id);
    expect(() => g.addParent(c.id, a.id)).toThrow(/ancêtre/);
    expect(() => g.addParent(a.id, a.id)).toThrow();
  });

  it("gère plusieurs unions pour une même personne, sans doublon", () => {
    const [a, b, c] = ["A", "B", "C"].map((name) => g.createPerson({ name }));
    g.addUnion(a.id, b.id); g.addUnion(b.id, a.id); g.addUnion(a.id, c.id);
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(2);
  });

  it("retirer de l'arbre ne supprime pas la personne ni ses photos", () => {
    db.exec("INSERT INTO albums (id,name,path) VALUES (1,'x','/x'); INSERT INTO afiles (id,album_id,name,path) VALUES (1,1,'a.jpg','/x/a.jpg')");
    const [a, b] = ["A", "B"].map((name) => g.createPerson({ name }));
    g.addParent(a.id, b.id); g.setRoot(a.id); g.linkFile({ file_id: 1, person_id: a.id });
    g.detachFromTree(a.id);
    expect(g.isInTree(a.id)).toBe(false);
    expect(g.getRoot()).toBeNull();
    expect(g.getPerson(a.id)).not.toBeNull();
    expect(g.listPeople().find((p: any) => p.id === a.id).photo_count).toBe(1);
  });

  it("supprimer une personne supprime ses liens", () => {
    const [a, b] = ["A", "B"].map((name) => g.createPerson({ name }));
    g.addParent(a.id, b.id);
    g.deletePerson(a.id);
    expect(db.prepare("SELECT COUNT(*) n FROM parent_child").get().n).toBe(0);
  });

  it("enregistre dates floues, lieux partagés et événements triés", () => {
    const p = g.createPerson({ name: "Jeanne", birth_date: "vers 1950", birth_place: "Lyon", birth_lat: 45.7, birth_lon: 4.8 });
    const q = g.createPerson({ name: "Paul", birth_place: "Lyon" });
    expect([p.birth_from, p.birth_to, p.birth_lat]).toEqual([19500101, 19501231, 45.7]);
    expect(g.getPerson(q.id).birth_lat).toBe(45.7);          // même lieu = mêmes coordonnées
    expect(db.prepare("SELECT COUNT(*) n FROM places").get().n).toBe(1);
    g.createEvent({ person_id: p.id, event_type: "death", event_date: "2010" });
    g.createEvent({ person_id: p.id, event_type: "marriage", event_date: "12 juin 1975", place_label: "Paris" });
    g.createEvent({ person_id: p.id, event_type: "note" });
    expect(g.listEvents(p.id).map((e: any) => e.event_type)).toEqual(["marriage", "death", "note"]);
    expect(() => g.createEvent({ person_id: p.id, event_type: "" })).toThrow();
    expect(() => g.updatePerson(p.id, { name: "  " })).toThrow();
  });

  it("gère plusieurs noms par personne", () => {
    const p = g.createPerson({ name: "Jeanne Martin" });
    g.addName(p.id, { kind: "naissance", given: "Jeanne", surname: "Dupont" });
    expect(g.listNames(p.id)).toHaveLength(1);
  });
});

describe("reprise de l'ancien arbre (IndexedDB)", () => {
  const legacy = {
    rootPerson: "Léa",
    familyRelationships: [
      { personA: "Papa", personB: "Léa", relationshipType: "parent" },
      { personA: "Léa", personB: "Papa", relationshipType: "parent" },   // cycle -> ignoré, signalé
      { personA: "Maman", personB: "Léa", relationshipType: "child" },   // Maman est enfant de Léa (!)
      { personA: "Papa", personB: "Tonton", relationshipType: "sibling" },
      { personA: "Papa", personB: "Mamie", relationshipType: "spouse" },
    ],
    familyPeople: {
      Papa: { name: "Papa", birthDate: "12 juin 1950", birthPlace: "Lyon", birthLat: 45.7, birthLon: 4.8, isAlive: false, profession: "Menuisier", researchDone: true },
    },
  };

  it("importe personnes, relations, détails et racine — une seule fois", () => {
    const db = fresh(); const g = createGenealogy(db);
    expect(g.legacyStatus().imported).toBe(false);
    const r = g.importLegacyTree(legacy);
    expect(r.relationships).toBe(4);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].reason).toMatch(/ancêtre/);
    const m = g.loadTreeModel();
    expect(m.rootPerson).toBe("Léa");
    expect(m.details["Papa"]).toMatchObject({ birthDate: "12 juin 1950", birthPlace: "Lyon", birthLat: 45.7, isAlive: false, profession: "Menuisier", researchDone: true });
    expect(m.relationships.map((x: any) => x.relationshipType).sort()).toEqual(["parent", "parent", "sibling", "spouse"]);
    expect(g.importLegacyTree(legacy)).toEqual({ skipped: "already-imported" });
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(5);
  });

  it("rattache les personnes déjà taguées sur des photos au lieu de les dupliquer", () => {
    const db = fresh(); const g = createGenealogy(db);
    const papa = g.createPerson({ name: "Papa" });
    g.importLegacyTree(legacy);
    expect(g.findByName("Papa")).toEqual([papa.id]);
  });
});

describe("liens photo ↔ personne", () => {
  let db: any, g: any, p: any;
  beforeEach(() => {
    db = fresh(); g = createGenealogy(db);
    db.exec("INSERT INTO albums (id,name,path) VALUES (1,'x','/x'); INSERT INTO afiles (id,album_id,name,path) VALUES (1,1,'a.jpg','/x/a.jpg'),(2,1,'b.jpg','/x/b.jpg')");
    p = g.createPerson({ name: "Paul" });
  });

  it("une suggestion acceptée devient confirmée, une seule fois", () => {
    g.suggest({ file_id: 1, person_id: p.id, reason: "visage", score: 80 });
    const [s] = g.listSuggestions();
    expect([s.person_name, s.score, s.status]).toEqual(["Paul", 80, "pending"]);
    g.reviewSuggestion(s.id, "accepted");
    expect(g.listSuggestions()).toHaveLength(0);
    expect(() => g.reviewSuggestion(s.id, "accepted")).toThrow();
    expect(g.listFilesWithLinks().find((f: any) => f.id === 1).linked_person_name).toBe("Paul");
  });

  it("une suggestion ne rétrograde pas un lien confirmé et un rejet n'est pas reproposé", () => {
    g.linkFile({ file_id: 1, person_id: p.id });
    g.suggest({ file_id: 1, person_id: p.id });
    expect(g.listSuggestions()).toHaveLength(0);
    g.suggest({ file_id: 2, person_id: p.id });
    g.reviewSuggestion(g.listSuggestions()[0].id, "rejected");
    g.suggest({ file_id: 2, person_id: p.id });
    expect(g.listSuggestions()).toHaveLength(0);
  });

  it("setFilePeople remplace les confirmés mais garde suggestions et rejets", () => {
    const q = g.createPerson({ name: "Léa" }), r = g.createPerson({ name: "Zoé" });
    g.linkFile({ file_id: 1, person_id: p.id });
    g.suggest({ file_id: 1, person_id: q.id });
    g.setFilePeople(1, ["Léa", "Zoé", "Zoé", " "]);
    const rows = db.prepare("SELECT person_id, status FROM media_people WHERE file_id = 1").all();
    const st = Object.fromEntries(rows.map((x: any) => [x.person_id, x.status]));
    expect(st[p.id]).toBeUndefined();
    expect(st[q.id]).toBe("confirmed");
    expect(st[r.id]).toBe("confirmed");
  });
});

describe("exports", () => {
  it("GEDCOM : individus, familles, dates et lieux", () => {
    const db = fresh(); const g = createGenealogy(db);
    const papa = g.createPerson({ name: "Jean Durand", gender: "M", birth_date: "12 juin 1950", birth_place: "Lyon", notes: "Ligne 1\nLigne 2" });
    const maman = g.createPerson({ name: "Anne Martin", gender: "F", death_date: "avant 2000" });
    const kid = g.createPerson({ name: "Léa Durand" });
    g.addParent(papa.id, kid.id); g.addParent(maman.id, kid.id); g.addUnion(papa.id, maman.id, { start_date: "1975" });
    const ged: string = g.exportGedcom();
    expect(ged.startsWith("0 HEAD")).toBe(true);
    expect(ged.trimEnd().endsWith("0 TRLR")).toBe(true);
    expect(ged.match(/^0 @I\d+@ INDI$/gm)).toHaveLength(3);
    expect(ged.match(/^0 @F\d+@ FAM$/gm)).toHaveLength(1);
    expect(ged).toContain("1 NAME Jean /Durand/");
    expect(ged).toContain("2 DATE 12 JUN 1950");
    expect(ged).toContain("2 PLAC Lyon");
    expect(ged).toContain("2 DATE BEF 2000");
    expect(ged).toContain("1 HUSB @I1@");
    expect(ged).toContain("1 WIFE @I2@");
    expect(ged).toContain("1 CHIL @I3@");
    expect(ged).toMatch(/1 NOTE Ligne 1\n2 CONT Ligne 2/);
  });

  it("JSON : contient tout et référence les photos par chemin", () => {
    const db = fresh(); const g = createGenealogy(db);
    db.exec("INSERT INTO albums (id,name,path) VALUES (1,'x','/x'); INSERT INTO afiles (id,album_id,name,path) VALUES (1,1,'a.jpg','/x/a.jpg')");
    const p = g.createPerson({ name: "Paul" }); g.linkFile({ file_id: 1, person_id: p.id });
    const j = g.exportJson();
    expect(j.format).toBe("photowave-genealogy");
    expect(j.people).toHaveLength(1);
    expect(j.media_people[0]).toMatchObject({ file_path: "/x/a.jpg", status: "confirmed" });
  });
});
