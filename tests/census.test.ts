import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });

const foyer = (extra: any = {}) => ({ year: 1901, place: "Lyon", rows: [
  { name: "Jean Martin", relation: "head", age: 40, occupation: "tisserand" },
  { name: "Marie Durand", relation: "spouse", age: 36 },
  { name: "Paul Martin", relation: "child", age: 8 },
  { name: "Louise Durand", relation: "other", age: 70 },
], ...extra });

describe("recensement d'un foyer", () => {
  it("crée les personnes, le couple, les enfants et un événement par personne, avec les autres membres comme témoins", () => {
    const r = gen.recordCensus(foyer({ source: { title: "Recensement Lyon 1901", page: "12" } }));
    expect(r).toMatchObject({ count: 4, events: 4 });
    expect(r.created).toHaveLength(4);
    const jean = gen.getPerson(r.headId);
    expect(jean.profession).toBe("tisserand");
    expect(db.prepare("SELECT COUNT(*) n FROM unions").get().n).toBe(1);
    expect(db.prepare("SELECT COUNT(*) n FROM parent_child").get().n).toBe(2);   // Paul a deux parents
    expect(db.prepare("SELECT COUNT(*) n FROM events WHERE type = 'census'").get().n).toBe(4);
    expect(db.prepare("SELECT COUNT(*) n FROM event_people").get().n).toBe(12);
    expect(db.prepare("SELECT COUNT(*) n FROM citations").get().n).toBe(4);
    expect(db.prepare("SELECT birth_date FROM people WHERE name = 'Paul Martin'").get().birth_date).toBe("vers 1893");
  });
  it("réutilise une personne existante de même nom et de naissance compatible, et le dit", () => {
    const j = gen.createPerson({ name: "Jean Martin", birth_date: "1861" });
    const r = gen.recordCensus(foyer());
    expect(r.reused).toEqual(["Jean Martin"]);
    expect(r.headId).toBe(j.id);
    expect(db.prepare("SELECT COUNT(*) n FROM people WHERE name = 'Jean Martin'").get().n).toBe(1);
  });
  it("tout ou rien : année absente, deux chefs, foyer vide", () => {
    expect(() => gen.recordCensus({ rows: [{ name: "A" }] })).toThrow();
    expect(() => gen.recordCensus({ year: 1901, rows: [{ name: "A", relation: "head" }, { name: "B", relation: "head" }] })).toThrow();
    expect(() => gen.recordCensus({ year: 1901, rows: [] })).toThrow();
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(0);
  });
});
