import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const require = createRequire(import.meta.url);
const { sanitizeBaseName, applyRenamePattern, uniquePathInDir, toIdList } = require("../fsSafe.cjs");

describe("sanitizeBaseName", () => {
  it("neutralise les traversées de chemin", () => {
    expect(sanitizeBaseName("../../etc/passwd")).not.toMatch(/[\\/]/);
    expect(sanitizeBaseName("..")).toBe("photo");
    expect(sanitizeBaseName("a\\b/c")).toBe("a_b_c");
  });
  it("refuse les noms réservés Windows et vides", () => {
    expect(sanitizeBaseName("CON")).toBe("photo");
    expect(sanitizeBaseName("   ")).toBe("photo");
  });
  it("garde les accents", () => {
    expect(sanitizeBaseName("Noël été 1987")).toBe("Noël été 1987");
  });
});

describe("applyRenamePattern", () => {
  it("remplace les variables", () => {
    expect(applyRenamePattern("{date}_{counter}", { date: "2020-01-02", name: "IMG", counter: "0001" })).toBe("2020-01-02_0001");
  });
  it("ne sort jamais du dossier", () => {
    const r = applyRenamePattern("../{name}", { date: "d", name: "x", counter: "1" });
    expect(r).not.toMatch(/[\\/]/);
  });
});

describe("uniquePathInDir", () => {
  it("n'écrase jamais un fichier existant", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-"));
    fs.writeFileSync(path.join(dir, "a.jpg"), "1");
    fs.writeFileSync(path.join(dir, "a_1.jpg"), "2");
    expect(uniquePathInDir(dir, "a", ".jpg")).toBe(path.join(dir, "a_2.jpg"));
    fs.rmSync(dir, { recursive: true });
  });
  it("accepte de renommer un fichier vers lui-même", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-"));
    const f = path.join(dir, "a.jpg");
    fs.writeFileSync(f, "1");
    expect(uniquePathInDir(dir, "a", ".jpg", fs.existsSync, f)).toBe(f);
    fs.rmSync(dir, { recursive: true });
  });
});

describe("toIdList", () => {
  it("valide les identifiants venant du renderer", () => {
    expect(toIdList([1, "2"])).toEqual([1, 2]);
    expect(() => toIdList("1")).toThrow();
    expect(() => toIdList([1, -3])).toThrow();
    expect(() => toIdList([1.5])).toThrow();
  });
});
