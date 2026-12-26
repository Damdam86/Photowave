/**
 * Commande d'affiches GeneArt : visible mais désactivée (« À venir ») tant que le service en ligne n'a pas reçu la passerelle.
 * Passer à true quand https://…/connect et /api/v1 répondent sur l'adresse de GeneArt (DEFAULT_BASE_URL).
 */
export const GENEART_READY: boolean = false;
