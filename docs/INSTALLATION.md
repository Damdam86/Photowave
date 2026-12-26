# Installer PhotoWave Nexus

**Français** · [English](en/INSTALLATION.md)

Aucun serveur, aucune base de données, aucun compte : on télécharge, on installe, on ouvre. La bibliothèque (SQLite) est intégrée à l'application.

À partir de la version 0.4.0, l'application suit la langue de l'ordinateur : français, ou anglais partout ailleurs. Pour choisir : *Préférences › Apparence › Langue*.

Téléchargez le fichier de votre système sur la page **[Releases](https://github.com/Damdam86/Photowave/releases/latest)** (section « Assets »).

## Windows 10 / 11

1. Téléchargez `PhotoWave-Nexus-win-x64.exe` et double-cliquez dessus.
2. L'installation se fait en quelques secondes, **sans droits administrateur**, et PhotoWave s'ouvre. Un raccourci est créé sur le Bureau et dans le menu Démarrer.

> **« Windows a protégé votre ordinateur » (SmartScreen)** : tant que l'installeur n'est pas signé numériquement, Windows affiche cet avertissement pour tout logiciel peu répandu. Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**. Vous pouvez vérifier le fichier avec `SHA256SUMS.txt` (publié avec chaque version).

## macOS 13 (Ventura) et plus

1. Téléchargez le `.dmg` : `arm64` pour les Mac récents (puce M1, M2, M3…), `x64` pour les Mac Intel (menu  › *À propos de ce Mac*).
2. Ouvrez-le et glissez **PhotoWave Nexus** dans **Applications**.
3. Premier lancement : tant que l'application n'est pas signée par Apple, macOS peut la bloquer. **Clic droit sur l'application › Ouvrir › Ouvrir.** Sur macOS récent : *Réglages Système › Confidentialité et sécurité › « Ouvrir quand même »*.

## Linux

- **AppImage** (aucune installation) : `chmod +x PhotoWave-Nexus-*.AppImage` puis double-clic (ou `./PhotoWave-Nexus-*.AppImage`). Se met à jour tout seul.
- **.deb** (Debian, Ubuntu, Mint) : `sudo apt install ./PhotoWave-Nexus-*.deb`. Pas de mise à jour automatique : retéléchargez la nouvelle version.

## Premier lancement

Un écran de bienvenue demande **où sont vos photos** : choisissez un dossier (les sous-dossiers sont lus aussi). Vos photos ne sont ni copiées ni modifiées ; PhotoWave ne garde que des miniatures et ce que vous ajoutez (personnes, tags, liens).

## Où sont mes données ?

| Système | Dossier de données |
|---|---|
| Windows | `%APPDATA%\PhotoWave Nexus` |
| macOS | `~/Library/Application Support/PhotoWave Nexus` |
| Linux | `~/.config/PhotoWave Nexus` |

Le fichier `photobridge.db` est votre bibliothèque. **Aide › Ouvrir le dossier de données** y mène directement.

- **Sauvegarder** : *Fichier › Sauvegarder la bibliothèque…* (copie complète, même pendant l'utilisation). Pour une sécurité supplémentaire, activez les sidecars XMP (*Préférences*) : vos informations sont aussi écrites à côté des photos.
- **Restaurer** : fermez PhotoWave, remplacez `photobridge.db` par votre copie, relancez.
- **Changer d'ordinateur** : copiez le dossier de données (ou une sauvegarde) sur le nouvel ordinateur, au même endroit, puis indiquez à nouveau le dossier de photos s'il a changé de chemin.
- Avant chaque mise à niveau de la base, une copie `photobridge.db.avant-v…bak` est créée automatiquement.

## Mises à jour

PhotoWave vérifie au démarrage si une nouvelle version est publiée (Windows, macOS, AppImage) et propose de redémarrer pour l'installer ; vos données ne sont pas touchées. *Aide › Rechercher une mise à jour…* le fait à la demande ; *Préférences › Mises à jour* permet de le désactiver. Les autres connexions Internet possibles sont listées dans le [README](../README.md#vos-données-restent-chez-vous).

## Désinstaller

- **Windows** : *Paramètres › Applications*. **macOS** : glissez l'application dans la corbeille. **Linux** : supprimez l'AppImage, ou `sudo apt remove photowave-nexus`.
- Vos données (dossier ci-dessus) **sont conservées** ; supprimez-les à la main pour tout effacer. Vos photos ne sont jamais concernées.

## Reconnaissance de visages

Facultative, désactivée par défaut, 100 % locale : page **Qui est-ce ?**. Les modèles sont fournis avec l'application.

## Un problème ?

- L'application ne démarre pas : un message indique la cause et le dossier de données ; vos photos ne sont pas touchées.
- *Aide › Signaler un problème…* ouvre le formulaire GitHub.
