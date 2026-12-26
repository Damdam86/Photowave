import { describe, it, expect } from "vitest";
import { weekdayLabel, weekdayOfText, historyBetween } from "../src/lib/history";
describe("repères & jour de la semaine", () => {
  it("jours connus", () => {
    expect(weekdayLabel(1789, 7, 14)).toBe("mar 14 juil. 1789");
    expect(weekdayOfText("14 juillet 1789")).toBe("mar 14 juil. 1789");
    expect(weekdayOfText("14/07/1789")).toBe("mar 14 juil. 1789");
    expect(weekdayOfText("1789-07-14")).toBe("mar 14 juil. 1789");
    expect(weekdayOfText("1er février 1900")).toBe("jeu 1 févr. 1900");
  });
  it("dates incomplètes ou impossibles : rien", () => {
    expect(weekdayOfText("juillet 1789")).toBeNull();
    expect(weekdayOfText("1789")).toBeNull();
    expect(weekdayOfText("31/02/1990")).toBeNull();
    expect(weekdayOfText("12 mars 1500")).toBeNull();
  });
  it("repères d'une vie", () => {
    const l = historyBetween(1890, 1950).map((h) => h.label);
    expect(l).toContain("Première Guerre mondiale"); expect(l).toContain("Seconde Guerre mondiale");
    expect(l).not.toContain("Mai 68");
  });
});
