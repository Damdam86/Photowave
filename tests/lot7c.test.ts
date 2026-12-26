import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import Database from "better-sqlite3";
import { PHOTO_DDL } from "./helpers/schema";

const require = createRequire(import.meta.url);
const { migrate } = require("../migrations.cjs");
const createGenealogy = require("../genealogy.cjs");
const { createReports, renderHtml } = require("../reports.cjs");
const { searchLinks, isAllowedSearchUrl } = require("../searchLinks.cjs");

const mk = () => { const d = new Database(":memory:"); d.pragma("foreign_keys = ON"); d.exec(PHOTO_DDL); migrate(d); const g = createGenealogy(d); return { d, g, r: createReports(g, d) }; };
let d: any, g: any, r: any;
beforeEach(() => { ({ d, g, r } = mk()); });

/** Léa (1990) ← Paul (père) + Anne (mère) ← Louis + Jeanne (parents de Paul) ; Léa a un fils Max. */
function family() {
  const lea = g.createPerson({ name: "Léa Durand", gender: "F", birth_date: "1990", living: true });
  const paul = g.createPerson({ name: "Paul Durand", gender: "M", birth_date: "1960", birth_place: "Lyon", profession: "menuisier", living: true });
  const anne = g.createPerson({ name: "Anne Martin", gender: "F", birth_date: "1962", death_date: "2020" });
  const louis = g.createPerson({ name: "Louis Durand", gender: "M", birth_date: "18 brumaire an VIII", death_date: "1850" });
  const jeanne = g.createPerson({ name: "Jeanne Petit", gender: "F", birth_date: "1932", death_date: "2001" });
  const max = g.createPerson({ name: "Max Durand", gender: "M", birth_date: "2015", living: true });
  g.addParent(paul.id, lea.id); g.addParent(anne.id, lea.id); g.addParent(louis.id, paul.id); g.addParent(jeanne.id, paul.id); g.addParent(lea.id, max.id);
  g.addUnion(paul.id, anne.id, { start_date: "18 juin 1985", place: "Dijon" });
  return { lea, paul, anne, louis, jeanne, max };
}

describe("liste d'ascendance : numérotation Sosa", () => {
  it("personne = 1, père = 2n, mère = 2n+1, par génération", () => {
    const f = family();
    const doc = r.ascendants(f.lea.id, { generations: 5 });
    const rows = doc.blocks.flatMap((b: any) => b.rows).map((x: any) => [x[0], x[1]]);
    expect(rows).toEqual([["1", "Léa Durand"], ["2", "Paul Durand"], ["3", "Anne Martin"], ["4", "Louis Durand"], ["5", "Jeanne Petit"]]);
    expect(doc.blocks).toHaveLength(3);
    expect(doc.blocks[1].title).toContain("Parents");
    expect(doc.title).toBe("Ascendance de Léa Durand");
  });
  it("le sexe place le père et la mère, même saisis dans l'autre ordre ; générations limitées", () => {
    const f = family();
    const doc = r.ascendants(f.lea.id, { generations: 2 });
    expect(doc.blocks.flatMap((b: any) => b.rows).map((x: any) => x[0])).toEqual(["1", "2", "3"]);
    expect(r.ascendants(f.lea.id, { generations: 99 }).blocks.length).toBeLessThanOrEqual(12);
  });
  it("masquer les personnes vivantes : ni nom, ni dates, ni métier", () => {
    const f = family();
    const doc = r.ascendants(f.lea.id, { generations: 3, hideLiving: true });
    const text = JSON.stringify(doc);
    expect(text).not.toContain("Léa Durand");
    expect(text).not.toContain("menuisier");
    expect(text).not.toContain("Lyon");
    expect(text).toContain("Personne vivante");
    expect(text).toContain("Anne Martin");                 // décédée : visible
  });
});

describe("liste de descendance : d'Aboville et Henry", () => {
  const tree = () => {
    const root = g.createPerson({ name: "Racine", birth_date: "1900", death_date: "1970" });
    const kids = ["A", "B", "C"].map((n, i) => g.createPerson({ name: `Enfant ${n}`, birth_date: String(1925 + i * 3) }));
    kids.forEach((k: any) => g.addParent(root.id, k.id));
    const gk = g.createPerson({ name: "Petit-enfant", birth_date: "1950" });
    g.addParent(kids[0].id, gk.id);
    const ggk = g.createPerson({ name: "Arrière-petit-enfant", birth_date: "1975" });
    g.addParent(gk.id, ggk.id);
    return { root, kids, gk };
  };
  it("d'Aboville : 1, 1.1, 1.2, 1.1.1…", () => {
    const t = tree();
    const lines = r.descendants(t.root.id, { generations: 5 }).blocks[0].lines;
    expect(lines.map((l: any) => [l.num, l.name, l.depth])).toEqual([["1", "Racine", 0], ["1.1", "Enfant A", 1], ["1.1.1", "Petit-enfant", 2], ["1.1.1.1", "Arrière-petit-enfant", 3], ["1.2", "Enfant B", 1], ["1.3", "Enfant C", 1]]);
  });
  it("Henry : 1, 11, 12, 111… ; au-delà de 9 enfants, le numéro est entre parenthèses", () => {
    const t = tree();
    expect(r.descendants(t.root.id, { numbering: "henry" }).blocks[0].lines.map((l: any) => l.num)).toEqual(["1", "11", "111", "1111", "12", "13"]);
    expect(r.numberOf([1, 10], "henry")).toBe("1(10)");
    expect(r.numberOf([1, 10], "aboville")).toBe("1.10");
  });
  it("générations limitées, conjoints affichés, personnes vivantes masquées", () => {
    const t = tree();
    expect(r.descendants(t.root.id, { generations: 2 }).blocks[0].lines).toHaveLength(4);
    const spouse = g.createPerson({ name: "Conjointe Famille" });
    g.addUnion(t.kids[0].id, spouse.id, { start_date: "1950" });
    const a = r.descendants(t.root.id).blocks[0].lines.find((l: any) => l.name === "Enfant A");
    expect(a.spouses[0]).toContain("Conjointe Famille");
    g.updatePerson(t.kids[1].id, { living: true });
    const hidden = JSON.stringify(r.descendants(t.root.id, { hideLiving: true }));
    expect(hidden).not.toContain("Enfant B");
  });
  it("ne tourne pas en rond si les données sont incohérentes (garde-fou de profondeur)", () => {
    const a = g.createPerson({ name: "A" });
    let prev = a;
    for (let i = 0; i < 20; i++) { const n = g.createPerson({ name: `G${i}` }); g.addParent(prev.id, n.id); prev = n; }
    expect(r.descendants(a.id, { generations: 99 }).blocks[0].lines.length).toBeLessThanOrEqual(12);
  });
});

describe("fiche individuelle et fiche famille", () => {
  it("rassemble état civil, calendrier d'époque avec équivalent, parents, famille, événements avec témoins, sources", () => {
    const f = family();
    const ev = g.createEvent({ person_id: f.louis.id, event_type: "marriage", event_date: "1825", place_label: "Mâcon" });
    g.addEventPerson(ev.id, f.jeanne.id, "témoin");
    const src = g.createSource({ title: "Registre paroissial de Mâcon", kind: "registre" });
    g.addCitation({ source_id: src.id, target_type: "person", target_id: f.louis.id, page: "folio 3", quality: 3 });
    g.saveCustomField(f.louis.id, { label: "Matricule", value: "1234" });
    const doc = r.personSheet(f.louis.id);
    const flat = JSON.stringify(doc);
    expect(doc.title).toBe("Louis Durand");
    expect(flat).toContain("18 brumaire an VIII (9 novembre 1799)");
    expect(flat).toContain("Matricule");
    expect(flat).toContain("avec Jeanne Petit (témoin)");
    expect(flat).toContain("Registre paroissial de Mâcon, folio 3");
    const paul = JSON.stringify(r.personSheet(f.paul.id));
    expect(paul).toContain("Louis Durand");                 // père
    expect(paul).toContain("Famille avec Anne Martin");
    expect(paul).toContain("18 juin 1985");
    expect(paul).toContain("Lyon");
    const jeanne = JSON.stringify(r.personSheet(f.jeanne.id));
    expect(jeanne).toContain("témoin chez Louis Durand");
  });
  it("une personne vivante masquée ne donne rien de personnel", () => {
    const f = family();
    const doc = r.personSheet(f.paul.id, { hideLiving: true });
    const flat = JSON.stringify(doc);
    expect(doc.title).toBe("Personne vivante");
    expect(flat).not.toContain("Paul");
    expect(flat).not.toContain("menuisier");
    expect(flat).not.toContain("Lyon");
  });
  it("fiche famille : un couple et ses enfants ; erreur claire sinon", () => {
    const f = family();
    const doc = r.familySheet(f.paul.id, f.anne.id);
    expect(doc.title).toBe("Paul Durand et Anne Martin");
    expect(JSON.stringify(doc)).toContain("Léa Durand");
    expect(JSON.stringify(doc)).toContain("18 juin 1985");
    expect(() => r.familySheet(f.max.id)).toThrow(/Aucune famille/);
    expect(() => r.familySheet("nope")).toThrow();
    expect(() => r.personSheet("nope")).toThrow();
  });
});

describe("rendu HTML : sûr et imprimable", () => {
  it("échappe tout texte saisi : aucun nom ne peut injecter du code", () => {
    const evil = g.createPerson({ name: '<script>alert(1)</script><img src=x onerror=alert(2)>', birth_date: "1900", notes: "</style><script>alert(3)</script>" });
    const html = renderHtml(r.personSheet(evil.id));
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("default-src 'none'");
  });
  it("document complet : titre, tableaux, numérotation, pied de page", () => {
    const f = family();
    const html = renderHtml(r.ascendants(f.lea.id), { generatedOn: new Date(2026, 10, 8) });
    expect(html).toContain("<h1>Ascendance de Léa Durand</h1>");
    expect(html).toContain("N° Sosa");
    expect(html).toContain("Établi le 8 novembre 2026");
    expect(html).toContain("lang=\"fr\"");
    const desc = renderHtml(r.descendants(f.lea.id));
    expect(desc).toContain("1.1");
  });
});

describe("export GEDCOM : branche, personnes vivantes, version", () => {
  const names = (text: string) => [...text.matchAll(/^1 NAME (.*)$/gm)].map((m) => m[1]);
  it("tout l'arbre par défaut, en 5.5.1 (inchangé)", () => {
    family();
    const text = g.exportGedcom();
    expect(text).toContain("2 VERS 5.5.1");
    expect(text).toContain("1 CHAR UTF-8");
    expect(names(text)).toHaveLength(6);
  });
  it("branche d'ascendants : la personne et ses ancêtres, sans ses enfants", () => {
    const f = family();
    const { text, stats } = g.exportGedcomReport({ branch: { rootId: f.lea.id, mode: "ancestors" } });
    expect(names(text).sort()).toEqual(["Anne /Martin/", "Jeanne /Petit/", "Léa /Durand/", "Louis /Durand/", "Paul /Durand/"].sort().map((n) => n.replace(/^(\S+) \/(.*)\/$/, "$1 /$2/")));
    expect(text).not.toContain("Max");
    expect(stats.people).toBe(5);
  });
  it("générations limitées", () => {
    const f = family();
    const { text } = g.exportGedcomReport({ branch: { rootId: f.lea.id, mode: "ancestors", generations: 1 } });
    expect(names(text)).toHaveLength(3);                    // Léa + ses deux parents
    expect(text).not.toContain("Louis");
  });
  it("branche de descendants : avec les conjoints, sans leurs ancêtres", () => {
    const f = family();
    const { text } = g.exportGedcomReport({ branch: { rootId: f.paul.id, mode: "descendants" } });
    const n = names(text).map((x) => x.split(" /")[0]);
    expect(n).toEqual(expect.arrayContaining(["Paul", "Léa", "Max", "Anne"]));   // Anne : conjointe de Paul, mère de Léa
    expect(n).not.toContain("Louis");
    expect(n).not.toContain("Jeanne");
  });
  it("personnes vivantes exclues : elles disparaissent du fichier, la famille reste cohérente", () => {
    const f = family();
    const { text, stats } = g.exportGedcomReport({ living: "hide", now: new Date(2026, 10, 8) });
    expect(text).not.toContain("Léa");
    expect(text).not.toContain("Max");
    expect(text).not.toContain("Paul");
    expect(text).toContain("Louis");
    expect(stats).toMatchObject({ hiddenLiving: 3, people: 3 });
    const refs = [...text.matchAll(/@I(\d+)@/g)].map((m) => m[1]);
    const declared = new Set([...text.matchAll(/^0 @I(\d+)@ INDI/gm)].map((m) => m[1]));
    for (const ref of refs) expect(declared.has(ref), `référence @I${ref}@ sans personne`).toBe(true);   // aucun lien vers une personne exclue
    void f;
  });
  it("personnes vivantes masquées : structure familiale conservée, rien de personnel", () => {
    family();
    const { text, stats } = g.exportGedcomReport({ living: "mask", now: new Date(2026, 10, 8) });
    expect(stats.maskedLiving).toBe(3);
    expect(text).not.toContain("menuisier");
    expect(text).not.toContain("Lyon");
    expect(text).not.toContain("Léa");
    expect(text).not.toContain("1990");
    expect(text).not.toContain("18 JUN 1985");              // mariage d'une personne vivante : date non divulguée
    expect(text).toContain("1 NAME Privé //");
    expect(text).toContain("1 RESN privacy");
    expect(text).toContain("Anne");
    expect(text).toMatch(/1 CHIL @I\d+@/);
  });
  it("une personne dont on ne sait pas si elle est vivante est comptée à part", () => {
    g.createPerson({ name: "Statut Inconnu" });
    g.createPerson({ name: "Née En 1800", birth_date: "1800" });
    g.createPerson({ name: "Née En 2005", birth_date: "2005" });
    const { stats } = g.exportGedcomReport({ living: "hide", now: new Date(2026, 10, 8) });
    expect(stats).toMatchObject({ unknownStatus: 1, hiddenLiving: 1, people: 2 });
  });
  it("GEDCOM 7 : en-tête, pas de CHAR, calendriers et rôles normalisés ; relu par l'import", () => {
    const a = g.createPerson({ name: "Jean Sept", birth_date: "18 brumaire an VIII" });
    const b = g.createPerson({ name: "Luc Parrain" }), c = g.createPerson({ name: "Ami Spécial" });
    const ev = g.createEvent({ person_id: a.id, event_type: "baptism", event_date: "1800" });
    g.addEventPerson(ev.id, b.id, "parrain"); g.addEventPerson(ev.id, c.id, "ami de la famille");
    const { text } = g.exportGedcomReport({ version: 7 });
    expect(text).toContain("2 VERS 7.0");
    expect(text).not.toContain("CHAR");
    expect(text).not.toContain("FORM LINEAGE-LINKED");
    expect(text).toContain("2 DATE FRENCH_R 18 BRUM 8");
    expect(text).toContain("3 ROLE GODP");
    expect(text).toContain("3 ROLE OTHER\n4 PHRASE ami de la famille");
    const { g: g2 } = mk();
    const rep = g2.importGedcom(text);
    expect(rep.witnesses).toBe(2);
    const jean = g2.listPeople().find((p: any) => p.name === "Jean Sept");
    expect(g2.getPerson(jean.id).birth_from).toBe(17991109);
    const luc = g2.listPeople().find((p: any) => p.name === "Luc Parrain"), ami = g2.listPeople().find((p: any) => p.name === "Ami Spécial");
    expect(g2.listEvents(luc.id)[0].role).toBe("parrain");
    expect(g2.listEvents(ami.id)[0].role).toBe("ami de la famille");
  });
  it("options invalides refusées", () => {
    family();
    expect(() => g.exportGedcomReport({ living: "tout" })).toThrow();
    expect(() => g.exportGedcomReport({ branch: { rootId: "nope" } })).toThrow();
  });
});

describe("liens de recherche", () => {
  it("construit des adresses HTTPS vers des sites connus, avec les noms correctement encodés", () => {
    const links = searchLinks({ given: "Jean-Baptiste", surname: "O'Brien & fils", birthYear: 1850 });
    expect(links.map((l: any) => l.id)).toEqual(["geneanet", "familysearch", "myheritage", "ancestry", "francearchives", "gallica"]);
    for (const l of links) { expect(isAllowedSearchUrl(l.url), l.id).toBe(true); expect(l.url).not.toContain("& fils"); expect(l.url).not.toContain(" "); }
    expect(links[0].url).toContain("nom=O'Brien%20%26%20fils");
    expect(links[1].url).toContain("q.birthLikeDate.from=1850");
    expect(new URL(links[0].url).searchParams.get("nom")).toBe("O'Brien & fils");
  });
  it("rien à chercher sans nom ; année invalide ignorée ; texte trop long coupé", () => {
    expect(searchLinks({})).toEqual([]);
    expect(searchLinks({ given: "A", surname: "B", birthYear: 99999 })[1].url).not.toContain("birthLikeDate");
    expect(new URL(searchLinks({ given: "x".repeat(500), surname: "y" })[0].url).searchParams.get("prenom")!.length).toBe(80);
  });
  it("n'ouvre que des adresses de ces sites, en HTTPS, sans identifiants", () => {
    expect(isAllowedSearchUrl("https://www.geneanet.org/fonds/individus/?nom=X")).toBe(true);
    for (const bad of ["http://www.geneanet.org/", "https://evil.example/", "https://www.geneanet.org.evil.example/", "https://user:pw@www.geneanet.org/", "javascript:alert(1)", "file:///etc/passwd", "pas une adresse", ""]) expect(isAllowedSearchUrl(bad), bad).toBe(false);
  });
});

describe("biographie rédigée", () => {
  const text = (doc: any) => doc.blocks.find((b: any) => b.title === "Biographie").text as string;
  it("raconte la vie : naissance et parents, fratrie, métier, événements, union et enfants, décès avec l'âge", () => {
    const f = family();
    const bro = g.createPerson({ name: "Frère de Paul", gender: "M", birth_date: "1963" });
    g.addParent(f.louis.id, bro.id);
    g.updatePerson(f.louis.id, { birth_place: "Mâcon", profession: "Charpentier", death_date: "3 mars 1850", death_place: "Lyon" });
    g.createEvent({ person_id: f.louis.id, event_type: "baptism", event_date: "1799", place_label: "Mâcon" });
    g.createEvent({ person_id: f.louis.id, event_type: "census", event_date: "1836", place_label: "Mâcon" });
    g.addUnion(f.louis.id, f.jeanne.id, { start_date: "12 mai 1825", place: "Mâcon" });
    const t = text(r.biography(f.louis.id));
    expect(t).toContain("Louis Durand est né le 18 brumaire an VIII (9 novembre 1799) à Mâcon.");
    expect(t).toContain("Il exerce la profession de charpentier.");
    expect(t).toContain("En 1799, il est baptisé à Mâcon.");
    expect(t).toContain("En 1836, il figure au recensement à Mâcon.");
    expect(t).toContain("Il épouse Jeanne Petit le 12 mai 1825 à Mâcon.");
    expect(t).toContain("De cette union naît 1 enfant : Paul Durand (1960).");
    expect(t).toContain("Il meurt le 3 mars 1850 à Lyon, à l'âge de 50 ans.");
    const paul = text(r.biography(f.paul.id));
    expect(paul).toContain("Paul Durand est né en 1960 à Lyon, fils de Louis Durand et de Jeanne Petit.");
    expect(paul).toContain("Il a 1 frère : Frère de Paul.");
    expect(paul).toContain("Il épouse Anne Martin le 18 juin 1985 à Dijon.");
    expect(paul).toContain("naît 1 enfant : Léa Durand (1990)");
  });
  it("accords selon le sexe ; sexe inconnu : on répète le prénom, forme neutre", () => {
    const fem = g.createPerson({ name: "Marie Dupont", gender: "F", birth_date: "1890", death_date: "1960" });
    expect(text(r.biography(fem.id))).toContain("Marie Dupont est née en 1890.");
    expect(text(r.biography(fem.id))).toContain("Elle meurt en 1960, à l'âge de 70 ans.");
    const inc = g.createPerson({ name: "Camille Roux", birth_date: "1900" });
    g.createEvent({ person_id: inc.id, event_type: "baptism", event_date: "1900" });
    const t = text(r.biography(inc.id));
    expect(t).toContain("Camille Roux est né(e) en 1900.");
    expect(t).toContain("En 1900, Camille est baptisé(e).");
  });
  it("témoin d'un événement : le rôle et la personne principale sont dits", () => {
    const a = g.createPerson({ name: "Jean Marié", gender: "M" }), w = g.createPerson({ name: "Luc Témoin", gender: "M" });
    const ev = g.createEvent({ person_id: a.id, event_type: "marriage", event_date: "1950", place_label: "Dijon" });
    g.addEventPerson(ev.id, w.id, "témoin");
    expect(text(r.biography(w.id))).toContain("En 1950, il est témoin lors du mariage de Jean Marié à Dijon.");
  });
  it("données manquantes : phrase honnête, pas d'invention ; vivants masqués", () => {
    const x = g.createPerson({ name: "Inconnu Total" });
    expect(text(r.biography(x.id))).toBe("Les circonstances de la naissance de Inconnu Total ne sont pas documentées.");
    const v = g.createPerson({ name: "Vivante Privée", gender: "F", birth_date: "1990", living: true });
    const doc = r.biography(v.id, { hideLiving: true });
    expect(JSON.stringify(doc)).not.toContain("Vivante");
    expect(() => r.biography("nope")).toThrow();
  });
  it("dates approximatives, intervalles et avant/après dites comme il faut", () => {
    expect(r.datePhrase("vers 1850")).toBe("vers 1850");
    expect(r.datePhrase("avant 1900")).toBe("avant 1900");
    expect(r.datePhrase("juin 1987")).toBe("en juin 1987");
    expect(r.datePhrase("12 juin 1987")).toBe("le 12 juin 1987");
    expect(r.datePhrase("n'importe quoi")).toBe("n'importe quoi");
    expect(r.datePhrase("")).toBe("");
  });
});
