import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createTreeChart } = require("../treeChart.cjs");
const { layoutTree, spread, crossings } = require("../treeLayout.cjs");

const size = { cardW: 30, cardH: 40 };
const people = (ids: string) => ids.split(" ").map((s, i) => ({ id: s.slice(1), sex: s[0] === "m" ? "M" : "F", order: i }));
const lay = (ids: string, unions: any[], families: any[], rootId: string) => layoutTree({ ...size, people: people(ids), unions, families, rootId });
const overlaps = (cards: any[]) => cards.some((a, i) => cards.some((b, j) => j > i && a.y === b.y && Math.abs(a.x - b.x) < size.cardW - 0.01));
const at = (l: any, id: string) => l.cards.find((c: any) => c.id === id);

describe("placement", () => {
  it("garde l'ordre et les écarts en restant au plus près des positions souhaitées", () => {
    expect(spread([0, 0, 100], [0, 10, 10], [1, 1, 1])).toEqual([-5, 5, 100]);
    expect(crossings([[1, 2], [2, 1]])).toBe(1); expect(crossings([[1, 1], [2, 2], [2, 3]])).toBe(0);
  });
  it("met les conjoints côte à côte et centre les parents sur leurs enfants", () => {
    const l = lay("mP fM mA fB", [["P", "M"]], [{ parents: ["P", "M"], children: ["A", "B"] }], "P");
    expect(at(l, "P").y).toBe(at(l, "M").y); expect(at(l, "A").y).toBeGreaterThan(at(l, "P").y);
    expect((at(l, "P").x + at(l, "M").x) / 2).toBeCloseTo((at(l, "A").x + at(l, "B").x) / 2, 1);
    expect(l.crossings).toBe(0);
  });
  it("place trois conjoints sans perdre personne", () => {
    const l = lay("mH fA fB fC mx my mz", [["H", "A"], ["H", "B"], ["H", "C"]], [{ parents: ["H", "A"], children: ["x"] }, { parents: ["H", "B"], children: ["y"] }, { parents: ["H", "C"], children: ["z"] }], "H");
    expect(new Set(["H", "A", "B", "C"].map((i) => at(l, i).y)).size).toBe(1);
    expect(overlaps(l.cards)).toBe(false); expect(l.couples.filter((c: any) => c.kind === "brace")).toHaveLength(1);
  });
  it("mariage entre un oncle et sa nièce : la génération sautée est reliée, chacun une seule fois", () => {
    const l = lay("mG fH mU mS fN fT mE", [["G", "H"], ["U", "N"], ["S", "T"]], [{ parents: ["G", "H"], children: ["U", "S"] }, { parents: ["S", "T"], children: ["N"] }, { parents: ["U", "N"], children: ["E"] }], "E");
    expect(l.cards).toHaveLength(7); expect(at(l, "U").y).toBe(at(l, "N").y); expect(at(l, "S").y).toBeLessThan(at(l, "N").y); expect(overlaps(l.cards)).toBe(false);
  });
  it("supporte des données impossibles à ranger (conjoint qui est aussi un ancêtre)", () => {
    const l = lay("mA fB mC", [["A", "C"]], [{ parents: ["A"], children: ["B"] }, { parents: ["B"], children: ["C"] }], "A");
    expect(l.tangled).toBe(1); expect(l.cards).toHaveLength(3);
  });
  it("très profond et très large, sans chevauchement", () => {
    const ids: string[] = ["m0"], fam: any[] = [];
    for (let i = 1; i < 3000; i++) { ids.push(`m${i}`); fam.push({ parents: [String(i - 1)], children: [String(i)] }); }
    expect(lay(ids.join(" "), [], fam, "0").rows).toBe(3000);
    let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, list = ["mr"], fs: any[] = [], un: any[] = []; let front = ["r"], k = 0;
    while (list.length < 500) { const next: string[] = []; for (const p of front) { const q = `q${++k}`; list.push("f" + q); un.push([p, q]); const kids = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => { const c = `c${++k}`; list.push("m" + c); return c; }); fs.push({ parents: [p, q], children: kids }); next.push(...kids); } front = next; }
    const l = lay(list.join(" "), un, fs, "r");
    expect(l.crossings).toBe(0); expect(overlaps(l.cards)).toBe(false);
  });
});

describe("grand arbre", () => {
  let gen: any, chart: () => any, lea: string, louis: string;
  beforeEach(() => {
    const db: any = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db);
    const P = (name: string, gender: string, b: string, d?: string) => gen.createPerson({ name, gender, birth_date: b, ...(d ? { death_date: d } : {}) }).id;
    lea = P("Léa Moreau", "F", "1992"); const paul = P("Paul Moreau", "M", "1930", "1990"), anne = P("Anne Lefèvre", "F", "1932", "2001"); louis = P("Louis Moreau", "M", "1900", "1960");
    const claire = P("Claire Moreau", "F", "1935", "2000");
    gen.addParent(paul, lea); gen.addParent(anne, lea); gen.addParent(louis, paul); gen.addParent(louis, claire);
    chart = () => createTreeChart(gen, db, createReports(gen, db));
  });
  it("chaque forme montre les bonnes personnes", () => {
    const n = (id: string, type: string, o = {}) => chart().build(id, { type, ...o }).stats.people;
    expect([n(lea, "ancestors"), n(lea, "fan"), n(louis, "descendants"), n(lea, "whole"), n(lea, "ancestors", { generations: 2 })]).toEqual([4, 4, 5, 5, 3]);
    for (const type of ["ancestors", "descendants", "hourglass", "whole"]) for (const horizontal of [true, false]) expect(chart().build(lea, { type, horizontal }).svg).not.toMatch(/NaN|undefined|Infinity/);
    expect(chart().build(lea, { type: "fan", generations: 8 }).svg).not.toMatch(/NaN|undefined|Infinity/);
  });
  it("masque les vivants : ni nom, ni date, ni portrait", () => {
    const faces = new Map([[lea, "data:image/jpeg;base64,LEA"], [louis, "data:image/jpeg;base64,LOUIS"]]);
    const b = chart().build(lea, { hideLiving: true, faces });
    expect(b.html).toContain("LOUIS"); expect(b.html).not.toContain("base64,LEA"); expect(b.html).not.toMatch(/Léa|1992/);
    expect(chart().peopleIn(lea, { type: "ancestors", generations: 5, hideLiving: true })).not.toContain(lea);
  });
  it("tient sur le papier choisi, et découpe en feuilles qui se recouvrent", () => {
    expect(chart().build(lea, { paper: "a3" }).stats).toMatchObject({ sheets: null });
    expect(chart().build(lea, { paper: "a3" }).stats.width * chart().build(lea, { paper: "a3" }).stats.height).toBe(297 * 420);
    const t = chart().build(lea, { type: "whole", paper: "tiles" });
    expect(t.stats.sheets.n).toBe(t.html.split("<section").length - 1);
    const { sheets, whole, width } = t.stats; expect((sheets.x * (width - 30)) + 10).toBeGreaterThanOrEqual(whole[0]);
  });
  it("échappe les noms", () => {
    gen.updatePerson(lea, { name: "<script>x</script>" });
    expect(chart().build(lea, {}).html).not.toContain("<script>x");
  });
});
