import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { matchesName, sameName } from "../src/lib/nameMatch";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

describe("retrouver quelqu'un par son nom", () => {
  it("dans les deux ordres, sans accents ni tirets, dès les premières lettres", () => {
    for (const q of ["ROUX Émi", "roux emi", "Émilie ROUX", "emi", "Rou", "anne roux", "Roux Émilie-Anne", ""]) expect([q, matchesName("Émilie-Anne ROUX", q)]).toEqual([q, true]);
    for (const q of ["Roux Paul", "oux", "Émilie Émilie", "Rouxe"]) expect([q, matchesName("Émilie-Anne ROUX", q)]).toEqual([q, false]);
    expect(matchesName("Jean Jérôme PETIT", "je jean")).toBe(true); expect(sameName("ROUX Émilie", "Emilie Roux")).toBe(true); expect(sameName("Roux", "Émilie Roux")).toBe(false); expect(sameName("", "")).toBe(false);
  });
  it("recherche avancée : l'ordre des mots ne compte pas", () => {
    const db = new Database(":memory:"); db.exec(PHOTO_DDL); migrate(db); const gen = createGenealogy(db); gen.createPerson({ name: "Émilie Roux" }); gen.createPerson({ name: "Marc Roux" });
    expect(JSON.stringify(gen.searchPeople({ text: "Roux Émilie" }))).toMatch(/Émilie Roux/); expect(JSON.stringify(gen.searchPeople({ text: "Roux Émilie" }))).not.toMatch(/Marc/);
  });
  it("homonymes : la personne choisie reste sur la photo quand la photo est modifiée ensuite", () => {
    const db = new Database(":memory:"); db.exec(PHOTO_DDL); migrate(db); const gen = createGenealogy(db);
    const old = gen.createPerson({ name: "Louis Moreau", birth_date: "1850" }), young = gen.createPerson({ name: "Louis Moreau", birth_date: "1950" });
    db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run(); const f = Number(db.prepare("INSERT INTO afiles (album_id, name, path) VALUES (1, 'a.jpg', '/a.jpg')").run().lastInsertRowid);
    gen.linkFile({ file_id: f, person_id: young.id }); gen.setFilePeople(f, ["Louis Moreau", "Rose Garnier"]);
    const on = () => gen.peopleOnFile(f).map((p: any) => p.id); expect(on()).toContain(young.id); expect(on()).not.toContain(old.id); expect(on()).toHaveLength(2);
    gen.setFilePeople(f, ["Rose Garnier"]); expect(on()).toHaveLength(1);
  });
});
