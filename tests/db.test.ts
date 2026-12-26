import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { PHOTO_DDL, LEGACY_PEOPLE_DDL, LEGACY_DATA } from "./helpers/schema";

// Démarre le vrai module db.cjs sur une base de l'ancienne version (v1) :
// vérifie la migration au démarrage, la sauvegarde et les anciennes API par nom.
const require = createRequire(import.meta.url);
let tmp: string;
let db: any;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-db-"));
  const legacy = new Database(path.join(tmp, "photobridge.db"));
  legacy.pragma("foreign_keys = ON");
  legacy.exec(PHOTO_DDL + LEGACY_PEOPLE_DDL + LEGACY_DATA);
  legacy.close();
  process.env.PHOTOBRIDGE_USER_DATA = tmp;
  db = require("../db.cjs");
});
afterAll(() => {
  try { db.sqlite.close(); } catch { /* déjà fermée */ }   // Windows refuse de supprimer une base encore ouverte
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("démarrage de db.cjs sur une base existante", () => {
  it("sauvegarde la base avant migration et conserve les données", () => {
    const backups = fs.readdirSync(tmp).filter((f) => f.includes(".avant-v0-") && f.endsWith(".bak"));
    expect(backups).toHaveLength(1);
    const old = new Database(path.join(tmp, backups[0]), { readonly: true });
    expect((old.prepare("SELECT COUNT(*) n FROM persons").get() as any).n).toBe(4); // ancien schéma intact
    old.close();
    expect(db.getStats().persons).toBe(4);
  });

  it("les photos exposent leurs personnes confirmées", () => {
    const files = db.listFiles(1, { limit: 10, sort: "name" });
    const byName = Object.fromEntries(files.map((f: any) => [f.name, f.people.sort()]));
    expect(byName["a.jpg"]).toEqual(["Jeanne Martin", "Papa"]);
    expect(byName["b.jpg"]).toEqual(["Paul Durand"]);
  });
});

describe("anciennes API par nom, désormais adossées aux UUID", () => {
  it("supporte les noms contenant des virgules", () => {
    const [f] = db.listFiles(1, { limit: 1, sort: "name" });
    db.updateMetadata(f.id, { people: ["Martin, Jeanne", "Papa"] });
    expect(db.listFiles(1, { limit: 1, sort: "name" })[0].people.sort()).toEqual(["Martin, Jeanne", "Papa"]);
  });

  it("renomme une personne en mettant à jour les zones de visages", () => {
    db.updateMetadata(1, { people: ["Jeanne Martin"] });
    db.renamePerson("Jeanne Martin", "Jeanne Dupont");
    const f = db.listFiles(1, { limit: 10, sort: "name" }).find((x: any) => x.id === 1);
    expect(f.people).toContain("Jeanne Dupont");
    expect(f.face_tags[0].person).toBe("Jeanne Dupont");
  });

  it("refuse d'agir par nom quand il y a des homonymes", () => {
    db.gen.createPerson({ name: "Paul Durand" });
    expect(() => db.renamePerson("Paul Durand", "Paul D")).toThrow(/Plusieurs personnes/);
    expect(() => db.deletePerson("Paul Durand")).toThrow(/Plusieurs personnes/);
  });

  it("refuse de supprimer une personne qui fait partie de l'arbre", () => {
    const [papa] = db.gen.findByName("Papa");
    const kid = db.gen.createPerson({ name: "Enfant" });
    db.gen.addParent(papa, kid.id);
    expect(() => db.deletePerson("Papa")).toThrow(/arbre/);
    db.gen.detachFromTree(papa);
    db.deletePerson("Papa");
    expect(db.gen.findByName("Papa")).toEqual([]);
  });

  it("supprimer un album supprime ses liens de personnes", () => {
    db.removeAlbum(1);
    expect(db.gen.listFilesWithLinks({})).toHaveLength(0);
    expect(db.gen.listSuggestions()).toHaveLength(0);
  });
});

describe("opérations par identifiant (homonymes)", () => {
  it("renomme une seule des deux personnes homonymes", () => {
    const a = db.gen.createPerson({ name: "Marie Test" });
    const b = db.gen.createPerson({ name: "Marie Test" });
    db.renamePersonById(b.id, "Marie Dupont");
    expect(db.gen.getPerson(a.id).name).toBe("Marie Test");
    expect(db.gen.getPerson(b.id).name).toBe("Marie Dupont");
    expect(() => db.renamePersonById(b.id, "  ")).toThrow();
  });

  it("supprime par identifiant, y compris une personne de l'arbre", () => {
    const p = db.gen.createPerson({ name: "Solo" });
    const q = db.gen.createPerson({ name: "Duo" });
    db.gen.addParent(p.id, q.id);
    db.deletePersonById(p.id);
    expect(db.gen.getPerson(p.id)).toBeNull();
    expect(db.gen.isInTree(q.id)).toBe(false);
    expect(() => db.deletePersonById(p.id)).toThrow();
  });
});

describe("empreintes de photos (v3)", () => {
  const rec = (size: number, mtime: number) => ({
    album_id: 0, name: "h.jpg", path: "/h/h.jpg", size, file_type: "jpg", width: null, height: null, taken_date: null,
    modified_at: mtime, e_make: null, e_model: null, e_lens: null, location: null, gps_lat: null, gps_lon: null,
  });
  const hash = (id: number) => {
    const h = new Database(path.join(tmp, "photobridge.db"), { readonly: true });
    try { return (h.prepare("SELECT sha256 FROM afiles WHERE id = ?").get(id) as any).sha256; } finally { h.close(); }   // sinon Windows ne peut pas supprimer la base
  };

  it("la migration est allée jusqu'à la dernière version", () => {
    expect(require("../migrations.cjs").LATEST).toBeGreaterThanOrEqual(3);
    expect(db.sidecars.getSettings()).toEqual({ autoWrite: false, style: "adobe" });
    expect(require("../migrations.cjs").LATEST).toBeGreaterThanOrEqual(4);
    expect(db.faces.getSettings().enabled).toBe(false); // opt-in : désactivée par défaut
    expect(db.faces.stats().faces).toBe(0);
  });

  it("l'empreinte est conservée si le fichier n'a pas changé, effacée sinon", () => {
    const albumId = db.addAlbum("/h", "H");
    const id = db.upsertFile({ ...rec(10, 1000), album_id: albumId });
    expect(hash(id)).toBeNull();
    // on simule le calcul d'empreinte par le processus d'arrière-plan
    const raw = new Database(path.join(tmp, "photobridge.db"));
    raw.prepare("UPDATE afiles SET sha256 = 'abc' WHERE id = ?").run(id);
    raw.close();
    db.upsertFile({ ...rec(10, 1000), album_id: albumId });
    expect(hash(id)).toBe("abc");
    db.upsertFile({ ...rec(11, 2000), album_id: albumId });
    expect(hash(id)).toBeNull();
  });
});

describe("sauvegarde de la bibliothèque", () => {
  it("produit une copie complète et cohérente, même sur un fichier existant, et sans casser la base", () => {
    const target = path.join(tmp, "sauvegarde.db");
    fs.writeFileSync(target, "ancien contenu");
    db.gen.createPerson({ name: "Pour la sauvegarde" });
    db.backupTo(target);
    const copy = new Database(target, { readonly: true });
    expect((copy.prepare("SELECT COUNT(*) n FROM people WHERE name = 'Pour la sauvegarde'").get() as any).n).toBe(1);
    expect(copy.pragma("user_version", { simple: true })).toBe(require("../migrations.cjs").LATEST);
    expect(copy.pragma("integrity_check", { simple: true })).toBe("ok");
    copy.close();
    db.backupTo(path.join(tmp, "avec 'apostrophe'.db"));          // les chemins insolites ne cassent pas la requête
    expect(db.gen.findByName("Pour la sauvegarde")).toHaveLength(1);
  });
});

describe("filtres de la liste de photos (personnes, étiquettes)", () => {
  it("ne renvoie que les photos de la personne demandée — et pas les premières photos de la bibliothèque", () => {
    const albumId = db.addAlbum("/f", "F");
    const add = (name: string) => db.upsertFile({ album_id: albumId, name, path: `/f/${name}`, size: 1, file_type: "jpg", width: null, height: null, taken_date: null, modified_at: 1, e_make: null, e_model: null, e_lens: null, location: null, gps_lat: null, gps_lon: null });
    const [a, b, c] = ["a.jpg", "b.jpg", "c.jpg"].map(add);
    const mamie = db.gen.createPerson({ name: "Mamie Filtre" });
    db.updateMetadata(a, { people: ["Mamie Filtre"], tags: ["montagne"] });
    db.updateMetadata(b, { people: ["Autre Personne"], tags: ["mer"] });
    const names = (filter: object) => db.listFiles(null, { limit: 50, sort: "name", filter }).map((f: any) => f.name);
    expect(names({ people: ["Mamie Filtre"] })).toEqual(["a.jpg"]);
    expect(names({ personIds: [mamie.id] })).toEqual(["a.jpg"]);
    expect(names({ people: ["Mamie Filtre", "Autre Personne"] })).toEqual(["a.jpg", "b.jpg"]);
    expect(names({ people: ["Personne inconnue"] })).toEqual([]);
    expect(names({ tags: ["montagne"] })).toEqual(["a.jpg"]);
    expect(names({ tags: ["montagne", "mer"] })).toEqual(["a.jpg", "b.jpg"]);
    expect(names({ people: ["Mamie Filtre"], tags: ["mer"] })).toEqual([]);          // les filtres se combinent (ET)
    expect(names({})).toEqual(expect.arrayContaining(["a.jpg", "b.jpg", "c.jpg"]));
    void c;
  });

  it("expose la poignée SQLite brute (le service GeneArt exécute ses propres requêtes)", () => {
    expect(typeof db.sqlite.prepare).toBe("function");
    const { buildProject } = require("../geneart/projectBuilder.cjs");
    const p = db.gen.createPerson({ name: "Racine Test", birth_date: "1950" });
    expect(buildProject(db.sqlite, db.gen, { rootId: p.id }).project.people).toHaveLength(1);
  });
});
