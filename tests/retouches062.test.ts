import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { assignSosa } from "../src/lib/generations";
import { layoutPedigree } from "../src/lib/pedigree";
import { clampView, fitView, zoomAt } from "../src/lib/panZoom";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs"), createGenealogy = require("../genealogy.cjs"), E = require("../photoEdit.cjs");
const { copyPhotoInfo, reframePhoto, bringBack } = require("../photoCopy.cjs"), { withoutLoops } = require("../familyLoops.cjs"), { createTreeChart } = require("../treeChart.cjs");
const { NOT_ACT } = require("../acts.cjs");
const fresh = () => { const db: any = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); db.exec("INSERT INTO albums(id,name,path) VALUES(1,'a','/a')"); return db; };
const file = (db: any, n: string) => Number(db.prepare("INSERT INTO afiles(album_id,name,path) VALUES(1,?,?)").run(n, `/a/${n}`).lastInsertRowid);
const W = 300, H = 200, crop = (x: number, w: number, angle = 0) => E.cleanEdits({ angle, crop: { x, y: 0, w, h: 1 } });

describe("boucles dans la filiation", () => {
  const year = (y: Record<string, number>) => (id: string) => y[id] ?? null;
  const row = (s: string) => ({ parent_id: s[0], child_id: s[1] });
  it("ne touche à rien sans boucle, et ignore le lien le moins vraisemblable sinon", () => {
    const fine = ["ab", "bc", "ac"].map(row); expect(withoutLoops(fine, year({}))).toEqual({ rows: fine, cut: [] });
    for (const order of [["ab", "ba", "bc"], ["ba", "bc", "ab"]]) expect(withoutLoops(order.map(row), year({ a: 1909, b: 1940 })).cut).toEqual([row("ba")]);
    expect(withoutLoops(["ab", "bc", "ca", "cd"].map(row), year({})).cut).toHaveLength(1);
    expect(withoutLoops(["ab", "bc", "ca"].map(row), year({ a: 1850, b: 1880, c: 1910 })).cut).toEqual([row("ca")]);
    expect(withoutLoops([row("aa")], year({})).cut).toEqual([row("aa")]);
  });
  it("un très grand arbre reste rapide", () => {
    const rows: any[] = []; for (let i = 1; i < 60000; i++) rows.push({ parent_id: i >> 1, child_id: i }); rows.push({ parent_id: 59999, child_id: 1 });
    const t = Date.now(); expect(withoutLoops(rows, () => null).cut).toHaveLength(1); expect(Date.now() - t).toBeLessThan(3000);
  });
  it("l'arbre à imprimer garde le bon nombre de générations, et le contrôle signale la boucle", () => {
    const db = fresh(), gen = createGenealogy(db), P = (name: string, y: string, g = "M") => gen.createPerson({ name, birth_date: y, gender: g }).id;
    const lea = P("Léa Moreau", "1986", "F"), paul = P("Paul Moreau", "1961"), louis = P("Louis Moreau", "1938"), jules = P("Jules Moreau", "1909"), rose = P("Rose Moreau", "1940", "F");
    for (const [p, c] of [[paul, lea], [louis, paul], [jules, louis], [jules, rose]]) gen.addParent(p, c);
    db.prepare("INSERT INTO parent_child(parent_id, child_id, kind) VALUES (?,?,'biological')").run(rose, jules);
    const chart = createTreeChart(gen, db, { isLiving: () => false });
    for (let g = 2; g <= 8; g++) { const s = chart.build(lea, { generations: g }).stats; expect(s.generations).toBe(Math.min(g, 4)); expect(s.loops).toEqual(g >= 4 ? [{ parent: "Rose Moreau", child: "Jules Moreau" }] : []); }
    expect(gen.checkConsistency().filter((i: any) => i.code === "family-loop")).toMatchObject([{ personId: jules, otherId: rose, severity: "error" }]);
  });
  it("la numérotation Sosa s'arrête malgré une boucle, et un ancêtre présent deux fois garde son plus petit numéro", () => {
    const p: any = { lea: { parents: ["paul", "anne"] }, paul: { parents: ["louis"] }, anne: { parents: ["louis"] }, louis: { parents: ["jules"] }, jules: { parents: ["lea"] } };
    assignSosa(p, "lea"); expect(Object.fromEntries(Object.entries(p).map(([k, v]: any) => [k, v.sosaTafel]))).toEqual({ lea: 1, paul: 2, anne: 3, louis: 4, jules: 8 });
  });
  it("père 2n et mère 2n + 1, quel que soit l'ordre d'enregistrement", () => {
    const p: any = { lea: { parents: ["anne", "paul"] }, paul: { parents: ["rose"], gender: "M" }, anne: { parents: [], gender: "F" }, rose: { parents: [], gender: "F" } };
    assignSosa(p, "lea"); expect([p.paul.sosaTafel, p.anne.sosaTafel, p.rose.sosaTafel]).toEqual([2, 3, 5]);
    expect(layoutPedigree(p, "lea", 4).nodes.map((n) => `${n.name}${n.sosa}`).sort()).toEqual(["anne3", "lea1", "paul2", "rose5"]);
  });
  it("l'arbre de l'application connaît le sexe de chacun", () => {
    const gen = createGenealogy(fresh()), a = gen.createPerson({ name: "Anne Lefèvre", gender: "F" }).id, b = gen.createPerson({ name: "Léa Moreau" }).id; gen.addParent(a, b);
    expect(gen.loadTreeModel().details["Anne Lefèvre"].gender).toBe("F"); expect(gen.loadTreeModel().details["Léa Moreau"].gender).toBeUndefined();
  });
  it("refuse la fusion de deux homonymes dont l'un descend de l'autre, sans rien changer", () => {
    const db = fresh(), gen = createGenealogy(db), [a, b, c] = ["Rose Garnier", "Marc Garnier", "Rose Garnier"].map((name) => gen.createPerson({ name }).id);
    gen.addParent(a, b); gen.addParent(b, c); const all = () => db.prepare("SELECT (SELECT COUNT(*) FROM people) p, (SELECT COUNT(*) FROM parent_child) l").get(), before = all();
    expect(() => gen.mergePeople(a, c)).toThrow(/homonymes/); expect(() => gen.mergePeople(c, a)).toThrow(/homonymes/); expect(all()).toEqual(before);
    const d = gen.createPerson({ name: "Marc Garnier" }).id; gen.addParent(a, d); gen.mergePeople(b, d); expect(all()).toEqual(before);
  });
});

describe("une photo retouchée remplace l'original", () => {
  const shown = (db: any) => db.prepare(`SELECT f.name FROM afiles f WHERE ${NOT_ACT} ORDER BY 1`).pluck().all();
  const setup = () => {
    const db = fresh(), a = file(db, "a.jpg"), b = file(db, "b.jpg");
    for (const p of ["louis", "rose"]) { db.prepare("INSERT INTO people(id,name) VALUES(?,?)").run(p, p); db.prepare("INSERT INTO media_people(file_id,person_id,status) VALUES(?,?,'confirmed')").run(a, p); }
    db.prepare("INSERT INTO faces(id,file_id,x,y,w,h,score,person_id,status,model) VALUES('f1',?,.1,.1,.1,.1,1,'louis','confirmed','t'),('f2',?,.8,.1,.1,.1,1,'rose','confirmed','t')").run(a, a);
    db.exec(`INSERT INTO valbums(id,name) VALUES(1,'Noces'); INSERT INTO valb_files(album_id,file_id) VALUES(1,${a})`);
    return { db, a, b };
  };
  const people = (db: any, id: number) => db.prepare("SELECT person_id FROM media_people WHERE file_id=? AND status='confirmed' ORDER BY 1").pluck().all(id);
  it("une seule visible, dans l'album aussi ; les deux si quelqu'un a été coupé ; l'original revient si la copie disparaît", () => {
    const { db, a, b } = setup(); expect(shown(db)).toEqual(["a.jpg", "b.jpg"]);
    copyPhotoInfo(db, a, b, { move: (x: any) => x }); expect(shown(db)).toEqual(["b.jpg"]);
    expect(db.prepare("SELECT file_id FROM valb_files ORDER BY 1").pluck().all()).toEqual([a, b]);
    db.prepare("DELETE FROM media_people WHERE file_id=? AND person_id='rose'").run(b); expect(shown(db)).toEqual(["a.jpg", "b.jpg"]);
    db.prepare("DELETE FROM afiles WHERE id=?").run(b); expect(shown(db)).toEqual(["a.jpg"]);
  });
  it("reprendre le cadre : les visages suivent, une personne coupée puis recadrée revient", () => {
    const { db, a, b } = setup(), one = crop(0, 0.5), two = crop(0, 1, 2);
    copyPhotoInfo(db, a, b, { move: (x: any) => E.moveBox(x, W, H, one) }); expect(people(db, b)).toEqual(["louis"]);
    reframePhoto(db, b, { move: (x: any) => E.moveBox(E.unmoveBox(x, W, H, one), W, H, two), back: { from: a, wasOut: (x: any) => !E.moveBox(x, W, H, one), move: (x: any) => E.moveBox(x, W, H, two) } });
    expect(people(db, b)).toEqual(["louis", "rose"]);
    const want = E.moveBox({ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, W, H, two), got = db.prepare("SELECT x,y,w,h FROM faces WHERE file_id=? AND person_id='louis'").get(b);
    for (const k of ["x", "y", "w", "h"]) expect(got[k]).toBeCloseTo(want[k], 6);
    reframePhoto(db, b, { move: (x: any) => E.moveBox(x, W, H, crop(0.5, 0.5)) }); expect(people(db, b)).toEqual(["rose"]); expect(people(db, a)).toEqual(["louis", "rose"]);
  });
  it("revenir à l'original garde ce qui a été noté depuis", () => {
    const { db, a, b } = setup(); copyPhotoInfo(db, a, b, { move: (x: any) => x });
    db.exec("INSERT INTO people(id,name) VALUES('paul','paul')"); db.prepare("INSERT INTO media_people(file_id,person_id,status) VALUES(?,'paul','confirmed')").run(b); db.prepare("UPDATE afiles SET comments='Noces', rating=4 WHERE id=?").run(b);
    bringBack(db, b, a); db.prepare("DELETE FROM afiles WHERE id=?").run(b);
    expect(people(db, a)).toEqual(["louis", "paul", "rose"]); expect(db.prepare("SELECT comments, rating FROM afiles WHERE id=?").get(a)).toEqual({ comments: "Noces", rating: 4 }); expect(shown(db)).toEqual(["a.jpg"]);
  });
  it("mise à jour : les copies d'avant remplacent leur original, jusqu'au bout de la chaîne, et restent dans l'album", () => {
    const { db, a, b } = setup(), c = file(db, "c.jpg"); copyPhotoInfo(db, a, b, { move: (x: any) => x }); copyPhotoInfo(db, b, c, { move: (x: any) => x });
    db.prepare("DELETE FROM valb_files WHERE file_id IN (?,?)").run(b, c); db.pragma("user_version = 14"); migrate(db);
    expect(shown(db)).toEqual(["c.jpg"]); expect(db.prepare("SELECT 1 FROM valb_files WHERE file_id=?").get(c)).toBeTruthy(); expect(db.prepare("SELECT total FROM albums").pluck().get()).toBe(1);
  });
});

describe("zoom et déplacement", () => {
  const win = { w: 800, h: 500 }, art = { width: 3280, height: 889 };
  it("montre tout au départ, garde le point visé sous la souris, et ne sort jamais dans le vide", () => {
    let v = fitView(win, art); expect(art.width * v.k).toBeCloseTo(800); const at = { x: 600, y: 250 }, under = () => (at.x - v.x) / v.k, x0 = under();
    v = zoomAt(v, 8, at, win, art, 6); expect(under()).toBeCloseTo(x0, 6);
    for (const [x, y] of [[1e5, 1e5], [-1e5, -1e5]]) { const c = clampView({ ...v, x, y }, win, art); expect(c.x).toBeLessThanOrEqual(0); expect(c.x + art.width * c.k).toBeGreaterThanOrEqual(win.w - 1e-6); }
    expect(zoomAt(v, 1e-9, at, win, art, 6)).toEqual(fitView(win, art)); expect(zoomAt(v, 1e9, at, win, art, 6).k).toBe(6);
  });
});
