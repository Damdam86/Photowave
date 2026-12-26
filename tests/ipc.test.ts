import { describe, it, expect } from "vitest";
import fs from "fs";
import { createRequire } from "module";
import path from "path";

// Garde-fou : chaque canal autorisé par le preload a un handler dans le processus principal,
// et inversement (sinon un écran échoue silencieusement avec « No handler registered »).
const root = path.resolve(__dirname, "..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

const allowed = (() => {
  const src = read("preload.cjs");
  const block = src.slice(src.indexOf("const INVOKE"), src.indexOf("const LISTEN"));
  return new Set([...block.matchAll(/'([a-z0-9:_-]+)'/gi)].map((m) => m[1]));
})();
const handled = new Set([...read("electron.cjs").matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map((m) => m[1]));

describe("canaux IPC", () => {
  it("tout canal autorisé a un handler", () => {
    expect([...allowed].filter((c) => !handled.has(c))).toEqual([]);
  });
  it("tout handler est autorisé dans le preload", () => {
    expect([...handled].filter((c) => !allowed.has(c))).toEqual([]);
  });
  it("l'interface n'appelle que des canaux autorisés", () => {
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) {
          for (const m of fs.readFileSync(p, "utf8").matchAll(/\b(?:invoke|inv|ipc)\(\s*['"]([a-z0-9:_-]+)['"]/gi)) used.add(m[1]);
        }
      }
    };
    walk(path.join(root, "src"));
    // Canaux hérités sans handler : volontairement refusés par le preload, l'appelant a un repli.
    const legacy = new Set(["db:saveLibrary", "db:loadLibrary", "db:saveSettings", "db:loadSettings", "show-open-dialog",
      "select-folder", "select-files", "save-file", "init-database", "save-photo", "get-photos", "search-photos", "get-app-version"]);
    expect([...used].filter((c) => !allowed.has(c) && !legacy.has(c))).toEqual([]);
  });
});

describe("empaquetage", () => {
  const pkg = JSON.parse(read("package.json"));
  const cfg = createRequire(import.meta.url)("../electron-builder.config.cjs");
  const patterns: string[] = cfg.win.files;
  const covered = (file: string) => patterns.some((p) => p === file || (p.includes("*") && new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".+").replace(/\*/g, "[^/]*") + "$").test(file)));

  it("tous les modules du processus principal sont inclus dans l'installeur", () => {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const dir = path.posix.dirname(file);
      for (const m of read(file).matchAll(/require\(\s*['"](\.\/?[\w./-]+\.cjs)['"]\s*\)/g)) visit(path.posix.normalize(path.posix.join(dir, m[1])));
    };
    visit("electron.cjs");
    visit("preload.cjs");
    expect(seen.size).toBeGreaterThan(10);
    expect([...seen].filter((f) => !covered(f))).toEqual([]);
  });

  it("le moteur de reconnaissance est déballé de l'archive et les modèles sont fournis en ressources", () => {
    expect(cfg.asarUnpack).toContain("node_modules/onnxruntime-node/**/*");
    expect(cfg.extraResources[0]).toMatchObject({ from: "models", to: "models" });
    expect(pkg.dependencies["onnxruntime-node"]).toBeTruthy();
  });
});
