import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createAlbumBook } = require("../albumBook.cjs");

let db: any, gen: any, book: any, n = 0, chosen: number[] = [];
const P = (name: string, gender: string, birth: string, o: any = {}) => gen.createPerson({ name, gender, birth_date: birth, ...o });
const photo = (date: string | null, o: any = {}) => {
  n++;
  const [y, m = 1, d = 1] = (date || "").split("-").map(Number);
  db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height, rating, is_favorite, comments, taken_date, date_text, date_source, sha256, faces_scanned) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(n, `p${n}.jpg`, `/p${n}.jpg`, o.w || 1500, o.h || 1000, o.rating || 0, o.fav ? 1 : 0, o.comment || null, date ? new Date(y, m - 1, d).getTime() : null, date && date.length === 4 ? date : null, date ? "user" : "file", o.sha || null, o.scanned ? "t" : null);
  for (const p of o.people || []) db.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?, ?, 'confirmed')").run(n, p.id);
  return n;
};
const face = (file: number, p: any, x: number, w = 0.1) => db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, quality, person_id, status, model) VALUES (?, ?, ?, 0.3, ?, 0.2, 1, 1, ?, ?, 't')").run(`f${file}-${x}`, file, x, w, p?.id || null, p ? "confirmed" : "unassigned");
const sizes = () => new Map(db.prepare("SELECT id, width, height FROM afiles").all().map((f: any) => [f.id, f]));
const imageOf = (id: number) => { const f: any = sizes().get(id); return { src: `data:image/jpeg;base64,IMG${id}`, w: f.width, h: f.height }; };
const pages = (html: string) => html.split('<section class="pg">').slice(1);
const all = { kind: "period" };
let louis: any, jeanne: any, paul: any, lea: any;
beforeEach(() => {
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); n = 0; chosen = [];
  gen = createGenealogy(db);
  book = createAlbumBook(gen, db, createReports(gen, db), { albums: () => [{ id: 7, name: "Vacances", file_count: chosen.length }], albumFiles: () => chosen.map((id) => ({ id })) });
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'a', '/a')").run();
  louis = P("Louis Moreau", "M", "1932", { death_date: "2009" }); jeanne = P("Jeanne Roux", "F", "1935", { death_date: "2015" });
  paul = P("Paul Moreau", "M", "1962"); lea = P("Léa Moreau", "F", "1992");
  gen.addParent(louis.id, paul.id); gen.addParent(jeanne.id, paul.id); gen.addParent(paul.id, lea.id);
});

describe("livre « L'album »", () => {
  it("période : bornes respectées, photos sans date écartées, sauf si l'on prend tout", () => {
    photo("1949"); const a = photo("1950"), b = photo("1959-12-31"); photo("1960"); photo(null);
    expect(book.prepare({ kind: "period", from: 1950, to: 1959 }).photos.map((p: any) => p.id)).toEqual([a, b]);
    expect(book.prepare(all)).toMatchObject({ total: 5, undated: 1 });
    expect(() => book.prepare({ kind: "period", from: 1970, to: 1960 })).toThrow();
  });
  it("album de l'application : pris en entier, sans les copies exactes ni les actes", () => {
    chosen = [photo("1970", { sha: "x" }), photo("1970", { sha: "x" }), photo("1971"), photo("1972")];
    db.prepare("INSERT INTO acts (file_id, type) VALUES (?, 'marriage')").run(chosen[3]);
    const p = book.prepare({ kind: "album", albumId: 7 });
    expect(p.title).toBe("Vacances"); expect(p.photos.map((x: any) => x.id)).toEqual([chosen[0], chosen[2]]);
    expect(p.photos.every((x: any) => x.selected)).toBe(true);
  });
  it("événement : ses photos, plus celles du même jour où l'on reconnaît les mariés", () => {
    gen.addUnion(louis.id, jeanne.id, { kind: "marriage", start_date: "20 juin 1959" });
    const events = [louis, jeanne].map((p) => gen.createEvent({ person_id: p.id, event_type: "marriage", event_date: "20 juin 1959" }).id);
    const linked = photo("1959"), other = photo("1959"), same = photo("1959-06-20", { people: [jeanne] }); photo("1959-06-21", { people: [louis] }); photo("1959-06-20", { people: [paul] });
    gen.linkEventFiles(events[0], [linked]); gen.linkEventFiles(events[1], [other]);
    const s = book.sources();
    expect(s.events).toHaveLength(1); expect(s.events[0].name).toBe("Mariage : Jeanne Roux, Louis Moreau, 20 juin 1959");
    expect(book.prepare({ kind: "event", eventId: s.events[0].id }).photos.map((p: any) => p.id).sort()).toEqual([linked, other, same].sort());
  });
  it("branche : ancêtres, descendants ou les deux", () => {
    const a = photo("1960", { people: [louis] }), b = photo("1970", { people: [paul] }), c = photo("2000", { people: [lea] }); photo("1980");
    const ids = (mode: string) => book.prepare({ kind: "branch", personId: paul.id, mode }).photos.map((p: any) => p.id);
    expect(ids("ancestors")).toEqual([a, b]); expect(ids("descendants")).toEqual([a, b, c].filter((x) => x !== a)); expect(ids("both")).toEqual([a, b, c]);
  });
  it("chaque photo est imprimée une fois, dans la page, dans l'ordre", async () => {
    for (let i = 0; i < 60; i++) photo(String(1950 + i), i % 3 ? {} : { w: 1000, h: 1500 });
    for (let i = 0; i < 7; i++) photo("1955", { w: 4000, h: 1000, comment: "Un long dimanche à la campagne ".repeat(4) });
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const b = await book.build(all, { photoIds: ids, imageOf });
    const found = [...b.html.matchAll(/IMG(\d+)" alt="" style="left:([\d.-]+)mm;top:([\d.]+)mm;width:([\d.]+)mm;height:([\d.]+)mm/g)].map((m: any) => m.slice(1).map(Number));
    expect(found.map((f) => f[0]).sort((x, y) => x - y)).toEqual(ids);
    for (const [, x, y, w, h] of found) { expect(x).toBeGreaterThanOrEqual(11.9); expect(x + w).toBeLessThan(198.1); expect(y).toBeGreaterThan(13.9); expect(y + h).toBeLessThan(276.1); expect(w).toBeGreaterThan(20); }
    expect(b.stats.photos).toBe(67);
  });
  it("chapitres par décennie, les plus petits réunis ; titres personnalisés et sommaire exact", async () => {
    for (const y of [1951, 1952, 1953, 1954, 1955, 1961, 1972, 1973, 1974, 1985, 1986, 1987, 1988, 1995]) photo(String(y)); photo(null);
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    expect(book.chapters(all, { photoIds: ids }).map((c: any) => c.name)).toEqual(["Les années 1950", "1961 – 1974", "1985 – 1995", "Sans date"]);
    const b = await book.build(all, { photoIds: ids, imageOf, titles: { "1950": "Beaune" } }), p = pages(b.html);
    const toc = p[2].replace(/<[^>]+>/g, "|"), at = Number(toc.match(/1985 – 1995\|+(\d+)\|/)![1]);
    expect(toc).toContain("Beaune"); expect(p[at - 1]).toContain("1985 – 1995</span></h1>");
  });
  it("double page : à gauche puis à droite, jamais si un visage est dans la pliure", async () => {
    for (let i = 0; i < 8; i++) photo("1960");
    const big = photo("1960", { fav: 1, w: 4000, h: 2500, scanned: 1 });
    const at = async () => { const b = await book.build(all, { imageOf }); return { b, where: pages(b.html).map((p, i) => (p.includes(`IMG${big}"`) ? i + 1 : 0)).filter(Boolean) }; };
    let r = await at();
    expect(r.b.stats.doubles).toBe(1); expect(r.where).toHaveLength(2); expect(r.where[0] % 2).toBe(0); expect(r.where[1]).toBe(r.where[0] + 1);
    face(big, null, 0.46);
    r = await at();
    expect(r.b.stats.doubles).toBe(0); expect(r.where).toHaveLength(1);
  });
  it("photo de groupe : qui est qui, et index des personnes avec leurs pages", async () => {
    const g = photo("1965", { people: [louis, jeanne, paul] }); [[jeanne, 0.1], [paul, 0.4], [louis, 0.7]].forEach(([p, x]: any) => face(g, p, x));
    const b = await book.build(all, { imageOf }), p = pages(b.html), text = (h: string) => h.replace(/<[^>]+>/g, "|");
    const page = p.findIndex((x) => x.includes(`IMG${g}"`)) + 1;
    expect(text(p[page - 1])).toMatch(/1\|+Jeanne Roux, 30 ans\|+2\|+Paul Moreau, 3 ans\|+3\|+Louis Moreau, 33 ans/);
    expect(text(p.at(-1)!)).toMatch(new RegExp(`Jeanne Roux\\|+${page}\\|`));
  });
  it("personnes vivantes enlevées avec leurs photos ; texte piégé neutralisé ; long récit entier", async () => {
    const a = photo("1960", { people: [louis], comment: "souvenir ".repeat(1200) }), z = photo("1990", { people: [louis, paul] });
    const b = await book.build(all, { hideLiving: true, title: "<script>1</script>", imageOf });
    expect(b.html).toContain(`IMG${a}"`); expect(b.html).not.toContain(`IMG${z}"`); expect(b.html).not.toContain("Paul"); expect(b.html).not.toContain("<script>");
    expect(b.html.match(/souvenir/g)).toHaveLength(1200);
  });
  it("proposition : chaque année est représentée, sans rafale du même jour", () => {
    for (let i = 0; i < 300; i++) photo("1980-07-14", { fav: 1 });
    for (let y = 1950; y < 1970; y++) photo(String(y));
    const sel = book.prepare(all).photos.filter((p: any) => p.selected);
    expect(sel.filter((p: any) => p.year === 1980)).toHaveLength(4); expect(sel).toHaveLength(24);
  });
  it("aucune photo : message clair", async () => { await expect(book.build(all, { imageOf })).rejects.toThrow("Aucune photo"); });
});
