import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");

let db: any, gen: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); });
const P = (name: string, birth?: string) => gen.createPerson({ name, birth_date: birth });
const kid = (parents: any[], c: any) => parents.forEach((p) => gen.addParent(p.id, c.id));
const names = (list: any[]) => list.map((x) => x.name);

describe("famille étendue", () => {
  it("grands-parents, oncles et tantes, cousins, neveux, petits-enfants et beaux-parents", () => {
    const gpa = P("Grand-père", "1900"), gma = P("Grand-mère", "1905");
    const papa = P("Papa", "1930"), tante = P("Tante", "1935"), oncle = P("Oncle", "1938");
    kid([gpa, gma], papa); kid([gpa, gma], tante); kid([gpa, gma], oncle);
    const maman = P("Maman");
    const moi = P("Moi", "1960"), frere = P("Frère", "1962");
    kid([papa, maman], moi); kid([papa, maman], frere);
    const cousin = P("Cousin", "1965"), cousine = P("Cousine", "1968"); kid([tante], cousin); kid([oncle], cousine);
    const neveu = P("Neveu", "1990"); kid([frere], neveu);
    const nadia = P("Nadia"), beaupere = P("Beau-père"); gen.addUnion(moi.id, nadia.id); kid([beaupere], nadia);
    const fils = P("Fils", "1990"), petit = P("Petit-fils", "2015"); kid([moi, nadia], fils); kid([fils], petit);
    const r = gen.relatives(moi.id);
    expect(names(r.grandparents)).toEqual(["Grand-père", "Grand-mère"]);
    expect(names(r.auntsUncles)).toEqual(["Tante", "Oncle"]);
    expect(names(r.cousins)).toEqual(["Cousin", "Cousine"]);
    expect(names(r.nephewsNieces)).toEqual(["Neveu"]);
    expect(names(r.grandchildren)).toEqual(["Petit-fils"]);
    expect(names(r.inLaws)).toEqual(["Beau-père"]);
  });
  it("ne se compte pas lui-même ni sa fratrie parmi les cousins, même si les lignées se croisent", () => {
    const g = P("G"), a = P("A"), b = P("B"), moi = P("Moi"), cousin = P("Cousin");
    kid([g], a); kid([g], b); kid([a], moi); kid([a, b], cousin);        // cousin issu de A et de B : aussi demi-frère de Moi
    const r = gen.relatives(moi.id);
    expect(names(r.cousins)).not.toContain("Moi");
    expect(names(r.cousins)).not.toContain("Cousin");                    // c'est aussi un demi-frère : il n'est pas compté en cousin
    expect(names(r.auntsUncles)).toEqual(["B"]);
  });
  it("sans famille : listes vides ; personne inconnue : erreur", () => {
    const solo = P("Seul");
    expect(Object.values(gen.relatives(solo.id)).every((l: any) => l.length === 0)).toBe(true);
    expect(() => gen.relatives("x")).toThrow();
  });
  it("arrière-grands-parents", () => {
    const a = P("Arr"), g = P("Gp"), p = P("Pa"), m = P("Moi");
    kid([a], g); kid([g], p); kid([p], m);
    expect(names(gen.relatives(m.id).greatGrandparents)).toEqual(["Arr"]);
  });
});
