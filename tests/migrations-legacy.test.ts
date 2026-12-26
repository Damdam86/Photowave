import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL, LEGACY_PEOPLE_DDL, LEGACY_DATA } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate, LATEST } = require("../migrations.cjs");

// Tables de la toute première version de l'application (v2.0), encore présentes dans les bibliothèques qui ont été mises à jour depuis.
const V1_TABLES = `
  CREATE TABLE photos (id TEXT PRIMARY KEY, data TEXT);
  CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT, data TEXT);
  CREATE TABLE photo_people (photo_id TEXT, person_name TEXT, PRIMARY KEY (photo_id, person_name));
  CREATE TABLE photo_faces (id INTEGER PRIMARY KEY AUTOINCREMENT, photo_id TEXT, x REAL, y REAL, width REAL, height REAL, person TEXT);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  INSERT INTO people VALUES ('a', 'Ancienne Personne', '{"x":1}');
  INSERT INTO settings VALUES ('size', '150');
`;

describe("mise à niveau d'une bibliothèque issue de la toute première version", () => {
  it("ne plante plus sur l'ancienne table « people » et la garde de côté", () => {
    const db = new Database(":memory:");
    db.exec(V1_TABLES + PHOTO_DDL);
    let backedUp = -1;
    const r = migrate(db, { backup: (v: number) => { backedUp = v; } });
    expect(r.to).toBe(LATEST);
    expect(backedUp).toBe(0);                                           // une sauvegarde est faite avant de toucher à cette base
    expect(db.prepare("SELECT name FROM people_v1_legacy").all()).toEqual([{ name: "Ancienne Personne" }]);   // rien n'est perdu
    expect(db.prepare("PRAGMA table_info(people)").all().map((c: any) => c.name)).toContain("birth_from");
    expect(db.prepare("SELECT value FROM settings WHERE key='size'").get()).toEqual({ value: "150" });
  });
  it("migre aussi les personnes de l'étape suivante (persons) quand les deux anciennes formes coexistent", () => {
    const db = new Database(":memory:");
    db.exec(V1_TABLES + PHOTO_DDL + LEGACY_PEOPLE_DDL + LEGACY_DATA);
    migrate(db, { backup: () => {} });
    expect((db.prepare("SELECT COUNT(*) n FROM people").get() as any).n).toBeGreaterThan(0);
    expect((db.prepare("SELECT COUNT(*) n FROM people_v1_legacy").get() as any).n).toBe(1);
  });
  it("une base à jour n'est pas touchée et la migration est rejouable", () => {
    const db = new Database(":memory:");
    db.exec(PHOTO_DDL);
    migrate(db);
    expect(migrate(db).applied).toEqual([]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'people_v1%'").all()).toEqual([]);
  });
});
