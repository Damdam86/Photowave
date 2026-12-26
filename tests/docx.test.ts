import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { execFileSync } from "child_process";
import fs from "fs"; import os from "os"; import path from "path";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports } = require("../reports.cjs");
const { createBook } = require("../book.cjs");
const { renderBookDocx, imageInfo } = require("../docx.cjs");

// PNG 1×1 valide
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });

// Vérification indépendante avec python-docx : ignorée si le module n'est pas installé (ex. runners de publication).
const hasPythonDocx = (() => { try { execFileSync("python3", ["-I", "-c", "import docx"], { stdio: "ignore" }); return true; } catch { return false; } })();

describe("livre au format Word", () => {
  it.skipIf(!hasPythonDocx)("produit une archive .docx valide : titres, tableaux, image, texte échappé", () => {
    const moi = gen.createPerson({ name: "Léa <b>&Durand", birth_date: "1990" });
    const pere = gen.createPerson({ name: "Paul Durand", gender: "M", birth_date: "1960", profession: "agriculteur" });
    gen.addParent(pere.id, moi.id);
    const book = createBook(gen, db, createReports(gen, db), { portraitOf: () => PNG }).buildBook(moi.id, { generations: 2, author: "Famille" });
    const buf: Buffer = renderBookDocx(book, { generatedOn: new Date(2026, 11, 12) });
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "docx-")), "livre.docx");
    fs.writeFileSync(f, buf);
    const out = execFileSync("python3", ["-I", "-c", `
import sys, zipfile
from docx import Document
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
d = Document(sys.argv[1])
heads = [p.text for p in d.paragraphs if p.style.name.lower().startswith('heading')]
print('|'.join(heads)); print(len(d.tables)); print(len(d.inline_shapes))
print([p.text for p in d.paragraphs if 'Durand' in p.text and '<b>' in p.text][:1])
`, f]).toString().split("\n");
    expect(out[0]).toContain("Sommaire"); expect(out[0]).toContain("1. La personne de départ"); expect(out[0]).toContain("Index des noms");
    expect(Number(out[1])).toBeGreaterThan(2);
    expect(Number(out[2])).toBeGreaterThanOrEqual(2);          // couverture + portrait
    expect(out[3]).toContain("<b>");                           // le texte saisi reste du texte
  });
  it("lit les dimensions PNG et JPEG, refuse le reste", () => {
    expect(imageInfo(PNG)).toMatchObject({ ext: "png", w: 1, h: 1 });
    expect(imageInfo("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(imageInfo("https://exemple.fr/x.png")).toBeNull();
    expect(imageInfo("data:image/png;base64,AAAA")).toBeNull();
  });
});
