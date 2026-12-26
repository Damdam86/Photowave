import { tr } from "@/lib/i18n";
import type { ActType, LibraryFile } from "@/lib/api";

export const ACT_LABELS: Record<ActType, string> = {
  birth: tr("Acte de naissance"), baptism: tr("Acte de baptême"), marriage: tr("Acte de mariage"), contract: tr("Contrat de mariage"),
  death: tr("Acte de décès"), burial: tr("Acte d'inhumation"), census: tr("Recensement"), military: tr("Document militaire"),
  "family-book": tr("Livret de famille"), other: tr("Autre document"),
};
/** « Acte de mariage · Paul Moreau, Anne Lefèvre », ou null tant que l'acte n'est pas décrit. */
export const actSummary = (f: LibraryFile) =>
  f.act_type ? [f.act_title || ACT_LABELS[f.act_type], (f.act_people ?? []).join(", ")].filter(Boolean).join(" · ") : null;
