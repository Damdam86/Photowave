import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";
import { describeRule, ideaName, ruleName } from "../src/lib/smartRule";

const require = createRequire(import.meta.url);
let tmp: string, db: any, n = 0;
const P: Record<string, string> = {};
const ids: Record<string, number[]> = {};
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
function photo(who: string[], taken: number | null, o: { place?: string; source?: string } = {}) {
  const name = `f${++n}.jpg`;
  const id = db.upsertFile({ album_id: ids.root[0], name, path: path.join(tmp, name), size: 1, file_type: "jpg", width: 10, height: 10, modified_at: 1, taken_date: taken, date_source: o.source ?? "exif", e_make: null, e_model: null, e_lens: null, location: o.place ?? null, gps_lat: null, gps_lon: null });
  for (const w of who) db.sqlite.prepare("INSERT INTO media_people (file_id, person_id, status) VALUES (?, ?, 'confirmed')").run(id, P[w]);
  return id;
}
const HOME = "Cluny, Saône-et-Loire, France", SEA = "Dieppe, Seine-Maritime, France";

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-smart-"));
  process.env.PHOTOBRIDGE_USER_DATA = tmp;
  delete require.cache[require.resolve("../db.cjs")];
  db = require("../db.cjs");
  ids.root = [db.addAlbum(tmp, "Images")];
  for (const [k, gender] of [["Louis MOREAU", "M"], ["Marthe PETIT", "F"], ["Tom MOREAU", "M"], ["Nina MOREAU", "F"]]) P[k.split(" ")[0]] = db.gen.createPerson({ name: k, gender }).id;
  db.gen.addUnion(P.Louis, P.Marthe, { kind: "marriage", start_date: "4 juin 1960" });
  for (const k of ["Tom", "Nina"]) { db.gen.addParent(P.Louis, P[k]); db.gen.addParent(P.Marthe, P[k]); }
  ids.couple = [1970, 1975, 1980].map((y) => photo(["Louis", "Marthe"], at(y, 3, 1), { place: HOME }));
  ids.louis = [1981, 1982, 1983, 1984, 1985].map((y) => photo(["Louis"], at(y, 3, 1), { place: HOME }));
  ids.marthe = [photo(["Marthe"], at(1986, 3, 1), { place: HOME })];
  ids.sea = [photo(["Tom"], at(1990, 7, 10), { place: SEA }), photo(["Tom", "Nina"], at(1990, 7, 11), { place: SEA }), photo(["Tom"], at(1990, 7, 13), { place: SEA })];
  ids.seaUnplaced = [photo(["Tom"], at(1990, 7, 11, 18))];              // même jour, sans lieu
  ids.wedding = [photo([], at(1960, 6, 4)), photo(["Louis"], at(1960, 6, 4))];
  ids.scan = [photo(["Tom"], at(1990, 7, 11), { source: "scan" })];     // date devinée
});
afterAll(() => {
  try { db.sqlite.close(); } catch { /* déjà fermée */ }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
const found = (rule: any) => { const v = db.createValb(`essai ${++n}`, rule); const l = db.listValbFiles(v.id).map((f: any) => f.id).sort((a: number, b: number) => a - b); db.deleteValb(v.id); return l; };
const sort = (...l: number[][]) => l.flat().sort((a, b) => a - b);

describe("albums d'après des filtres", () => {
  it("deux personnes : ensemble sur la photo, ou au moins une", () => {
    expect(found({ personIds: [P.Louis, P.Marthe], together: true })).toEqual(ids.couple);
    expect(found({ people: ["Louis MOREAU", "Marthe PETIT"], together: true })).toEqual(ids.couple);
    expect(found({ personIds: [P.Louis, P.Marthe] })).toEqual(sort(ids.couple, ids.louis, ids.marthe, [ids.wedding[1]]));
  });
  it("une personne en voyage : ailleurs que chez elle, avec les photos sans lieu du même jour", () => {
    expect(found({ personIds: [P.Tom], awayFrom: ["Saône-et-Loire"] })).toEqual(sort(ids.sea, ids.seaUnplaced));
    expect(found({ personIds: [P.Louis], awayFrom: ["saone-et-loire"] })).toEqual([]);      // accents et majuscules sans effet
  });
  it("une date devinée ne compte que si on l'accepte", () => {
    const day = { dateFrom: "1990-07-11", dateTo: "1990-07-11" };
    expect(found(day)).toEqual(sort([ids.sea[1]], ids.seaUnplaced, ids.scan));
    expect(found({ ...day, sure: true })).toEqual(sort([ids.sea[1]], ids.seaUnplaced));
  });
  it("aperçu, modification, nom déjà pris, règle vide", () => {
    expect(db.previewRule({ personIds: [P.Louis, P.Marthe], together: true })).toMatchObject({ count: 3 });
    expect(db.previewRule({ sure: true, together: true })).toEqual({ count: 0, ids: [] });
    const v = db.createValb("Mer", { location: "Dieppe" }), w = db.createValb("À la main");
    expect(v).toMatchObject({ file_count: 3 });
    db.updateValb(v.id, { name: "Mer 1990", rule: { location: "Cluny" } });
    expect(db.listValbums().find((x: any) => x.id === v.id)).toMatchObject({ name: "Mer 1990", file_count: 9 });
    expect(() => db.updateValb(v.id, { name: "À la main", rule: { location: "Cluny" } })).toThrow(/déjà/);
    expect(() => db.updateValb(v.id, { name: "Mer", rule: {} })).toThrow(/vide/);
    db.addFilesToValb(w.id, ids.sea); db.updateValb(w.id, { name: "Choisies", rule: { location: "Cluny" } });
    expect(db.listValbums().find((x: any) => x.id === w.id)).toMatchObject({ name: "Choisies", rule: null, file_count: 3 });   // reste rempli à la main
    db.deleteValb(v.id); db.deleteValb(w.id);
  });
  it("suit une personne renommée ou fusionnée", () => {
    const v = db.createValb("Nina", { personIds: [P.Nina] });
    db.renamePerson("Nina MOREAU", "Nina ROUX");
    expect(db.listValbums().find((x: any) => x.id === v.id)).toMatchObject({ file_count: 1, rule: { people: ["Nina ROUX"] } });
    db.renamePerson("Nina ROUX", "Nina MOREAU");
    const twin = db.gen.createPerson({ name: "Nina PETIT" }).id;
    db.gen.mergePeople(twin, P.Nina); P.Nina = twin;
    expect(db.listValbums().find((x: any) => x.id === v.id)).toMatchObject({ file_count: 1, rule: { personIds: [twin] } });
    db.deleteValb(v.id);
  });
});

describe("idées d'albums", () => {
  const idea = (kind: string) => db.albumIdeas().ideas.filter((i: any) => i.kind === kind);
  it("trouve le couple, la famille, le séjour, le mariage et la personne", () => {
    const { ideas, home } = db.albumIdeas();
    expect(home).toBe("Saône-et-Loire");
    expect(idea("couple").map((i: any) => [ideaName(i), i.count])).toEqual([["Louis MOREAU et Marthe PETIT", 3]]);
    expect(idea("family").map(ideaName)).toEqual(["Famille MOREAU"]);
    expect(idea("trip").map((i: any) => [ideaName(i), i.from, i.to, i.count])).toEqual([["Dieppe, juillet 1990", "1990-07-10", "1990-07-13", 4]]);
    expect(idea("travels").map((i: any) => [ideaName(i), i.count])).toEqual([["Tom MOREAU en voyage", 4]]);
    expect(idea("wedding").map((i: any) => [i.from, i.count])).toEqual([["1960-06-04", 2]]);
    for (const i of ideas) expect([i.kind, db.previewRule(i.rule).count]).toEqual([i.kind, i.count]);    // le nombre annoncé est celui de l'album
  });
  it("une idée créée ou écartée ne revient pas, et peut être retrouvée", () => {
    const [c] = idea("couple"), v = db.createValb(ideaName(c), c.rule);
    expect(idea("couple")).toEqual([]);
    db.deleteValb(v.id);
    expect(idea("couple")).toHaveLength(1);
    db.dismissIdea(c.ref);
    expect(idea("couple")).toEqual([]); expect(db.albumIdeas().dismissed).toBe(1);
    expect(db.restoreIdeas()).toBe(1); expect(idea("couple")).toHaveLength(1);
  });
});

it("années : seulement les dates sûres, le reste est à dater", () => {
  const x = db.photoIndex();
  expect(x.years.find((y: any) => y.year === 1990).count).toBe(4);
  expect(x.undated).toBe(1);
  expect(x.places).toEqual([{ place: HOME, count: 9 }, { place: SEA, count: 3 }]);
});

it("textes : description et nom proposé", () => {
  const people = ["Louis MOREAU", "Marthe PETIT"];
  expect(describeRule({ people, together: true })).toBe("Louis MOREAU et Marthe PETIT ensemble");
  expect(describeRule({ people })).toBe("avec Louis MOREAU ou Marthe PETIT");
  expect(ruleName({ people })).toBe("Louis MOREAU et Marthe PETIT");
  expect(ruleName({ people: ["Tom MOREAU"], awayFrom: ["Saône-et-Loire"], yearFrom: 1990, yearTo: 1990 })).toBe("Tom MOREAU en voyage, 1990");
  expect(ruleName({ awayFrom: ["Saône-et-Loire"] })).toBe("En voyage");
});
