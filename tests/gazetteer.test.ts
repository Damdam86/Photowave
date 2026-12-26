import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import zlib from "zlib";
import path from "path";

const require = createRequire(import.meta.url);
const { createGazetteer, norm } = require("../gazetteer.cjs");
const g = createGazetteer();
const labels = (q: string, known: string[] = []) => g.suggest(q, { known }).map((r: any) => r.label);

describe("liste officielle des communes embarquée", () => {
  it("contient la liste complète (≈ 35 000 communes actuelles + anciennes communes), avec sa source", () => {
    expect(g.size()).toBeGreaterThan(37000);
    expect(g.source()).toMatch(/Licence Ouverte/);
    const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "..", "data", "communes.json.gz"))).toString());
    expect(raw.rows.filter((r: any[]) => r[4] === 0).length).toBeGreaterThan(34000);
    expect(raw.rows.some((r: any[]) => r[4] === 1)).toBe(true);        // anciennes communes (communes déléguées)
  });
  it("suggère sans tenir compte des accents, majuscules, tirets ni de « St »", () => {
    expect(labels("macon")[0]).toBe("Mâcon, Saône-et-Loire, France");
    expect(labels("MÂCON")[0]).toBe("Mâcon, Saône-et-Loire, France");
    expect(labels("st denis")).toEqual(expect.arrayContaining(["Saint-Denis, Seine-Saint-Denis, France", "Saint-Denis, La Réunion, France"]));
    expect(norm("Saint-Étienne-du-Rouvray")).toBe("saint etienne du rouvray");
  });
  it("filtre par département (avec virgule, sans virgule, par numéro) et par code postal", () => {
    expect(labels("cluny, saône")[0]).toBe("Cluny, Saône-et-Loire, France");
    expect(labels("cluny saône")[0]).toBe("Cluny, Saône-et-Loire, France");
    expect(labels("saint denis, 93")[0]).toBe("Saint-Denis, Seine-Saint-Denis, France");
    expect(labels("71000")).toContain("Mâcon, Saône-et-Loire, France");
  });
  it("propose d'abord les lieux déjà dans l'arbre, tels qu'écrits, sans doublon", () => {
    const r = g.suggest("mâc", { known: ["Mâcon, Saône-et-Loire, France", "Macon, Géorgie, États-Unis"] });
    expect(r[0]).toMatchObject({ label: "Mâcon, Saône-et-Loire, France", source: "arbre" });
    expect(r[1]).toMatchObject({ label: "Macon, Géorgie, États-Unis", source: "arbre" });
    expect(r.filter((x: any) => x.label === "Mâcon, Saône-et-Loire, France")).toHaveLength(1);
  });
  it("retrouve les anciennes communes fusionnées, avec la commune actuelle en indication", () => {
    const r = g.suggest("arbignieu");
    expect(r[0].hint).toMatch(/ancienne commune/);
  });
  it("propose départements et pays, et reste vide pour du n'importe quoi ou un texte trop court", () => {
    expect(labels("algér")).toContain("Algérie");
    expect(labels("saône-et")).toContain("Saône-et-Loire, France");
    expect(labels("zzzzzz")).toEqual([]);
    expect(labels("a")).toEqual([]);
    expect(labels("")).toEqual([]);
  });
  it("résiste aux entrées bizarres (caractères spéciaux, très long) et reste rapide", () => {
    expect(() => g.suggest("%'; DROP TABLE people;--")).not.toThrow();
    expect(() => g.suggest("(".repeat(500))).not.toThrow();
    const t = Date.now(); for (let i = 0; i < 20; i++) g.suggest("sain"); expect(Date.now() - t).toBeLessThan(1500);
  });
});
