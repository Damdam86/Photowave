import { describe, it, expect } from "vitest";
import { assignGenerations, type GenNode } from "../src/lib/generations";

const node = (): GenNode => ({ parents: [], children: [], generation: -1 });
const tree = () => {
  const people: Record<string, GenNode> = {};
  const P = (n: string) => (people[n] ??= node());
  const child = (parent: string, kid: string) => { P(parent).children.push(kid); P(kid).parents.push(parent); };
  const wed = (a: string, b: string) => { P(a).spouse = b; P(b).spouse = a; };
  return { people, P, child, wed };
};

describe("générations comptées depuis la personne de départ", () => {
  it("la plus ancienne génération vaut 0 et chaque génération en ajoute une", () => {
    const { people, P, child } = tree();
    P("Moi"); child("Papa", "Moi"); child("Papi", "Papa"); child("Moi", "Fils");
    assignGenerations(people, "Moi");
    expect(Object.fromEntries(Object.entries(people).map(([k, v]) => [k, v.generation]))).toEqual({ Papi: 0, Papa: 1, Moi: 2, Fils: 3 });
  });
  it("un conjoint et la fratrie sont à la même génération que la personne", () => {
    const { people, P, child, wed } = tree();
    P("Moi"); child("Papa", "Moi"); child("Papa", "Soeur"); wed("Moi", "Nadia"); child("Moi", "Fils"); child("Nadia", "Fils");
    assignGenerations(people, "Moi");
    expect(people.Soeur.generation).toBe(people.Moi.generation);
    expect(people.Nadia.generation).toBe(people.Moi.generation);
    expect(people.Fils.generation).toBe(people.Moi.generation + 1);
  });
  it("des lignées qui se croisent ne font pas dériver le compte (ancien défaut : 100 générations)", () => {
    // 6 générations « réelles » ; chaque couple est formé d'un descendant de la lignée A et d'un descendant de la lignée B, de profondeurs différentes
    const { people, P, child, wed } = tree();
    let a = "A0", b = "B0"; P(a); P(b);
    for (let g = 1; g <= 8; g++) {
      const a2 = `A${g}`, b2 = `B${g * 2}`;       // B avance deux fois plus vite : lignée très inégale
      child(a, a2); child(b, b2);
      wed(a2, b2); a = a2; b = b2;
    }
    child(a, "Racine"); child(b, "Racine");
    assignGenerations(people, "Racine");
    const max = Math.max(...Object.values(people).map((p) => p.generation));
    expect(max).toBeLessThanOrEqual(10);            // chaîne réelle : 9 générations + la racine
  });
  it("plusieurs groupes sans lien : chacun commence à 0 ; personne n'est laissé sans numéro", () => {
    const { people, P, child } = tree();
    P("Moi"); child("Papa", "Moi"); child("X", "Y"); P("Seul");
    assignGenerations(people, "Moi");
    expect(people.Papa.generation).toBe(0); expect(people.Moi.generation).toBe(1);
    expect(people.X.generation).toBe(0); expect(people.Y.generation).toBe(1);
    expect(people.Seul.generation).toBe(0);
    expect(Object.values(people).every((p) => p.generation >= 0)).toBe(true);
  });
  it("sans racine ou avec une racine inconnue, tout reçoit tout de même un numéro", () => {
    const { people, P, child } = tree();
    P("A"); child("B", "A");
    assignGenerations(people, "Inconnu");
    expect(people.B.generation).toBe(0); expect(people.A.generation).toBe(1);
  });
  it("rapide sur un grand arbre (4 000 personnes)", () => {
    const { people, P, child, wed } = tree();
    P("R");
    let prev = ["R"];
    let n = 0;
    for (let g = 0; g < 10 && n < 4000; g++) {
      const next: string[] = [];
      for (const p of prev) { for (let k = 0; k < 2; k++) { const c = `P${n++}`; child(p, c); next.push(c); } }
      for (let i = 0; i + 1 < next.length; i += 2) wed(next[i], next[i + 1]);
      prev = next;
    }
    const t = Date.now(); assignGenerations(people, "R"); expect(Date.now() - t).toBeLessThan(500);
  });
});
