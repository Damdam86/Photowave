<div align="center">

# PhotoWave Nexus

**Donnez un visage à votre arbre généalogique.**

Vos photos de famille et votre généalogie dans un seul logiciel : gratuit, open source, et entièrement sur votre ordinateur.

**Français** · [English](README.en.md)

[Site web](https://photowave.dev) · [Télécharger](https://github.com/Damdam86/Photowave/releases/latest) · [Guide d'installation](docs/INSTALLATION.md) · [Contribuer](CONTRIBUTING.md)

[![CI](https://github.com/Damdam86/Photowave/actions/workflows/ci.yml/badge.svg)](https://github.com/Damdam86/Photowave/actions/workflows/ci.yml)
[![Licence AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-c23b22)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/light-arbre.jpg">
  <img src="docs/images/dark-arbre.jpg" width="820" alt="L'arbre généalogique d'une famille d'exemple, avec la fiche d'une personne ouverte à droite.">
</picture>

</div>

## Télécharger

| Système | Fichier | Installation |
|---|---|---|
| **Windows** 10 / 11 | [`PhotoWave-Nexus-win-x64.exe`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-win-x64.exe) | Double-clic, sans droits administrateur |
| **macOS** 13 et plus (puce Apple) | [`PhotoWave-Nexus-mac-arm64.dmg`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-mac-arm64.dmg) | À glisser dans *Applications* |
| **macOS** 13 et plus (Intel) | [`PhotoWave-Nexus-mac-x64.dmg`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-mac-x64.dmg) | À glisser dans *Applications* |
| **Linux** | [`PhotoWave-Nexus-linux-x86_64.AppImage`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-linux-x86_64.AppImage) | À rendre exécutable, puis double-clic |

> **Un avertissement s'affiche au premier lancement.** Les installeurs ne sont pas encore signés. Sous Windows : *Informations complémentaires*, puis *Exécuter quand même*. Le [guide](docs/INSTALLATION.md) détaille chaque système.

Le projet est jeune (version 0.x). Gardez une sauvegarde de vos données importantes.

## Ce qu'il fait

**Photos**
- Lit vos dossiers sans les copier ; vos fichiers ne changent jamais sans votre accord
- Renommage d'après la date, l'occasion, le lieu et les personnes, avec aperçu et annulation
- Actes et documents numérisés rangés à part, joints aux fiches des personnes citées ; les PDF s'affichent page par page, et on lit l'acte pendant qu'on le décrit
- Dates, lieux, mots-clés, notes, albums classiques et albums qui se remplissent seuls (une personne, deux personnes ensemble, un lieu, un voyage, une période), avec des idées d'albums tirées de l'arbre
- Recherche, chronologie, carte, doublons exacts
- Reconnaissance de visages facultative, calculée sur votre ordinateur : le logiciel propose, vous validez
- Nom, âge et lien vers la fiche au survol d'un visage déjà nommé

**Généalogie**
- Arbre en plusieurs vues, fiches complètes, frise de vie
- Dates approximatives (« vers 1950 »), calendrier républicain, sources et documents
- Lien de parenté entre deux personnes, ancêtres communs, recensements
- « Où chercher l'acte ? » : pour chaque naissance, mariage ou décès sans acte, ce qui existe à cette époque et le site des archives du bon département ; la liste de tout l'arbre, par département
- Import et export GEDCOM, rapports PDF, livre de famille au format Word
- Livre « L'album » : de grandes photos par période, album, événement ou branche, avec « qui est qui » sur les groupes (PDF)
- Livre « Les générations » : l'arbre en double page, puis un chapitre par génération avec portraits, récits et photos (PDF)
- Livre « Une vie » : la frise d'une personne en double page, puis ses moments avec leurs photos (PDF)
- Grands arbres avec portraits (ancêtres, descendants, sablier, éventail, famille entière) : une seule grande page, A4 à A0, ou feuilles A4 à assembler (PDF)
- Rapports de famille : frise des vies, liens de parenté avec une personne, calendrier des anniversaires (PDF)
- Retouches simples, sans IA et réversibles : recadrer, redresser, raviver une photo pâlie, corriger la teinte, netteté ; l'original n'est jamais modifié
- Photos d'iPhone (HEIC), scans TIFF, WebP, AVIF, GIF et BMP, en plus du JPEG et du PNG
- Photo de groupe avec les noms : un numéro près de chaque visage, qui est qui dessous, des lignes à compléter pour les inconnus ; en PDF (A4, A3) ou en image
- Informations privées : une fiche, un champ, un événement ou une union marqués « privé » (ou repris d'un GEDCOM) n'apparaissent ni dans les livres, ni dans les rapports, ni dans les exports GEDCOM, sauf demande

**Pour travailler tranquille**
- Annulation, sauvegardes automatiques, thèmes clair et sombre, texte agrandissable, interface en français ou en anglais (à partir de la version 0.4.0)

<table>
<tr>
<td width="50%"><img src="docs/images/dark-biblio.jpg" alt="La bibliothèque de photos."></td>
<td width="50%"><img src="docs/images/dark-fiche.jpg" alt="La fiche d'une personne."></td>
</tr>
</table>

*Les personnes et les photos des captures sont fictives.*

## Vos données restent chez vous

Pas de compte et pas de serveur : tout est dans une base SQLite, dans votre dossier utilisateur. Le logiciel ne se connecte à Internet que dans ces cas :

| Connexion | Ce qui sort | Quand |
|---|---|---|
| Mises à jour (GitHub) | Aucune donnée personnelle | Au démarrage, désactivable |
| Fonds de carte (OpenStreetMap) | La zone affichée | Quand vous ouvrez une carte |
| Recherche d'un lieu | Le nom du lieu | À votre demande |
| Assistant IA | Ce que vous choisissez d'envoyer | Désactivé par défaut, avec [votre propre clé](docs/IA_APPORTEZ_VOTRE_CLE.md) |
| Affiche GeneArt (à venir) | Les éléments de l'affiche ([détail](docs/GENEART_BRIDGE.md)) | À votre demande |

## Contribuer

Les coups de main sont bienvenus, même sans programmer : signaler un problème, tester sur Mac ou Linux, proposer une idée.

```bash
git clone https://github.com/Damdam86/Photowave.git
cd Photowave
npm ci
npm run electron:dev
```

Electron, React, TypeScript, Tailwind et SQLite. Tout est expliqué dans [CONTRIBUTING.md](CONTRIBUTING.md). Pour une faille de sécurité, suivez [SECURITY.md](SECURITY.md) plutôt que d'ouvrir un ticket public.

**Ne joignez jamais de vraies photos ni de vrai fichier GEDCOM à un ticket** : ils seraient visibles par tous.

## Financement

Le logiciel est gratuit et complet. Il sera financé par [GeneArt](docs/GENEART_BRIDGE.md), un service facultatif et séparé d'impression d'affiches généalogiques (à venir), et par vos [dons](https://photowave.dev/soutenir), libres et facultatifs.

## Licence

[GNU AGPL-3.0](LICENSE). Vous pouvez utiliser, modifier et partager ce logiciel ; une version modifiée que vous distribuez ou proposez en ligne doit rester open source sous la même licence. Les noms PhotoWave et GeneArt, ainsi que le service et les modèles d'affiches GeneArt, ne sont pas couverts par cette licence.

Copyright © 2025-2026 Damien Cohen et les contributeurs.

**Merci à** Electron, React, better-sqlite3, ONNX Runtime, OpenCV Zoo (modèles YuNet, MIT, et SFace, Apache-2.0), libheif-js (LGPL-3.0), UTIF (MIT), shadcn/ui, Tailwind CSS et Leaflet. Liste des communes : Etalab et INSEE, Licence Ouverte 2.0. Sites des archives départementales : [data.gouv.fr](https://www.data.gouv.fr/datasets/principaux-corpus-darchives-numerises-et-mis-en-ligne-par-les-archives-departementales), Licence Ouverte 2.0. Cartes : © contributeurs OpenStreetMap.
