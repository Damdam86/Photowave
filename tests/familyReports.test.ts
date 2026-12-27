import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports, renderHtml } = require("../reports.cjs");
const { createFamilyReports } = require("../familyReports.cjs");

let gen: any, r: any, id: Record<string, string>;
const P = (key: string, name: string, gender: string, o = {}) => { id[key] = gen.createPerson({ name, gender, ...o }).id; };
beforeEach(() => {
  const db: any = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); id = {};
  P("louis", "Louis Moreau", "M", { birth_date: "12/06/1900", death_date: "1960" }); P("rose", "Rose Garnier", "F", { birth_date: "1905", death_date: "1980" });
  P("paul", "Paul Moreau", "M", { birth_date: "29/02/1960" }); P("anne", "Anne Lefèvre", "F", { birth_date: "03/05/1962" }); P("claire", "Claire Moreau", "F", { birth_date: "1958" });
  P("henri", "Henri Lefèvre", "M"); P("lea", "Léa Moreau", "F", { birth_date: "14/03/1992" }); P("tom", "Tom Moreau", "M", { birth_date: "1988" }); P("odile", "Odile Petit", "F");
  P("hugo", "Hugo Faure", "M", { birth_date: "1985" }); P("marc", "Marc Garnier", "M", { birth_date: "01/01/1990" }); P("nina", "Nina Garnier", "F", { birth_date: "02/02/2020" }); P("seul", "Marthe Petit", "F");
  const par = (c: string, ...p: string[]) => p.forEach((x) => gen.addParent(id[x], id[c]));
  par("paul", "louis", "rose"); par("claire", "louis", "rose"); par("anne", "henri"); par("lea", "paul", "anne"); par("tom", "paul", "odile"); par("hugo", "claire"); par("nina", "lea", "marc");
  gen.addUnion(id.paul, id.anne, { start_date: "20/07/1990" }); gen.addUnion(id.paul, id.odile, { start_date: "1986", end_date: "1989" }); gen.addUnion(id.lea, id.marc); gen.addUnion(id.louis, id.rose, { start_date: "08/09/1928" });
  r = createFamilyReports(gen, db, createReports(gen, db), { today: new Date(2026, 11, 27) });
});
const links = (doc: any) => Object.fromEntries(doc.blocks.flatMap((b: any) => b.rows || []).map((x: string[]) => [x[0], x[1]]));

describe("liens de parenté", () => {
  it("nomme chacun, y compris demi-frères et alliés, et laisse de côté les inconnus", () => {
    const l = links(r.relationships(id.lea));
    expect(l).toMatchObject({ "Paul Moreau": "père", "Louis Moreau": "grand-père", "Claire Moreau": "tante", "Hugo Faure": "cousin germain", "Tom Moreau": "demi-frère", "Nina Garnier": "fille", "Marc Garnier": "conjoint", "Odile Petit": "belle-mère" });
    expect(l["Marthe Petit"]).toBeUndefined(); expect(l["Léa Moreau"]).toBeUndefined();
    expect(links(r.relationships(id.marc))).toMatchObject({ "Paul Moreau": "beau-père", "Tom Moreau": "beau-frère", "Nina Garnier": "fille" });
    expect(links(r.relationships(id.anne))).toMatchObject({ "Marc Garnier": "gendre", "Claire Moreau": "belle-sœur" });
    expect(links(r.relationships(id.nina))["Anne Lefèvre"]).toBe("grand-mère");
  });
  it("l'autre parent d'un enfant, sans union enregistrée, est cité sans être dit conjoint", () => {
    P("jules", "Jules Roux", "M"); P("emile", "Émile Roux", "M"); gen.addParent(id.jules, id.emile); gen.addParent(id.claire, id.emile);
    expect(links(r.relationships(id.claire))["Jules Roux"]).toBe("père d'Émile Roux");
    expect(links(r.relationships(id.lea))["Jules Roux"]).toBe("père d'Émile Roux");
  });
  it("masque les vivants partout, même cités pour situer quelqu'un d'autre", () => {
    const html = renderHtml(r.relationships(id.louis, { hideLiving: true }));
    expect(html).toContain("Rose Garnier"); expect(html).not.toMatch(/Paul|Léa|Marc |1992|Anne/);
  });
});
describe("anniversaires", () => {
  const all = (o: any) => r.birthdays(o).blocks[0].months.flatMap((m: any, i: number) => m.rows.map((x: string[]) => [i + 1, ...x]));
  it("âges de l'année choisie, noces des couples unis, 29 février, dates incomplètes écartées", () => {
    const l = all({ year: 2027 });
    expect(l.find((x: any) => x[2] === "Léa Moreau")).toEqual([3, expect.stringContaining("14"), "Léa Moreau", "35 ans"]);
    expect(l.find((x: any) => x[2] === "Paul Moreau")).toEqual([2, "29", "Paul Moreau", "67 ans"]);
    expect(l.find((x: any) => x[0] === 7)[3]).toBe("37 ans de mariage");
    expect(JSON.stringify(l)).not.toMatch(/Louis|Claire|Odile/);
    expect(all({ year: 2028 }).find((x: any) => x[2] === "Paul Moreau")[1]).toMatch(/\S+.*29|29.*\S+/);
    expect(JSON.stringify(all({ year: 2027, deceased: true }))).toMatch(/né en 1900, décédé.*mariés en 1928/);
  });
});
describe("frise", () => {
  it("une barre par vie, dans l'ordre, puis les faits par décennie", () => {
    const d = r.timeline(id.lea, { scope: "all" }), bars = d.blocks[0].bars;
    expect(bars.map((b: any) => b.from)).toEqual([...bars.map((b: any) => b.from)].sort());
    expect(bars.find((b: any) => b.name === "Louis Moreau")).toMatchObject({ from: 1900, to: 1960, unions: [1928], alive: false });
    expect(bars.find((b: any) => b.root).to).toBe(2026);
    expect(d.subtitle).toMatch(/absentes : 3/);
    expect(d.blocks.find((b: any) => b.title === "Années 1990").rows.map((x: any) => x[1])).toEqual(expect.arrayContaining(["Naissance : Léa Moreau", "Mariage : Anne Lefèvre et Paul Moreau"]));
    expect(renderHtml(d)).not.toMatch(/NaN|undefined|Infinity/);
  });
  it("branche seule, vivants retirés, noms échappés, arbre vide", () => {
    expect(r.timeline(id.lea, { scope: "ancestors" }).blocks[0].bars.map((b: any) => b.name)).not.toContain("Hugo Faure");
    expect(renderHtml(r.timeline(id.lea, { scope: "all", hideLiving: true }))).not.toMatch(/Léa|Paul|Nina/);
    gen.updatePerson(id.lea, { name: "<b>x</b>" }); expect(renderHtml(r.timeline(id.lea))).not.toContain("<b>x");
    expect(r.timeline(id.seul).blocks[0].kind).toBe("text");
  });
});
