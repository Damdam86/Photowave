import { describe, it, expect } from "vitest";
import { generationLabel } from "../src/components/family/utils";

describe("libellés de générations (relatifs à la personne de départ)", () => {
  it("parents, grands-parents… et enfants, petits-enfants, quelle que soit la profondeur dans l'arbre", () => {
    expect(generationLabel(-1)).toBe("Parents");
    expect(generationLabel(-2)).toBe("Grands-parents");
    expect(generationLabel(-3)).toBe("Arrière-grands-parents");
    expect(generationLabel(1)).toBe("Enfants");
    expect(generationLabel(2)).toBe("Petits-enfants");
  });
  it("la génération de la personne de départ porte son prénom", () => {
    expect(generationLabel(0, "Léa Durand")).toBe("Génération de Léa");
    expect(generationLabel(0)).toBe("Même génération");
  });
  it("très loin : un libellé numérique plutôt qu'un mot inventé", () => {
    expect(generationLabel(-9)).toBe("9 générations avant");
    expect(generationLabel(7)).toBe("7 générations après");
  });
});
