import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const require = createRequire(import.meta.url);
let tmp: string, db: any;
beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-alb-"));
  process.env.PHOTOBRIDGE_USER_DATA = tmp;
  delete require.cache[require.resolve("../db.cjs")];
  db = require("../db.cjs");
});
afterAll(() => {
  try { db.sqlite.close(); } catch { /* déjà fermée */ }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const root = () => path.join(tmp, "Images");
const add = (albumId: number, p: string) => db.upsertFile({ album_id: albumId, name: path.basename(p), path: p, size: 1, file_type: "jpg", width: 10, height: 10, modified_at: 1, taken_date: 1, date_source: "file", e_make: null, e_model: null, e_lens: null, location: null, gps_lat: null, gps_lon: null });
const counts = () => Object.fromEntries(db.listAlbums().map((a: any) => [a.name, db.listFiles(a.id, { limit: 100 }).length]));

describe("dossiers imbriqués : un dossier ajouté après son parent ne reste pas vide", () => {
  it("reproduit le problème d'origine puis le corrige : les photos vont au dossier le plus précis", () => {
    const parent = db.addAlbum(root(), "Images");
    for (const f of ["a.jpg", "b.jpg", path.join("Scans", "s1.jpg"), path.join("Scans", "s2.jpg"), path.join("Scans", "Vieux", "v1.jpg")]) add(parent, path.join(root(), f));
    const scans = db.addAlbum(path.join(root(), "Scans"), "Scans");
    expect(counts()).toEqual({ Images: 5, Scans: 0 });            // avant : « Aucune photo ici pour l'instant »
    expect(db.rehomeNestedAlbums()).toBe(3);
    expect(counts()).toEqual({ Images: 2, Scans: 3 });
    const vieux = db.addAlbum(path.join(root(), "Scans", "Vieux"), "Vieux");
    db.rehomeNestedAlbums();
    expect(counts()).toEqual({ Images: 2, Scans: 2, Vieux: 1 });
    expect(db.listAlbums().map((a: any) => a.total).sort()).toEqual([1, 2, 2]);   // totaux à jour
    expect(db.rehomeNestedAlbums()).toBe(0);                      // rejouable sans effet
    expect(db.albumOfPath(path.join(root(), "Scans", "Vieux", "v1.jpg"))).toBe(vieux);
    expect(db.albumOfPath(path.join(root(), "a.jpg"))).toBe(parent);
    expect(db.albumOfPath(path.join(tmp, "Autre", "x.jpg"))).toBeNull();
    void scans;
  });
  it("un dossier au nom voisin n'est pas pris pour un sous-dossier (Scans2 ≠ Scans)", () => {
    const base = db.addAlbum(path.join(tmp, "Mix"), "Mix");
    add(base, path.join(tmp, "Mix", "Scans2", "x.jpg"));
    db.addAlbum(path.join(tmp, "Mix", "Scans"), "MixScans");
    expect(db.rehomeNestedAlbums()).toBe(0);
    expect(db.albumOfPath(path.join(tmp, "Mix", "Scans2", "x.jpg"))).toBe(base);
  });
  it("retirer un dossier rattache ses photos au dossier plus large (rien n'est perdu) ; sans parent, elles sortent", () => {
    const sub = db.listAlbums().find((a: any) => a.name === "Vieux").id;
    const fileId = db.getFileByPath(path.join(root(), "Scans", "Vieux", "v1.jpg")).id;
    db.removeAlbum(sub);
    expect(db.getFileByPath(path.join(root(), "Scans", "Vieux", "v1.jpg")).id).toBe(fileId);       // même fiche, mêmes étiquettes
    expect(counts().Scans).toBe(3);
    const lone = db.addAlbum(path.join(tmp, "Seul"), "Seul");
    add(lone, path.join(tmp, "Seul", "z.jpg"));
    db.removeAlbum(lone);
    expect(db.getFileByPath(path.join(tmp, "Seul", "z.jpg"))).toBeUndefined();
  });
});

describe("garde-fou : un dossier momentanément illisible ne vide pas la bibliothèque", () => {
  it("ne retire que les photos réellement introuvables sur le disque", () => {
    const id = db.addAlbum(path.join(tmp, "Disque"), "Disque");
    const keep = path.join(tmp, "Disque", "present.jpg"), gone = path.join(tmp, "Disque", "absente.jpg");
    add(id, keep); add(id, gone);
    // le scan n'a rien trouvé (liste vide) mais « present.jpg » existe encore : seule « absente.jpg » disparaît
    const removed = db.removeDeletedFiles(id, [], { exists: (p: string) => p === keep });
    expect(removed).toBe(1);
    expect(db.getFileByPath(keep)).toBeTruthy();
    expect(db.getFileByPath(gone)).toBeUndefined();
  });
  it("liste vide + fichiers tous présents : rien n'est retiré", () => {
    const id = db.listAlbums().find((a: any) => a.name === "Disque").id;
    expect(db.removeDeletedFiles(id, [], { exists: () => true })).toBe(0);
  });
});

describe("réparation au démarrage d'une bibliothèque déjà dans l'état « dossier vide »", () => {
  it("rattache les photos au dossier le plus précis dès l'ouverture de la base", () => {
    const parent = db.listAlbums().find((a: any) => a.name === "Images").id;
    const scans = db.listAlbums().find((a: any) => a.name === "Scans").id;
    db.sqlite.prepare("UPDATE afiles SET album_id = ? WHERE album_id = ?").run(parent, scans);      // état laissé par l'ancienne version
    expect(counts().Scans).toBe(0);
    db.sqlite.close();
    delete require.cache[require.resolve("../db.cjs")];
    db = require("../db.cjs");                                                                          // « relance de l'application »
    expect(counts().Scans).toBe(3);
  });
  it("ajouter deux fois le même dossier renvoie le même identifiant, même après d'autres insertions", () => {
    const id = db.addAlbum(path.join(root(), "Deux fois"), "Deux fois");
    db.addAlbum(path.join(root(), "Autre"), "Autre");
    expect(db.addAlbum(path.join(root(), "Deux fois"))).toBe(id);
  });
});
