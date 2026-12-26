import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import Ajv from "ajv/dist/2020";

const require = createRequire(import.meta.url);
const spec = require("../geneart/projectSpec.cjs");

const dir = path.resolve(__dirname, "../docs/geneart-project/v1");
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const schema = read("geneart-project-v1.schema.json");
const ajv = new Ajv({ allErrors: true, strict: true });
const validateSchema = ajv.compile(schema);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe("geneart-project v1 — exemples", () => {
  for (const f of ["minimal.json", "family.json"]) {
    it(`${f} est valide (schéma JSON et validateur)`, () => {
      const p = read(`examples/${f}`);
      expect(validateSchema(p), JSON.stringify(validateSchema.errors)).toBe(true);
      expect(spec.validateProject(p)).toEqual({ ok: true, errors: [] });
    });
  }

  it("conversion en cases d'affiche : résultat de référence partagé avec GeneArt", () => {
    const slots = spec.posterSlots(read("examples/family.json"));
    const golden = read("examples/family.poster-slots.json");
    expect(slots.generations).toBe(golden.generations);
    expect(slots.people).toHaveLength(127);
    const trimmed = slots.people.slice(0, golden.people.length);
    expect(trimmed).toEqual(golden.people);
    expect(slots.people.slice(golden.people.length).every((p: any) => !p.first && !p.last && !p.birth && !p.death)).toBe(true);
    expect(spec.filledSlots(slots)).toBe(7);
  });
});

// [description, mutation, détectée par le schéma JSON aussi ?]
const mutations: [string, (p: any) => void, boolean][] = [
  ["format inconnu", (p) => { p.format = "autre"; }, true],
  ["version 2", (p) => { p.version = 2; }, true],
  ["champ inattendu (fuite de données)", (p) => { p.people[0].notes = "secret"; }, true],
  ["champ inattendu à la racine", (p) => { p.photos = []; }, true],
  ["titre vide", (p) => { p.title = ""; }, true],
  ["identifiant invalide", (p) => { p.people[0].id = "a b"; }, true],
  ["sexe inconnu", (p) => { p.people[1].sex = "X"; }, true],
  ["année hors limites", (p) => { p.people[1].birth.year = 3000; }, true],
  ["génération hors limites", (p) => { p.options.generations = 9; }, true],
  ["média non image", (p) => { p.media[0].mime = "image/svg+xml"; }, true],
  ["média trop gros", (p) => { p.media[0].bytes = 9_000_000; }, true],
  ["empreinte mal formée", (p) => { p.media[0].sha256 = "ABC"; }, true],
  ["type de média inconnu", (p) => { p.media[0].kind = "album"; }, true],
  ["caractère de contrôle dans un nom", (p) => { p.people[1].given = "Tho\u0000mas"; }, false],
  ["racine inconnue", (p) => { p.root = "fantome"; }, false],
  ["identifiant de personne en double", (p) => { p.people[2].id = p.people[1].id; }, false],
  ["parent inconnu", (p) => { p.parents[0].parent = "fantome"; }, false],
  ["personne parent d'elle-même", (p) => { p.parents[0] = { child: "claire", parent: "claire" }; }, false],
  ["lien de filiation en double", (p) => { p.parents.push({ ...p.parents[0] }); }, false],
  ["cycle de filiation", (p) => { p.parents.push({ child: "louis", parent: "camille" }); }, false],
  ["union d'une personne avec elle-même", (p) => { p.unions[0].b = p.unions[0].a; }, false],
  ["portrait d'une personne inconnue", (p) => { p.media[0].person = "fantome"; }, false],
  ["portrait qui ne correspond à aucun média", (p) => { p.people[1].portrait = "m-inexistant"; }, false],
  ["deux portraits pour une personne", (p) => { p.media.push({ ...p.media[0], id: "m2" }); }, false],
  ["plus de 4 parents", (p) => { for (const x of ["pierre", "jeanne", "louis", "thomas", "claire"]) if (x !== "camille") p.parents.push({ child: "inconnue", parent: x }); }, false],
];

describe("geneart-project v1 — rejets", () => {
  for (const [name, mutate, structural] of mutations) {
    it(name, () => {
      const p = clone(read("examples/family.json"));
      mutate(p);
      expect(spec.validateProject(p).ok, name).toBe(false);
      if (structural) expect(validateSchema(p), name).toBe(false);
    });
  }

  it("refuse ce qui n'est pas un objet et limite le nombre d'erreurs", () => {
    expect(spec.validateProject(null).ok).toBe(false);
    expect(spec.validateProject([]).ok).toBe(false);
    const p = clone(read("examples/family.json"));
    p.people = Array.from({ length: 50 }, () => ({ id: "!" }));
    expect(spec.validateProject(p).errors.length).toBeLessThanOrEqual(spec.LIMITS.maxErrors);
  });
});

describe("conversion en cases d'affiche", () => {
  const person = (id: string, extra: object = {}) => ({ id, given: id, ...extra });
  const project = (people: any[], parents: any[], extra: object = {}) => ({ format: "geneart-project", version: 1, title: "t", root: people[0].id, people, parents, ...extra });

  it("place le père (M) et la mère (F) quel que soit l'ordre des liens", () => {
    const p = project([person("r"), person("m", { sex: "F" }), person("f", { sex: "M" })], [{ child: "r", parent: "m" }, { child: "r", parent: "f" }]);
    const s = spec.posterSlots(p);
    expect([s.people[1].first, s.people[2].first]).toEqual(["f", "m"]);
  });

  it("un seul parent : une mère va en case 2, un père ou un parent de sexe inconnu en case 1", () => {
    const mom = spec.posterSlots(project([person("r"), person("m", { sex: "F" })], [{ child: "r", parent: "m" }]));
    expect([mom.people[1].first, mom.people[2].first]).toEqual(["", "m"]);
    const unknown = spec.posterSlots(project([person("r"), person("x")], [{ child: "r", parent: "x" }]));
    expect([unknown.people[1].first, unknown.people[2].first]).toEqual(["x", ""]);
  });

  it("les parents biologiques passent avant les adoptifs", () => {
    const p = project([person("r"), person("a", { sex: "M" }), person("b", { sex: "F" }), person("c", { sex: "M" })],
      [{ child: "r", parent: "a", kind: "adoptive" }, { child: "r", parent: "b", kind: "biological" }, { child: "r", parent: "c", kind: "biological" }]);
    const s = spec.posterSlots(p);
    expect([s.people[1].first, s.people[2].first]).toEqual(["c", "b"]);
  });

  it("respecte le nombre de générations et la racine demandée", () => {
    const base = read("examples/family.json");
    const two = spec.posterSlots(base, { generations: 2 });
    expect(two.people.filter((x: any) => x.first).length).toBe(3);   // personne + père + mère
    const fromThomas = spec.posterSlots(base, { rootId: "thomas" });
    expect([fromThomas.people[0].first, fromThomas.people[1].first, fromThomas.people[2].first]).toEqual(["Thomas", "Louis", "Jeanne"]);
  });

  it("années : année structurée, sinon extraite du texte", () => {
    expect(spec.yearText({ year: 1950 })).toBe("1950");
    expect(spec.yearText({ text: "vers 1950" })).toBe("1950");
    expect(spec.yearText({ text: "sans date" })).toBe("");
    expect(spec.yearText(undefined)).toBe("");
  });
});
