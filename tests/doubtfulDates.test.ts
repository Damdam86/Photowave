import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { parseDate, toGedcom } = require("../fuzzyDate.cjs");
const { parseGedcom } = require("../gedcomImport.cjs");
const read = (t: string) => { const p = parseDate(t); return [p.kind, p.from, p.to]; };

describe("dates écrites avec un doute", () => {
  it.each(["1850 ?", "1850?", "1850 (?)", "? 1850", "± 1850", "±1850", "+/- 1850", "+- 1850", "vers 1850 ?"])("« %s » se lit comme « vers 1850 »", (t) => {
    expect(read(t)).toEqual(["about", 18500101, 18501231]);
    expect(parseDate(t).text).toBe(t);
    expect(toGedcom(t)).toBe("ABT 1850");
  });
  it.each([
    ["1850 ou 1851", 18500101, 18511231, "BET 1850 AND 1851"], ["1851 ou 1850", 18500101, 18511231, "BET 1850 AND 1851"], ["1850 or 1851", 18500101, 18511231, "BET 1850 AND 1851"],
    ["1850 ou 51", 18500101, 18511231, "BET 1850 AND 1851"], ["12 ou 13 mai 1850", 18500512, 18500513, "BET 12 MAY 1850 AND 13 MAY 1850"],
    ["mai ou juin 1850", 18500501, 18500630, "BET MAY 1850 AND JUN 1850"], ["1850 ou 1851 ?", 18500101, 18511231, "BET 1850 AND 1851"],
  ])("« %s » est un intervalle", (t, from, to, ged) => { expect(read(t)).toEqual(["between", from, to]); expect(toGedcom(t)).toBe(ged); });
  it("garde le sens de « avant … ? » et n'invente rien quand il n'y a pas de date", () => {
    expect(read("avant 1850 ?")).toEqual(["before", null, 18491231]);
    for (const t of ["?", "??", "Paris ou Lyon", "1850 ou jamais", "né ? à Paris", "ou"]) expect(parseDate(t).parts).toBeUndefined();
  });
  it("un doute sur une date d'un autre calendrier garde son calendrier", () => {
    const p = parseDate("12 germinal an VII ?"); expect(p.kind).toBe("about"); expect(p.from).toBe(17990401); expect(p.calendar).toBe("republicain");
  });
  it("à l'import d'un GEDCOM, le texte est gardé tel quel", () => {
    const d = (v: string) => parseGedcom(`0 HEAD\n0 @I1@ INDI\n1 NAME Louis /Moreau/\n1 BIRT\n2 DATE ${v}\n0 TRLR`).individuals[0].birth.date;
    expect(d("(1850 ?)")).toBe("1850 ?"); expect(d("1850 ou 1851")).toBe("1850 ou 1851"); expect(d("ABT 1850")).toBe("vers 1850");
  });
});
