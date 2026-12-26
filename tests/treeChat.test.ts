import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";
const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createTreeChat, tokens } = require("../ai/treeChat.cjs");
let db: any, gen: any, chat: any;
beforeEach(() => { db = new Database(":memory:"); db.pragma("foreign_keys = ON"); db.exec(PHOTO_DDL); migrate(db); gen = createGenealogy(db); chat = createTreeChat(db, gen); });

const fam = () => {
  const aieul = gen.createPerson({ name: "Louis Durand", gender: "M", birth_date: "1890", birth_place: "Mâcon", profession: "vigneron", death_date: "1960" });
  const pere = gen.createPerson({ name: "Paul Durand", gender: "M", birth_date: "1920", death_date: "1999" });
  const moi = gen.createPerson({ name: "Léa Durand", gender: "F", birth_date: "2001", birth_place: "Lyon", notes: "Secret de famille" });
  gen.addParent(aieul.id, pere.id); gen.addParent(pere.id, moi.id);
  gen.createPerson({ name: "Autre Inconnu", birth_date: "1850", birth_place: "Paris" });
  return { aieul, pere, moi };
};

describe("discuter avec mon arbre", () => {
  it("extrait les mots utiles de la question", () => {
    expect(tokens("Qui était le vigneron de Mâcon ?")).toEqual(["etait", "vigneron", "macon"]);
  });
  it("ne retient que les fiches qui correspondent (nom, lieu, profession) et nomme leurs proches", () => {
    const { aieul } = fam();
    const c = chat.buildContext("Quel est le métier du vigneron de Macon ?");
    expect(c.people.map((p: any) => p.name)).toEqual(["Louis Durand"]);
    expect(c.text).toContain("profession : vigneron"); expect(c.text).toContain("né(e) 1890 à Mâcon");
    expect(c.text).toContain(`enfants : Paul Durand [`);
    expect(c.text).not.toContain("Autre Inconnu");
    expect(c.text).toContain(aieul.id.slice(0, 8));
  });
  it("les personnes vivantes n'ont ni dates, ni lieux, ni notes (sauf choix contraire)", () => {
    const { moi } = fam();
    const hidden = chat.buildContext("Léa", { focusId: moi.id });
    expect(hidden.text).toContain("personne vivante : détails non communiqués");
    expect(hidden.text).not.toContain("Lyon"); expect(hidden.text).not.toContain("Secret");
    const shown = chat.buildContext("Léa", { focusId: moi.id, includeLiving: true });
    expect(shown.text).toContain("Lyon"); expect(shown.text).toContain("Secret de famille");
  });
  it("envoie les fiches + la question au client, avec une consigne de ne rien inventer ; refuse une question vide ou un arbre vide", async () => {
    fam();
    const seen: any[] = [];
    const ai = { complete: async (o: any) => { seen.push(o); return { text: "  Louis était vigneron [x].  ", usage: { input: 10, output: 5 } }; } };
    const r = await chat.ask(ai, "Que faisait Louis ?", { history: [{ role: "user", text: "Bonjour" }, { role: "assistant", text: "Bonjour" }] });
    expect(r.answer).toBe("Louis était vigneron [x].");
    expect(seen[0].json).toBe(false); expect(seen[0].system).toMatch(/n'invente rien/);
    expect(seen[0].user).toContain("QUESTION : Que faisait Louis ?"); expect(seen[0].user).toContain("ÉCHANGES PRÉCÉDENTS");
    await expect(chat.ask(ai, "  ")).rejects.toThrow();
  });
});
