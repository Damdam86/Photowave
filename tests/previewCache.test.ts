import { describe, it, expect } from "vitest";
import { rememberPreview, thumbAtFullSize } from "../src/lib/previewCache";

describe("visionneuse : images gardées en mémoire", () => {
  it("ne jette jamais la photo affichée, même si son numéro est le plus petit", () => {
    let c = new Map<number, string>();
    for (const id of [50, 60, 70, 80, 90]) c = rememberPreview(c, id, "x", id);
    c = rememberPreview(c, 3, "x", 3); c = rememberPreview(c, 95, "x", 3);       // photo 3 affichée, la suivante (95) est préparée
    expect([...c.keys()]).toEqual([70, 80, 90, 3, 95]);
    for (const id of [101, 102, 103, 104, 105, 106]) c = rememberPreview(c, id, "x", 3);
    expect(c.has(3)).toBe(true); expect(c.size).toBe(5);
  });
  it("donne à la miniature la taille de la grande image, 2400 px au plus", () => {
    const svg = (s: string) => atob(s.split(",")[1]);
    expect(svg(thumbAtFullSize("AAAA", 796, 1319))).toContain('width="796" height="1319"');
    expect(svg(thumbAtFullSize("AAAA", 4800, 3600))).toContain('width="2400" height="1800"');
    expect(thumbAtFullSize("AAAA", null, null)).toBe("data:image/jpeg;base64,AAAA");
  });
});
