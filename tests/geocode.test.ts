import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { createGeocoder } = require("../geocode.cjs");

const resp = (rows: any, ok = true, status = 200) => ({ ok, status, json: async () => rows });
describe("recherche de coordonnées (OpenStreetMap)", () => {
  it("n'envoie que le nom du lieu, avec un User-Agent, une requête après l'autre", async () => {
    const calls: { url: string; ua: string }[] = [], sleeps: number[] = [];
    const g = createGeocoder({ userAgent: "Test/1", sleep: async (ms: number) => { sleeps.push(ms); },
      fetchImpl: async (url: string, o: any) => { calls.push({ url, ua: o.headers["User-Agent"] }); return resp([{ lat: "45.76", lon: "4.84", display_name: "Lyon, Rhône, France" }]); } });
    const r = await g.lookup([{ id: "p1", name: "Lyon, Rhône" }, { id: "p2", name: "Mâcon" }]);
    expect(r).toEqual([{ id: "p1", name: "Lyon, Rhône", lat: 45.76, lon: 4.84, found: "Lyon, Rhône, France", notFound: false }, expect.objectContaining({ id: "p2", lat: 45.76 })]);
    expect(calls[0].url).toContain("nominatim.openstreetmap.org/search"); expect(calls[0].url).toContain("q=Lyon%2C%20R");
    expect(calls.every((c) => c.ua === "Test/1")).toBe(true);
    expect(sleeps).toEqual([1100]);                            // une seconde entre deux requêtes, pas avant la première
  });
  it("lieu introuvable, réponse absurde, limitation du service : pas de coordonnées inventées", async () => {
    const g = createGeocoder({ userAgent: "T", sleep: async () => {}, fetchImpl: async (u: string) => (u.includes("Rien") ? resp([]) : u.includes("Fou") ? resp([{ lat: "999", lon: "0" }]) : resp({}, false, 429)) });
    const r = await g.lookup([{ id: "a", name: "Rien" }, { id: "b", name: "Fou" }, { id: "c", name: "Autre" }, { id: "d", name: "Jamais" }]);
    expect(r.map((x: any) => [x.id, x.notFound])).toEqual([["a", true], ["b", true], ["c", true]]);   // 429 : on s'arrête (d jamais interrogé)
    expect(r[2].error).toMatch(/429/);
    expect(r[0].lat).toBeUndefined();
  });
  it("annulation et plafond de 60 lieux", async () => {
    let n = 0;
    const g = createGeocoder({ userAgent: "T", sleep: async () => {}, fetchImpl: async () => { n++; return resp([{ lat: "1", lon: "1" }]); } });
    await g.lookup(Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: "x" + i })));
    expect(n).toBe(60);
    n = 0;
    await g.lookup([{ id: "1", name: "a" }, { id: "2", name: "b" }], { isCancelled: () => true });
    expect(n).toBe(0);
  });
});
