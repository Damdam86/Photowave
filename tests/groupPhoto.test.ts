import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createGroupPhoto, readingOrder, placeBadges } = require("../groupPhoto.cjs");

const F = (x: number, y: number, person?: string) => ({ x, y, w: 0.06, h: 0.1, person });
let db: any, gen: any, group: any, file: number;
beforeEach(() => {
  db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); group = createGroupPhoto(gen, db);
  db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run();
  file = Number(db.prepare("INSERT INTO afiles (album_id, name, path, file_type, taken_date, date_source, comments, location) VALUES (1, 'g.jpg', '/p/g.jpg', 'image', ?, 'exif', 'Mariage de Rose & Marc', 'Mâcon')").run(new Date(1952, 5, 20).getTime()).lastInsertRowid);
});
const face = (f: any, status = f.person ? "confirmed" : "unassigned") => db.prepare("INSERT INTO faces (id, file_id, x, y, w, h, score, model, status, person_id) VALUES (?, ?, ?, ?, ?, ?, 0.9, 'm', ?, ?)").run(`f${Math.random()}`, file, f.x, f.y, f.w, f.h, status, f.person ?? null);
const person = (name: string, o = {}) => { const p = gen.createPerson({ name, birth_date: "1920", death_date: "1999", ...o }); gen.linkFile({ file_id: file, person_id: p.id, status: "confirmed" }); return p; };
const photo = { src: "data:image/jpeg;base64,AA", ratio: 1.5 };
const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe("ordre des numéros", () => {
  it("rang du fond d'abord, puis de gauche à droite, même si les têtes ne sont pas alignées", () => {
    const o = readingOrder([F(0.7, 0.52), F(0.1, 0.5), F(0.4, 0.21), F(0.2, 0.24), F(0.6, 0.2), F(0.4, 0.55)]);
    expect(o.map((f: any) => f.x)).toEqual([0.2, 0.4, 0.6, 0.1, 0.4, 0.7]); expect(readingOrder([])).toEqual([]);
  });
  it("les numéros restent dans la photo et évitent les visages voisins", () => {
    const boxes = [F(0.02, 0.1), F(0.02, 0.21), F(0.94, 0.89)].map((b) => ({ x: b.x * 180, y: b.y * 120, w: b.w * 180, h: b.h * 120 }));
    for (const b of placeBadges(boxes, 6, 180, 120)) { expect(b.x).toBeGreaterThanOrEqual(3); expect(b.x).toBeLessThanOrEqual(177); expect(b.y).toBeLessThanOrEqual(117);
      expect(boxes.some((f) => b.x > f.x + 1 && b.x < f.x + f.w - 1 && b.y > f.y + 1 && b.y < f.y + f.h - 1)).toBe(false); }
  });
});

describe("photo de groupe avec les noms", () => {
  it("noms, âges, lignes pour les inconnus, personnes sans visage ; visages ignorés absents ; un cadre fait à la main compte", () => {
    const rose = person("Rose Garnier"), marc = person("Marc Garnier", { birth_date: "1918" }), jules = person("Jules Lefèvre"); person("Blanche Faure");
    face(F(0.5, 0.3, rose.id)); face(F(0.3, 0.3, marc.id)); face(F(0.7, 0.3)); face(F(0.9, 0.3), "ignored");
    db.prepare("UPDATE afiles SET face_tags = ? WHERE id = ?").run(JSON.stringify([{ id: "tag_1", x: 10, y: 60, width: 6, height: 10, person: "jules lefèvre" }, { id: "tag_2", x: 50, y: 30, width: 6, height: 10, person: "Rose Garnier" }]), file);
    const d = group.read(file); expect(d.faces.map((f: any) => f.label)).toEqual(["Marc Garnier, 34 ans", "Rose Garnier, 32 ans", null, "Jules Lefèvre, 32 ans"]);
    expect(d.also).toEqual(["Blanche Faure, 32 ans"]); expect(d.count).toMatchObject({ faces: 4, named: 3, unknown: 1, dated: true }); expect(jules).toBeTruthy();
    const b = group.build(file, photo, { title: d.defaults.title }), t = texts(b.svg);
    expect(t).toContain("Mariage de Rose &amp; Marc"); expect(t).toContain("20 juin 1952 · Mâcon"); expect(t).toContain("Aussi sur la photo : Blanche Faure, 32 ans");
    expect(t.filter((x) => x === "3")).toHaveLength(2); expect(t.filter((x) => x === "5")).toHaveLength(0); expect(b.svg.match(/<path /g)).toHaveLength(1);
    expect(group.read(file, { blanks: false }).faces).toHaveLength(3); expect(group.read(file, { after: "years" }).faces[0].label).toBe("Marc Garnier (1918–1999)");
  });
  it("une personne privée ou vivante garde son numéro, sans son nom ; une date privée ne transparaît pas par l'âge", () => {
    face(F(0.1, 0.3, person("Paul Secret", { private: true }).id)); face(F(0.3, 0.3, person("Nina Moreau", { birth_date: "1950", death_date: null, living: true }).id)); face(F(0.5, 0.3, person("Odile Roux", { private_fields: ["birth"] }).id));
    const l = (o = {}) => group.read(file, o).faces.map((f: any) => f.label);
    expect(l({ hideLiving: true })).toEqual(["Personne non affichée", "Personne vivante", "Odile Roux"]); expect(l({ after: "years" })[2]).toBe("Odile Roux (?–1999)"); expect(l({ includePrivate: true })[0]).toBe("Paul Secret, 32 ans");
  });
  it("80 personnes tiennent sur une feuille, sans rien qui dépasse ; trop de monde est dit clairement", () => {
    for (let i = 0; i < 80; i++) face(F(0.02 + (i % 20) * 0.048, 0.1 + Math.floor(i / 20) * 0.2, person(`Marguerite-Joséphine Petitjean-Lamartinière ${i}`).id));
    for (const paper of ["a4", "a3"]) {
      const b = group.build(file, photo, { paper }); expect(b.textPt).toBeGreaterThanOrEqual(6.5);
      for (const m of b.svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)) { expect(Number(m[1])).toBeLessThan(b.width - 5); expect(Number(m[2])).toBeLessThanOrEqual(b.height - 11); }
    }
    expect(() => group.build(file, { ...photo, ratio: 1.5 }, { title: "x" })).not.toThrow(); expect(() => group.build(9999, photo)).toThrow("Photo introuvable");
  });
});
