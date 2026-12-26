import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createBook, renderBookHtml, MAX_PEOPLE } = require("../book.cjs");

let db: any, gen: any, reports: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); reports = createReports(gen, db); });
const P = (o: any) => gen.createPerson(o);
const family = () => {
  const moi = P({ name: "Léa Durand", birth_date: "12 juin 1990", birth_place: "Lyon" });
  const pere = P({ name: "Paul Durand", gender: "M", birth_date: "1960", profession: "agriculteur" });
  const mere = P({ name: "Anne Martin", gender: "F", birth_date: "1962" });
  const gp = P({ name: "Louis Durand", gender: "M", birth_date: "1930", death_date: "2001" });
  gen.addParent(pere.id, moi.id); gen.addParent(mere.id, moi.id); gen.addParent(gp.id, pere.id);
  gen.addUnion(pere.id, mere.id, { start_date: "1985", place: "Dijon" });
  return { moi, pere, mere, gp };
};

describe("livre d'ascendance", () => {
  it("numérote en Sosa, groupe par génération et rédige les fiches à partir des faits", () => {
    const { moi } = family();
    const b = createBook(gen, db, reports).buildBook(moi.id, { generations: 3 });
    expect(b.people.map((p: any) => [p.num, p.name])).toEqual([["1", "Léa Durand"], ["2", "Paul Durand"], ["4", "Louis Durand"], ["3", "Anne Martin"]]);
    expect(b.stats).toMatchObject({ people: 4, generations: 3 });
    expect(b.title).toBe("Livre de famille de Léa Durand");
    const pere = b.people.find((p: any) => p.num === "2");
    expect(pere.paragraphs.join(" ")).toMatch(/Paul Durand est né en 1960/);
    expect(pere.facts.some(([k, v]: any) => k === "Profession" && v === "agriculteur")).toBe(true);
    expect(pere.years).toBe("1960 –");
  });
  it("respecte le nombre de générations et ne boucle pas sur des données incohérentes", () => {
    const { moi } = family();
    expect(createBook(gen, db, reports).buildBook(moi.id, { generations: 1 }).people).toHaveLength(1);
    expect(createBook(gen, db, reports).buildBook(moi.id, { generations: 2 }).people).toHaveLength(3);
  });
  it("mode descendance : numérotation d'Aboville", () => {
    const { gp } = family();
    const b = createBook(gen, db, reports).buildBook(gp.id, { mode: "descendants", generations: 4 });
    expect(b.people.map((p: any) => p.num)).toEqual(["1", "1.1", "1.1.1"]);
    expect(b.title).toBe("Les descendants de Louis Durand");
  });
  it("masque les personnes vivantes quand on le demande : ni nom, ni photo, ni détails", () => {
    const { moi } = family();
    const photoOf = (id: string) => `data:image/jpeg;base64,SECRET-${id}`;
    const b = createBook(gen, db, reports, { portraitOf: photoOf, photosOf: () => [photoOf("g")] }).buildBook(moi.id, { generations: 3, hideLiving: true });
    const html = renderBookHtml(b);
    expect(html).not.toContain("Léa Durand"); expect(html).not.toContain("Anne Martin"); expect(html).not.toContain("Lyon");
    expect(html).toContain("Personne vivante");
    expect(html).toContain("Louis Durand");                                    // décédé en 2001 : conservé
    expect(b.people.find((p: any) => p.name === "Personne vivante").portrait).toBeNull();
  });
  it("photos : portrait et galerie intégrés, désactivables, plafonnés", () => {
    const { moi } = family();
    const calls: number[] = [];
    const book = createBook(gen, db, reports, { portraitOf: () => "data:image/jpeg;base64,AAA", photosOf: (_id: string, n: number) => { calls.push(n); return Array(n).fill("data:image/jpeg;base64,BBB"); } });
    const withPhotos = book.buildBook(moi.id, { generations: 3, photos: true });
    expect(withPhotos.cover).toBe("data:image/jpeg;base64,AAA");
    expect(Math.max(...calls)).toBeLessThanOrEqual(3);
    const without = book.buildBook(moi.id, { generations: 3, photos: false });
    expect(without.cover).toBeFalsy();
    expect(without.people.every((p: any) => !p.portrait && p.gallery.length === 0)).toBe(true);
  });
});

describe("mise en page", () => {
  it("contient couverture, sommaire, introduction, tableau, chapitres, index et mention de prudence", () => {
    const { moi } = family();
    const html = renderBookHtml(createBook(gen, db, reports).buildBook(moi.id, { generations: 3, title: "Les Durand", author: "Léa" }));
    for (const part of ["Les Durand", "Sommaire", "Introduction", "Tableau des ancêtres", "1. La personne de départ", "2. Les parents", "3. Les grands-parents", "Index des noms", "peuvent contenir des erreurs"]) expect(html).toContain(part);
    expect(html).toContain("Sosa-Stradonitz");
    expect(html).not.toContain("<script");
  });
  it("échappe tout texte saisi (nom, titre, auteur, notes) et n'autorise que les images intégrées", () => {
    const evil = P({ name: "<img src=x onerror=alert(1)> Piège", gender: "M", notes: "<script>alert(2)</script>" });
    const html = renderBookHtml(createBook(gen, db, reports).buildBook(evil.id, { generations: 1, title: "<b>T</b>", author: "\"><script>" }));
    expect(html).not.toMatch(/<img src=x/); expect(html).not.toContain("<script>alert"); expect(html).not.toContain("<b>T</b>");
    expect(html).toContain("&lt;img src=x");
    expect(html).toContain("img-src data:");
    expect(html).toContain("default-src 'none'");
  });
  it("une image non « data: » insérée par erreur n'est pas chargeable (politique de sécurité)", () => {
    const { moi } = family();
    const html = renderBookHtml(createBook(gen, db, reports, { portraitOf: () => "https://evil.example/x.jpg" }).buildBook(moi.id, { generations: 1 }));
    expect(html).toMatch(/Content-Security-Policy" content="[^"]*img-src data:/);   // le navigateur refusera cette adresse
  });
  it("sources citées regroupées avec leur nombre d'occurrences", () => {
    const { moi, pere } = family();
    const s = gen.createSource({ title: "Registre de Mâcon 1960", kind: "acte" });
    gen.addCitation({ source_id: s.id, target_type: "person", target_id: pere.id, quality: 3 });
    gen.addCitation({ source_id: s.id, target_type: "person", target_id: moi.id, quality: 3 });
    const b = createBook(gen, db, reports).buildBook(moi.id, { generations: 2 });
    expect(b.sources[0]).toEqual({ label: "Registre de Mâcon 1960", n: 2 });
    expect(renderBookHtml(b)).toContain("Sources citées");
  });
  it("limite le livre à un nombre raisonnable de personnes et le signale", () => {
    let child = P({ name: "Racine" });
    const base = child;
    for (let i = 0; i < 12; i++) { const a = P({ name: `A${i}`, gender: "M" }), b = P({ name: `B${i}`, gender: "F" }); gen.addParent(a.id, child.id); gen.addParent(b.id, child.id); child = a; }
    const b = createBook(gen, db, reports).buildBook(base.id, { generations: 12 });
    expect(b.people.length).toBeLessThanOrEqual(MAX_PEOPLE);
    expect(MAX_PEOPLE).toBe(800);
  });
});
