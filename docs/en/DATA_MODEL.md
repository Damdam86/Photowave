# Data model (v2)

[Français](../MODELE_DE_DONNEES.md) · **English**

Source of truth: the SQLite database `photobridge.db`, in the app's data folder (Windows: `%APPDATA%\PhotoWave Nexus`; macOS: `~/Library/Application Support/PhotoWave Nexus`; Linux: `~/.config/PhotoWave Nexus`). The schema version is in `PRAGMA user_version`.
The code lives in `migrations.cjs` (schema), `genealogy.cjs` (business rules, exports) and `fuzzyDate.cjs` (dates).

## Principles

- **A single table of people** (`people`) for photos *and* genealogy, with **UUID** identifiers. Names are not unique: two "Jean Martin" can coexist.
- **What you type is never lost**: dates are kept exactly as entered (`birth_date`), with a normalised interval `birth_from` / `birth_to` (YYYYMMDD) for sorting and filtering.
- **Nothing is lost on upgrade**: before migrating an existing database, a copy `photobridge.db.avant-v<N>-<timestamp>.bak` is created next to it. To go back: close the app and replace `photobridge.db` with the copy.
- **Homonyms**: the tree shows "Jean Martin (1930)" when names clash. Sensitive actions (rename, delete, gender) use the identifier.

## Tables

| Table | Role |
|---|---|
| `people` | Person: names (usual, given, surname), gender, birth/death (fuzzy date + place), living, occupation, notes |
| `person_names` | Other names: birth, married, nickname… |
| `parent_child` | Parentage (several parents possible, biological/adoptive type). Cycles are refused |
| `unions` | Unions (several per person, start/end date and place) |
| `associations` | Links that cannot be deduced (siblings with no known parent) |
| `events` | Life events (marriage, residence, occupation…) with fuzzy date and place |
| `places` | Shared places (unique name, latitude/longitude) |
| `media_people` | Photo ↔ person link: `confirmed`, `suggested` or `rejected`, confidence, reason, face area (JSON) |
| `faces` | Detected faces: relative box, quality, embedding (128 floats), thumbnail, state (to identify / suggested / confirmed / ignored), person |
| `face_rejections` | Rejected suggestions (never offered again) |
| `meta` | Internal settings (root person, import of the old tree, XMP settings) |
| `external_refs` | Origin of people imported from a GEDCOM file (the same file is only imported once) |

See [`FACE_RECOGNITION.md`](FACE_RECOGNITION.md). For photos, `afiles.faces_scanned` records the pair of models used and `afiles.sha256` the content hash (computed in the background, cleared if the file changes).

## Dates

`parseDate()` understands `1987`, `1987-06`, `1987-06-12`, `12/06/1987` (day first), `12 juin 1987`, `12 June 1987`, `vers 1950` / `ABT 1950`, `avant 1900`, `après 1900`, `entre 1940 et 1945` / `BET … AND …`, `été 1987`.
Text that cannot be interpreted is kept as is (with no interval): it is still displayed, and exported as a GEDCOM comment.

## GEDCOM import and export

- **Import** GEDCOM 5.5 / 5.5.1 / 7: people, alternative names, birth/death, places (with coordinates), occupation, notes, events (baptism, residence, burial…), families, unions (marriage, divorce), adoptive/foster parentage. UTF-8, UTF-16 and Windows-1252 encodings; ANSEL triggers a warning.
  Data is **added**, never merged or overwritten, and the same file is not imported twice. Readable dates are written in the app's language ("12 JUN 1950" → "12 June 1950" or "12 juin 1950"; both are understood everywhere), others are kept as is. Broken references and impossible parentage (cycles) are skipped and reported.
- **GEDCOM 5.5.1 export**: individuals, alternative names, birth/death with places and coordinates, occupation, events (native tags BAPM, BURI, RESI…), families, marriage (date, place) and divorce. An export re-imports identically (tested).
- **Photos in a GEDCOM** (`gedcomMedia.cjs`): `OBJE` links are read (embedded or records) and files are looked up at the written path, then by name in the GEDCOM's folder, the chosen folder and the library. If two files match equally, neither is chosen. Nothing is downloaded, no network path is opened, originals don't move. Documents placed under a source, and PDFs, are filed under records. Photos can be added later to a file that was already imported.
- **Photos included in the export** (optional): copies in a new folder next to the GEDCOM, with relative links. When living people are hidden or left out, a photo showing an identified living person is not included.
- **JSON export** (`photowave-genealogy` v1): all tables; photo links are referenced by path and file hash.

## XMP sidecars (optional, in Preferences)

For each photo, an `.xmp` file is written **next to it** (never inside the image): keywords (`dc:subject`), rating (`xmp:Rating`), caption (`dc:description`), people (`Iptc4xmpExt:PersonInImage`), face areas (`mwg-rs:Regions`, MWG standard) and person identifiers (`photowave:PersonIds`).

- Name: `photo.xmp` (Lightroom, Bridge) or `photo.jpg.xmp` (digiKam, darktable), your choice.
- **Safeguards**: a sidecar created by another program is never modified (it is reported); a sidecar belonging to another photo with the same name is not overwritten; writes are atomic.
- **Rebuilding**: re-reading the files completes the database from the sidecars **without ever overwriting** what is already there (a rejected link stays rejected).
- Sidecars follow photos renamed or copied by PhotoWave. Optional automatic mode (updated on every change).

## Renaming and records

- **Name**: `date - occasion - place - people`, 120 characters at most, birth names, left to right. Without a date or a subject, the photo keeps its name. The file date is never used.
- **Log**: `rename_log` is written before each change; a renaming can be undone as a whole, and an interruption is recovered at startup. `afiles.original_name` keeps the first name.
- **Retouched photo** (v12): `afiles.edited_from` points to the original. The copy takes over the date, caption, place, keywords, faces and people still visible; books offer the copy instead of the original, unless someone was cropped out. Since v15, `afiles.edit_settings` keeps the settings: editing again updates the same copy, and the original is hidden from lists and counts as long as the copy shows the same people (see `REPLACED` in `acts.cjs`).
- **Already reviewed** (v16): `reviewed (kind, ref)` keeps the pairs judged to be different people (`duplicate`) and the alerts judged correct (`issue`). They are no longer suggested, and can be shown again. A record's percentage is not stored: `src/lib/profile.ts` computes it.
- **Text of records** (v17): `people.birth_note`, `people.death_note` and `unions.note` hold the text copied from the record; they go through GEDCOM (`NOTE` under `BIRT`, `DEAT`, `MARR`) on both import and export, and stay hidden when the fact is private. Witnesses and sources of a birth, death or marriage are carried by a linked “declaration” event, created when first needed. The record page reads all of this at once (`genealogyFacts.cjs`), with the proof of each fact: record attached, source cited, to specify, no proof. The same version repairs names typed in one go (“Rose Jeanne MOREAU” was stored as “Rose” + “Jeanne MOREAU”).
- **Private** (v13): `private` on `people`, `events`, `unions`, `custom_fields`, and `people.private_fields` (`birth`, `death`, `profession`, `notes`). Any document meant for others reads the database through `publicDb.cjs`, a read-only connection where this data is already removed. The JSON backup stays complete. GEDCOM: `RESN` (and `_PRIV` under a note).
- **Safeguards**: nothing is overwritten; a photo with an `.xmp` sidecar from another program is not renamed.
- **Records**: `acts` and `act_people`. A file classified as a record leaves the photo stream and the face search, without being moved. It is attached to each person mentioned (`documents`); only the people concerned appear in its name, not the witnesses.
- **PDF**: in `afiles` with `file_type = 'pdf'`, never among the photos. Until it is classified, a PDF only appears in the suggestions. Its pages are drawn on display (`src/lib/pdf.ts`); the first one is the thumbnail.
- **Files outside the library**: a record added on its own belongs to the internal album `#documents`, which is neither shown nor scanned.

## Duplicates

Each photo's SHA-256 hash is computed in the background. The exact duplicates tool lists identical copies; nothing is deleted automatically.

## Known limits

A photo's sidecar is not updated when a person is renamed (writing the whole library does it); the hash is not used yet to find a photo that has moved; ANSEL GEDCOM is not decoded.
