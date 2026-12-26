import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import fs from "fs"; import os from "os"; import path from "path";
const require = createRequire(import.meta.url);
const { createAutoBackup } = require("../autoBackup.cjs");

let dir: string, ext: string, store: Record<string, string>, clock: Date, svc: any;
const fakeDb = { backupTo: (p: string) => fs.writeFileSync(p, "db"), gen: { meta: {
  get: (k: string) => store[k] ?? null, set: (k: string, v: string) => { store[k] = v; }, del: (k: string) => { delete store[k]; } } } };
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pwb-")); ext = fs.mkdtempSync(path.join(os.tmpdir(), "pwe-")); store = {}; clock = new Date(2026, 11, 12, 9);
  svc = createAutoBackup({ db: fakeDb, dataDir: dir, now: () => clock });
});

describe("sauvegarde automatique", () => {
  it("une sauvegarde par jour ; pas de doublon le même jour ; force possible", () => {
    expect(svc.run()).toMatchObject({ local: true, error: null });
    expect(svc.run().local).toBe(false);
    expect(svc.run({ force: true }).local).toBe(true);
    expect(fs.readdirSync(path.join(dir, "sauvegardes"))).toEqual(["PhotoWave-sauvegarde-2026-12-12.db"]);
    expect(svc.status()).toMatchObject({ enabled: true, last: "2026-12-12", count: 1 });
  });
  it("garde 7 jours en local", () => {
    for (let d = 1; d <= 10; d++) { clock = new Date(2026, 11, d, 9); svc.run(); }
    const f = fs.readdirSync(path.join(dir, "sauvegardes"));
    expect(f).toHaveLength(7); expect(f[0]).toContain("2026-12-04");
  });
  it("copie vers le dossier secondaire quand il est présent, réessaie quand il revient", () => {
    svc.setExternalDir(ext);
    expect(svc.run().external).toBe(true);
    expect(fs.readdirSync(ext)).toHaveLength(1);
    // clé débranchée le lendemain : pas d'erreur, local fait
    clock = new Date(2026, 11, 13, 9);
    const gone = path.join(os.tmpdir(), "pwe-gone-" + Date.now());
    fs.renameSync(ext, gone);
    const r = svc.run();
    expect(r).toMatchObject({ local: true, external: false, error: null });
    expect(svc.status().externalPresent).toBe(false);
    fs.renameSync(gone, ext);                                 // clé rebranchée : la copie du jour part
    expect(svc.run().external).toBe(true);
    expect(fs.readdirSync(ext)).toHaveLength(2);
  });
  it("refuse un dossier inexistant ou relatif ; ne touche pas aux autres fichiers du dossier secondaire", () => {
    expect(() => svc.setExternalDir("/nope/nope")).toThrow();
    expect(() => svc.setExternalDir("relatif")).toThrow();
    fs.writeFileSync(path.join(ext, "mes-photos.jpg"), "x");
    svc.setExternalDir(ext);
    for (let d = 1; d <= 20; d++) { clock = new Date(2026, 11, d, 9); svc.run(); }
    expect(fs.readdirSync(ext).filter((f) => f.endsWith(".db"))).toHaveLength(14);
    expect(fs.existsSync(path.join(ext, "mes-photos.jpg"))).toBe(true);
  });
  it("peut être arrêtée", () => { svc.setEnabled(false); expect(svc.status().enabled).toBe(false); });
});
