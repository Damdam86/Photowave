<div align="center">

# PhotoWave Nexus

**Put faces to your family tree.**

Your family photos and your genealogy in a single app: free, open source, and entirely on your computer.

[Français](README.md) · **English**

[Website](https://photowave.dev/en) · [Download](https://github.com/Damdam86/Photowave/releases/latest) · [Installation guide](docs/en/INSTALLATION.md) · [Contributing](CONTRIBUTING.en.md)

[![CI](https://github.com/Damdam86/Photowave/actions/workflows/ci.yml/badge.svg)](https://github.com/Damdam86/Photowave/actions/workflows/ci.yml)
[![License AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-c23b22)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/light-arbre.jpg">
  <img src="docs/images/dark-arbre.jpg" width="820" alt="The family tree of a sample family, with one person's profile open on the right.">
</picture>

</div>

> **The app speaks English and French** from version 0.4.0: it follows your computer's language, and you can choose in *Preferences › Appearance*. Version 0.3.0 is in French only.

## Download

| System | File | Installation |
|---|---|---|
| **Windows** 10 / 11 | [`PhotoWave-Nexus-win-x64.exe`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-win-x64.exe) | Double-click, no administrator rights needed |
| **macOS** 13 or later (Apple silicon) | [`PhotoWave-Nexus-mac-arm64.dmg`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-mac-arm64.dmg) | Drag into *Applications* |
| **macOS** 13 or later (Intel) | [`PhotoWave-Nexus-mac-x64.dmg`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-mac-x64.dmg) | Drag into *Applications* |
| **Linux** | [`PhotoWave-Nexus-linux-x86_64.AppImage`](https://github.com/Damdam86/Photowave/releases/latest/download/PhotoWave-Nexus-linux-x86_64.AppImage) | Make it executable, then double-click |

> **You will see a warning the first time you open it.** The installers are not signed yet. On Windows: *More info*, then *Run anyway*. The [guide](docs/en/INSTALLATION.md) covers each system.

The project is young (version 0.x). Keep a backup of any data that matters to you.

## What it does

**Photos**
- Reads your folders without copying them; your files never change without your agreement
- Renaming from the date, occasion, place and people, with a preview and undo
- Scanned records kept apart from photos and attached to the profiles of the people mentioned; PDFs are shown page by page, and you can read a record while describing it
- Dates, places, tags, ratings, ordinary albums and albums that fill themselves (one person, two people together, a place, a trip, a period), with album ideas drawn from the tree
- Search, timeline, map, exact duplicates
- Optional face recognition, computed on your computer: the app suggests, you confirm
- Name, age and a link to the profile when you hover over a named face

**Genealogy**
- Several tree views, full profiles, life timeline
- Approximate dates ("about 1950"), French Republican calendar, sources and documents
- Relationship between two people, common ancestors, censuses
- “Where to find the record?”: for each birth, marriage or death without a record, what exists for that period and the right French departmental archives website; the list for the whole tree, by department
- GEDCOM import and export, PDF reports, family book in Word format
- “The album” book: large photos by period, album, event or branch, with a who's who for group photos (PDF)
- “The generations” book: the tree across two pages, then one chapter per generation with portraits, stories and photos (PDF)
- “One life” book: a person's timeline across two pages, then the moments of their life with their photos (PDF)
- Large trees with portraits (ancestors, descendants, hourglass, fan, whole family): one big page, A4 to A0, or A4 sheets to put together (PDF)
- Family reports: timeline of lives, relationships with one person, birthday calendar (PDF)
- Simple, reversible retouching, without AI: crop, straighten, revive a faded photo, correct the tint, sharpen; the original is never changed
- iPhone photos (HEIC), TIFF scans, WebP, AVIF, GIF and BMP, as well as JPEG and PNG
- Group photo with names: a number next to each face, who is who below, blank lines for unknown people; as a PDF (A4, A3) or an image
- Private information: a record, field, event or union marked “private” (or imported as such from a GEDCOM) stays out of books, reports and GEDCOM exports unless you ask for it

**Peace of mind**
- Undo, automatic backups, light and dark themes, adjustable text size

<table>
<tr>
<td width="50%"><img src="docs/images/dark-biblio.jpg" alt="The photo library."></td>
<td width="50%"><img src="docs/images/dark-fiche.jpg" alt="A person's profile."></td>
</tr>
</table>

*The people and photos in the screenshots are fictional.*

## Your data stays with you

No account and no server: everything is in an SQLite database in your user folder. The app only connects to the Internet in these cases:

| Connection | What is sent | When |
|---|---|---|
| Updates (GitHub) | No personal data | At startup, can be turned off |
| Map tiles (OpenStreetMap) | The area being displayed | When you open a map |
| Place search | The name of the place | When you ask |
| AI assistant | What you choose to send | Off by default, with [your own key](docs/en/AI_BRING_YOUR_OWN_KEY.md) |
| GeneArt poster (coming soon) | The content of the poster ([details](docs/en/GENEART_BRIDGE.md)) | When you ask |

## Contributing

Help is welcome, even without programming: report a problem, test on Mac or Linux, suggest an idea. You can write in English or French.

```bash
git clone https://github.com/Damdam86/Photowave.git
cd Photowave
npm ci
npm run electron:dev
```

Electron, React, TypeScript, Tailwind and SQLite. Everything is explained in [CONTRIBUTING.en.md](CONTRIBUTING.en.md). For a security issue, follow [SECURITY.en.md](SECURITY.en.md) instead of opening a public issue.

**Never attach real photos or a real GEDCOM file to an issue**: everyone would be able to see them.

## Funding

The app is free and complete. It will be funded by [GeneArt](docs/en/GENEART_BRIDGE.md), a separate and optional service that prints genealogy posters (coming soon), and by your [donations](https://photowave.dev/en/support), entirely optional.

## License

[GNU AGPL-3.0](LICENSE). You may use, modify and share this software; a modified version that you distribute or offer online must stay open source under the same license. The PhotoWave and GeneArt names, and the GeneArt service and poster designs, are not covered by this license.

Copyright © 2025-2026 Damien Cohen and contributors.

**Thanks to** Electron, React, better-sqlite3, ONNX Runtime, OpenCV Zoo (YuNet model, MIT, and SFace, Apache-2.0), libheif-js (LGPL-3.0), UTIF (MIT), shadcn/ui, Tailwind CSS and Leaflet. List of French municipalities: Etalab and INSEE, Licence Ouverte 2.0. Departmental archives websites: [data.gouv.fr](https://www.data.gouv.fr/datasets/principaux-corpus-darchives-numerises-et-mis-en-ligne-par-les-archives-departementales), Licence Ouverte 2.0. Maps: © OpenStreetMap contributors.
