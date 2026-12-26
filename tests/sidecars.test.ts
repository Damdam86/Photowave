import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const xmp = require("../xmp.cjs");
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const createSidecarSync = require("../sidecarSync.cjs");
const { createHasher } = require("../hashing.cjs");

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-xmp-")); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const data = {
  name: "IMG_1.jpg", width: 4000, height: 3000, rating: 4, favorite: true, comments: 'Noël "chez" Mamie <3 & co',
  tags: ["famille", "Noël 1998", "a&b"],
  people: [{ id: "11111111-1111-1111-1111-111111111111", name: "Jeanne Martin" }, { id: "22222222-2222-2222-2222-222222222222", name: "Papa" }],
  regions: [{ person: "Jeanne Martin", x: 10, y: 20, width: 20, height: 30 }],
};

describe("format XMP", () => {
  it("écrit puis relit sans perte, caractères spéciaux compris", () => {
    const info = xmp.parseSidecar(xmp.buildSidecar(data));
    expect(info).toMatchObject({ managed: true, source: "IMG_1.jpg", rating: 4, favorite: true, comments: data.comments });
    expect(info.tags).toEqual(data.tags);
    expect(info.people).toEqual(data.people);
  });

  it("zones de visages au standard MWG (centre normalisé)", () => {
    const x = xmp.buildSidecar(data);
    expect(x).toContain('mwg-rs:Name="Jeanne Martin"');
    expect(x).toContain('stArea:x="0.200000" stArea:y="0.350000" stArea:w="0.200000" stArea:h="0.300000"');
    expect(x).toContain('stDim:w="4000" stDim:h="3000"');
  });

  it("lit un sidecar standard d'un autre logiciel (champs usuels)", () => {
    const lr = `<x:xmpmeta><rdf:RDF><rdf:Description xmp:Rating="3"><dc:subject><rdf:Bag><rdf:li>vacances</rdf:li><rdf:li>mer</rdf:li></rdf:Bag></dc:subject></rdf:Description></rdf:RDF></x:xmpmeta>`;
    expect(xmp.parseSidecar(lr)).toMatchObject({ managed: false, rating: 3, tags: ["vacances", "mer"] });
  });

  it("nom du fichier selon le format", () => {
    expect(xmp.sidecarPath("/p/a.JPG", "adobe")).toBe(path.join("/p", "a.xmp"));   // séparateur du système (\ sous Windows)
    expect(xmp.sidecarPath("/p/a.JPG", "appended")).toBe("/p/a.JPG.xmp");   // simple ajout de « .xmp » au chemin donné
  });
});

describe("écriture sûre", () => {
  const img = () => path.join(dir, "IMG_1.jpg");

  it("écrit, détecte l'absence de changement, n'écrit pas pour rien", () => {
    expect(xmp.writeSidecar(img(), data).status).toBe("written");
    expect(xmp.writeSidecar(img(), data).status).toBe("unchanged");
    const none = { name: "vide.jpg", tags: [], people: [], comments: "", rating: 0 };
    expect(xmp.writeSidecar(path.join(dir, "vide.jpg"), none).status).toBe("empty");
    expect(fs.existsSync(path.join(dir, "vide.xmp"))).toBe(false);
  });

  it("n'écrase jamais le sidecar d'un autre logiciel", () => {
    const foreign = "<x:xmpmeta>Lightroom: développement précieux</x:xmpmeta>";
    fs.writeFileSync(path.join(dir, "IMG_1.xmp"), foreign);
    const r = xmp.writeSidecar(img(), data);
    expect(r.status).toBe("conflict");
    expect(fs.readFileSync(path.join(dir, "IMG_1.xmp"), "utf8")).toBe(foreign);
  });

  it("deux photos de même nom (jpg/png) ne se partagent pas un sidecar", () => {
    expect(xmp.writeSidecar(path.join(dir, "a.jpg"), { ...data, name: "a.jpg" }).status).toBe("written");
    expect(xmp.writeSidecar(path.join(dir, "a.png"), { ...data, name: "a.png" }).status).toBe("conflict");
    expect(xmp.writeSidecar(path.join(dir, "a.png"), { ...data, name: "a.png" }, "appended").status).toBe("written");
  });

  it("suit une photo renommée et copiée", () => {
    xmp.writeSidecar(img(), data);
    const renamed = path.join(dir, "2020-01-01_0001.jpg");
    expect(xmp.moveSidecar(img(), renamed)).toBe(true);
    expect(fs.existsSync(path.join(dir, "IMG_1.xmp"))).toBe(false);
    expect(xmp.readSidecar(renamed)?.source).toBe("2020-01-01_0001.jpg");
    const sub = path.join(dir, "copie");
    fs.mkdirSync(sub);
    const copy = path.join(sub, "x.jpg");
    expect(xmp.copySidecar(renamed, copy)).toBe(true);
    expect(xmp.copySidecar(renamed, copy)).toBe(false); // jamais d'écrasement
  });
});

function library() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  const g = createGenealogy(db);
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'x', ?)").run(dir);
  const add = (name: string) => {
    fs.writeFileSync(path.join(dir, name), "x");
    return db.prepare("INSERT INTO afiles (album_id, name, path, width, height) VALUES (1, ?, ?, 400, 300)").run(name, path.join(dir, name)).lastInsertRowid as number;
  };
  return { db, g, add, sync: createSidecarSync(db, g) };
}

describe("synchronisation base ↔ sidecars", () => {
  it("la base perdue se reconstruit depuis les sidecars", async () => {
    const a = library();
    const id = a.add("IMG_1.jpg");
    const jeanne = a.g.createPerson({ name: "Jeanne Martin" });
    a.g.linkFile({ file_id: id, person_id: jeanne.id });
    a.db.prepare("UPDATE afiles SET rating = 5, comments = 'Pâques', is_favorite = 1 WHERE id = ?").run(id);
    a.db.prepare("INSERT INTO atags (id, name) VALUES (1, 'famille')").run();
    a.db.prepare("INSERT INTO afile_tags (file_id, tag_id) VALUES (?, 1)").run(id);

    const w = await a.sync.writeAll();
    expect(w).toMatchObject({ total: 1, written: 1 });

    // « catastrophe » : nouvelle base vide, mêmes photos
    const b = library();
    const id2 = b.add("IMG_1.jpg");
    const r = await b.sync.readAll();
    expect(r).toMatchObject({ found: 1, tags: 1, people: 1, rating: 1, comments: 1, favorites: 1 });
    const f = b.sync.getFile(id2);
    expect(f.data.tags).toEqual(["famille"]);
    expect(f.data.people.map((p: any) => p.name)).toEqual(["Jeanne Martin"]);
    expect([f.rating, f.comments, f.favorite]).toEqual([5, "Pâques", true]);
  });

  it("la lecture n'écrase jamais ce que la base contient déjà", async () => {
    const a = library();
    const id = a.add("IMG_1.jpg");
    a.db.prepare("UPDATE afiles SET rating = 2, comments = 'ma légende' WHERE id = ?").run(id);
    const p = a.g.createPerson({ name: "Paul" });
    a.g.linkFile({ file_id: id, person_id: p.id, status: "rejected" });
    xmp.writeSidecar(path.join(dir, "IMG_1.jpg"), { name: "IMG_1.jpg", rating: 5, comments: "autre", tags: [], people: [{ id: p.id, name: "Paul" }] });
    const r = await a.sync.readAll();
    expect(r).toMatchObject({ found: 1, people: 0, rating: 0, comments: 0 });
    const f = a.sync.getFile(id);
    expect([f.rating, f.comments]).toEqual([2, "ma légende"]);
    expect(f.data.people).toEqual([]); // le rejet est respecté
  });

  it("réglages : format validé", () => {
    const { sync } = library();
    expect(sync.getSettings()).toEqual({ autoWrite: false, style: "adobe" });
    expect(sync.setSettings({ autoWrite: true, style: "appended" })).toEqual({ autoWrite: true, style: "appended" });
    expect(() => sync.setSettings({ style: "../etc" })).toThrow();
  });
});

describe("empreintes et doublons", () => {
  it("regroupe les doublons exacts, ignore les fichiers illisibles", async () => {
    const { db, add } = library();
    fs.writeFileSync(path.join(dir, "a.jpg"), "contenu identique");
    fs.writeFileSync(path.join(dir, "b.jpg"), "contenu identique");
    fs.writeFileSync(path.join(dir, "c.jpg"), "different");
    for (const n of ["a.jpg", "b.jpg", "c.jpg"]) db.prepare("INSERT INTO afiles (album_id, name, path, size) VALUES (1, ?, ?, 10)").run(n, path.join(dir, n));
    db.prepare("INSERT INTO afiles (album_id, name, path) VALUES (1, 'absent.jpg', ?)").run(path.join(dir, "absent.jpg"));
    void add;
    const h = createHasher(db);
    const r = await h.hashPending({ batch: 2 });
    expect(r).toEqual({ hashed: 3, failed: 1 });
    expect(h.progress().hashed).toBe(3);
    const groups = h.duplicateGroups();
    expect(groups).toHaveLength(1);
    expect(groups[0].files.map((f: any) => f.name)).toEqual(["a.jpg", "b.jpg"]);
  });
});
