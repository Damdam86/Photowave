# Publier une version (pour la personne qui maintient le projet)

**Français** · [English](en/PUBLISHING_A_RELEASE.md)

Les installeurs Windows, macOS et Linux sont fabriqués **automatiquement** par GitHub Actions (`.github/workflows/release.yml`) quand une étiquette `vX.Y.Z` est créée.

## Une fois pour toutes

1. **Modèles de reconnaissance** : empreintes déjà épinglées dans `models/manifest.json` (identiques à celles d'OpenCV Zoo). Toute fabrication refuse un fichier différent.
2. **Icône** : `build/icon.png` (1024×1024) est un modèle provisoire. Remplacez-le par votre logo : l'outil en tire `.ico`, `.icns` et les icônes Linux.
3. **Page GitHub du dépôt** (réglages, à faire à la main) : *About* → description « Vos photos de famille reliées à votre arbre généalogique — 100 % local », site web (GeneArt), sujets (`genealogy`, `photo-management`, `family-tree`, `electron`, `privacy`, `gedcom`) ; activer *Releases* dans la barre latérale.
4. **Licence** : AGPL-3.0, fichier `LICENSE`.

## À chaque version

1. Changer `version` dans `package.json` (ex. `0.3.1`), committer, fusionner.
2. Créer l'étiquette, au choix :
   - `git tag v0.3.1 && git push origin v0.3.1` : les installeurs arrivent dans un **brouillon** ;
   - ou sur GitHub, *Releases › Draft a new release*, étiquette `v0.3.1`, case **Set as a pre-release** cochée, puis *Publish* : les installeurs s'ajoutent à cette page.
3. Onglet **Actions › Release** : trois fabrications en parallèle. Chacune **démarre l'application empaquetée** (`--smoke-test` : base de données, SQLite et ONNX Runtime natifs, modèles, interface).
4. Essayer l'installeur, puis publier le brouillon, ou décocher *pre-release* et cocher **Set as the latest release**. C'est seulement alors que les liens permanents et les mises à jour automatiques la proposent.

**Essai à blanc** : *Actions › Release › Run workflow*, en choisissant la branche à fabriquer. Les installeurs arrivent dans un brouillon « essai-N » de l'onglet **Releases** (invisible du public).

## Où sont déposés les installeurs

Un dépôt **privé** n'autorise pas le téléchargement par le public, même depuis ses versions publiées. Deux possibilités :

- **Rendre ce dépôt public** : rien d'autre à régler.
- **Garder le code privé** et déposer les installeurs dans un second dépôt, public et sans code :
  1. créer le dépôt avec un fichier README (il faut au moins un commit) ;
  2. créer un jeton GitHub « fine-grained » limité à ce seul dépôt, droit *Contents : Read and write* ;
  3. dans ce dépôt-ci, *Settings › Secrets and variables › Actions* : variable `DEPOT_TELECHARGEMENTS` = `proprietaire/depot`, secret `TELECHARGEMENTS_TOKEN` = le jeton.

  Les mises à jour automatiques de l'application suivent la même variable au moment de la fabrication.

Lien permanent, qui lance directement le téléchargement : `https://github.com/<proprietaire>/<depot>/releases/latest/download/PhotoWave-Nexus-win-x64.exe`.

## Signature (recommandée, pas encore en place)

Sans signature, tout fonctionne mais les systèmes affichent des avertissements (voir `docs/INSTALLATION.md`) et **les mises à jour automatiques de macOS ne fonctionnent pas** (Apple les exige signées).

| Système | Ce qu'il faut | Comment l'activer |
|---|---|---|
| Windows | Un certificat de signature de code (ou un service de signature ; des programmes gratuits existent pour l'open source, à étudier) | Secrets GitHub `CSC_LINK` (certificat .pfx en base64) et `CSC_KEY_PASSWORD` : déjà lus par le workflow |
| macOS | Compte Apple Developer (≈ 99 $/an), certificat « Developer ID Application » et notarisation | `CSC_LINK`, `CSC_KEY_PASSWORD` ; la notarisation demande en plus `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` et l'activation de `mac.notarize` dans `electron-builder.config.cjs` |
| Linux | Rien | — |

## Ce qui est vérifié, et ce qui ne l'est pas

Vérifié sur les machines neuves de GitHub le 26 décembre 2026 (version 0.3.0) : fabrication, démarrage et dépôt des installeurs pour Windows, macOS (Apple Silicon) et Linux, modèles de visages compris.

**Pas encore vérifié** : installation par double-clic sur un Windows neuf, Mac Intel, signature, notarisation, mises à jour automatiques de bout en bout.
