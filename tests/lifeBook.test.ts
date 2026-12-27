import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createLifeBook } = require("../lifeBook.cjs");
const { wrap, textW, rows } = require("../bookLayout.cjs");
const { parseDate } = require("../fuzzyDate.cjs");

let db: any, gen: any, book: any, louis: any, jeanne: any, paul: any, n: number;
const image = (id: number) => ({ src: `data:image/jpeg;base64,IMG${id}`, w: 1500, h: 1000 });
const photo = (date: string | null, people: string[], o: any = {}) => {
  n++;
  const from = date ? parseDate(date).from : null;
  db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height, taken_date, date_text, date_source, comments, rating) VALUES (?, 1, ?, ?, 1500, 1000, ?, ?, ?, ?, ?)")
    .run(n, `p${n}.jpg`, `/p${n}.jpg`, from ? new Date(Math.floor(from / 10000), 0, 1).getTime() : null, date, date ? "user" : "file", o.comment ?? null, o.rating ?? 0);
  for (const p of people) db.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?, ?, 'confirmed')").run(n, p);
  return n;
};
const pages = (html: string) => html.split('<section class="pg">').slice(1);
beforeEach(() => {
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); n = 0;
  gen = createGenealogy(db); book = createLifeBook(gen, db, createReports(gen, db));
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'a', '/a')").run();
  louis = gen.createPerson({ name: "Louis Moreau", gender: "M", birth_date: "3 mars 1932", birth_place: "Beaune", death_date: "14 novembre 2009" });
  jeanne = gen.createPerson({ name: "Jeanne Roux", gender: "F", birth_date: "1935", death_date: "2015" });
  paul = gen.createPerson({ name: "Paul Moreau", gender: "M", birth_date: "2 janvier 1962" });
  gen.addParent(louis.id, paul.id); gen.addUnion(louis.id, jeanne.id, { kind: "marriage", start_date: "20 juin 1959", place: "Beaune" });
});

describe("livre « Une vie »", () => {
  it("la frise tombe toujours sur une page de gauche, face à sa page de droite, quelle que soit la longueur du récit", async () => {
    for (const len of [0, 60, 400, 900, 1500]) {
      gen.updatePerson(louis.id, { notes: "souvenir ".repeat(len) });
      const b = await book.build(louis.id, { imageOf: image });
      expect(b.stats.friezeAt % 2).toBe(0);
      const p = pages(b.html);
      expect(p[b.stats.friezeAt - 1]).toContain("1932 – 2009");
      expect(p[b.stats.friezeAt]).toContain(">2009<");
      expect((b.html.match(/souvenir/g) || []).length).toBe(len);           // aucun mot perdu d'une page à l'autre
    }
  });
  it("un mariage saisi deux fois (union et événement) ne fait qu'un moment, avec les photos de l'événement et l'âge exact", () => {
    const e = gen.createEvent({ person_id: louis.id, event_type: "marriage", event_date: "20 juin 1959" });
    const f = photo(null, []);
    gen.linkEventFiles(e.id, [f]);
    const p = book.prepare(louis.id);
    const w = p.moments.filter((m: any) => /Mariage/.test(m.label));
    expect(w).toHaveLength(1);
    expect(p.photos.find((x: any) => x.id === f)).toMatchObject({ moment: w[0].key, year: 1959, age: 27 });
    expect(p.moments.find((m: any) => /Paul/.test(m.label)).age).toBe(29);   // né en mars : pas encore 30 ans en janvier 1962
  });
  it("chaque photo retenue apparaît dans les chapitres ; celles qu'on enlève n'y sont pas", async () => {
    const ids = [1941, 1950, 1954, 1957, 1965, 1970, 1980, 1999].map((y) => photo(String(y), [louis.id]));
    const lone = photo(null, [louis.id]);
    const b = await book.build(louis.id, { photoIds: [...ids.slice(1), lone], imageOf: image });
    expect(b.stats.photos).toBe(8);
    for (const id of [...ids.slice(1), lone]) expect(b.html).toContain(`IMG${id}"`);
    expect(b.html).not.toContain(`IMG${ids[0]}"`);
    expect(b.html).toContain("Sans date");
  });
  it("photo de groupe : numéros sur les visages et « qui est qui », de gauche à droite", async () => {
    const f = photo("1959", [louis.id, jeanne.id, paul.id]);
    [[jeanne, 0.1], [paul, 0.8], [louis, 0.4]].forEach(([p, x]: any, i) => db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, person_id, status, model) VALUES (?, ?, ?, .2, .1, .2, 1, ?, 'confirmed', 't')").run(`f${i}`, f, x, p.id));
    const { html } = await book.build(louis.id, { imageOf: image });
    expect((html.match(/class="b tag"/g) || []).length).toBe(3);
    const names = ["Jeanne Roux, 24 ans", "Louis Moreau, 27 ans", "Paul Moreau"].map((t) => html.lastIndexOf(t));
    expect(names.every((i) => i > 0)).toBe(true);
    expect(html.indexOf("Jeanne Roux, 24 ans")).toBeLessThan(html.indexOf("Louis Moreau, 27 ans"));
  });
  it("masquer les vivants : ni leur nom, ni leurs photos ; et pas de livre sur une personne vivante", async () => {
    const f = photo("1970", [louis.id, paul.id]); photo("1971", [louis.id]);
    const b = await book.build(louis.id, { hideLiving: true, imageOf: image });
    expect(b.html).not.toContain("Paul"); expect(b.html).not.toContain(`IMG${f}"`);
    expect(b.html).toContain("Jeanne Roux");
    expect(() => book.prepare(paul.id, { hideLiving: true })).toThrow(/vivante/);
  });
  it("une date hors de sa vie est signalée et la photo n'est pas proposée", () => {
    const f = photo("1920", [louis.id]);
    expect(book.prepare(louis.id).photos.find((p: any) => p.id === f)).toMatchObject({ odd: true, selected: false });
  });
  it("beaucoup de moments la même année : la frise en retire, mais les chapitres les gardent tous", async () => {
    for (let i = 0; i < 14; i++) gen.createEvent({ person_id: louis.id, event_type: `Voyage numéro ${i}`, event_date: "1960" });
    const keys = book.prepare(louis.id).moments.map((m: any) => m.key);
    const b = await book.build(louis.id, { friezeKeys: keys, imageOf: image });
    expect(b.stats.friezeDropped).toBeGreaterThan(0);
    for (let i = 0; i < 14; i++) expect(b.html).toContain(`Voyage numéro ${i}<`);
  });
  it("rien de saisi, image introuvable, texte piégé : le livre se fait quand même", async () => {
    const x = gen.createPerson({ name: '<img src=x onerror="alert(1)">' });
    photo("1950", [x.id], { comment: "<script>alert(1)</script>" }); photo("1951", [x.id]);
    const b = await book.build(x.id, { imageOf: (id: number) => (id === 1 ? image(id) : null) });
    expect(b.stats).toMatchObject({ missing: 1, photos: 1, friezeAt: null });
    expect(b.html).not.toContain("<script>"); expect(b.html).not.toContain("<img src=x");
  });
});

describe("mise en page", () => {
  it("les lignes tiennent dans la largeur, même avec un mot très long", () => {
    const l = wrap(`Un ${"a".repeat(200)} texte`, 60, 11);
    expect(l.every((t: string) => textW(t, 11) <= 60)).toBe(true);
    expect(l.join("").replace(/ /g, "")).toBe(`Un${"a".repeat(200)}texte`);
    expect(wrap("un deux trois quatre cinq six", 12, 11, 2)[1]).toMatch(/…$/);
  });
  it("les rangées ne dépassent jamais la page et gardent les proportions", () => {
    for (const r of rows([1.5, 0.7, 3, 0.4, 1, 1.5].map((ratio) => ({ ratio })))) for (const c of r.cells) { expect(c.x + c.w).toBeLessThanOrEqual(170.01); expect(c.w / r.h).toBeCloseTo(c.photo.ratio); }
  });
});
