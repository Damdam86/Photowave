import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });

const GED = `0 HEAD
1 SOUR Heredis
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Jean /MARTIN/
1 SEX M
1 BIRT
2 DATE 12 JUN 1930
2 PLAC Lyon, Rhône, France
1 OBJE
2 FILE photo.jpg
0 @I2@ INDI
1 NAME Marie /DURAND/
1 SEX F
1 BIRT
2 DATE n'importe quoi
0 @I3@ INDI
1 SEX M
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 1955
0 TRLR
`;
describe("aperçu GEDCOM", () => {
  it("décrit le fichier sans rien écrire", () => {
    const p = gen.previewGedcom(Buffer.from(GED));
    expect(p).toMatchObject({ individuals: 3, families: 1, men: 2, women: 1, noName: 1, withBirth: 2, mediaRefs: 1, generator: "Heredis", version: "5.5.1", alreadyImported: false });
    expect(p.dateSamples[0]).toEqual({ raw: "12 JUN 1930", read: "12 juin 1930" });
    expect(p.unreadableDates).toBe(1);
    expect(p.placeSamples).toEqual(["Lyon, Rhône, France"]); expect(p.placeLevels).toBe(3);
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(0);
  });
  it("signale un fichier déjà importé", () => {
    gen.importGedcom(Buffer.from(GED));
    expect(gen.previewGedcom(Buffer.from(GED)).alreadyImported).toBe(true);
  });
});
