import { describe, it, expect, beforeEach } from "vitest";
import { applyAppearance, loadAppearance, saveAppearance, DEFAULTS, PALETTES } from "../src/lib/appearance";

// Pas de DOM dans ces tests : une racine minimale et un localStorage factices suffisent.
const fakeRoot = () => {
  const classes = new Set<string>(), attrs = new Map<string, string>();
  return {
    classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)), contains: (c: string) => classes.has(c) },
    style: { fontSize: "", colorScheme: "" },
    setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k), getAttribute: (k: string) => attrs.get(k) ?? null, hasAttribute: (k: string) => attrs.has(k),
  } as any;
};
beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() };
});
describe("apparence", () => {
  it("applique palette claire, taille du texte, contraste et grandes zones, puis revient aux valeurs par défaut", () => {
    const r = fakeRoot();
    applyAppearance({ palette: "lavande", textSize: 130, contrast: "high", bigTargets: true }, r);
    expect(r.classList.contains("light")).toBe(true);
    expect(r.getAttribute("data-palette")).toBe("lavande");
    expect(r.style.fontSize).toBe("130%"); expect(r.style.colorScheme).toBe("light");
    expect(r.getAttribute("data-contrast")).toBe("high"); expect(r.getAttribute("data-targets")).toBe("big");
    applyAppearance(DEFAULTS, r);
    expect(r.classList.contains("light")).toBe(false); expect(r.hasAttribute("data-palette")).toBe(false); expect(r.style.fontSize).toBe("");
    expect(r.hasAttribute("data-contrast")).toBe(false); expect(r.hasAttribute("data-targets")).toBe(false);
  });
  it("sauvegarde et relit ; valeurs invalides ignorées ; ancien réglage clair/sombre repris", () => {
    saveAppearance({ palette: "foret", textSize: 115, contrast: "normal", bigTargets: false });
    expect(loadAppearance()).toMatchObject({ palette: "foret", textSize: 115 });
    localStorage.setItem("pw-appearance", JSON.stringify({ palette: "nimporte", textSize: 999 }));
    expect(loadAppearance()).toMatchObject({ palette: "dark", textSize: 100 });
    localStorage.removeItem("pw-appearance"); localStorage.setItem("pw-theme", "light");
    expect(loadAppearance().palette).toBe("light");
    expect(PALETTES.length).toBe(7);
  });
});
