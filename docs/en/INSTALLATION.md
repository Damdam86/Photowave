# Installing PhotoWave Nexus

[Français](../INSTALLATION.md) · **English**

No server, no separate database, no account: download, install, open. The library (SQLite) is built into the app.

Download the file for your system from the **[Releases](https://github.com/Damdam86/Photowave/releases/latest)** page ("Assets" section).

> The interface is in French for now. The menu names below are given in French with their meaning.

## Windows 10 / 11

1. Download `PhotoWave-Nexus-win-x64.exe` and double-click it.
2. Installation takes a few seconds, **without administrator rights**, and PhotoWave opens. Shortcuts are created on the Desktop and in the Start menu.

> **"Windows protected your PC" (SmartScreen)**: until the installer is digitally signed, Windows shows this warning for any software that is not widely used. Click **More info**, then **Run anyway**. You can check the file against `SHA256SUMS.txt` (published with every release).

## macOS 13 (Ventura) or later

1. Download the `.dmg`: `arm64` for recent Macs (M1, M2, M3… chip), `x64` for Intel Macs (Apple menu › *About This Mac*).
2. Open it and drag **PhotoWave Nexus** into **Applications**.
3. First launch: until the app is signed by Apple, macOS may block it. **Right-click the app › Open › Open.** On recent versions of macOS: *System Settings › Privacy & Security › "Open Anyway"*.

## Linux

- **AppImage** (nothing to install): `chmod +x PhotoWave-Nexus-*.AppImage`, then double-click (or `./PhotoWave-Nexus-*.AppImage`). It updates itself.
- **.deb** (Debian, Ubuntu, Mint): `sudo apt install ./PhotoWave-Nexus-*.deb`. No automatic updates: download the new version again.

## First launch

A welcome screen asks **where your photos are**: choose a folder (subfolders are read too). Your photos are neither copied nor changed; PhotoWave only keeps thumbnails and what you add (people, tags, relationships).

## Where is my data?

| System | Data folder |
|---|---|
| Windows | `%APPDATA%\PhotoWave Nexus` |
| macOS | `~/Library/Application Support/PhotoWave Nexus` |
| Linux | `~/.config/PhotoWave Nexus` |

The `photobridge.db` file is your library. **Aide › Ouvrir le dossier de données** (Help › Open the data folder) takes you straight to it.

- **Back up**: *Fichier › Sauvegarder la bibliothèque…* (File › Back up the library…) makes a full copy, even while you work. For extra safety, turn on XMP sidecars in *Préférences* (Preferences): your information is then also written next to your photos.
- **Restore**: close PhotoWave, replace `photobridge.db` with your copy, reopen.
- **Move to another computer**: copy the data folder (or a backup) to the same place on the new computer, then select your photo folder again if its path has changed.
- Before every database upgrade, a `photobridge.db.avant-v…bak` copy is created automatically.

## Updates

At startup PhotoWave checks whether a new version has been published (Windows, macOS, AppImage) and offers to restart to install it; your data is not touched. *Aide › Rechercher une mise à jour…* (Help › Check for updates…) does it on demand, and *Préférences › Mises à jour* (Preferences › Updates) lets you turn it off. Automatic updates on macOS will only work once the app is signed. Other possible Internet connections are listed in the [README](../../README.en.md#your-data-stays-with-you).

## Uninstalling

- **Windows**: *Settings › Apps*. **macOS**: drag the app to the Trash. **Linux**: delete the AppImage, or `sudo apt remove photowave-nexus`.
- Your data (folder above) **is kept**; delete it by hand to erase everything. Your photos are never affected.

## Face recognition

Optional, off by default, 100% local: see the **Qui est-ce ?** (Who is it?) page. The models are included with the app.

## Something wrong?

- If the app does not start, a message gives the cause and the data folder; your photos are not touched.
- *Aide › Signaler un problème…* (Help › Report a problem…) opens the GitHub form.
