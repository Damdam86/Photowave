import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const createFaceStore = require("../faces/faceStore.cjs");
const createFaceScanner = require("../faces/faceScanner.cjs");
const fm = require("../faces/faceMath.cjs");

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const randVec = (r: () => number) => fm.l2normalize(Float32Array.from({ length: 128 }, () => r() - 0.5));
const noisy = (v: Float32Array, r: () => number, amp = 0.12) => fm.l2normalize(v.map((x: number) => x + (r() - 0.5) * amp));

function setup() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'x', '/x')").run();
  for (let i = 1; i <= 40; i++) db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height) VALUES (?, 1, ?, ?, 400, 300)").run(i, `p${i}.jpg`, `/x/p${i}.jpg`);
  const g = createGenealogy(db);
  const store = createFaceStore(db, g, { modelId: "test-model" });
  const r = rng(99);
  const identities = [randVec(r), randVec(r), randVec(r)];
  let counter = 0;
  const face = (vec: Float32Array | null, over: any = {}) => ({
    rel: { x: 0.1 + 0.01 * (counter++ % 5), y: 0.2, w: 0.2, h: 0.25 }, landmarks: [[0.2, 0.3], [0.25, 0.3], [0.22, 0.35], [0.2, 0.4], [0.25, 0.4]],
    score: 0.95, quality: 0.8, embedding: vec, thumb: Buffer.from([0xff, 0xd8, counter]), ...over,
  });
  // photos 1..12 : identité A (6), B (4), C (2), de photos différentes
  const seed = () => {
    [[0, 6, 1], [1, 4, 7], [2, 2, 11]].forEach(([who, n, first]) => {
      for (let i = 0; i < n; i++) store.saveFaces(first + i, [face(noisy(identities[who], r))]);
    });
  };
  return { db, g, store, r, identities, face, seed };
}

describe("analyse et regroupement", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); });

  it("enregistre les visages, marque les photos comme analysées", () => {
    ctx.seed();
    const s = ctx.store.stats();
    expect(s).toMatchObject({ photos: 40, scanned: 12, faces: 12, unassigned: 12, errors: 0 });
    expect(ctx.store.pendingCount()).toBe(28);
    expect(ctx.store.pendingFiles(3).map((f: any) => f.id)).toEqual([13, 14, 15]);
  });

  it("une photo sans visage est bien marquée comme analysée", () => {
    ctx.store.saveFaces(30, []);
    expect(ctx.store.stats().scanned).toBe(1);
  });

  it("regroupe par personne, du plus gros groupe au plus petit", () => {
    ctx.seed();
    ctx.store.rebuildClusters();
    const clusters = ctx.store.listClusters();
    expect(clusters.map((c: any) => c.size)).toEqual([6, 4, 2]);
    expect(clusters[0].faces.length).toBeLessThanOrEqual(8);
    expect(clusters[0].faces[0].thumb).toMatch(/^data:image\/jpeg;base64,/);
    expect(ctx.store.listClusters({ minSize: 3 })).toHaveLength(2);
  });

  it("ignore les visages sans empreinte et ceux de trop mauvaise qualité pour être regroupés", () => {
    ctx.seed();
    ctx.store.saveFaces(20, [ctx.face(null, { quality: 0 }), ctx.face(noisy(ctx.identities[0], ctx.r), { quality: 0.01 })]);
    ctx.store.rebuildClusters();
    expect(ctx.store.listClusters().reduce((n: number, c: any) => n + c.size, 0)).toBe(12);
  });
});

describe("attribution, suggestions et corrections", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => { ctx = setup(); ctx.seed(); ctx.store.rebuildClusters(); });

  const nameBiggest = (name = "Mamie") => ctx.store.assignCluster(ctx.store.listClusters()[0].clusterId, { newName: name });

  it("nommer un groupe crée la personne, les liens photo et les étiquettes de visage", () => {
    const { personId, count } = nameBiggest();
    expect(count).toBe(6);
    expect(ctx.g.getPerson(personId).name).toBe("Mamie");
    const links = ctx.db.prepare("SELECT file_id, status, reason, region FROM media_people WHERE person_id = ?").all(personId);
    expect(links).toHaveLength(6);
    expect(links[0]).toMatchObject({ status: "confirmed", reason: "face" });
    expect(JSON.parse(links[0].region)).toMatchObject({ w: 0.2, h: 0.25 });
    const tags = JSON.parse(ctx.db.prepare("SELECT face_tags FROM afiles WHERE id = 1").get().face_tags);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatchObject({ person: "Mamie", width: 20, height: 25 });
    expect(ctx.store.stats()).toMatchObject({ confirmed: 6, unassigned: 6 });
  });

  it("un nouveau visage ressemblant est suggéré, un étranger non", async () => {
    nameBiggest();
    ctx.store.saveFaces(20, [ctx.face(noisy(ctx.identities[0], ctx.r))]);
    ctx.store.saveFaces(21, [ctx.face(randVec(ctx.r))]);
    ctx.store.saveFaces(22, [ctx.face(noisy(ctx.identities[0], ctx.r), { quality: 0.05 })]); // trop flou : pas de suggestion
    const res = await ctx.store.recomputeSuggestions();
    expect(res).toMatchObject({ suggested: 1, people: 1 });
    const list = ctx.store.listSuggestions();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ personName: "Mamie", fileName: "p20.jpg" });
    expect(list[0].percent).toBeGreaterThan(50);
  });

  it("accepter confirme et crée le lien ; refuser n'est plus jamais reproposé", async () => {
    const { personId } = nameBiggest();
    ctx.store.saveFaces(20, [ctx.face(noisy(ctx.identities[0], ctx.r))]);
    ctx.store.saveFaces(21, [ctx.face(noisy(ctx.identities[0], ctx.r))]);
    await ctx.store.recomputeSuggestions();
    const [a, b] = ctx.store.listSuggestions();
    ctx.store.acceptSuggestion(a.faceId);
    ctx.store.rejectSuggestion(b.faceId);
    expect(ctx.db.prepare("SELECT status FROM media_people WHERE file_id = ? AND person_id = ?").get(a.fileId, personId).status).toBe("confirmed");
    await ctx.store.recomputeSuggestions();
    expect(ctx.store.listSuggestions()).toHaveLength(0);
    expect(() => ctx.store.acceptSuggestion(a.faceId)).toThrow(/déjà traitée/);
  });

  it("accepter en masse au-dessus d'un seuil", async () => {
    nameBiggest();
    for (let i = 0; i < 4; i++) ctx.store.saveFaces(20 + i, [ctx.face(noisy(ctx.identities[0], ctx.r, 0.05))]);
    await ctx.store.recomputeSuggestions();
    expect(ctx.store.listSuggestions()).toHaveLength(4);
    expect(ctx.store.acceptAbove(101)).toBe(0);
    expect(ctx.store.acceptAbove(1)).toBe(4);
    expect(ctx.store.stats().confirmed).toBe(10);
  });

  it("retirer un visage défait le lien créé par lui, mais pas un lien posé à la main", () => {
    const { personId } = nameBiggest();
    const [f1, f2] = ctx.db.prepare("SELECT id, file_id FROM faces WHERE person_id = ? ORDER BY file_id").all(personId);
    // lien manuel préexistant sur la photo du 2e visage
    ctx.db.prepare("UPDATE media_people SET reason = NULL WHERE file_id = ? AND person_id = ?").run(f2.file_id, personId);
    ctx.store.unassign(f1.id);
    ctx.store.unassign(f2.id);
    const has = (file: number) => !!ctx.db.prepare("SELECT 1 FROM media_people WHERE file_id = ? AND person_id = ?").get(file, personId);
    expect(has(f1.file_id)).toBe(false);
    expect(has(f2.file_id)).toBe(true);
    expect(JSON.parse(ctx.db.prepare("SELECT face_tags FROM afiles WHERE id = ?").get(f1.file_id).face_tags)).toEqual([]);
    expect(ctx.store.stats().confirmed).toBe(4);
  });

  it("un lien posé à la main avant la reconnaissance n'est pas pris pour le sien", () => {
    const p = ctx.g.createPerson({ name: "Papa" });
    ctx.g.linkFile({ file_id: 11, person_id: p.id });
    const face = ctx.db.prepare("SELECT id FROM faces WHERE file_id = 11").get();
    ctx.store.assign([face.id], p.id);
    ctx.store.unassign(face.id);
    expect(ctx.db.prepare("SELECT 1 FROM media_people WHERE file_id = 11 AND person_id = ?").get(p.id)).toBeTruthy();
  });

  it("changer d'avis : réattribuer un visage à une autre personne", () => {
    const { personId } = nameBiggest();
    const other = ctx.g.createPerson({ name: "Autre" });
    const f = ctx.db.prepare("SELECT id, file_id FROM faces WHERE person_id = ? LIMIT 1").get(personId);
    ctx.store.assign([f.id], other.id);
    expect(ctx.db.prepare("SELECT person_id FROM faces WHERE id = ?").get(f.id).person_id).toBe(other.id);
    expect(ctx.db.prepare("SELECT 1 FROM media_people WHERE file_id = ? AND person_id = ?").get(f.file_id, personId)).toBeUndefined();
    expect(ctx.store.peopleSummary().find((p: any) => p.id === other.id).confirmed).toBe(1);
  });

  it("ignorer retire le visage des listes ; supprimer la personne libère ses visages", () => {
    const { personId } = nameBiggest();
    const [loose] = ctx.store.listClusters().slice(-1);
    ctx.store.ignore(loose.faces.map((f: any) => f.id));
    expect(ctx.store.stats().ignored).toBe(2);
    ctx.g.deletePerson(personId);
    expect(ctx.store.stats()).toMatchObject({ confirmed: 0, unassigned: 10 + 0 });
  });

  it("effacer toutes les données de reconnaissance", () => {
    nameBiggest();
    const r = ctx.store.deleteAll();
    expect(r.faces).toBe(12);
    expect(ctx.store.stats()).toMatchObject({ faces: 0, scanned: 0 });
    expect(ctx.store.pendingCount()).toBe(40);
    expect(ctx.db.prepare("SELECT COUNT(*) n FROM media_people WHERE person_id IS NOT NULL").get().n).toBe(6); // les liens validés restent
  });

  it("les empreintes et les vignettes ne sortent jamais dans les exports", () => {
    nameBiggest();
    const json = JSON.stringify(ctx.g.exportJson());
    expect(json).not.toMatch(/embedding|thumb|faces_scanned/);
    expect(ctx.g.exportGedcom()).not.toMatch(/embedding/);
  });

  it("réglages", () => {
    expect(ctx.store.getSettings()).toEqual({ enabled: false, sensitivity: "balanced", modelsDir: null });
    expect(ctx.store.setSettings({ enabled: true, sensitivity: "strict" })).toMatchObject({ enabled: true, sensitivity: "strict" });
    expect(ctx.store.thresholds().suggest).toBeGreaterThan(0.45);
    expect(() => ctx.store.setSettings({ sensitivity: "fou" })).toThrow();
  });
});

describe("analyseur en arrière-plan", () => {
  it("traite toutes les photos, signale les erreurs, puis regroupe", async () => {
    const ctx = setup();
    const emb = ctx.identities[0];
    const engine = { analyze: async (img: any) => [{ box: { x: 10, y: 10, w: 50, h: 50 }, rel: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, landmarks: [], score: 0.9, quality: 0.8, embedding: noisy(emb, ctx.r), tag: img.id }] };
    const progress: any[] = [];
    const scanner = createFaceScanner({
      store: ctx.store, getEngine: async () => engine,
      loadImage: async (f: any) => { if (f.id === 5) throw new Error("décodage impossible"); if (f.id === 6) return null; return { id: f.id, width: 100, height: 100 }; },
      encodeThumb: () => Buffer.from([1, 2, 3]), onProgress: (p: any) => progress.push(p),
    });
    const res = await scanner.run();
    expect(res).toMatchObject({ processed: 40, faces: 38, errors: 2 });
    expect(ctx.store.stats()).toMatchObject({ scanned: 38, errors: 2, faces: 38 });
    expect(ctx.store.listClusters()[0].size).toBe(38);
    expect(progress.at(-1)).toMatchObject({ done: true, running: false });
    expect(ctx.store.resetErrors()).toBe(2);
    expect(ctx.store.pendingCount()).toBe(2);
  });

  it("peut être interrompu, et reprend là où il s'est arrêté", async () => {
    const ctx = setup();
    let scanner: any, seen = 0;
    scanner = createFaceScanner({
      store: ctx.store, getEngine: async () => ({ analyze: async () => { if (++seen === 7) scanner.stop(); return []; } }),
      loadImage: async () => ({ width: 10, height: 10 }), encodeThumb: () => null,
    });
    const first = await scanner.run();
    expect(first.stopped).toBe(true);
    expect(ctx.store.pendingCount()).toBe(33);
    scanner = createFaceScanner({ store: ctx.store, getEngine: async () => ({ analyze: async () => [] }), loadImage: async () => ({ width: 10, height: 10 }), encodeThumb: () => null });
    await scanner.run();
    expect(ctx.store.pendingCount()).toBe(0);
  });

  it("remonte l'échec de chargement du moteur sans planter", async () => {
    const ctx = setup();
    const scanner = createFaceScanner({ store: ctx.store, getEngine: async () => { throw new Error("modèles absents"); }, loadImage: async () => null, encodeThumb: () => null });
    expect(await scanner.run()).toMatchObject({ error: "modèles absents" });
    expect(scanner.isRunning()).toBe(false);
  });
});

describe("photos déjà étiquetées à la main (pas de doublon avec la reconnaissance)", () => {
  const manualTag = (person: string, over: any = {}) => ({ id: `tag_${Math.random()}`, x: 8, y: 15, width: 30, height: 40, person, ...over });
  const tagsOf = (db: any, fileId: number) => JSON.parse(db.prepare("SELECT face_tags FROM afiles WHERE id = ?").get(fileId).face_tags || "[]");
  const setup2 = () => {
    const ctx = setup();
    const mathieu = ctx.g.createPerson({ name: "Mathieu Favre" });
    ctx.g.setFilePeople(5, ["Mathieu Favre"]);
    ctx.db.prepare("UPDATE afiles SET face_tags = ? WHERE id = 5").run(JSON.stringify([manualTag("Mathieu Favre")]));
    return { ...ctx, mathieu };
  };

  it("l'analyse rattache le visage détecté au cadre dessiné : ni suggestion, ni second cadre", () => {
    const { db, store, face, r, identities } = setup2();
    store.saveFaces(5, [face(noisy(identities[0], r))]);          // le visage détecté tombe dans le cadre dessiné
    const tags = tagsOf(db, 5);
    expect(tags).toHaveLength(1);                                  // un seul cadre pour Mathieu
    expect(tags[0].person).toBe("Mathieu Favre");
    expect(tags[0].id.startsWith("tag_")).toBe(false);             // c'est le visage reconnu qui l'a remplacé
    expect(db.prepare("SELECT status FROM faces WHERE file_id = 5").get()).toEqual({ status: "confirmed" });
    expect(store.stats().suggested).toBe(0);
  });

  it("accepter une suggestion sur une photo déjà étiquetée ne crée pas de doublon", () => {
    const { db, store, face, r, identities, mathieu } = setup2();
    store.saveFaces(5, [face(noisy(identities[0], r), { rel: { x: 0.9, y: 0.8, w: 0.05, h: 0.05 } })]);   // visage ailleurs : pas adopté
    const f = db.prepare("SELECT id FROM faces WHERE file_id = 5").get().id;
    store.assign([f], mathieu.id);
    const tags = tagsOf(db, 5);
    expect(tags.filter((t: any) => t.person === "Mathieu Favre").length).toBe(2);   // deux zones distinctes : on ne fusionne pas des visages éloignés
  });

  it("assigner le visage qui recouvre un cadre dessiné le remplace", () => {
    const { db, store, face, r, identities, mathieu } = setup2();
    db.prepare("UPDATE afiles SET face_tags = '[]' WHERE id = 5").run();
    store.saveFaces(5, [face(noisy(identities[0], r))]);
    db.prepare("UPDATE afiles SET face_tags = ? WHERE id = 5").run(JSON.stringify([manualTag("Mathieu Favre")]));
    const f = db.prepare("SELECT id FROM faces WHERE file_id = 5").get().id;
    store.assign([f], mathieu.id);
    expect(tagsOf(db, 5)).toHaveLength(1);
  });

  it("le nettoyage unique supprime les doublons déjà présents et garde le visage reconnu", () => {
    const { db, store, face, r, identities, mathieu } = setup2();
    store.saveFaces(5, [face(noisy(identities[0], r))]);
    const recognized = tagsOf(db, 5)[0];
    db.prepare("UPDATE afiles SET face_tags = ? WHERE id = 5").run(JSON.stringify([manualTag("Mathieu Favre"), recognized, manualTag("Mathieu Favre", { x: 9 })]));
    const res = store.reconcileFaceTags();
    expect(res.removed).toBe(2);
    expect(tagsOf(db, 5)).toEqual([recognized]);
    expect(store.reconcileFaceTags().removed).toBe(0);              // rejouable sans effet
  });

  it("un autre nom au même endroit n'est pas touché", () => {
    const { db, store } = setup2();
    db.prepare("UPDATE afiles SET face_tags = ? WHERE id = 5").run(JSON.stringify([manualTag("Mathieu Favre"), manualTag("Julien Moreau")]));
    expect(store.reconcileFaceTags().removed).toBe(0);
    expect(tagsOf(db, 5)).toHaveLength(2);
  });
});
