# Publishing a release (for the maintainer)

[Français](../PUBLIER_UNE_VERSION.md) · **English**

The Windows, macOS and Linux installers are built **automatically** by GitHub Actions (`.github/workflows/release.yml`) when a `vX.Y.Z` tag is created.

## Once and for all

1. **Recognition models**: hashes already pinned in `models/manifest.json` (identical to OpenCV Zoo's). Any build rejects a different file.
2. **Icon**: `build/icon.png` (1024×1024). The builder derives `.ico`, `.icns` and the Linux icons from it.
3. **GitHub page** (by hand): *About* → description, website and topics (`genealogy`, `photo-management`, `family-tree`, `electron`, `privacy`, `gedcom`).
4. **License**: AGPL-3.0, `LICENSE` file.

## For each release

1. Change `version` in `package.json` (e.g. `0.3.1`), commit, merge.
2. Create the tag, either way:
   - `git tag v0.3.1 && git push origin v0.3.1`: the installers land in a **draft**;
   - or on GitHub, *Releases › Draft a new release*, tag `v0.3.1`, with **Set as a pre-release** ticked, then *Publish*: the installers are added to that page.
3. **Actions › Release** tab: three parallel builds. Each one **starts the packaged app** (`--smoke-test`: database, native SQLite and ONNX Runtime, models, interface).
4. Try the installer, then publish the draft, or untick *pre-release* and tick **Set as the latest release**. Only then do the permanent links and automatic updates offer it.

**Dry run**: *Actions › Release › Run workflow*. The installers land in an `essai-N` draft, invisible to the public.

## Where the installers go

Into this repository by default. To use another public repository, create the variable `DEPOT_TELECHARGEMENTS` (`owner/repo`) and the secret `TELECHARGEMENTS_TOKEN` (a fine-grained token limited to that repository, *Contents: Read and write*) in *Settings › Secrets and variables › Actions*. The app's automatic updates follow the same variable at build time.

Permanent link that starts the download directly: `https://github.com/<owner>/<repo>/releases/latest/download/PhotoWave-Nexus-win-x64.exe`.

## Signing (recommended, not in place yet)

Without signing everything works, but systems show warnings (see [`INSTALLATION.md`](INSTALLATION.md)) and **automatic updates on macOS do not work** (Apple requires them to be signed).

| System | What you need | How to enable it |
|---|---|---|
| Windows | A code signing certificate (or a signing service; free programmes exist for open source) | GitHub secrets `CSC_LINK` (.pfx certificate in base64) and `CSC_KEY_PASSWORD`: already read by the workflow |
| macOS | A paid Apple Developer account, a "Developer ID Application" certificate and notarisation | `CSC_LINK`, `CSC_KEY_PASSWORD`; notarisation also needs `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` and `mac.notarize` in `electron-builder.config.cjs` |
| Linux | Nothing | — |

## What has been checked, and what has not

Checked on GitHub's fresh machines on 26 December 2026 (version 0.3.0): building, starting and uploading the installers on Windows, macOS (Apple silicon) and Linux, face models included.

**Not checked yet**: double-click installation on a fresh Windows, Intel Macs, signing, notarisation, automatic updates end to end.
