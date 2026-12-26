# The PhotoWave Nexus → GeneArt bridge

[Français](../GENEART_BRIDGE.md) · **English**

> **Coming soon.** The page is turned off in the app until the online service is ready (`GENEART_READY` in `src/lib/geneart.ts`).

"Order a poster" (left-hand menu, or the **Poster** button on the Family page) sends the tree to GeneArt. GeneArt places it in the person's space as a draft ready to open in its editor; they adjust the poster, see the preview and order **on the website**. PhotoWave knows nothing about payments or printers.

## Steps

1. **Connect to GeneArt**: a code appears (`ABCD-EFGH`) and the browser opens GeneArt's authorisation page. Check the code and approve. Your password never passes through PhotoWave.
2. **Choose** the starting person and the number of generations.
3. **See what will be sent**: number of filled boxes, living people, missing ancestors, list of people sent.
4. **Send**, then open in GeneArt.
5. Sent projects and orders appear on the same page (they can be deleted at any time).

## What is sent, and what never is

Sent: first names, surnames, sex (to place father and mother), years of birth and death, parentage and unions **of the displayed ancestors only**. Optional: places (deceased people only), one portrait per person identified by face.

Never: notes, occupations, events, file paths, internal identifiers (people are numbered `p1`, `p2`… for each transfer), photos other than the selected portraits, face embeddings.

Living people (or people with no known death, born less than 110 years ago): year only, never a place or a detailed date; optionally, first name reduced to an initial and date hidden.

## Security on the app side

- The access **token** stays in Electron's main process: the interface never sees it and it appears in no error message. It is encrypted by the system (Keychain, DPAPI, Linux keyring) through `safeStorage`; if encryption is unavailable, it stays in memory for the session, **never in plain text on disk**.
- The client **refuses redirects**, only accepts HTTPS (http for `localhost` only), only opens addresses of the configured service in the browser, and **forgets the token if the service address changes**.
- Temporary errors are retried (reads, uploads); **creating a project is never retried** automatically, to avoid duplicates.

## Print quality

For each portrait, PhotoWave computes the effective resolution at 4 cm (≥ 250 dpi: good, ≥ 150: fair, otherwise low) from the real size of the face in the original photo, and warns before sending. The portrait is cropped **from the original photo** (with EXIF orientation applied), not from the thumbnail.

## Code and tests

| File | Role |
|---|---|
| `geneart/projectSpec.cjs` | Strict format validation and poster box layout |
| `geneart/projectBuilder.cjs` | Builds the project from the local tree (data minimisation, protection of living people) |
| `geneart/printQuality.cjs` | Effective resolution of portraits |
| `geneart/geneartClient.cjs` | API client, token storage |
| `geneart/service.cjs` | Preview / send orchestration (testable without Electron) |
| `src/pages/GeneArt.tsx` | Interface |

Tests: format conformity (`geneartSpec.test.ts`, JSON schema checked by Ajv + validator), building (`geneartBuilder.test.ts`), client against a **fake HTTP server** (`geneartClient.test.ts`), orchestration (`geneartService.test.ts`), IPC channel consistency (`ipc.test.ts`).

## Settings

The service address can be changed on the page or with `GENEART_BASE_URL`. The default is GeneArt's current address (`geneart/geneartClient.cjs`, `DEFAULT_BASE_URL`).

## Poster shop (protected previews)

After a tree is sent, the page shows **the GeneArt designs filled with that tree** and their prices, which come from GeneArt (`GET /api/v1/models`). Ordering opens GeneArt directly on that design, where the person adjusts the poster, sees the preview, pays and receives a file or a print.

**Previews are deliberately unsuitable for printing**: images of at most 640 px (about 55 dots per inch on A4), watermarked across the whole surface, produced by GeneArt (never SVG, PDF or vector artwork).

On the app side: `listModels()`, `fetchPreview()` (parameters validated before any network call; the response is accepted only if it is a real PNG of reasonable size) and `editUrlForModel()` (only accepts addresses of the configured service).

## Limits

Full journeys against the live GeneArt service still need to be checked by hand. Portraits are stored by GeneArt, but **no current poster design displays them**.
