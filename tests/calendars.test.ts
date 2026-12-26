import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const cal = require("../calendars.cjs");
const { parseDate, toGedcom, toFrench, describeDate, convertDate, yearOf } = require("../fuzzyDate.cjs");
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

const greg = (j: number) => { const g = cal.jdnToGregorian(j); return `${g.y}-${g.m}-${g.d}`; };

describe("conversions de calendriers (correspondances historiques connues)", () => {
  it("républicain → grégorien", () => {
    expect(greg(cal.republicanToJdn(1, 1, 1))).toBe("1792-9-22");                   // proclamation : 1er vendémiaire an I
    expect(greg(cal.republicanToJdn(2, 11, 9))).toBe("1794-7-27");                  // 9 thermidor an II
    expect(greg(cal.republicanToJdn(8, 2, 18))).toBe("1799-11-9");                  // 18 brumaire an VIII
    expect(greg(cal.republicanToJdn(14, 4, 10))).toBe("1805-12-31");                // dernier jour du calendrier
    expect(cal.republicanToJdn(3, 13, 6)).not.toBeNull();                           // an III : 6 jours complémentaires
    expect(cal.republicanToJdn(2, 13, 6)).toBeNull();                               // an II : 5 seulement
    expect(cal.republicanToJdn(14, 4, 11)).toBeNull();                              // après la fin du calendrier
    expect(cal.republicanToJdn(15, 1, 1)).toBeNull();
    expect(cal.republicanToJdn(8, 2, 31)).toBeNull();
  });
  it("républicain : aller-retour sur tous les jours des 14 années", () => {
    for (let j = cal.republicanToJdn(1, 1, 1); j <= cal.gregorianToJdn(1805, 12, 31); j++) {
      const r = cal.jdnToRepublican(j);
      expect(cal.republicanToJdn(r.y, r.m, r.d)).toBe(j);
    }
  });
  it("julien → grégorien", () => {
    expect(greg(cal.julianToJdn(1999, 12, 19))).toBe("2000-1-1");
    expect(greg(cal.julianToJdn(1582, 10, 5))).toBe("1582-10-15");                  // le lendemain du 4 octobre 1582 julien
    expect(greg(cal.julianToJdn(1500, 2, 29))).toBe("1500-3-10");                   // 1500 est bissextile en julien seulement
    const j = cal.jdnToJulian(cal.gregorianToJdn(2000, 1, 1));
    expect([j.y, j.m, j.d]).toEqual([1999, 12, 19]);
  });
  it("hébreu → grégorien (nouvel an, Pessah, Pourim d'une année embolismique)", () => {
    expect(greg(cal.hebrewToJdn(5785, 7, 1))).toBe("2024-10-3");
    expect(greg(cal.hebrewToJdn(5780, 7, 1))).toBe("2019-9-30");
    expect(greg(cal.hebrewToJdn(5761, 7, 1))).toBe("2000-9-30");
    expect(greg(cal.hebrewToJdn(5784, 1, 15))).toBe("2024-4-23");
    expect(greg(cal.hebrewToJdn(5784, 13, 14))).toBe("2024-3-24");
    expect(cal.hebrewToJdn(5784, 13, 1)).not.toBeNull();                            // 5784 est embolismique
    expect(cal.hebrewToJdn(5785, 13, 1)).toBeNull();                                // 5785 ne l'est pas
  });
  it("hébreu : aller-retour sur dix ans de jours", () => {
    const start = cal.gregorianToJdn(2015, 1, 1);
    for (let j = start; j < start + 3650; j++) {
      const h = cal.jdnToHebrew(j);
      expect(cal.hebrewToJdn(h.y, h.m, h.d), `${greg(j)}`).toBe(j);
    }
  });
});

describe("saisie des dates dans les calendriers historiques", () => {
  it.each([
    ["18 brumaire an VIII", "exact", "republicain", 17991109],
    ["18 Brumaire 8", "exact", "republicain", 17991109],
    ["1er vendémiaire an II", "exact", "republicain", 17930922],
    ["4 mars 1500 julien", "exact", "julien", 15000314],
    ["julien 4 mars 1500", "exact", "julien", 15000314],
    ["29 février 1500 (julien)", "exact", "julien", 15000310],
    ["15 nissan 5784", "exact", "hebreu", 20240423],
    ["1 tishri 5785", "exact", "hebreu", 20241003],
  ])("%s", (text, kind, calendar, from) => {
    const p = parseDate(text);
    expect([p.kind, p.calendar, p.from]).toEqual([kind, calendar, from]);
  });
  it("mois, année, intervalle, approximation : tous convertis", () => {
    expect(parseDate("brumaire an VIII")).toMatchObject({ kind: "month", from: 17991023, to: 17991121 });
    expect(parseDate("an VIII")).toMatchObject({ kind: "year", from: 17990923, to: 18000922 });
    expect(parseDate("entre 1 brumaire an VIII et 1 frimaire an VIII")).toMatchObject({ kind: "between", from: 17991023, to: 17991122 });
    expect(parseDate("vers an X").kind).toBe("about");
    expect(parseDate("1500 julien")).toMatchObject({ kind: "year", from: 15000110 });
  });
  it("dates impossibles : texte conservé, rien d'inventé", () => {
    for (const t of ["31 brumaire an VIII", "2 vendémiaire an XV", "6 jours complémentaires an II", "30 février 1500 julien", "32 nissan 5784", "30 adar 5785"]) {
      const p = parseDate(t);
      expect(p.kind, t).toBe("text");
      expect(p.text).toBe(t);
    }
  });
  it("l'année servant à trier est l'année grégorienne", () => {
    expect(yearOf("18 brumaire an VIII")).toBe(1799);
    expect(yearOf("1 nivôse an XIV")).toBe(1805);
    expect(yearOf("15 nissan 5784")).toBe(2024);
  });
  it("les dates grégoriennes ne changent pas", () => {
    expect(parseDate("12 juin 1987")).toMatchObject({ kind: "exact", from: 19870612 });
    expect(parseDate("12 juin 1987").calendar).toBeUndefined();
    expect(parseDate("vers 1950").kind).toBe("about");
  });
});

describe("GEDCOM : calendriers conservés", () => {
  it("export 5.5.1 et 7", () => {
    expect(toGedcom("18 brumaire an VIII")).toBe("@#DFRENCH R@ 18 BRUM 8");
    expect(toGedcom("4 mars 1500 julien")).toBe("@#DJULIAN@ 4 MAR 1500");
    expect(toGedcom("15 nissan 5784")).toBe("@#DHEBREW@ 15 NSN 5784");
    expect(toGedcom("18 brumaire an VIII", { version: 7 })).toBe("FRENCH_R 18 BRUM 8");
    expect(toGedcom("15 nissan 5784", { version: 7 })).toBe("HEBREW 15 NSN 5784");
    expect(toGedcom("12 juin 1987", { version: 7 })).toBe("12 JUN 1987");
    expect(toGedcom("entre 1 brumaire an VIII et 1 frimaire an VIII")).toBe("BET @#DFRENCH R@ 1 BRUM 8 AND @#DFRENCH R@ 1 FRIM 8");
  });
  it("lecture des deux écritures et du texte lisible", () => {
    for (const t of ["@#DFRENCH R@ 18 BRUM 8", "FRENCH_R 18 BRUM 8", "18 brumaire an VIII"]) expect(parseDate(t)).toMatchObject({ calendar: "republicain", from: 17991109 });
    for (const t of ["@#DJULIAN@ 4 MAR 1500", "JULIAN 4 MAR 1500"]) expect(parseDate(t)).toMatchObject({ calendar: "julien", from: 15000314 });
    for (const t of ["@#DHEBREW@ 15 NSN 5784", "HEBREW 15 NSN 5784"]) expect(parseDate(t)).toMatchObject({ calendar: "hebreu", from: 20240423 });
    expect(toFrench("@#DFRENCH R@ 18 BRUM 8")).toBe("18 brumaire an VIII");
    expect(toFrench("@#DJULIAN@ 4 MAR 1500")).toBe("4 mars 1500 (julien)");
    expect(parseDate("4 mars 1500 (julien)")).toMatchObject({ calendar: "julien", from: 15000314 });   // le texte lisible se relit
  });
  it("aller-retour complet par la base : l'acte reste en calendrier républicain", () => {
    const mk = () => { const db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); return createGenealogy(db); };
    const a = mk();
    a.createPerson({ name: "Jean Fructidor", birth_date: "18 brumaire an VIII", death_date: "4 mars 1850" });
    const ged = a.exportGedcom();
    expect(ged).toContain("@#DFRENCH R@ 18 BRUM 8");
    const b = mk();
    b.importGedcom(ged);
    const p = b.listPeople().find((x: any) => x.name.startsWith("Jean"));
    expect(p.birth_date).toBe("18 brumaire an VIII");
    expect(b.getPerson(p.id).birth_from).toBe(17991109);
    b.setRoot(p.id);                                    // l'arbre ne montre que les personnes reliées ou la racine
    expect(b.loadTreeModel().details["Jean Fructidor"].birthYear).toBe(1799);
  });
});

describe("décrire et convertir une date", () => {
  it("équivalent grégorien d'une date saisie", () => {
    expect(describeDate("18 brumaire an VIII")).toEqual({ calendar: "republicain", gregorian: "9 novembre 1799" });
    expect(describeDate("an VIII")).toEqual({ calendar: "republicain", gregorian: "du 23 septembre 1799 au 22 septembre 1800" });
    expect(describeDate("12 juin 1987")).toBeNull();
    expect(describeDate("n'importe quoi")).toBeNull();
  });
  it("convertisseur : une date, quatre calendriers", () => {
    const r = convertDate({ cal: "republicain", y: 8, m: 2, d: 18 });
    expect(r.gregorien.text).toBe("9 novembre 1799");
    expect(r.julien.text).toBe("29 octobre 1799");
    expect(r.republicain.text).toBe("18 brumaire an VIII");
    expect(r.hebreu.text).toBe("11 hechvan 5560");
    const g = convertDate({ cal: "gregorien", y: 2024, m: 10, d: 3 });
    expect(g.hebreu.text).toBe("1 tishri 5785");
    expect(g.republicain).toBeNull();                                                   // hors des années républicaines
    expect(convertDate({ cal: "gregorien", y: 1799, m: 2, d: 30 }).ok).toBe(false);
    expect(convertDate({ cal: "republicain", y: 8, m: 13, d: 7 }).ok).toBe(false);
    expect(convertDate({ cal: "julien", y: 1500, m: 2, d: 29 }).gregorien.text).toBe("10 mars 1500");
  });
});
