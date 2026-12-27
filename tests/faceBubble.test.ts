import { describe, expect, it } from "vitest";
import { faceAt } from "@/components/FaceBubble";

const f = (id: string, x: number, y: number, size: number, person = id) => ({ id, x, y, width: size, height: size, person });

describe("Bulle au survol d'un visage", () => {
  const tags = [f("Paul Moreau", 10, 10, 30), f("Anne Lefèvre", 25, 25, 10), f("sans nom", 70, 70, 10, "")];
  it("trouve le visage sous le pointeur, le plus petit si deux cadres se chevauchent", () => {
    expect(faceAt(tags, 12, 12)?.person).toBe("Paul Moreau");
    expect(faceAt(tags, 30, 30)?.person).toBe("Anne Lefèvre");
  });
  it("rien hors des cadres, ni sur un visage sans nom", () => {
    expect(faceAt(tags, 60, 12)).toBeNull();
    expect(faceAt(tags, 75, 75)).toBeNull();
  });
});
