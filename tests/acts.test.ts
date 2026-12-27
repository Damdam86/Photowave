import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createRenamer } = require("../photoRename.cjs");
const { createActs, whereFor, LOOSE } = require("../acts.cjs");

let db: any, gen: any, acts: any, ren: any, dir: string, album: number;
const file = (name: string) => {
  const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, name);
  return Number(db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source, file_type) VALUES (?,?,?,5,1,'exif',?)").run(album, path.basename(name), p, path.extname(name).slice(1)).lastInsertRowid);
};
const person = (name: string, extra = {}) => gen.createPerson({ name, ...extra }).id as string;
const ids = (mode: string) => db.prepare(`SELECT id FROM afiles f WHERE ${whereFor(mode)} ORDER BY id`).all().map((r: any) => r.id);
const nom = (id: number) => ren.plan({ fileIds: [id] }).items[0];
const docs = (p: string) => gen.listDocuments("person", p).map((d: any) => d.label);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-actes-"));
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
  gen = createGenealogy(db); acts = createActs(db, gen); ren = createRenamer(db, { acts });
  album = Number(db.prepare("INSERT INTO albums (name, path) VALUES ('x', ?)").run(dir).lastInsertRowid);
});
afterEach(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("actes parmi les photos", () => {
  it("un acte mis de côté quitte les photos, puis y revient, sans que le fichier bouge", () => {
    const a = file("ixw1.jpg"), b = file("plage.jpg");
    expect(acts.setAside([a])).toBe(1);
    expect([ids("photos"), ids("acts"), ids("todo"), ids("all")]).toEqual([[b], [a], [a], [a, b]]);
    expect(db.prepare("SELECT total FROM albums").get().total).toBe(1);
    expect(nom(a)).toMatchObject({ status: "incomplete", missing: ["date", "act-type"] });
    acts.remove([a]);
    expect(ids("photos")).toEqual([a, b]);
    expect(fs.readdirSync(dir).sort()).toEqual(["ixw1.jpg", "plage.jpg"]);
  });
  it("mariage : joint aux époux et au témoin, relie le couple, et le nom ne cite que les époux", () => {
    const f = file("scan 12.jpg"), paul = person("Paul Moreau"), anne = person("Anne Lefèvre"), zoe = person("Zoé Martin");
    acts.save({ fileIds: [f], type: "marriage", date: "15 juin 1968", place: "Lyon, Rhône", people: [paul, anne], others: [{ id: zoe, role: "témoin" }] });
    expect(nom(f).to).toBe("1968-06-15 - Acte de mariage - Lyon - Paul Moreau et Anne Lefèvre.jpg");
    expect([docs(paul), docs(anne), docs(zoe)]).toEqual([["Acte de mariage"], ["Acte de mariage"], ["Acte de mariage (témoin)"]]);
    expect(db.prepare("SELECT start_date, a_id IN (?, ?) ok FROM unions").all(paul, anne)).toEqual([{ start_date: "15 juin 1968", ok: 1 }]);
    expect(acts.counts()).toMatchObject({ acts: 1, todo: 0 });
  });
  it("sans date ni lieu saisis, reprend ceux de l'arbre ; ne remplace jamais ce que l'arbre sait déjà", () => {
    const f = file("a.png"), g = file("b.png"), anne = person("Anne Lefèvre", { birth_date: "vers 1941", birth_place: "Dijon" });
    acts.save({ fileIds: [f], type: "birth", people: [anne] });
    expect(nom(f).to).toBe("1941 (vers) - Acte de naissance - Dijon - Anne Lefèvre.png");
    acts.save({ fileIds: [g], type: "birth", date: "3 mars 1941", place: "Beaune", people: [anne] });
    expect(gen.getPerson(anne).birth_date).toBe("vers 1941");
    expect(nom(g).to).toBe("1941-03-03 - Acte de naissance - Beaune - Anne Lefèvre.png");
    const paul = person("Paul Moreau");
    acts.save({ fileIds: [g], type: "death", date: "1990", people: [paul], complete: false });
    expect(gen.getPerson(paul).death_date).toBeFalsy();
    expect(docs(anne)).toEqual(["Acte de naissance"]);          // la correction retire l'ancienne pièce jointe
  });
  it("plusieurs pages : numérotées ; autre document : son titre", async () => {
    const pages = [file("p1.jpg"), file("p2.jpg")], anne = person("Anne Lefèvre");
    acts.save({ fileIds: pages, type: "other", title: "Carte d'identité", date: "1960", people: [anne] });
    const p = ren.plan({ fileIds: pages });
    expect(p.items.map((i: any) => i.to)).toEqual(["1960 - Carte d'identité - Anne Lefèvre.jpg", "1960 - Carte d'identité - Anne Lefèvre (2).jpg"]);
    const r = await ren.apply({ items: p.items.map((i: any) => ({ id: i.id, to: i.to })) });
    expect(r.errors).toEqual([]);
    expect(gen.listDocuments("person", anne).every((d: any) => !d.missing)).toBe(true);   // la fiche suit le renommage
  });
  it("propose d'après le nom, le dossier ou une pièce jointe ; un refus n'est pas reproposé", () => {
    const a = file("Actes/ixw1.jpg"), b = file("décès papi.jpg"), c = file("plage.jpg"), d = file("Capture d'écran 3.png"), e = file("joint.jpg");
    gen.addDocuments("person", person("Anne Lefèvre"), [path.join(dir, "joint.jpg")]);
    expect(ids("suggest")).toEqual([a, b, d, e]);
    acts.remove([b]); acts.setAside([a]);
    expect(ids("suggest")).toEqual([d, e]);
    expect(ids("photos")).toContain(c);
  });
  it("retirer un acte ne retire pas un document joint à la main", () => {
    const f = file("a.jpg"), anne = person("Anne Lefèvre");
    gen.addDocuments("person", anne, [path.join(dir, "a.jpg")]);
    acts.save({ fileIds: [f], type: "birth", people: [anne] });
    acts.remove([f]);
    expect(docs(anne)).toEqual(["a.jpg"]);
  });
  it("refuse type inconnu, date illisible, personne inconnue, sans rien enregistrer", () => {
    const f = file("a.jpg"), anne = person("Anne Lefèvre");
    expect(() => acts.save({ fileIds: [f], type: "constructor", people: [anne] })).toThrow();
    expect(() => acts.save({ fileIds: [f], type: "birth", date: "blabla", people: [anne] })).toThrow();
    expect(() => acts.save({ fileIds: [f], type: "birth", people: ["nope"] })).toThrow();
    expect(acts.counts().acts).toBe(0);
  });
  it("la fusion de deux fiches garde l'acte et ses pièces jointes", () => {
    const f = file("a.jpg"), a = person("Anne Lefèvre"), b = person("Anne Lefevre");
    acts.save({ fileIds: [f], type: "birth", date: "1941", people: [b] });
    gen.mergePeople(a, b);
    expect(acts.get(f).people.map((p: any) => p.id)).toEqual([a]);
    expect(docs(a)).toEqual(["Acte de naissance"]);
  });
  it("un PDF n'est jamais une photo : proposé, puis classé et nommé comme un acte, ou ignoré", () => {
    const pdf = file("ixw7.pdf"), photo = file("plage.jpg"), anne = person("Anne Lefèvre");
    expect([ids("photos"), ids("suggest"), ids("all")]).toEqual([[photo], [pdf], [photo]]);
    expect(ren.plan({ fileIds: null }).items.map((i: any) => i.id)).toEqual([photo]);
    acts.save({ fileIds: [pdf], type: "birth", date: "1941", people: [anne] });
    expect([ids("photos"), ids("suggest"), ids("acts")]).toEqual([[photo], [], [pdf]]);
    expect(nom(pdf).to).toBe("1941 - Acte de naissance - Anne Lefèvre.pdf");
    acts.remove([pdf]);
    expect([ids("photos"), ids("suggest"), ids("all")]).toEqual([[photo], [], [photo]]);
  });
  it("un document ajouté seul ressort de la bibliothèque quand on le retire, sans toucher au fichier", () => {
    const f = file("hors-dossier.pdf");
    db.prepare("UPDATE afiles SET album_id = ? WHERE id = ?").run(db.prepare("INSERT INTO albums (name, path) VALUES ('Documents', ?)").run(LOOSE).lastInsertRowid, f);
    acts.setAside([f]);
    expect(ids("acts")).toEqual([f]);
    acts.remove([f]);
    expect(db.prepare("SELECT COUNT(*) n FROM afiles").get().n).toBe(0);
    expect(fs.existsSync(path.join(dir, "hors-dossier.pdf"))).toBe(true);
  });
  it("retrouve un acte par personne, témoin, type, lieu ou date, sans accents ni majuscules, trié par date d'acte", () => {
    const [a, b, c, d] = ["ixw1.jpg", "ixw2.pdf", "ixw3.jpg", "ixw4.jpg"].map(file);
    const paul = person("Paul Moreau"), anne = person("Anne Lefèvre", { birth_date: "vers 1941" }), zoe = person("Zoé Martin");
    acts.save({ fileIds: [a], type: "marriage", date: "15 juin 1968", place: "Lyon", people: [paul, anne], others: [{ id: zoe, role: "témoin" }] });
    acts.save({ fileIds: [b], type: "birth", people: [anne] });
    acts.save({ fileIds: [c], type: "death", date: "avant 1900", people: [zoe] });
    acts.setAside([d]);
    const q = (o: any) => acts.find(o).map((x: any) => x.id);
    expect(q({})).toEqual([c, b, a, d]);
    expect(q({ query: "lefevre" })).toEqual([b, a]);
    expect(q({ query: "mariage MOREAU" })).toEqual([a]);
    expect(q({ query: "temoin" })).toEqual([a]);
    expect(q({ query: "lyon" })).toEqual([a]);
    expect(q({ query: "introuvable" })).toEqual([]);
    expect(q({ type: "birth" })).toEqual([b]);
    expect(q({ people: ["Zoé Martin"] })).toEqual([c, a]);
    expect(q({ from: 19680101, to: 19681231 })).toEqual([a]);
    expect(q({ sort: "name" })).toEqual([a, b, c, d]);
    expect(acts.find({ type: "birth" })[0].date).toBe("vers 1941");
    expect(acts.counts()).toMatchObject({ years: [1899, 1941, 1968], people: ["Anne Lefèvre", "Paul Moreau", "Zoé Martin"] });
  });
  it("l'acte dit qui a une fiche à ouvrir, et une pièce jointe sait de quel acte elle vient", () => {
    const f = file("a.jpg"), paul = person("Paul Moreau"), anne = person("Anne Lefèvre"), zoe = person("Zoé Martin");
    acts.save({ fileIds: [f], type: "marriage", people: [paul, anne], others: [{ id: zoe, role: "témoin" }] });
    const act = acts.get(f);
    expect(act.people.map((p: any) => [p.linked, p.acts])).toEqual([[true, 1], [true, 1]]);
    expect(act.others.map((p: any) => [p.name, p.role, p.linked])).toEqual([["Zoé Martin", "témoin", false]]);
    gen.addDocuments("person", paul, [file("autre.pdf") && path.join(dir, "autre.pdf")]);
    expect(gen.listDocuments("person", paul).map((x: any) => x.actFileId)).toEqual([f, null]);
  });
});
