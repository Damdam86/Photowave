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
const xmp = require("../xmp.cjs");
const i18n = require("../i18n.cjs");

let db: any, gen: any, ren: any, dir: string, album: number;
const ms = (y: number, m = 1, d = 1) => new Date(y, m - 1, d, 12).getTime();
const at = (n: string) => path.join(dir, n);
const ls = () => fs.readdirSync(dir).sort();

function photo(name: string, o: Record<string, unknown> = {}) {
  fs.writeFileSync(at(name), `contenu de ${name}`);
  const r = { taken: null, source: "user", text: null, location: null, ...o } as any;
  return Number(db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source, date_text, location) VALUES (?,?,?,?,?,?,?,?)")
    .run(album, name, at(name), r.taken, 1, r.source, r.text, r.location).lastInsertRowid);
}
const person = (name: string, extra = {}) => gen.createPerson({ name, ...extra }).id as string;
const face = (file: number, who: string, x: number) => db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, person_id, status, model) VALUES (?,?,?,0.1,0.1,0.1,1,?,'confirmed','m')").run(`${file}-${who}`, file, x, who);
const tag = (file: number, who: string, x?: number) => {
  db.prepare("INSERT INTO media_people (file_id, person_id) VALUES (?,?)").run(file, who);
  if (x !== undefined) face(file, who, x);
};
const event = (who: string, type: string, date: string | null, place: string | null, files: number[], description?: string) => {
  const e = gen.createEvent({ person_id: who, event_type: type, event_date: date, place_label: place, description });
  for (const f of files) db.prepare("INSERT INTO event_files (event_id, file_id) VALUES (?,?)").run(e.id, f);
  return e;
};
const one = (id: number, options?: object) => ren.plan({ fileIds: [id], options }).items[0];
const accept = (p: any) => p.items.filter((i: any) => i.status === "ready").map((i: any) => ({ id: i.id, to: i.to }));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-rename-"));
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db);
  gen = createGenealogy(db);
  require("../history.cjs").install(db);
  ren = createRenamer(db);
  album = Number(db.prepare("INSERT INTO albums (name, path) VALUES ('x', ?)").run(dir).lastInsertRowid);
});
afterEach(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); i18n.setLang("fr"); });

describe("nom proposé", () => {
  it("date, occasion, lieu, personnes de gauche à droite", () => {
    const f = photo("ixw2352.jpg", { taken: ms(1968, 6, 15), location: "Lyon, Rhône, France" });
    const paul = person("Paul Moreau"), anne = person("Anne Lefèvre");
    tag(f, paul, 0.7); tag(f, anne, 0.2);
    event(anne, "marriage", "15 juin 1968", null, [f]);
    expect(one(f).to).toBe("1968-06-15 - Mariage - Lyon - Anne Lefèvre, Paul Moreau.jpg");
    expect(one(f, { pieces: ["people", "date"] }).to).toBe("Anne Lefèvre, Paul Moreau - 1968-06-15.jpg");
    expect(one(f, { style: "compact" }).to).toBe("1968-06-15_Mariage_Lyon_Anne-Lefèvre_Paul-Moreau.jpg");
  });
  it("nom de naissance même si la fiche affiche le nom d'épouse", () => {
    const f = photo("a.jpg", { taken: ms(1970, 5, 2) });
    const anne = person("Anne Moreau", { given: "Anne Marie", surname: "Moreau" });
    gen.addName(anne, { kind: "naissance", given: "Anne Marie", surname: "Lefèvre" });
    tag(f, anne);
    expect(one(f).to).toBe("1970-05-02 - Anne Marie Lefèvre.jpg");
    expect(one(f, { firstGivenOnly: true }).to).toBe("1970-05-02 - Anne Lefèvre.jpg");
  });
  it("les dates gardent leur imprécision, saisie ou venue de l'événement", () => {
    const p = person("Anne Lefèvre");
    const cas: [string, string][] = [["1941", "1941"], ["vers 1941", "1941 (vers)"], ["juin 1941", "1941-06"], ["avant 1941", "1941 (avant)"], ["entre 1940 et 1945", "1940 (à 1945)"], ["été 1941", "1941 (été)"]];
    cas.forEach(([text, attendu], i) => {
      const f = photo(`d${i}.jpg`, { taken: ms(1941), text }); tag(f, p);
      expect(one(f).to).toBe(`${attendu} - Anne Lefèvre.jpg`);
      const g = photo(`e${i}.jpg`, { taken: ms(2015, 3, 3), source: "exif" }); tag(g, p);     // date du scanner
      event(p, "baptism", text, null, [g]);
      expect(one(g).to).toBe(`${attendu} - Baptême - Anne Lefèvre.jpg`);
    });
    const jan = photo("jan.jpg", { taken: ms(1941) }); tag(jan, p);
    expect(one(jan).to).toBe("1941 - Anne Lefèvre.jpg");
  });
  it("n'invente rien : ni date du fichier, ni date impossible, ni sujet", () => {
    const p = person("Anne Lefèvre", { death_date: "1990" });
    const a = photo("a.jpg", { taken: ms(2020), source: "file" }); tag(a, p);
    const b = photo("b.jpg", { taken: ms(2015, 2, 2), source: "exif" }); tag(b, p);
    const c = photo("c.jpg", { taken: ms(2015, 2, 2), source: "exif", location: "Lyon" });
    expect([a, b, c].map((f) => [one(f).status, one(f).missing])).toEqual([["incomplete", ["date"]], ["incomplete", ["date-doubt"]], ["incomplete", ["subject"]]]);
  });
  it("un proposé ou refusé n'est pas écrit ; l'événement dit de qui il s'agit si la personne n'est pas identifiée", () => {
    const f = photo("a.jpg", { taken: ms(1941) }), anne = person("Anne Lefèvre"), paul = person("Paul Moreau");
    db.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?,?,'suggested')").run(f, paul);
    event(anne, "baptism", "1941", "Dijon", [f]);
    expect(one(f).to).toBe("1941 - Baptême d'Anne Lefèvre - Dijon.jpg");
  });
  it("grand groupe : longueur limitée, les mariés d'abord", () => {
    const f = photo("g.jpg", { taken: ms(1968, 6, 15) });
    const ids = Array.from({ length: 12 }, (_, i) => person(`Bartholomé Charpentier-Delacroix ${"abcdefghijkl"[i]}`));
    ids.forEach((id, i) => tag(f, id, i / 12));
    const anne = person("Anne Lefèvre"), paul = person("Paul Moreau");
    tag(f, anne, 0.99); tag(f, paul, 0.98);
    gen.addUnion?.(anne, paul);
    db.prepare("INSERT OR IGNORE INTO unions (id, a_id, b_id) VALUES ('u', ?, ?)").run(...[anne, paul].sort());
    event(anne, "marriage", "15 juin 1968", null, [f]);
    const to = one(f).to;
    expect(path.parse(to).name.length).toBeLessThanOrEqual(120);
    expect(to).toContain("Anne Lefèvre"); expect(to).toContain("Paul Moreau");
    expect(to).toMatch(/ et \d+ autres\.jpg$/);
  });
  it("caractères refusés par Windows, points finaux et invisibles retirés", () => {
    const f = photo("a.JPG", { taken: ms(1968, 6, 15), location: 'Saint-Étienne / "Le Bourg"?' });
    tag(f, person("An\u202ene: <Lefèvre>..."));
    const to = one(f).to;
    expect(to).not.toMatch(/[<>:"/\\|?*\u202e]/); expect(to).toMatch(/Lefèvre\.JPG$/);
  });
  it("dossier au chemin trop long : on n'y touche pas", () => {
    const deep = path.join(dir, "a".repeat(120), "b".repeat(100)); fs.mkdirSync(deep, { recursive: true });
    const f = photo("a.jpg", { taken: ms(1968, 6, 15) }); tag(f, person("Anne Lefèvre"));
    fs.renameSync(at("a.jpg"), path.join(deep, "a.jpg"));
    db.prepare("UPDATE afiles SET path = ? WHERE id = ?").run(path.join(deep, "a.jpg"), f);
    expect(one(f).status).toBe("blocked");
  });
  it("en anglais aussi", () => {
    i18n.setLang("en");
    const f = photo("a.jpg", { taken: ms(1941), text: "vers 1941" }); event(person("Anne Lefèvre"), "baptism", null, null, [f]);
    expect(one(f).to).toBe("1941 (about) - Baptism of Anne Lefèvre.jpg");
  });
});

describe("renommer et annuler", () => {
  function trois() {
    const p = person("Anne Lefèvre");
    return [1, 2, 3].map((i) => { const f = photo(`IMG_${i}.jpg`, { taken: ms(1968, 6, 15) }); tag(f, p); return f; });
  }
  it("numérote les noms identiques, est stable ensuite, et tout revient à l'annulation", async () => {
    const ids = trois(), avant = ls();
    const r = await ren.apply({ items: accept(ren.plan()) });
    expect(r).toMatchObject({ renamed: 3, errors: [] });
    expect(ls()).toEqual(["1968-06-15 - Anne Lefèvre (2).jpg", "1968-06-15 - Anne Lefèvre (3).jpg", "1968-06-15 - Anne Lefèvre.jpg"]);
    expect(ren.plan().counts).toMatchObject({ ready: 0, same: 3 });
    for (const id of ids) {
      const row = db.prepare("SELECT name, path, original_name FROM afiles WHERE id = ?").get(id);
      expect(fs.readFileSync(row.path, "utf8")).toBe(`contenu de ${row.original_name}`);
    }
    expect(ren.history()[0]).toMatchObject({ total: 3, active: 3 });
    expect(await ren.undo(r.batch)).toEqual({ restored: 3, errors: [] });
    expect(ls()).toEqual(avant);
    expect(db.prepare("SELECT COUNT(*) n FROM afiles WHERE original_name IS NULL AND name LIKE 'IMG_%'").get().n).toBe(3);
    await expect(ren.undo(r.batch)).rejects.toThrow();
  });
  it("n'écrase jamais un fichier inconnu de la bibliothèque, même de casse différente", async () => {
    const [f] = trois();
    fs.writeFileSync(at("1968-06-15 - ANNE lefèvre.jpg"), "précieux");
    expect(one(f).to).toBe("1968-06-15 - Anne Lefèvre (2).jpg");
    const items = accept(ren.plan({ fileIds: [f] }));
    fs.writeFileSync(at(items[0].to), "arrivé entre-temps");
    const r = await ren.apply({ items });
    expect(r.renamed).toBe(0); expect(r.errors).toHaveLength(1);
    expect(fs.readFileSync(at(items[0].to), "utf8")).toBe("arrivé entre-temps");
    expect(fs.existsSync(at("IMG_1.jpg"))).toBe(true);
  });
  it("on peut décocher des photos sans changer les autres noms", async () => {
    trois();
    const items = accept(ren.plan()).slice(1);
    expect(await ren.apply({ items })).toMatchObject({ renamed: 2, errors: [] });
    for (const i of items) expect(ls()).toContain(i.to);
  });
  it("refuse un nom qui n'est pas celui de l'aperçu (autre dossier, autre extension, autre texte)", async () => {
    const [f] = trois();
    for (const to of ["../x.jpg", "1968-06-15 - Anne Lefèvre.exe", "autre.jpg", "1968-06-15 - Anne Lefèvre/../x.jpg"]) {
      expect(await ren.apply({ items: [{ id: f, to }] })).toMatchObject({ renamed: 0 });
    }
    expect(ls()).toEqual(["IMG_1.jpg", "IMG_2.jpg", "IMG_3.jpg"]);
  });
  it("annulation partielle : une photo bougée ou un ancien nom repris sont signalés, le reste revient", async () => {
    trois();
    const r = await ren.apply({ items: accept(ren.plan()) });
    fs.unlinkSync(at("1968-06-15 - Anne Lefèvre (3).jpg"));
    fs.writeFileSync(at("IMG_2.jpg"), "nouvelle");
    const u = await ren.undo(r.batch);
    expect(u.restored).toBe(1); expect(u.errors).toHaveLength(2);
    expect(fs.readFileSync(at("IMG_2.jpg"), "utf8")).toBe("nouvelle");
  });
  it("la fiche XMP suit ; celle d'un autre logiciel bloque ; celle d'une photo jumelle n'est pas emportée", async () => {
    const [a, b, c] = trois();
    xmp.writeSidecar(at("IMG_1.jpg"), { name: "IMG_1.jpg", rating: 3, tags: ["x"], people: [], regions: [] }, "adobe");
    fs.writeFileSync(at("IMG_2.xmp"), "<x:xmpmeta xmlns:x='adobe:ns:meta/'>Lightroom</x:xmpmeta>");
    xmp.writeSidecar(at("IMG_3.dng"), { name: "IMG_3.dng", rating: 3, tags: ["x"], people: [], regions: [] }, "adobe");
    expect(one(b).status).toBe("blocked");
    const r = await ren.apply({ items: accept(ren.plan({ fileIds: [a, b, c] })) });
    expect(r.renamed).toBe(2);
    expect(ls()).toContain("1968-06-15 - Anne Lefèvre.xmp"); expect(ls()).toContain("IMG_3.xmp"); expect(ls()).toContain("IMG_2.xmp");
    await ren.undo(r.batch);
    expect(ls()).toEqual(["IMG_1.jpg", "IMG_1.xmp", "IMG_2.jpg", "IMG_2.xmp", "IMG_3.jpg", "IMG_3.xmp"]);
  });
  it("coupure entre le disque et la base : terminée au redémarrage, et toujours annulable", async () => {
    const [f] = trois(), to = at("1968 - nouveau.jpg");
    db.prepare("INSERT INTO rename_log (batch, file_id, old_path, new_path, status) VALUES ('b1', ?, ?, ?, 'pending')").run(f, at("IMG_1.jpg"), to);
    db.prepare("INSERT INTO rename_log (batch, file_id, old_path, new_path, status) VALUES ('b1', 2, ?, ?, 'pending')").run(at("IMG_2.jpg"), at("jamais fait.jpg"));
    fs.renameSync(at("IMG_1.jpg"), to);
    expect(ren.recover()).toBe(1);
    expect(db.prepare("SELECT path FROM afiles WHERE id = ?").get(f).path).toBe(to);
    expect(await ren.undo("b1")).toEqual({ restored: 1, errors: [] });
    expect(ls()).toEqual(["IMG_1.jpg", "IMG_2.jpg", "IMG_3.jpg"]);
  });
  it("si la base refuse, le fichier reprend son nom", async () => {
    const [f] = trois(), to = at("cible.jpg");
    db.prepare("INSERT INTO afiles (album_id, name, path) VALUES (?, 'cible.jpg', ?)").run(album, to);
    const r = await ren.runMoves([{ id: f, from: at("IMG_1.jpg"), to }]);
    expect(r.renamed).toBe(0); expect(ls()).toContain("IMG_1.jpg"); expect(ls()).not.toContain("cible.jpg");
    expect(db.prepare("SELECT COUNT(*) n FROM rename_log").get().n).toBe(0);
  });
  it("un document joint qui pointe vers la photo la suit, sans entrée dans l'historique", async () => {
    const [f] = trois(), p = person("Paul Moreau");
    db.prepare("INSERT INTO documents (id, target_type, target_id, path, label, ext) VALUES ('d','person',?,?,'x','jpg')").run(p, at("IMG_1.jpg"));
    const avant = db.prepare("SELECT COUNT(*) n FROM change_log").get().n;
    await ren.apply({ items: accept(ren.plan({ fileIds: [f] })) });
    expect(db.prepare("SELECT path FROM documents").get().path).toBe(at("1968-06-15 - Anne Lefèvre.jpg"));
    expect(db.prepare("SELECT COUNT(*) n FROM change_log").get().n).toBe(avant);
  });
  it("dossier synchronisé signalé", () => {
    const cloud = path.join(dir, "OneDrive - Famille"); fs.mkdirSync(cloud);
    const [f] = trois(); fs.renameSync(at("IMG_1.jpg"), path.join(cloud, "IMG_1.jpg"));
    db.prepare("UPDATE afiles SET path = ? WHERE id = ?").run(path.join(cloud, "IMG_1.jpg"), f);
    expect(ren.plan().cloud).toEqual(["OneDrive - Famille"]);
  });
});
