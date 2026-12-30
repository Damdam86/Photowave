# Modèle de données (v2)

**Français** · [English](en/DATA_MODEL.md)

Source de vérité : la base SQLite `photobridge.db`, dans le dossier de données de l'application (Windows : `%APPDATA%\PhotoWave Nexus` ; macOS : `~/Library/Application Support/PhotoWave Nexus` ; Linux : `~/.config/PhotoWave Nexus`) (version du schéma : `PRAGMA user_version`, actuellement **4**).
Le code vit dans `migrations.cjs` (schéma), `genealogy.cjs` (règles métier, exports) et `fuzzyDate.cjs` (dates).

## Principes

- **Une seule table de personnes** (`people`) pour les photos *et* la généalogie, identifiants **UUID**. Le nom n'est pas unique : deux « Jean Martin » peuvent coexister.
- **Aucune perte de saisie** : les dates sont conservées telles que tapées (`birth_date`), avec un intervalle normalisé `birth_from` / `birth_to` (AAAAMMJJ) pour trier et filtrer.
- **Aucune perte à la mise à jour** : avant de migrer une base existante, une copie `photobridge.db.avant-v<N>-<horodatage>.bak` est créée à côté. Pour revenir en arrière : fermer l'application, remplacer `photobridge.db` par la copie.
- **Les écrans existants continuent de fonctionner** : ils désignent encore les gens par leur nom ; l'arbre affiche « Jean Martin (1930) » en cas d'homonymes. Les actions sensibles (renommer, supprimer, genre) passent par l'identifiant.

## Tables

| Table | Rôle |
|---|---|
| `people` | Personne : noms (usage, prénom, nom), genre, naissance/décès (date floue + lieu), vivant, profession, notes |
| `person_names` | Autres noms : naissance, épouse, surnom… |
| `parent_child` | Filiation (plusieurs parents possibles, type biologique/adoptif). Les cycles sont refusés |
| `unions` | Unions (plusieurs par personne, date et lieu de début/fin) |
| `associations` | Liens non déductibles (frère/sœur sans parent connu) |
| `events` | Événements de vie (mariage, résidence, métier…) avec date floue et lieu |
| `places` | Lieux partagés (nom unique, latitude/longitude) |
| `media_people` | Lien photo ↔ personne : `confirmed`, `suggested` ou `rejected`, confiance, raison, zone du visage (JSON) |
| `meta` | Réglages internes (personne racine, import de l'ancien arbre, réglages XMP) |
| `external_refs` | Origine des personnes importées d'un GEDCOM (un même fichier n'est importé qu'une fois) |

| `faces` | Visages détectés : boîte relative, qualité, empreinte (128 réels), vignette, état (à identifier / suggéré / confirmé / ignoré), personne |
| `face_rejections` | Suggestions refusées (jamais reproposées) |

Voir `docs/RECONNAISSANCE_FACIALE.md`. Côté photos, `afiles.faces_scanned` indique la paire de modèles utilisée et `afiles.sha256` contient l'empreinte du contenu (calculée en arrière-plan, effacée si le fichier change).

Remplace : `persons`, `afile_persons`, `pg_life_events`, `pg_media_links`, `pg_suggestions`.
L'ancien arbre (jusqu'ici dans IndexedDB, côté interface) est repris automatiquement au premier lancement, puis laissé intact comme copie de secours.

## Dates

`parseDate()` comprend : `1987`, `1987-06`, `1987-06-12`, `12/06/1987`, `12 juin 1987`, `juin 1987`, `vers 1950` / `ABT 1950`, `avant 1900`, `après 1900`, `entre 1940 et 1945` / `BET … AND …`, `été 1987`.
Un texte non interprétable est conservé tel quel (sans intervalle) : il reste affiché et exporté en commentaire GEDCOM.

## Import et export GEDCOM (Famille → Importer / GEDCOM / JSON)

- **Import** GEDCOM 5.5 / 5.5.1 / 7 : personnes, noms alternatifs, naissance/décès, lieux (avec coordonnées), métier, notes, événements (baptême, résidence, inhumation…), familles, unions (mariage, divorce), filiation adoptive/accueil. Encodages UTF-8, UTF-16 et Windows-1252 ; ANSEL signalé par un avertissement.
  Les données sont **ajoutées**, jamais fusionnées ni écrasées ; le même fichier n'est pas importé deux fois. Les dates lisibles sont converties en français (« 12 JUN 1950 » → « 12 juin 1950 »), les autres conservées telles quelles. Les références cassées et les filiations impossibles (cycle) sont ignorées et signalées.
- **Export GEDCOM 5.5.1** : individus, noms alternatifs, naissance/décès avec lieux et coordonnées, métier, événements (étiquettes natives BAPM, BURI, RESI…), familles, mariage (date, lieu) et divorce. Un export se réimporte à l'identique (testé).
- **Photos d'un GEDCOM** (`gedcomMedia.cjs`) : les liens `OBJE` sont lus (intégrés ou en enregistrements), les fichiers cherchés au chemin écrit, puis par nom dans le dossier du GEDCOM, le dossier indiqué et la bibliothèque. Deux fichiers possibles à égalité : aucun n'est choisi. Rien n'est téléchargé, aucun chemin réseau n'est ouvert, les originaux ne bougent pas. Les documents placés sous une source, et les PDF, vont dans les actes. Un fichier déjà importé peut recevoir ses photos après coup.
- **Photos jointes à l'export** (facultatif) : copies dans un dossier neuf à côté du GEDCOM, liens relatifs. Avec « masquer » ou « exclure » les vivants, une photo où figure une personne vivante identifiée n'est pas jointe.
- **Export JSON** (`photowave-genealogy` v1) : toutes les tables ; liens photo référencés par chemin et empreinte du fichier.

## Sidecars XMP (Préférences → Sauvegarde dans les fichiers)

Pour chaque photo, un fichier `.xmp` est écrit **à côté** (jamais dans l'image) : mots-clés (`dc:subject`), note (`xmp:Rating`), légende (`dc:description`), personnes (`Iptc4xmpExt:PersonInImage`), zones de visages (`mwg-rs:Regions`, standard MWG) et les identifiants des personnes (`photowave:PersonIds`).

- Nom : `photo.xmp` (Lightroom, Bridge) ou `photo.jpg.xmp` (digiKam, darktable), au choix.
- **Garde-fous** : un sidecar créé par un autre logiciel n'est jamais modifié (signalé) ; un sidecar d'une autre photo de même nom n'est pas écrasé ; l'écriture est atomique.
- **Reconstruction** : « Relire les fichiers » complète la base à partir des sidecars **sans jamais écraser** ce qui existe déjà (un lien rejeté reste rejeté).
- Les sidecars suivent les photos renommées ou copiées par PhotoWave. Mode automatique facultatif (mise à jour à chaque modification).

## Renommage et actes

- **Nom** : `date - occasion - lieu - personnes`, 120 caractères au plus, noms de naissance, de gauche à droite. Sans date ou sans sujet, la photo garde son nom. La date du fichier n'est jamais utilisée.
- **Journal** : `rename_log` est écrit avant chaque changement ; un renommage s'annule en bloc et une interruption est reprise au démarrage. `afiles.original_name` garde le premier nom.
- **Photo retouchée** (v12) : `afiles.edited_from` désigne l'original. La copie reprend date, légende, lieu, mots-clés, visages et personnes encore visibles ; les livres proposent la copie à la place de l'original, sauf si une personne a été coupée au recadrage. Depuis la v15, `afiles.edit_settings` garde les réglages : reprendre la retouche met à jour la même copie, et l'original est masqué des listes et des comptes tant que la copie montre les mêmes personnes (voir `REPLACED` dans `acts.cjs`).
- **Privé** (v13) : `private` sur `people`, `events`, `unions`, `custom_fields`, et `people.private_fields` (`birth`, `death`, `profession`, `notes`). Tout document destiné à d'autres lit la base à travers `publicDb.cjs`, une connexion en lecture seule où ces données sont déjà retirées. La sauvegarde JSON reste complète. GEDCOM : `RESN` (et `_PRIV` sous une note).
- **Déjà examiné** (v16) : `reviewed (kind, ref)` retient les paires jugées différentes (`duplicate`) et les alertes jugées normales (`issue`). Elles ne sont plus proposées ; on peut les revoir. Le pourcentage d'une fiche, lui, n'est pas enregistré : il est calculé par `src/lib/profile.ts`.
- **Texte des actes** (v17) : `people.birth_note`, `people.death_note` et `unions.note` gardent le texte recopié de l'acte ; ils passent par le GEDCOM (`NOTE` sous `BIRT`, `DEAT`, `MARR`) à l'import comme à l'export, et restent cachés si le fait est privé. Témoins et sources d'une naissance, d'un décès ou d'un mariage sont portés par un événement « déclaration » lié, créé au premier besoin. La fiche lit tout cela d'un bloc (`genealogyFacts.cjs`), avec la preuve de chaque fait : acte joint, source citée, à préciser, sans preuve. La même version répare les noms saisis d'un bloc (« Rose Jeanne MOREAU » était rangé « Rose » + « Jeanne MOREAU »).
- **Garde-fous** : aucun écrasement ; une photo accompagnée d'une fiche `.xmp` d'un autre logiciel n'est pas renommée.
- **Actes** : `acts` et `act_people`. Un fichier classé comme acte sort du fil de photos et de la recherche de visages, sans être déplacé. L'acte est joint à chaque personne citée (`documents`) ; seules les personnes concernées figurent dans son nom, pas les témoins.

- **PDF** : dans `afiles` avec `file_type = 'pdf'`, jamais parmi les photos. Tant qu'il n'est pas classé, un PDF n'apparaît que dans les propositions. Ses pages sont dessinées à l'affichage (`src/lib/pdf.ts`) ; la première sert de vignette.
- **Fichiers hors bibliothèque** : un acte ajouté seul est rattaché à l'album interne `#documents`, qui n'est ni affiché ni analysé.

## Doublons

L'empreinte SHA-256 de chaque photo est calculée en arrière-plan (après un scan, et au démarrage pour les photos déjà connues). Préférences → « Doublons exacts » liste les copies identiques ; rien n'est supprimé automatiquement.

## Limites connues

Le sidecar d'une photo n'est pas mis à jour quand on renomme une personne (« Écrire pour toute la bibliothèque » le fait) ; l'empreinte n'est pas encore utilisée pour retrouver une photo déplacée ; GEDCOM ANSEL non décodé ; pas de fusion de personnes en double.
