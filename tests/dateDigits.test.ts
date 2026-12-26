import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { parseDate, toFrench } = require("../fuzzyDate.cjs");
describe("date tapée en chiffres", () => {
  it("12061930 = 12 juin 1930", () => {
    expect(parseDate("12061930")).toMatchObject({ from: 19300612, to: 19300612 });
    expect(toFrench("12061930")).toBe("12 juin 1930");
  });
  it("jour ou mois impossible : refusé ; année seule inchangée", () => {
    expect(parseDate("31021930").from ?? null).toBeNull();
    expect(parseDate("1930")).toMatchObject({ from: 19300101, to: 19301231 });
  });
});
