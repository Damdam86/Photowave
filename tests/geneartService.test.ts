import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import crypto from "crypto";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const createService = require("../geneart/service.cjs");
const { validateProject } = require("../geneart/projectSpec.cjs");

let db: any, g: any, ids: Record<string, string>;
function setup() {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(PHOTO_DDL);
  migrate(db);
  g = createGenealogy(db);
  ids = {};
  for (const [k, name, sex, year] of [["lea", "Léa Durand", "F", "1990"], ["paul", "Paul Durand", "M", "1960"], ["anne", "Anne Martin", "F", "1962"]]) ids[k] = g.createPerson({ name, gender: sex, birth_date: year }).id;
  g.addParent(ids.paul, ids.lea); g.addParent(ids.anne, ids.lea);
  db.prepare("INSERT INTO albums (id, name, path) VALUES (1, 'x', '/x')").run();
  db.prepare("INSERT INTO afiles (id, album_id, name, path, width, height) VALUES (1, 1, 'a.jpg', '/x/a.jpg', 4000, 3000)").run();
  for (const [fid, pid] of [["f1", ids.lea], ["f2", ids.paul]]) {
    db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, quality, person_id, status, model) VALUES (?, 1, 0.2, 0.2, 0.1, 0.1, 0.9, 0.9, ?, 'confirmed', 'm')").run(fid, pid);
  }
}

const fakeClient = () => {
  const calls: any = { created: null, uploads: [], failUpload: new Set<string>(), failCreate: null as any };
  return {
    calls,
    createProject: async (p: any) => { if (calls.failCreate) throw calls.failCreate; calls.created = JSON.parse(JSON.stringify(p)); return { id: "a".repeat(32), editUrl: "https://geneart.test/?creation=" + "c".repeat(32) + "#atelier", filled: 3 }; },
    uploadMedia: async (pid: string, mid: string, bytes: Buffer, mime: string) => { if (calls.failUpload.has(mid)) throw new Error("coupure réseau"); calls.uploads.push({ pid, mid, bytes, mime }); return {}; },
  };
};
const jpegOf = (n: number) => ({ bytes: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(n, 1)]), mime: "image/jpeg", width: 512, height: 512 });

describe("service d'envoi", () => {
  beforeEach(setup);

  it("aperçu : ce qui partirait, sans rien envoyer", () => {
    const client = fakeClient();
    const s = createService({ db, gen: g, client, makePortrait: async () => jpegOf(10) });
    const p = s.preview({ rootId: ids.lea, generations: 3 });
    expect(p.summary).toMatchObject({ people: 3, slotsFilled: 3, slotsTotal: 7 });
    expect(p.people.map((x: any) => x.label)).toEqual(["Léa Durand", "Paul Durand", "Anne Martin"]);
    expect(p.people[0]).toMatchObject({ born: 1990, living: true });
    expect(client.calls.created).toBeNull();
  });

  it("envoi sans portraits : un projet valide, aucune image", async () => {
    const client = fakeClient(), steps: string[] = [];
    const s = createService({ db, gen: g, client, makePortrait: async () => { throw new Error("ne doit pas être appelé"); } });
    const r = await s.send({ rootId: ids.lea, generations: 3 }, { onProgress: (p: any) => steps.push(p.step) });
    expect(r).toMatchObject({ projectId: "a".repeat(32), uploaded: 0, failed: [], skippedPortraits: [] });
    expect(r.editUrl).toContain("?creation=");
    expect(validateProject(client.calls.created).ok).toBe(true);
    expect(client.calls.created.media).toBeUndefined();
    expect(steps).toEqual(["build", "create", "done"]);
  });

  it("envoi avec portraits : empreinte et taille déclarées = celles des octets envoyés", async () => {
    const client = fakeClient(), made: any[] = [];
    const s = createService({ db, gen: g, client, makePortrait: async (face: any) => { made.push(face.id); return jpegOf(100 + made.length); } });
    const r = await s.send({ rootId: ids.lea, generations: 3, withPortraits: true });
    expect(r).toMatchObject({ uploaded: 2, failed: [] });
    const project = client.calls.created;
    expect(validateProject(project).ok).toBe(true);
    expect(project.media).toHaveLength(2);
    for (const m of project.media) {
      const up = client.calls.uploads.find((u: any) => u.mid === m.id);
      expect(up.bytes.length).toBe(m.bytes);
      expect(crypto.createHash("sha256").update(up.bytes).digest("hex")).toBe(m.sha256);
      expect(project.people.find((p: any) => p.portrait === m.id)).toBeTruthy();
    }
  });

  it("un portrait impossible à préparer ou à téléverser n'empêche pas l'envoi de l'arbre", async () => {
    const client = fakeClient();
    client.calls.failUpload.add("m2");
    const s = createService({ db, gen: g, client, makePortrait: async (face: any) => { if (face.id === "f2") throw new Error("photo illisible"); return jpegOf(50); } });
    // f2 (Paul) échoue à la préparation ; f1 (Léa) est préparé et téléversé
    let r = await s.send({ rootId: ids.lea, generations: 3, withPortraits: true });
    expect(r.skippedPortraits).toHaveLength(1);
    expect(r.uploaded).toBe(1);
    expect(client.calls.created.media).toHaveLength(1);
    // téléversement qui échoue : signalé, projet créé quand même
    const s2 = createService({ db, gen: g, client, makePortrait: async () => jpegOf(50) });
    client.calls.failUpload = new Set(["m1", "m2"]);
    r = await s2.send({ rootId: ids.lea, generations: 3, withPortraits: true });
    expect(r.projectId).toBeTruthy();
    expect(r.failed.map((f: any) => f.reason)).toEqual(["coupure réseau", "coupure réseau"]);
    expect(r.uploaded).toBe(0);
  });

  it("une erreur du service est remontée telle quelle (jeton refusé, quota…)", async () => {
    const client = fakeClient();
    client.calls.failCreate = Object.assign(new Error("Votre espace contient déjà 25 projets"), { status: 409 });
    const s = createService({ db, gen: g, client, makePortrait: async () => jpegOf(1) });
    await expect(s.send({ rootId: ids.lea })).rejects.toThrow(/25 projets/);
  });

  it("personne de départ inconnue", async () => {
    const s = createService({ db, gen: g, client: fakeClient(), makePortrait: async () => jpegOf(1) });
    await expect(s.send({ rootId: "inconnu" })).rejects.toThrow(/introuvable/);
    expect(() => s.preview({ rootId: "inconnu" })).toThrow(/introuvable/);
  });
});
