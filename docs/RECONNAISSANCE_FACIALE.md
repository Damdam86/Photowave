# Reconnaissance faciale locale (lot 2)

Page **Visages** (menu de gauche). Tout est calculé **sur votre ordinateur** ; aucune photo, aucun visage, aucune empreinte n'est envoyé sur Internet. La fonction est **désactivée par défaut** et demande un consentement explicite.

## Comment ça marche

1. **Détection** — YuNet (OpenCV Zoo, licence MIT) trouve les visages et 5 points de repère (yeux, nez, coins de la bouche). Les grandes photos sont aussi analysées par tuiles qui se recouvrent, pour retrouver les petits visages des photos de groupe.
2. **Empreinte** — chaque visage est redressé (alignement ArcFace 112×112) puis transformé par SFace (OpenCV Zoo, Apache-2.0) en 128 valeurs. Deux visages de la même personne ont des empreintes proches (cosinus élevé).
3. **Qualité** — taille, netteté, pose de face et confiance du détecteur donnent un score 0..1. Les visages flous ou de profil sont regroupés avec prudence et ne génèrent pas de suggestion.
4. **Regroupement** — les visages inconnus qui se ressemblent sont proposés en groupes : « Qui est-ce ? » → un nom pour tout le groupe.
5. **Suggestions** — pour chaque personne déjà identifiée, jusqu'à 40 exemplaires variés (de plusieurs époques) sont gardés. Un nouveau visage est comparé à la moyenne des 3 meilleures ressemblances : au-dessus du seuil, la personne est **suggérée** (jamais appliquée d'office).
6. **Validation** — Oui / Non, ou au clavier **A** (accepter), **R** (refuser), **S** (passer). Un refus n'est jamais reproposé. « Retirer » défait une attribution.

Une attribution crée le lien photo ↔ personne (avec la zone du visage), l'étiquette de visage de la photo et, si l'option est activée, met à jour le sidecar XMP (zones MWG).

## Réglage de la sensibilité

| Réglage | Regroupement | Suggestion | Qualité minimale |
|---|---|---|---|
| Prudente | 0,55 | 0,50 | 0,40 |
| Équilibrée (défaut) | 0,46 | 0,42 | 0,30 |
| Large | 0,40 | 0,37 | 0,20 |

Valeurs = cosinus entre empreintes. Le seuil « même personne » recommandé par OpenCV pour SFace est 0,363 ; on reste plus prudent pour regrouper, car une erreur de regroupement coûte plus cher qu'un oubli. Ces seuils sont des points de départ à ajuster sur vos photos.

## Modèles

Deux fichiers `.onnx` (≈ 40 Mo au total), **non versionnés** : `npm run models:fetch` les télécharge dans `models/` et vérifie leur empreinte SHA-256 (`models/manifest.json`). L application elle-même ne télécharge jamais de modèle. L installeur les embarque (`extraResources`). Voir `models/README.md`.

Licences : YuNet MIT, SFace Apache-2.0, ONNX Runtime MIT. **Ne pas utiliser** les poids publics InsightFace « buffalo » / ArcFace : recherche non commerciale uniquement.

## Données et vie privée

- Tables `faces` (boîte, qualité, empreinte, vignette JPEG 96 px) et `face_rejections`. Les empreintes et vignettes **ne sont jamais exportées** (JSON, GEDCOM, XMP) — vérifié par test.
- « Tout effacer » (page Visages) supprime visages, empreintes et vignettes ; les personnes identifiées et leurs liens restent.
- Supprimer une personne libère ses visages (ils redeviennent « à identifier »).
- Les empreintes sont comparables seulement au sein d'une même paire de modèles (`faces.model`) : changer de modèle impose de ré-analyser.
- Rappel RGPD : les empreintes de visages sont des données biométriques (art. 9). Usage personnel et domestique ; ne partagez pas d'identifications sans l'accord des personnes.

## Ce qui est vérifié, et ce qui ne l'est pas

Vérifié par des tests automatiques : décodage du détecteur, alignement, orientation EXIF, qualité, regroupement, suggestions, attribution/annulation, refus, effacement, analyse en arrière-plan (arrêt et reprise), exports sans données biométriques, et **le moteur ONNX Runtime de bout en bout avec de minuscules modèles factices** (noms et formes des tenseurs, coordonnées, pavage).

**Non vérifié ici** (pas d'accès aux modèles ni à Electron dans l'environnement de développement) :
- la **précision réelle** de YuNet/SFace sur vos photos et les bons seuils ;
- le prétraitement exact de SFace (canaux RGB, valeurs 0..255, comme dans OpenCV) — à confirmer avec les vrais fichiers ;
- l'orientation EXIF côté Electron (`nativeImage` ne la corrige pas, nous l'appliquons nous-mêmes) ;
- le packaging de `onnxruntime-node` dans l'installeur.

Après `npm run models:fetch`, lancez `npm test` : `tests/faceRealModels.test.ts` (ignoré sans modèles) contrôle sur une vraie photo (domaine public) qu'un visage est trouvé et que son empreinte est stable.

## Limites connues

Pas de reconnaissance des animaux ni des visages d'enfants très jeunes vs adultes (même personne à des âges éloignés : ajoutez des exemplaires de chaque époque) ; visages cachés, masqués ou de profil mal gérés ; formats HEIC/RAW non lus ; les cadres de visages non identifiés ne sont pas encore dessinés dans la visionneuse de photo.
