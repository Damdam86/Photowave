import { describe, it, expect } from "vitest";
import { layoutPedigree } from "../src/lib/pedigree";

const mk = (spec: Record<string, string[]>) => Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, { parents: v }]));

describe("mise en page de l'ascendance horizontale", () => {
  const people = mk({ Moi: ["Papa", "Maman"], Papa: ["Papi", "Mamie"], Maman: [], Papi: ["Arr", ""], Mamie: [], Arr: [] });
  it("numérote en Sosa, place le père au-dessus de la mère et centre chacun entre ses parents", () => {
    const l = layoutPedigree(people, "Moi", 4);
    const by = Object.fromEntries(l.nodes.map((n) => [n.name, n]));
    expect([by.Moi.sosa, by.Papa.sosa, by.Maman.sosa, by.Papi.sosa, by.Mamie.sosa, by.Arr.sosa]).toEqual([1, 2, 3, 4, 5, 8]);
    expect(by.Papa.y).toBeLessThan(by.Maman.y);
    expect(by.Papa.y).toBeCloseTo((by.Papi.y + by.Mamie.y) / 2);
    expect(by.Moi.y).toBeCloseTo((by.Papa.y + by.Maman.y) / 2);
    expect(l.edges).toHaveLength(5);
  });
  it("un parent inconnu ne prend qu'une ligne, et le nombre de lignes suit les cartes réelles", () => {
    const l = layoutPedigree(people, "Moi", 4);
    expect(l.rows).toBeLessThan(2 ** 3);
    expect(l.depth).toBe(4);
  });
  it("s'arrête à la profondeur demandée et signale qu'il y a encore des ancêtres au-delà", () => {
    const l = layoutPedigree(people, "Moi", 2);
    expect(l.nodes.map((n) => n.name).sort()).toEqual(["Maman", "Moi", "Papa"]);
    expect(l.nodes.find((n) => n.name === "Papa")!.hasMore).toBe(true);
    expect(l.nodes.find((n) => n.name === "Maman")!.hasMore).toBe(false);
  });
  it("ne boucle pas sur des données circulaires et gère une racine inconnue ou sans parents", () => {
    const loop = mk({ A: ["B", ""], B: ["A", ""] });
    expect(layoutPedigree(loop, "A", 6).nodes.length).toBeLessThanOrEqual(2);
    expect(layoutPedigree(people, "Inconnu", 3).nodes).toEqual([]);
    expect(layoutPedigree(mk({ Seul: [] }), "Seul", 4)).toMatchObject({ rows: 1, depth: 1 });
  });
  it("la même personne présente par deux lignées (cousins) apparaît à chaque endroit", () => {
    const l = layoutPedigree(mk({ Moi: ["P", "M"], P: ["G", ""], M: ["G", ""], G: [] }), "Moi", 3);
    expect(l.nodes.filter((n) => n.name === "G")).toHaveLength(2);
  });
  it("reste borné sur un très grand arbre", () => {
    const spec: Record<string, string[]> = {};
    const build = (n: string, d: number) => { spec[n] = d < 12 ? [`${n}F`, `${n}M`] : []; if (d < 12) { build(`${n}F`, d + 1); build(`${n}M`, d + 1); } };
    build("R", 0);
    const t = Date.now();
    const l = layoutPedigree(mk(spec), "R", 8, 600);
    expect(l.nodes.length).toBeLessThanOrEqual(1100);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
