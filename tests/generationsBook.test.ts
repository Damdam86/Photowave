import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createGenerationsBook } = require("../generationsBook.cjs");

let db: any, gen: any, book: any, n = 0;
const P = (name: string, gender: string, birth: string, o: any = {}) => gen.createPerson({ name, gender, birth_date: birth, ...o });
const photo = (people: any[], rating = 0) => {
  n++;
  db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height, rating) VALUES (?, 1, ?, ?, 1500, 1000, ?)").run(n, `p${n}.jpg`, `/p${n}.jpg`, rating);
  for (const p of people) db.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?, ?, 'confirmed')").run(n, p.id);
  return n;
};
const imageOf = (id: number) => ({ src: `data:image/jpeg;base64,IMG${id}`, w: 1500, h: 1000 });
const pages = (html: string) => html.split('<section class="pg">').slice(1);
let lea: any, paul: any, anne: any, louis: any, jeanne: any;
beforeEach(() => {
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); n = 0;
  gen = createGenealogy(db); book = createGenerationsBook(gen, db, createReports(gen, db));
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'a', '/a')").run();
  lea = P("Léa Moreau", "F", "1992"); paul = P("Paul Moreau", "M", "1962"); anne = P("Anne Lefèvre", "F", "1964");
  louis = P("Louis Moreau", "M", "1932", { death_date: "2009", profession: "Vigneron" }); jeanne = P("Jeanne Roux", "F", "1935", { death_date: "2015" });
  gen.addParent(paul.id, lea.id); gen.addParent(anne.id, lea.id); gen.addParent(louis.id, paul.id); gen.addParent(jeanne.id, paul.id);
});
/** Ajoute des générations complètes au-dessus d'une personne. */
const grow = (child: any, levels: number, tag = "X") => { if (!levels) return; for (const g of ["M", "F"]) { const p = P(`Ancêtre ${tag}${g}`, g, "1850", { death_date: "1910" }); gen.addParent(p.id, child.id); grow(p, levels - 1, tag + g); } };

describe("livre « Les générations »", () => {
  it("couverture, sommaire, arbre en pages 4 et 5, un chapitre par génération, puis tableau et index", async () => {
    const b = await book.build(lea.id, { generations: 3, title: "Les Moreau", author: "Léa", imageOf });
    const p = pages(b.html);
    expect(b.stats).toMatchObject({ people: 5, generations: 3, treeAt: 4, pages: p.length });
    expect(p[0]).toContain("Les Moreau");
    expect(p[3]).toContain("Léa Moreau"); expect(p[4]).toContain("Louis Moreau");
    for (const t of ["Les parents", "Les grands-parents", "Tableau des ancêtres", "Index des noms", "Sosa-Stradonitz", "peuvent contenir des erreurs"]) expect(b.html).toContain(t);
  });
  it("le sommaire et l'index donnent la vraie page de chacun", async () => {
    grow(louis, 2); grow(jeanne, 2, "Y");
    const b = await book.build(lea.id, { generations: 5, imageOf }), p = pages(b.html);
    const text = (h: string) => h.replace(/<[^>]+>/g, "|");
    const page = Number(text(p[2]).match(/Les arrière-grands-parents\|+(\d+)\|/)![1]);
    expect(p[page - 1]).toContain("<h1><span class=\"l\">Les arrière-grands-parents");
    const index = text(p.find((x) => x.includes("Index des noms</span></h1>"))!);
    for (const [name, listed] of [["Louis Moreau", "Moreau Louis"], ["Jeanne Roux", "Roux Jeanne"], ["Ancêtre XMF", "XMF Ancêtre"]]) {
      const at = Number(index.match(new RegExp(`${listed}\\|+(\\d+)\\|`))![1]);
      expect(p[at - 1]).toMatch(new RegExp(`<h2><span class="l">${name}<`));
    }
  });
  it("une photo n'est imprimée qu'une fois, dans la famille la plus présente", async () => {
    const wedding = photo([louis, jeanne, paul], 5); photo([paul]);
    const { html } = await book.build(lea.id, { generations: 3, imageOf });
    expect(html.split(`IMG${wedding}"`).length - 1).toBe(1);
    expect(html.indexOf(`IMG${wedding}"`)).toBeGreaterThan(html.lastIndexOf("Les grands-parents</span></h1>"));
  });
  it("un gros plan utilisé comme portrait n'est pas répété en photo", async () => {
    const f = photo([louis]), g = photo([louis]);
    const { html } = await book.build(lea.id, { generations: 3, imageOf, portraitOf: (id: string) => (id === louis.id ? { src: "data:image/jpeg;base64,PORTRAIT", closeUp: f } : null) });
    expect(html).toContain("PORTRAIT"); expect(html).not.toContain(`IMG${f}"`); expect(html).toContain(`IMG${g}"`);
    const group = photo([louis, jeanne, paul]);                             // un portrait découpé dans une photo de groupe ne la retire pas
    const b = await book.build(lea.id, { generations: 3, imageOf, portraitOf: () => ({ src: "data:image/jpeg;base64,PORTRAIT", closeUp: group }) });
    expect(b.html).toContain(`IMG${group}"`);
  });
  it("descendance : titres dans le bon sens, numéros d'Aboville", async () => {
    const b = await book.build(louis.id, { mode: "descendants", generations: 3, imageOf });
    for (const t of ["Les enfants", "Les petits-enfants", "1.1.1", "Tableau des descendants", "d’Aboville".replace("’", "&#39;")]) expect(b.html).toContain(t);
    expect(b.html).not.toContain("Les grands-parents");
  });
  it("masquer les vivants : ni nom, ni portrait, ni photo", async () => {
    const f = photo([louis, paul]), g = photo([louis]);
    const asked: string[] = [];
    const b = await book.build(lea.id, { generations: 3, hideLiving: true, imageOf, portraitOf: (id: string) => { asked.push(id); return null; } });
    for (const t of ["Léa", "Paul", "Anne", `IMG${f}"`]) expect(b.html).not.toContain(t);
    expect(b.html).toContain("Louis Moreau"); expect(b.html).toContain(`IMG${g}"`); expect(b.html).toContain("Personne vivante");
    expect(asked.sort()).toEqual([louis.id, jeanne.id].sort());
    expect(JSON.stringify(book.prepare(lea.id, { generations: 3, hideLiving: true }).photos)).not.toContain(`"id":${f},`);
  });
  it("grand arbre : l'arbre s'arrête quand la place manque et le dit, tout le monde reste dans les chapitres", async () => {
    grow(louis, 4); grow(jeanne, 4, "Y");
    const b = await book.build(lea.id, { generations: 7, imageOf }), p = pages(b.html);
    expect(b.stats.people).toBe(65);
    expect(p[4]).toContain("L&#39;arbre s&#39;arrête ici");
    expect((b.html.match(/<h2>/g) || []).length).toBe(65);
  });
  it("long récit : aucun mot perdu ; texte piégé neutralisé", async () => {
    gen.updatePerson(louis.id, { notes: "souvenir ".repeat(1500) });
    gen.updatePerson(jeanne.id, { name: "<img src=x onerror=alert(1)>" });
    const b = await book.build(lea.id, { generations: 3, title: "<script>1</script>", imageOf });
    expect((b.html.match(/souvenir/g) || []).length).toBe(1500);
    expect(b.html).not.toContain("<script>"); expect(b.html).not.toContain("<img src=x"); expect(b.html).toContain("img-src data:");
  });
  it("proposition de photos : chaque famille est représentée", () => {
    for (let i = 0; i < 30; i++) photo([louis], 5);
    const a = photo([anne]);
    const p = book.prepare(lea.id, { generations: 3 });
    expect(p.photos.find((x: any) => x.id === a).selected).toBe(true);
    expect(p.photos.filter((x: any) => x.selected).length).toBeLessThan(10);
    expect(p).toMatchObject({ people: 5, without: 3 });
  });
});
