import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const cfg = createRequire(import.meta.url)("../electron-builder.config.cjs");

describe("installeur : configuration", () => {
  it("fabrique de vrais installeurs sur les trois systèmes (pas un dossier à décompresser)", () => {
    const targets = (os: string) => cfg[os].target.map((t: any) => t.target);
    expect(targets("win")).toContain("nsis");
    expect(targets("win")).not.toContain("dir");
    expect(targets("mac")).toContain("dmg");
    expect(targets("linux")).toContain("AppImage");
    expect(cfg.nsis).toMatchObject({ oneClick: true, perMachine: false });   // double-clic, sans droits administrateur
  });

  it("l'icône existe là où l'outil de fabrication la cherche", () => {
    expect(cfg.directories.buildResources).toBe("build");
    expect(fs.existsSync(path.join(root, "build", "icon.png"))).toBe(true);
  });

  it("publie sur GitHub Releases (pour les mises à jour automatiques) avec des noms de fichiers stables pour le site", () => {
    // Le workflow Release impose le dépôt où il tourne : ce peut être la copie (« fork ») d'un contributeur.
    const [owner, repo] = (process.env.DEPOT_TELECHARGEMENTS || pkg.repository.url.match(/github\.com\/(.+?)\.git$/)[1]).split("/");
    expect(cfg.publish[0]).toMatchObject({ provider: "github", owner, repo });
    expect(cfg.artifactName).not.toContain("${version}");   // lien permanent depuis le site
    expect(cfg.artifactName).toContain("${os}");
  });

  it("n'embarque que les binaires du système visé (ONNX Runtime pèse ~70 Mo par système)", () => {
    const excluded = (os: string) => cfg[os].files.filter((f: string) => f.startsWith("!node_modules/onnxruntime-node/bin/")).join();
    expect(excluded("win")).toMatch(/darwin/); expect(excluded("win")).toMatch(/linux/); expect(excluded("win")).not.toMatch(/win32/);
    expect(excluded("mac")).toMatch(/win32/); expect(excluded("mac")).toMatch(/linux/); expect(excluded("mac")).not.toMatch(/darwin/);
    expect(excluded("linux")).toMatch(/win32/); expect(excluded("linux")).toMatch(/darwin/); expect(excluded("linux")).not.toMatch(/linux\//);
    expect(excluded("linux")).toMatch(/providers_\{cuda,tensorrt\}/);   // accélération NVIDIA : 335 Mo inutiles
    for (const [os, own] of [["win", "win32"], ["mac", "darwin"], ["linux", "linux"]]) {   // SQLite : chaque système garde son binaire, et lui seul
      const sqlite = cfg[os].files.filter((f: string) => f.includes("better-sqlite3/prebuilds/"));
      expect(sqlite).toHaveLength(3); expect(sqlite.join()).not.toContain(`/${own}-`);
    }
  });

  it("dependencies = uniquement ce que le processus principal charge à l'exécution (le reste est dans l'interface empaquetée par Vite)", () => {
    const req = createRequire(import.meta.url);
    const main = ["electron.cjs", "preload.cjs", "updater.cjs", "db.cjs", "genealogy.cjs", "migrations.cjs", "hashing.cjs", "sidecarSync.cjs", "xmp.cjs", "gedcomImport.cjs",
      "fsSafe.cjs", "fuzzyDate.cjs", "imageFiles.cjs", "imageWorker.cjs", "thumbnailCache.cjs", ...fs.readdirSync(path.join(root, "faces")).map((f) => `faces/${f}`).filter((f) => f.endsWith(".cjs")),
      ...fs.readdirSync(path.join(root, "geneart")).map((f) => `geneart/${f}`).filter((f) => f.endsWith(".cjs"))];
    const builtins = new Set(req("module").builtinModules);
    const used = new Set<string>();
    for (const f of main) {
      const src = fs.readFileSync(path.join(root, f), "utf8");
      for (const m of src.matchAll(/(?:require|import)\(\s*['"]([^./'"][^'"]*)['"]\s*\)/g)) {
        const name = m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0];
        if (name !== "electron" && !builtins.has(name) && !builtins.has(name.replace(/^node:/, ""))) used.add(name);
      }
    }
    // tout ce qui est chargé existe en dépendance de production…
    expect([...used].filter((n) => !(n in pkg.dependencies))).toEqual([]);
    // …et rien d'inutile n'alourdit l'installeur
    expect(Object.keys(pkg.dependencies).filter((n) => !used.has(n))).toEqual([]);
  });

  it("liste blanche : ni sources, ni tests, ni documents, ni modèles dans l'archive de l'application", () => {
    const positives = cfg.win.files.filter((f: string) => !f.startsWith("!"));
    for (const dev of ["src", "tests", "docs", "e2e", "scripts", "public", "models", "release", "build"]) {
      expect(positives.some((f: string) => f === dev || f.startsWith(dev + "/")), dev).toBe(false);
    }
    expect(positives).not.toContain("**/*");
    // les trois plateformes embarquent la même application
    const base = (os: string) => cfg[os].files.filter((f: string) => !/^!node_modules\/(onnxruntime-node\/bin|better-sqlite3\/prebuilds)\//.test(f));
    expect(base("mac")).toEqual(base("win")); expect(base("linux")).toEqual(base("win"));
  });

  it("tous les fichiers du processus principal sont dans l'installeur", () => {
    for (const f of ["electron.cjs", "preload.cjs", "updater.cjs"]) expect(cfg.win.files).toContain(f);
    expect(pkg.main).toBe("electron.cjs");
    expect(pkg.build).toBeUndefined();   // une seule configuration : electron-builder.config.cjs
  });
});

describe("contrôle avant fabrication", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-rel-"));
    fs.mkdirSync(path.join(tmp, "build")); fs.mkdirSync(path.join(tmp, "models"));
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ version: "1.2.3" }));
    fs.copyFileSync(path.join(root, "build", "icon.png"), path.join(tmp, "build", "icon.png"));
    fs.writeFileSync(path.join(tmp, "models", "manifest.json"), JSON.stringify({ models: [{ file: "a.onnx", sha256: null }] }));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const run = async (opts: object) => (await import("../scripts/check-release-inputs.mjs")).checkReleaseInputs({ root: tmp, ...opts });

  it("signale un modèle absent, ou le tolère pour un essai local", async () => {
    expect((await run({})).problems.join()).toMatch(/Modèle absent/);
    const lenient = await run({ allowMissingModels: true });
    expect(lenient.ok).toBe(true);
    expect(lenient.warnings.join()).toMatch(/Modèle absent/);
  });

  it("exige des empreintes épinglées pour une publication", async () => {
    fs.writeFileSync(path.join(tmp, "models", "a.onnx"), Buffer.alloc(2048));
    expect((await run({})).ok).toBe(true);
    expect((await run({ requirePinned: true })).problems.join()).toMatch(/non épinglée/);
    expect((await run({ env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.2.3" } })).problems.join()).toMatch(/non épinglée/);
    fs.writeFileSync(path.join(tmp, "models", "manifest.json"), JSON.stringify({ models: [{ file: "a.onnx", sha256: "a".repeat(64) }] }));
    expect((await run({ env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.2.3" } })).ok).toBe(true);
  });

  it("refuse une étiquette qui ne correspond pas à la version", async () => {
    fs.writeFileSync(path.join(tmp, "models", "a.onnx"), Buffer.alloc(2048));
    fs.writeFileSync(path.join(tmp, "models", "manifest.json"), JSON.stringify({ models: [{ file: "a.onnx", sha256: "a".repeat(64) }] }));
    expect((await run({ env: { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v9.9.9" } })).problems.join()).toMatch(/ne correspond pas/);
  });

  it("refuse une icône absente, trop petite ou qui n'est pas un PNG", async () => {
    fs.writeFileSync(path.join(tmp, "models", "a.onnx"), Buffer.alloc(2048));
    fs.writeFileSync(path.join(tmp, "build", "icon.png"), "pas un png");
    expect((await run({})).problems.join()).toMatch(/PNG valide/);
    fs.unlinkSync(path.join(tmp, "build", "icon.png"));
    expect((await run({})).problems.join()).toMatch(/Icône absente/);
  });
});
