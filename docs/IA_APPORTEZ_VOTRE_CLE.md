# Intelligence artificielle « apportez votre clé »

**Français** · [English](en/AI_BRING_YOUR_OWN_KEY.md)

Facultative, **désactivée par défaut**. PhotoWave ne fournit aucune IA et n'a aucun serveur : si vous le souhaitez, l'application utilise **votre propre compte** chez un fournisseur (OpenAI, Anthropic, Google Gemini, Mistral AI). Vous créez une clé chez lui, vous la collez dans *Préférences › Intelligence artificielle*, et c'est lui qui vous facture l'usage.

## Ce qui est disponible
- **Lire un acte** (naissance, mariage, décès, registre paroissial…) à partir d'une **image JPG ou PNG** jointe à une fiche : bouton « Lire (IA) » dans *Actes et documents*. La transcription s'affiche **à côté de l'image** ; elle préremplit l'assistant « Saisir un acte », que vous relisez et validez. Rien n'entre dans l'arbre sans cette validation.

## Garde-fous
- Rien n'est envoyé sans action explicite sur un document précis, avec confirmation (fournisseur, modèle, ce qui part). On peut choisir de ne plus être interrogé pour un fournisseur.
- La clé est chiffrée sur l'ordinateur (mécanisme du système) ; si le chiffrement n'est pas disponible, elle reste en mémoire jusqu'à la fermeture. Elle ne revient **jamais** à l'interface, n'est écrite ni dans les sauvegardes, ni dans les exports, ni dans les messages d'erreur.
- Les appels partent de l'application vers l'adresse officielle du fournisseur choisi (vérifiée), en HTTPS ; rien ne transite par PhotoWave.
- Plafond d'appels par session (20 par défaut) ; consommation en jetons affichée.
- Le texte d'une image est traité comme une donnée : la réponse du modèle est validée (types connus, longueurs bornées) et jamais exécutée.
- Le modèle a pour consigne de ne rien inventer (`[illisible]`, `[?]`, `null`), mais **il peut se tromper** : l'interface l'écrit à chaque fois.

## Limites
- **Non testé avec de vrais fournisseurs** : les tests utilisent des réponses simulées (format de chaque fournisseur, erreurs, plafond, clé jamais exposée). Les noms de modèles proposés par défaut peuvent être dépassés : le champ « Modèle » est libre.
- Images JPG et PNG seulement (pas de PDF pour l'instant).
- La qualité de lecture des écritures anciennes dépend beaucoup du modèle et de la netteté du scan.
- Données envoyées = confidentialité du fournisseur choisi : évitez les documents concernant des personnes vivantes.
