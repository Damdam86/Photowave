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
const codes = (today?: Date) => gen.checkConsistency(today ? { today } : {}).map((i: any) => i.code);
const find = (code: string) => gen.checkConsistency().filter((i: any) => i.code === code);
const ev = (personId: string, type: string, date: string) => gen.createEvent({ person_id: personId, event_type: type, event_date: date });

describe("vérification des faits étendue", () => {
  it("une famille cohérente ne déclenche aucune alerte", () => {
    const mere = P({ name: "Marie", gender: "F", birth_date: "1960" });
    const a = P({ name: "Un", birth_date: "12 mars 1985" }), b = P({ name: "Deux", birth_date: "3 mai 1988" });
    gen.addParent(mere.id, a.id); gen.addParent(mere.id, b.id);
    ev(a.id, "baptism", "20 mars 1985"); ev(a.id, "birth-registration", "13 mars 1985");
    expect(codes()).toEqual([]);
  });
  it("frères et sœurs de la même mère à moins de 8 mois : alerte ; jumeaux et écarts normaux : non", () => {
    const m = P({ name: "Mère", gender: "F", birth_date: "1950" });
    const k = (n: string, d: string) => { const c = P({ name: n, birth_date: d }); gen.addParent(m.id, c.id); return c; };
    k("A", "1 janvier 1980"); k("B", "1 mai 1980"); k("J1", "10 juin 1982"); k("J2", "10 juin 1982"); k("C", "3 mars 1985");
    const r = find("sibling-gap");
    expect(r).toHaveLength(1);
    expect(r[0].message).toMatch(/A et B.*121 jours/);
  });
  it("père : l'écart se mesure avec la mère seulement (un père peut avoir deux enfants rapprochés de mères différentes)", () => {
    const pere = P({ name: "Père", gender: "M" });
    const c1 = P({ name: "C1", birth_date: "1 janvier 1980" }), c2 = P({ name: "C2", birth_date: "1 mai 1980" });
    gen.addParent(pere.id, c1.id); gen.addParent(pere.id, c2.id);
    expect(find("sibling-gap")).toEqual([]);
  });
  it("événements avant la naissance ou après la mort ; obsèques et testament tolérés", () => {
    const p = P({ name: "Jean", birth_date: "1890", death_date: "1950" });
    ev(p.id, "baptism", "1885");                    // avant la naissance
    ev(p.id, "residence", "1960");                  // après le décès
    ev(p.id, "burial", "1950");                     // normal
    ev(p.id, "will", "1948");                       // normal
    expect(find("event-before-birth").map((i: any) => i.message)[0]).toMatch(/baptême en 1885.*avant sa naissance \(1890\)/);
    expect(find("event-after-death")).toHaveLength(1);
    expect(find("event-after-death")[0].message).toMatch(/residence en 1960/);
  });
  it("actes de déclaration : avant l'événement = erreur, très en retard = à vérifier", () => {
    const p = P({ name: "Anne", birth_date: "1900", death_date: "1980" });
    ev(p.id, "birth-registration", "1899"); ev(p.id, "death-registration", "1990");
    const msgs = find("registration-gap");
    expect(msgs).toHaveLength(2);
    expect(msgs.find((i: any) => i.severity === "error").message).toMatch(/naissance en 1899/);
    expect(msgs.find((i: any) => i.severity === "warning").message).toMatch(/10 ans après/);
  });
  it("deux dates différentes pour un même événement unique : sources contradictoires", () => {
    const p = P({ name: "Louis", birth_date: "1900" });
    ev(p.id, "baptism", "1900"); ev(p.id, "baptism", "1902"); ev(p.id, "burial", "1950"); ev(p.id, "burial", "1950");
    const r = find("conflicting-events");
    expect(r).toHaveLength(1);
    expect(r[0].message).toMatch(/baptême : 1900 et 1902/);
  });
  it("union avant la naissance d'un conjoint ; dates dans le futur ; mère de plus de 20 enfants", () => {
    const a = P({ name: "A", birth_date: "1950" }), b = P({ name: "B", birth_date: "1952" });
    gen.addUnion(a.id, b.id, { start_date: "1940" });
    expect(find("union-before-birth")).toHaveLength(2);
    P({ name: "Futur", birth_date: "2099" });
    expect(find("date-in-future")).toHaveLength(1);
    const m = P({ name: "Prolifique", gender: "F" });
    for (let i = 0; i < 21; i++) gen.addParent(m.id, P({ name: `E${i}` }).id);
    expect(find("many-children")).toHaveLength(1);
  });
  it("les anciens contrôles restent actifs", () => {
    const p = P({ name: "X", birth_date: "1900", death_date: "1890" });
    expect(codes()).toContain("death-before-birth");
    void p;
  });
  it("reste rapide sur un grand arbre (2000 personnes)", () => {
    const m = P({ name: "Racine", gender: "F", birth_date: "1900" });
    for (let i = 0; i < 2000; i++) { const c = P({ name: `P${i}`, birth_date: `${1920 + (i % 60)}` }); if (i % 50 === 0) gen.addParent(m.id, c.id); }
    const t = Date.now();
    gen.checkConsistency();
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
