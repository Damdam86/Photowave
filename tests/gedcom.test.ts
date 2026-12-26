import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { decodeGedcom, parseGedcom } = require("../gedcomImport.cjs");

const fresh = () => {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  return { db, g: createGenealogy(db) };
};

const SAMPLE = `0 HEAD
1 SOUR Geneanet
1 CHAR UTF-8
0 @N1@ NOTE Une longue note
1 CONC  qui continue
1 CONT Deuxième ligne
0 @I1@ INDI
1 NAME Jean /Durand/
2 GIVN Jean
2 SURN Durand
1 SEX M
1 BIRT
2 DATE 12 JUN 1950
2 PLAC Lyon, Rhône, France
3 MAP
4 LATI N45.75
4 LONG E4.85
1 OCCU Menuisier
1 NOTE @N1@
1 BAPM
2 DATE ABT 1950
2 PLAC Église Saint-Jean
1 RESI
2 DATE FROM 1960 TO 1970
2 PLAC Paris
1 FAMS @F1@
0 @I2@ INDI
1 NAME Anne /Martin/
2 TYPE birth
1 NAME Anne /Dupont/
2 TYPE married
1 SEX F
1 DEAT
2 DATE BEF 2000
1 FAMS @F1@
0 @I3@ INDI
1 NAME Léa /Durand/
1 FAMC @F1@
0 @I4@ INDI
1 NAME Zoé /Durand/
1 FAMC @F1@
2 PEDI adopted
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I4@
1 MARR
2 DATE 1975
2 PLAC Lyon
1 DIV
2 DATE 1990
0 TRLR
`;

describe("import GEDCOM", () => {
  it("importe personnes, noms, dates, lieux, événements, familles", () => {
    const { db, g } = fresh();
    const r = g.importGedcom(SAMPLE);
    expect(r).toMatchObject({ people: 4, unions: 1, parentChild: 4, names: 1 });
    expect(r.events).toBe(2);

    const jean = g.getPerson(g.findByName("Jean Durand")[0]);
    expect([jean.gender, jean.birth_date, jean.birth_place, jean.birth_lat, jean.birth_lon, jean.profession])
      .toEqual(["M", "12 juin 1950", "Lyon, Rhône, France", 45.75, 4.85, "Menuisier"]);
    expect(jean.notes).toBe("Une longue note qui continue\nDeuxième ligne");

    const events = g.listEvents(jean.id);
    expect(events.map((e: any) => [e.event_type, e.event_date])).toEqual([["baptism", "vers 1950"], ["residence", "entre 1960 et 1970"]]);

    const anne = g.getPerson(g.findByName("Anne Martin")[0]);
    expect(anne.living).toBe(0);
    expect(anne.death_date).toBe("avant 2000");
    expect(g.listNames(anne.id)).toMatchObject([{ kind: "mariage", given: "Anne", surname: "Dupont" }]);

    const [u] = g.listUnionsFor(jean.id);
    expect([u.kind, u.start_date, u.end_date, u.place, u.partner_name]).toEqual(["marriage", "1975", "1990", "Lyon", "Anne Martin"]);

    const kinds = db.prepare("SELECT c.name n, pc.kind k FROM parent_child pc JOIN people c ON c.id = pc.child_id WHERE pc.parent_id = ? ORDER BY c.name").all(jean.id);
    expect(kinds).toEqual([{ n: "Léa Durand", k: "biological" }, { n: "Zoé Durand", k: "adoptive" }]);
  });

  it("n'importe pas deux fois le même fichier, sauf si on le force", () => {
    const { db, g } = fresh();
    g.importGedcom(SAMPLE);
    expect(g.importGedcom(SAMPLE)).toEqual({ skipped: "already-imported" });
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(4);
    g.importGedcom(SAMPLE, { force: true });
    expect(db.prepare("SELECT COUNT(*) n FROM people").get().n).toBe(8);
  });

  it("signale (sans planter) les références cassées et les cycles", () => {
    const { g } = fresh();
    const bad = `0 HEAD\n0 @I1@ INDI\n1 NAME A /X/\n1 FAMS @F1@\n1 FAMC @F2@\n0 @I2@ INDI\n1 NAME B /X/\n1 FAMS @F2@\n1 FAMC @F1@\n0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I9@\n0 @F2@ FAM\n1 HUSB @I2@\n1 CHIL @I1@\n0 TRLR`;
    const r = g.importGedcom(bad);
    expect(r.people).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.warnings.join(" ")).toMatch(/I9|ancêtre/);
  });

  it("refuse un fichier qui n'est pas un GEDCOM", () => {
    const { g } = fresh();
    expect(() => g.importGedcom("bonjour\nceci n'est pas un gedcom")).toThrow(/Aucune personne/);
  });

  it("décode UTF-8 (avec BOM), UTF-16 et Windows-1252", () => {
    const s = "0 HEAD\n0 @I1@ INDI\n1 NAME Zoé /Étienne/\n0 TRLR\n";
    expect(parseGedcom(decodeGedcom(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, "utf8")]))).individuals[0].name).toBe("Zoé Étienne");
    expect(parseGedcom(decodeGedcom(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, "utf16le")]))).individuals[0].name).toBe("Zoé Étienne");
    expect(parseGedcom(decodeGedcom(Buffer.from(s, "latin1"))).individuals[0].name).toBe("Zoé Étienne");
  });

  it("aller-retour : ce qu'on exporte se réimporte à l'identique", () => {
    const a = fresh();
    a.g.importGedcom(SAMPLE);
    const exported = a.g.exportGedcom();
    const b = fresh();
    const r = b.g.importGedcom(exported);
    expect(r).toMatchObject({ people: 4, unions: 1, parentChild: 4 });
    const jean = b.g.getPerson(b.g.findByName("Jean Durand")[0]);
    expect([jean.birth_date, jean.birth_place, jean.profession]).toEqual(["12 juin 1950", "Lyon, Rhône, France", "Menuisier"]);
    expect(b.g.listEvents(jean.id).map((e: any) => [e.event_type, e.event_date])).toEqual([["baptism", "vers 1950"], ["residence", "entre 1960 et 1970"]]);
    expect([jean.birth_lat, jean.birth_lon]).toEqual([45.75, 4.85]);
    const [u] = b.g.listUnionsFor(jean.id);
    expect([u.kind, u.start_date, u.end_date, u.place]).toEqual(["marriage", "1975", "1990", "Lyon"]);
    expect(exported).toMatch(/^1 BAPM$/m);
  });
});
