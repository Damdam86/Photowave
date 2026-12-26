# Local face recognition

[Français](../RECONNAISSANCE_FACIALE.md) · **English**

**Qui est-ce ?** (Who is it?) page in the left-hand menu. Everything is computed **on your computer**; no photo, face or embedding is sent over the Internet. The feature is **off by default** and asks for explicit consent.

## How it works

1. **Detection**: YuNet (OpenCV Zoo, MIT license) finds faces and 5 landmarks (eyes, nose, corners of the mouth). Large photos are also analysed in overlapping tiles, to find small faces in group photos.
2. **Embedding**: each face is straightened (ArcFace 112×112 alignment), then turned into 128 values by SFace (OpenCV Zoo, Apache-2.0). Two faces of the same person have close embeddings (high cosine).
3. **Quality**: size, sharpness, frontal pose and detector confidence give a 0..1 score. Blurred or profile faces are grouped cautiously and do not produce suggestions.
4. **Grouping**: unknown faces that look alike are offered as groups: "Who is it?" → one name for the whole group.
5. **Suggestions**: for each person already identified, up to 40 varied samples (from several periods) are kept. A new face is compared with the average of its 3 best matches: above the threshold, the person is **suggested** (never applied automatically).
6. **Confirmation**: Yes / No, or on the keyboard **A** (accept), **R** (reject), **S** (skip). A rejected suggestion is never offered again. "Retirer" (Remove) undoes an assignment.

An assignment creates the photo ↔ person link (with the face area) and the photo's face label and, if the option is on, updates the XMP sidecar (MWG regions).

## Sensitivity

| Setting | Grouping | Suggestion | Minimum quality |
|---|---|---|---|
| Cautious (*Prudente*) | 0.55 | 0.50 | 0.40 |
| Balanced (*Équilibrée*, default) | 0.46 | 0.42 | 0.30 |
| Broad (*Large*) | 0.40 | 0.37 | 0.20 |

Values are cosines between embeddings. OpenCV's recommended "same person" threshold for SFace is 0.363; grouping is more cautious, because a wrong group costs more than a missed one. These thresholds are starting points.

## Models

Two `.onnx` files (about 40 MB in total), **not stored in git**: `npm run models:fetch` downloads them into `models/` and checks their SHA-256 hash (`models/manifest.json`). The app itself never downloads a model; the installer includes them. See [`models/README.en.md`](../../models/README.en.md).

Licenses: YuNet MIT, SFace Apache-2.0, ONNX Runtime MIT. **Do not use** the public InsightFace "buffalo" / ArcFace weights: non-commercial research only.

## Data and privacy

- `faces` table (box, quality, embedding, 96 px JPEG thumbnail) and `face_rejections`. Embeddings and thumbnails **are never exported** (JSON, GEDCOM, XMP); a test checks this.
- "Tout effacer" (Erase all) deletes faces, embeddings and thumbnails; identified people and their links remain.
- Deleting a person releases their faces (they become unidentified again).
- Embeddings can only be compared within the same pair of models (`faces.model`): changing models means analysing again.
- GDPR reminder: face embeddings are biometric data (art. 9). For personal and household use; do not share identifications without people's consent.

## What has been checked, and what has not

Checked by automated tests: detector decoding, alignment, EXIF orientation, quality, grouping, suggestions, assignment and undo, rejection, erasing, background analysis (stop and resume), exports without biometric data, and the ONNX Runtime engine end to end with tiny dummy models.

Checked with the real models in the packaged app: a face is found and grouped on a public-domain photo.

**Not measured**: the real accuracy of YuNet/SFace on a large family collection, and the best thresholds for it.

After `npm run models:fetch`, run `npm test`: `tests/faceRealModels.test.ts` (skipped without models) checks on a real public-domain photo that a face is found and its embedding is stable.

## Known limits

No recognition of animals; matching the same person as a young child and as an adult is difficult (add samples from each period); hidden, masked or profile faces are handled poorly; HEIC/RAW files are not read; boxes around unidentified faces are not drawn in the photo viewer yet.
