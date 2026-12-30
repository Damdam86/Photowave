import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { isDeceased, profileOf } from "../src/lib/profile";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs"), createGenealogy = require("../genealogy.cjs");
let db: any, gen: any;
const P = (name: string, birth_date = "", gender: string | null = "M", more: any = {}) => gen.createPerson({ name, birth_date, gender, ...more }).id;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });

describe("doublons : comparer avant de fusionner", () => {
  it("classe les paires et explique pourquoi", () => {
    const [a, b] = [P("Louis Moreau", "1880"), P("Louis Moreau")], [ra, rb] = [P("Rose Garnier", "", "F"), P("Rose Garnier", "", "F")]; gen.addUnion(a, ra); gen.addUnion(b, rb);
    const [c, d] = [P("Marc Garnier", "1700"), P("Marc Garnier")], kid = P("Anne Garnier", "1860", "F"); gen.addParent(d, kid);
    P("Tom Petit", "1900"); P("Tom Petit");
    const list = gen.findDuplicates(), of = (x: string) => list.find((l: any) => l.a === x || l.b === x);
    expect(of(a)).toMatchObject({ level: "likely" }); expect(of(a).why[0]).toMatchObject({ ok: true, text: expect.stringContaining("Rose Garnier") });
    expect(of(c)).toMatchObject({ level: "unlikely" }); expect(of(c).why.some((w: any) => !w.ok && /ne peut pas être parent/.test(w.text))).toBe(true);
    expect(list.find((l: any) => l.names[0] === "Tom Petit").level).toBe("possible"); expect(list[list.length - 1].level).toBe("unlikely");
  });
  it("« deux personnes différentes » : plus proposées, sauf si on veut les revoir", () => {
    const a = P("Tom Petit", "1900"), b = P("Tom Petit"); expect(gen.findDuplicates()).toHaveLength(1);
    gen.setReviewed("duplicate", gen.pairKey(b, a), true); expect(gen.findDuplicates()).toEqual([]);
    expect(gen.clearReviewed("duplicate")).toBe(1); expect(gen.findDuplicates()).toHaveLength(1); expect(() => gen.setReviewed("autre", "x", true)).toThrow();
  });
  it("la comparaison donne les deux fiches, la plus remplie est gardée, et signale parents en trop et homonymes de lignée", () => {
    const a = P("Louis Moreau"), b = P("Louis Moreau", "1880", "M", { profession: "Meunier" }), ps = ["Jules Moreau", "Rose Faure", "Marc Petit"].map((n) => P(n));
    gen.addParent(ps[0], a); gen.addParent(ps[1], a); gen.addParent(ps[2], b);
    const r = gen.comparePeople(a, b); expect(r).toMatchObject({ keep: "b", parentsAfter: 3, blocked: false }); expect(r.a.parents).toHaveLength(2); expect(r.b).toMatchObject({ profession: "Meunier", photos: 0 });
    gen.addParent(b, ps[0]); expect(gen.comparePeople(a, b).blocked).toBe(true);
  });
  it("garde la valeur choisie pour chaque champ, et l'ancien nom reste comme autre nom", () => {
    const a = gen.createPerson({ given: "Louis", surname: "Moreau", birth_date: "1880", profession: "Meunier" }).id, b = gen.createPerson({ given: "Louis Jean", surname: "Moreau", birth_date: "4 mars 1881", birth_place: "Cluny" }).id;
    const p = gen.mergePeople(a, b, ["name", "birth_date", "profession", "id", "__proto__"]);
    expect(p).toMatchObject({ id: a, name: "Louis Jean Moreau", profession: "Meunier", birth_place: "Cluny" }); expect(p.birth_date).toMatch(/4 mars 1881/);
    expect(gen.listNames(a).map((n: any) => n.given)).toEqual(["Louis"]);
  });
});

describe("incohérences : comprendre et régler", () => {
  it("propose le bon parent : le conjoint de l'autre parent, d'un âge possible", () => {
    const jules = P("Jules Moreau", "1877"), marie = P("Marie Roux", "1880", "F"), louis = P("Louis Moreau", "1909"), claire = P("Claire Moreau", "1940", "F"), old = P("Odile Roux", "1700", "F");
    gen.addUnion(jules, marie); gen.addUnion(jules, old); gen.addParent(jules, louis); gen.addParent(claire, louis);
    const issue = gen.checkConsistency().find((i: any) => i.code === "parent-born-after-child"), h = gen.issueHelp(issue.personId, issue.otherId);
    expect(h.link).toEqual({ parentId: claire, childId: louis }); expect(h.instead.map((m: any) => m.name)).toEqual(["Marie Roux"]);
    gen.replaceParent({ childId: louis, oldId: claire, newId: marie }); expect(gen.checkConsistency().filter((i: any) => i.personId === louis)).toEqual([]);
    expect(() => gen.replaceParent({ childId: louis, oldId: marie, newId: louis })).toThrow(); expect(gen.issueHelp(louis).people[0].parents).toHaveLength(2);
  });
  it("signale plus de deux parents, et « c'est normal » fait taire cette alerte seulement", () => {
    const kid = P("Léa Moreau", "", "F"), ps = ["Paul Moreau", "Anne Lefèvre", "Anne Lefèvre"].map((n) => P(n)); ps.forEach((p) => gen.addParent(p, kid));
    P("Hugo Petit", "1950", "M", { death_date: "1940" });
    const all = gen.checkConsistency(), many = all.find((i: any) => i.code === "too-many-parents"); expect(many.message).toContain("Anne Lefèvre, Anne Lefèvre, Paul Moreau");
    gen.setReviewed("issue", many.ref, true); expect(gen.checkConsistency().map((i: any) => i.code)).toEqual(all.map((i: any) => i.code).filter((c: string) => c !== "too-many-parents")); expect(gen.checkConsistency({ all: true })).toHaveLength(all.length);
  });
});

describe("fiches à compléter et anniversaires", () => {
  const base = { name: "X", generation: 0, parents: [], children: [] } as any;
  it("ne demande que ce qui a un sens", () => {
    expect(profileOf({ ...base, isAlive: true, birthDate: "1980", birthYear: 1980 }, { gender: "F", photos: 1 }).missing).toEqual(["birthPlace", "parents"]);
    expect(profileOf({ ...base, birthDate: "1700", birthYear: 1700, birthPlace: "Cluny", deadEnd: true }, { gender: "M" })).toMatchObject({ value: 60, missing: ["deathDate", "deathPlace"], birth: 2, union: null, death: 0 });
    expect(profileOf({ ...base, isAlive: false, parents: ["a", "b"], birthDate: "1890", birthYear: 1890, birthPlace: "a", deathDate: "1950", deathPlace: "b", unions: [{ with: "Y", date: "1910", place: "c" }] }, { gender: "M", photos: 2 })).toMatchObject({ value: 100, missing: [], union: 2 });
    expect(profileOf(base).missing).toContain("status"); expect(isDeceased({ ...base, birthYear: 1960 }, 2026)).toBeNull(); expect(isDeceased({ ...base, birthYear: 1900 }, 2026)).toBe(true);
  });
  it("né il y a 300 ans sans décès noté : compté parmi les défunts", () => {
    P("Jules Moreau", "30 décembre 1709"); P("Nina Petit", "30 décembre 1990", "F");
    expect(gen.upcomingBirthdays({ today: new Date(2026, 11, 30) }).map((b: any) => [b.name, b.dead])).toEqual(expect.arrayContaining([["Jules Moreau", true], ["Nina Petit", false]]));
  });
  it("l'arbre connaît les mariages", () => {
    const a = P("Paul Moreau"), b = P("Anne Lefèvre", "", "F"); gen.addUnion(a, b, { start_date: "1985", place: "Cluny" });
    const m = gen.loadTreeModel().details["Paul Moreau"].unions; expect(m[0].with).toBe("Anne Lefèvre");
  });
});
