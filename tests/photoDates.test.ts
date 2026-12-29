import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
import { placeBeside } from "../src/lib/placeBeside";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { embeddedSource } = require("../photoDates.cjs");
const ms = (y: number) => new Date(y, 5, 1).getTime();

describe("date de la photo ou date du scan", () => {
  it("un appareil photo est cru, un scanner ou un fichier sans appareil ne l'est pas ; une date ancienne a été écrite exprès", () => {
    for (const [make, model, y, want] of [["Canon", "Canon EOS 80D", 2019, "exif"], ["Apple", "iPhone 13", 2022, "exif"], ["OLYMPUS", "SP-560UZ", 2008, "exif"], ["EPSON", "Perfection V600", 2024, "scan"], ["Canon", "CanoScan 9000F", 2015, "scan"],
      ["HP", "HP Scanjet G4050", 2012, "scan"], [null, null, 2024, "scan"], [null, null, 1962, "exif"], ["EPSON", "Perfection V600", 1962, "exif"]] as const) expect([model, embeddedSource({ takenMs: ms(y), make, model })]).toEqual([model, want]);
  });
  it("v14 : les scans déjà dans la bibliothèque redeviennent « à dater » ; les dates saisies et les vraies photos ne bougent pas", () => {
    const db = new Database(":memory:"); db.exec(PHOTO_DDL); migrate(db); db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run();
    const add = (n: string, src: string | null, model: string | null, y = 2024) => db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source, e_model) VALUES (1, ?, ?, ?, 5, ?, ?)").run(n, n, ms(y), src, model);
    add("scan", "exif", null); add("ancien", null, null); add("tel", "exif", "iPhone 13"); add("saisie", "user", null); add("digikam", "exif", null, 1962); add("fichier", "file", null);
    db.pragma("user_version = 13"); migrate(db);
    expect(Object.fromEntries(db.prepare("SELECT name, date_source FROM afiles").all().map((r: any) => [r.name, r.date_source]))).toEqual({ scan: "scan", ancien: "scan", tel: "exif", saisie: "user", digikam: "exif", fichier: "file" });
  });
  it("aucun âge sur une date de scan ; une seule contradiction suffit à taire les âges de tous ; une date saisie reste la vôtre", () => {
    const db = new Database(":memory:"); db.exec(PHOTO_DDL); migrate(db); const gen = createGenealogy(db); db.prepare("INSERT INTO albums (id, path, name) VALUES (1, '/p', 'p')").run();
    const a = gen.createPerson({ name: "Louis Moreau", birth_date: "1909", death_date: "1999" }), b = gen.createPerson({ name: "Léa Moreau", birth_date: "1986" });
    const id = Number(db.prepare("INSERT INTO afiles (album_id, name, path, taken_date, modified_at, date_source) VALUES (1, 'n.jpg', '/n.jpg', ?, 5, 'scan')").run(ms(2024)).lastInsertRowid);
    for (const p of [a, b]) db.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?, ?, 'confirmed')").run(id, p.id);
    const see = () => gen.peopleOnFile(id).map((p: any) => [p.name, p.age, p.dateReliable, p.warning]).sort((a: any, b: any) => a[0].localeCompare(b[0], "fr"));
    expect(see()).toEqual([["Léa Moreau", null, false, null], ["Louis Moreau", null, false, null]]);
    db.prepare("UPDATE afiles SET date_source = 'exif'").run(); expect(see()).toEqual([["Léa Moreau", null, false, null], ["Louis Moreau", null, false, "after-death"]]);
    db.prepare("UPDATE afiles SET date_source = 'user', taken_date = ?").run(ms(1996)); expect(see()).toEqual([["Léa Moreau", 10, true, null], ["Louis Moreau", 87, true, null]]);
  });
});

describe("case « Qui est-ce ? »", () => {
  it("toujours entière dans la visionneuse, où que soit le visage, et hors du cadre dès qu'il y a la place", () => {
    const area = { width: 895, height: 838 }, box = { width: 240, height: 260 };
    for (const [w, h] of [[60, 60], [350, 370], [860, 800]]) for (let x = 0; x + w <= area.width; x += 60) for (let y = 0; y + h <= area.height; y += 60) {
      const p = placeBeside({ left: x, top: y, width: w, height: h }, box, area);
      expect(p.left).toBeGreaterThanOrEqual(0); expect(p.top).toBeGreaterThanOrEqual(0); expect(p.left + box.width).toBeLessThanOrEqual(area.width); expect(p.top + box.height).toBeLessThanOrEqual(area.height);
      if (w <= 350) expect(p.left + box.width <= x || p.left >= x + w || p.top + box.height <= y || p.top >= y + h).toBe(true);
    }
  });
});
