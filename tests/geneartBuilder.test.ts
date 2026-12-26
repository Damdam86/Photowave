import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { buildProject, possiblyLiving } = require("../geneart/projectBuilder.cjs");
const { validateProject, posterSlots } = require("../geneart/projectSpec.cjs");
const { portraitQuality } = require("../geneart/printQuality.cjs");

const YEAR = new Date().getFullYear();
let db: any, g: any, ids: Record<string, string>;

function family() {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  g = createGenealogy(db);
  const mk = (key: string, patch: object) => { ids[key] = g.createPerson(patch).id; };
  ids = {};
  mk("lea", { name: "Léa Durand", gender: "F", birth_date: "12 juin 1990", birth_place: "Lyon", notes: "NOTE SECRÈTE", profession: "Médecin" });
  mk("paul", { name: "Paul Durand", gender: "M", birth_date: "1960", notes: "autre secret" });
  mk("anne", { name: "Anne Martin", gender: "F", birth_date: "vers 1962", living: true });
  mk("louis", { name: "Louis Durand", gender: "M", birth_date: "1930", death_date: "12 mars 2015", death_place: "Paris" });
  mk("jeanne", { name: "Jeanne Petit", gender: "F", birth_date: "1932", living: false });
  mk("beau", { name: "Beau-père Adoptif", gender: "M", birth_date: "1955" });
  mk("frere", { name: "Frère Durand", gender: "M", birth_date: "1992" });
  g.addParent(ids.paul, ids.lea); g.addParent(ids.anne, ids.lea);
  g.addParent(ids.louis, ids.paul); g.addParent(ids.jeanne, ids.paul);
  g.addParent(ids.beau, ids.lea, "adoptive");           // troisième parent : ne sera pas affiché
  g.addParent(ids.paul, ids.frere); g.addParent(ids.anne, ids.frere);
  g.addUnion(ids.paul, ids.anne, { start_date: "1988" });
  g.addUnion(ids.louis, ids.jeanne, { start_date: "1958" });
}

describe("construction du projet", () => {
  beforeEach(family);

  it("n'inclut que les ancêtres réellement affichés, pas la fratrie ni un 3e parent", () => {
    const { project, summary } = buildProject(db, g, { rootId: ids.lea, generations: 3 });
    const names = project.people.map((p: any) => `${p.given} ${p.surname}`).sort();
    expect(names).toEqual(["Anne Martin", "Jeanne Petit", "Louis Durand", "Léa Durand", "Paul Durand"].sort());
    expect(summary).toMatchObject({ people: 5, slotsFilled: 5, slotsTotal: 7, generations: 3, unions: 2 });
    expect(validateProject(project).ok).toBe(true);
  });

  it("respecte le nombre de générations", () => {
    const { project, summary } = buildProject(db, g, { rootId: ids.lea, generations: 2 });
    expect(project.people).toHaveLength(3);
    expect(summary.missingAncestors).toBe(0);
  });

  it("ne transmet ni notes, ni profession, ni identifiants internes, ni lieux par défaut", () => {
    const { project } = buildProject(db, g, { rootId: ids.lea, generations: 3 });
    const json = JSON.stringify(project);
    expect(json).not.toMatch(/SECRÈTE|secret|Médecin|notes|profession/);
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);           // aucun UUID
    expect(json).not.toMatch(/Lyon|Paris/);
    expect(project.people.map((p: any) => p.id).sort()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(project.source.app).toBe("PhotoWave Nexus");
  });

  it("les lieux ne partent que sur demande, et jamais pour les vivants", () => {
    const { project } = buildProject(db, g, { rootId: ids.lea, generations: 3, includePlaces: true });
    const text = JSON.stringify(project);
    expect(text).toContain("Paris");        // Louis, décédé
    expect(text).not.toContain("Lyon");     // Léa, vivante
  });

  it("protège les personnes vivantes : année seule, initiales et dates masquées au choix", () => {
    const base = buildProject(db, g, { rootId: ids.lea, generations: 3 }).project;
    const lea = base.people.find((p: any) => p.given === "Léa");
    expect(lea.birth).toEqual({ year: 1990 });                       // « 12 juin 1990 » n'est pas transmis
    expect(lea.living).toBe(true);
    const louis = base.people.find((p: any) => p.given === "Louis");
    expect(louis.death).toMatchObject({ year: 2015, text: "12 mars 2015" });
    expect(louis.living).toBe(false);

    const initials = buildProject(db, g, { rootId: ids.lea, generations: 3, livingNames: "initials" }).project;
    expect(initials.people.find((p: any) => p.surname === "Durand" && p.birth?.year === 1990).given).toBe("L.");
    expect(initials.people.find((p: any) => p.given === "Louis")).toBeTruthy();   // les défunts gardent leur prénom

    const hidden = buildProject(db, g, { rootId: ids.lea, generations: 3, livingDates: false });
    expect(hidden.project.people.find((p: any) => p.given === "Léa").birth).toBeUndefined();
    expect(hidden.project.unions.every((u: any) => u.year !== 1988)).toBe(true);
  });

  it("la mise en case donne la même affiche que ce qu'on a choisi", () => {
    const { project } = buildProject(db, g, { rootId: ids.lea, generations: 3 });
    const slots = posterSlots(project);
    expect(slots.people.slice(0, 5).map((p: any) => p.first)).toEqual(["Léa", "Paul", "Anne", "Louis", "Jeanne"]);
    expect(slots.people[3]).toMatchObject({ birth: "1930", death: "2015" });
  });

  it("signale les manques et les personnes vivantes", () => {
    const r = buildProject(db, g, { rootId: ids.lea, generations: 4 });
    expect(r.summary.missingAncestors).toBeGreaterThan(0);
    expect(r.warnings.join(" ")).toMatch(/manquant/);
    expect(r.warnings.join(" ")).toMatch(/vivante/);
    const alone = buildProject(db, g, { rootId: ids.frere, generations: 1 + 1 });
    expect(alone.project.people.length).toBe(3);
    const orphan = buildProject(db, g, { rootId: ids.beau });
    expect(orphan.warnings.join(" ")).toMatch(/aucun parent connu/);
    expect(orphan.project.parents).toBeUndefined();
  });

  it("personne de départ inconnue : erreur claire", () => {
    expect(() => buildProject(db, g, { rootId: "inconnu" })).toThrow(/introuvable/);
  });

  it("choisit le meilleur portrait confirmé de chaque personne", () => {
    db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'x', '/x')").run();
    db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height) VALUES (1, 1, 'a.jpg', '/x/a.jpg', 4000, 3000), (2, 1, 'b.jpg', '/x/b.jpg', 1000, 800)").run();
    const face = (id: string, file: number, person: string, w: number, q: number, status = "confirmed") =>
      db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, quality, person_id, status, model) VALUES (?,?,?,?,?,?,?,?,?,?, 'm')").run(id, file, 0.2, 0.2, w, w, 0.9, q, person, status);
    face("f-bad", 2, ids.lea, 0.1, 0.4);
    face("f-good", 1, ids.lea, 0.1, 0.9);
    face("f-unconfirmed", 1, ids.paul, 0.2, 0.99, "suggested");
    const withPortraits = buildProject(db, g, { rootId: ids.lea, generations: 3, withPortraits: true });
    expect(withPortraits.portraitPlan).toHaveLength(1);
    expect(withPortraits.portraitPlan[0].face.id).toBe("f-good");
    expect(withPortraits.portraitPlan[0].sourcePx).toBe(400);
    expect(withPortraits.portraitPlan[0].quality.level).toBe("good");
    expect(buildProject(db, g, { rootId: ids.lea, generations: 3 }).portraitPlan).toEqual([]);
  });
});

describe("personnes vivantes", () => {
  const p = (extra: object) => ({ living: null, death_date: null, birth_from: null, ...extra });
  it("règles", () => {
    expect(possiblyLiving(p({ living: 1 }))).toBe(true);
    expect(possiblyLiving(p({ living: 0, birth_from: (YEAR - 5) * 10000 + 101 }))).toBe(false);
    expect(possiblyLiving(p({ death_date: "1990" }))).toBe(false);
    expect(possiblyLiving(p({ birth_from: (YEAR - 40) * 10000 + 101 }))).toBe(true);
    expect(possiblyLiving(p({ birth_from: (YEAR - 150) * 10000 + 101 }))).toBe(false);
    expect(possiblyLiving(p({}))).toBe(false);   // aucune information : non signalée comme vivante
  });
});

describe("qualité d'impression", () => {
  it("résolution effective à 4 cm", () => {
    expect(portraitQuality(512, 40)).toEqual({ dpi: 325, level: "good" });
    expect(portraitQuality(300, 40)).toMatchObject({ level: "ok" });
    expect(portraitQuality(120, 40).level).toBe("low");
  });
});
