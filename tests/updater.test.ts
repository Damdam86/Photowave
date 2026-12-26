import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { createUpdater, FIRST_CHECK_DELAY_MS } = require("../updater.cjs");

function setup(over: any = {}) {
  const handlers: Record<string, (...a: any[]) => any> = {};
  const calls: string[] = [];
  const autoUpdater: any = {
    on: (e: string, f: any) => { handlers[e] = f; },
    checkForUpdates: async () => { calls.push("check"); if (over.checkThrows) throw new Error("hors ligne"); },
    quitAndInstall: () => calls.push("install"),
  };
  const boxes: any[] = [];
  const dialog = { showMessageBox: async (_w: any, o: any) => { boxes.push(o); return { response: over.answer ?? 0 }; } };
  const updater = createUpdater({
    autoUpdater, dialog, getWindow: () => null, isPackaged: over.isPackaged ?? true, isEnabled: () => over.enabled ?? true,
    log: { warn: () => {} }, env: over.env ?? {}, platform: over.platform ?? "win32",
  });
  return { updater, autoUpdater, handlers, calls, boxes };
}

describe("mises à jour automatiques", () => {
  it("n'agit jamais en développement, ni pour un .deb Linux, ni si on la coupe par variable d'environnement", async () => {
    for (const over of [{ isPackaged: false }, { platform: "linux" }, { env: { PHOTOWAVE_NO_UPDATE: "1" } }]) {
      const s = setup(over);
      expect(await s.updater.check()).toEqual({ status: "unsupported" });
      expect(s.calls).toEqual([]);
      expect(s.updater.startAutomatic(() => {})).toBe(false);
    }
  });

  it("AppImage Linux : prise en charge", async () => {
    expect((await setup({ platform: "linux", env: { APPIMAGE: "/x/y.AppImage" } }).updater.check()).status).toBe("checked");
  });

  it("vérification au démarrage : différée, et annulée si l'utilisateur a désactivé entre-temps", () => {
    let enabled = true, run: any = null, delay = 0;
    const s = setup();
    const u = createUpdater({ autoUpdater: s.autoUpdater, dialog: { showMessageBox: async () => ({ response: 1 }) }, getWindow: () => null, isPackaged: true, isEnabled: () => enabled, log: { warn() {} }, env: {}, platform: "win32" });
    expect(u.startAutomatic((f: any, ms: number) => { run = f; delay = ms; })).toBe(true);
    expect(delay).toBe(FIRST_CHECK_DELAY_MS);
    enabled = false; run();
    expect(s.calls).toEqual([]);
    expect(setup({ enabled: false }).updater.startAutomatic(() => {})).toBe(false);
  });

  it("mise à jour téléchargée : propose de redémarrer, installe seulement si on accepte", async () => {
    let s = setup({ answer: 0 });
    await s.updater.check();
    await s.handlers["update-downloaded"]({ version: "1.4.0" });
    expect(s.boxes[0].message).toContain("1.4.0");
    expect(s.boxes[0].detail).toMatch(/données ne sont pas modifiées/);
    expect(s.calls).toContain("install");
    s = setup({ answer: 1 });
    await s.updater.check();
    await s.handlers["update-downloaded"]({ version: "1.4.0" });
    expect(s.calls).not.toContain("install");
  });

  it("silencieux au démarrage ; messages clairs quand l'utilisateur demande lui-même", async () => {
    let s = setup();
    await s.updater.check();
    s.handlers["update-not-available"]();
    s.handlers["error"](new Error("x"));
    expect(s.boxes).toEqual([]);
    s = setup();
    await s.updater.check({ manual: true });
    s.handlers["update-not-available"]();
    expect(s.boxes[0].message).toMatch(/dernière version/);
    await s.updater.check({ manual: true });
    s.handlers["error"](new Error("x"));
    expect(s.boxes[1].message).toMatch(/Impossible de vérifier/);
  });

  it("une panne réseau ne plante rien", async () => {
    expect(await setup({ checkThrows: true }).updater.check()).toEqual({ status: "error" });
  });
});
