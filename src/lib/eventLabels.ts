// Noms des événements et des unions, partagés par la fiche détaillée et la vue « Fiche ».
import { tr } from "@/lib/i18n";

export const EVENT_TYPES = ['baptism', 'marriage', 'residence', 'occupation', 'military', 'migration', 'education', 'burial', 'other'];
export const EVENT_LABELS: Record<string, string> = {
  birth: tr("Naissance"), death: tr("Décès"), baptism: tr("Baptême"), christening: tr("Baptême"), marriage: tr("Mariage"), residence: tr("Résidence"),
  occupation: tr("Profession"), military: tr("Service militaire"), migration: tr("Migration"), emigration: tr("Émigration"), immigration: tr("Immigration"),
  education: tr("Études"), burial: tr("Inhumation"), cremation: tr("Crémation"), other: tr("Autre"), census: tr("Recensement"), graduation: tr("Diplôme"),
  'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès"),
};
export const UNION_KINDS: Record<string, string> = { marriage: tr("Mariage"), partnership: tr("Union libre"), pacs: 'PACS', other: tr("Autre") };
export const eventLabel = (t: string) => EVENT_LABELS[t] ?? t;
