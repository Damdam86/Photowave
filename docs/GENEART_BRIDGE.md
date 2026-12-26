# Lot 3 — Le pont PhotoWave Nexus → GeneArt

**Français** · [English](en/GENEART_BRIDGE.md)

> **À venir.** La page est désactivée dans le logiciel tant que le service en ligne n'est pas prêt (`GENEART_READY` dans `src/lib/geneart.ts`).

« Commander une affiche » (menu de gauche, ou bouton **Affiche** de la page Famille) envoie l'arbre à GeneArt. GeneArt le dépose dans l'espace de la personne comme un brouillon prêt à ouvrir dans son éditeur ; la personne règle l'affiche, voit l'aperçu et commande **sur le site**. PhotoWave ne connaît ni paiement, ni prix, ni imprimeur.

## Parcours

1. **Se connecter à GeneArt** : un code s'affiche (`ABCD-EFGH`) et le navigateur s'ouvre sur la page d'autorisation de GeneArt. On vérifie le code et on clique « Autoriser ». Le mot de passe ne passe jamais par PhotoWave.
2. **Choisir** la personne de départ et le nombre de générations.
3. **Voir ce qui partira** : nombre de cases remplies, personnes vivantes, ancêtres manquants, liste des personnes envoyées.
4. **Envoyer** puis « Ouvrir dans GeneArt ».
5. Les projets envoyés et les commandes se retrouvent dans la même page (suppression possible à tout moment).

## Ce qui est envoyé — et ce qui ne l'est jamais

Envoyé : prénoms, noms, sexe (pour placer père et mère), années de naissance et de décès, filiation et unions **des seuls ancêtres affichés**. Facultatif : lieux (défunts seulement), un portrait par personne identifiée par visage.

Jamais : notes, métiers, événements, chemins de fichiers, identifiants internes (les personnes sont numérotées `p1`, `p2`… à chaque envoi), photos autres que les portraits cochés, empreintes de visages.

Personnes vivantes (ou sans décès connu et nées il y a moins de 110 ans) : année seule, jamais de lieu ni de date détaillée ; sur option, prénom réduit à l'initiale et date masquée.

## Sécurité côté logiciel

- Le **jeton** d'accès reste dans le processus principal d'Electron : l'interface ne le voit pas, il n'apparaît dans aucun message d'erreur. Il est chiffré par le système (Keychain, DPAPI, trousseau Linux) via `safeStorage` ; si le chiffrement est indisponible, il reste en mémoire pour la session — **jamais en clair sur disque**.
- Le client **refuse les redirections**, n'accepte que le HTTPS (http seulement pour `localhost`), n'ouvre dans le navigateur que des adresses du service configuré, et **oublie le jeton si l'adresse du service change**.
- Les erreurs temporaires sont réessayées (lectures, téléversements) ; la **création d'un projet ne l'est jamais** automatiquement, pour ne pas créer de doublons.

## Qualité d'impression

Pour chaque portrait, PhotoWave calcule la définition effective à 4 cm (≥ 250 dpi : bonne, ≥ 150 : correcte, sinon faible) à partir de la taille réelle du visage dans la photo d'origine, et prévient avant l'envoi. Le portrait est découpé **dans la photo d'origine** (orientation EXIF appliquée), pas dans la miniature.

## Code et tests

| Fichier | Rôle |
|---|---|
| `geneart/projectSpec.cjs` | Validation stricte du format et mise en cases d'affiche |
| `geneart/projectBuilder.cjs` | Construit le projet depuis l'arbre local (minimisation, protection des vivants) |
| `geneart/printQuality.cjs` | Résolution effective des portraits |
| `geneart/geneartClient.cjs` | Client de l'API, stockage du jeton |
| `geneart/service.cjs` | Orchestration aperçu / envoi (testable sans Electron) |
| `src/pages/GeneArt.tsx` | Interface |

Tests : conformité du format (`geneartSpec.test.ts`, schéma JSON vérifié par Ajv + validateur), construction (`geneartBuilder.test.ts`), client contre un **faux serveur HTTP** (`geneartClient.test.ts`), orchestration (`geneartService.test.ts`), cohérence des canaux IPC (`ipc.test.ts`).

## Réglages

L'adresse du service est modifiable dans la page (« Adresse du service ») ou par `GENEART_BASE_URL`. La valeur par défaut est l'adresse actuelle de GeneArt (`*.chatgpt.site`) : **à remplacer par le domaine définitif** (`geneart/geneartClient.cjs`, `DEFAULT_BASE_URL`) lors de la migration de GeneArt.

## Ce qui est vérifié, et ce qui ne l'est pas

`npm run e2e:geneart` (avec le dépôt GeneArt construit à côté) fait dialoguer le **vrai client PhotoWave** avec le **vrai Worker GeneArt** (serveur HTTP local, SQLite réel) : appairage, aperçu, envoi avec un portrait, cases d'affiche reçues, projets, commandes, suppression, déconnexion. Il passe.

**Non vérifié** : tout ce qui demande Electron ou un vrai navigateur — ouverture du navigateur par l'application, chiffrement `safeStorage`, page `/connect` affichée et cliquée, découpage des portraits depuis de vraies photos —, ainsi que le déploiement réel de GeneArt (migration D1, domaine). À faire une fois GeneArt en ligne : parcours complet sur un compte de test.

Les portraits sont stockés par GeneArt mais **aucun modèle d'affiche actuel ne les affiche** ; ils préparent les produits à photos (tirages, livres).

## Boutique d'affiches (aperçus protégés)

Après l'envoi d'un arbre, la page « Affiches (GeneArt) » affiche **les modèles GeneArt remplis avec cet arbre** : huit modèles qui se remplissent d'un arbre (Lion, Panda, Souris « au cœur », trois modèles « douceur », Cercle des racines, Les Noms), avec leur prix. Un clic sur « Commander » ouvre GeneArt directement sur ce modèle (`?creation=…&model=…`), où la personne règle l'affiche, voit l'aperçu, paie et obtient son fichier ou son impression. PhotoWave ne gère toujours ni prix ni paiement : la liste et les prix viennent de GeneArt (`GET /api/v1/models`).

**Les aperçus sont volontairement inutilisables pour imprimer** : image de 640 px au plus (≈ 55 points par pouce en A4), filigranée sur toute la surface avec une référence propre au compte, fabriquée par GeneArt (jamais de SVG, de PDF ni de dessin vectoriel). Détails, tests et écart connu : `geneAI/docs/PROTECTION.md`.

Côté logiciel (`geneart/geneartClient.cjs`) : `listModels()`, `fetchPreview()` (paramètres validés avant tout appel réseau, réponse acceptée seulement si c'est un vrai PNG de taille raisonnable) et `editUrlForModel()` (n'accepte que des adresses du service configuré). Essais : `tests/geneartClient.test.ts`, et un essai de bout en bout de l'application empaquetée contre le vrai Worker GeneArt lancé en local (appairage, envoi, huit aperçus, clic « Commander »).
