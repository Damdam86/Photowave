// Image d'une page de PDF, dessinée sur place par pdf.js : le fichier ne quitte pas l'ordinateur et n'est jamais modifié.
// La bibliothèque n'est chargée qu'au premier PDF. Les fichiers annexes (images JPEG 2000 et JBIG2 des archives, polices) sont livrés avec l'application.
import type { PDFDocumentProxy } from "pdfjs-dist";
import { api } from "@/lib/api";

export type PdfSource = { file: number } | { document: string };
export interface PdfPage { jpeg: string; pages: number }

const BASE = import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : new URL("./pdfjs/", document.baseURI).href;
let lib: Promise<typeof import("pdfjs-dist")> | null = null;
const load = () => (lib ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([m, worker]) => {
  m.GlobalWorkerOptions.workerSrc = worker.default;
  return m;
}));

async function open(source: PdfSource): Promise<PDFDocumentProxy | null> {
  const r = "file" in source ? await api.pdfData(source.file) : await api.documentPdfData(source.document);
  if (!r?.success || !r.data) return null;
  const { getDocument, VerbosityLevel } = await load();
  return getDocument({
    data: new Uint8Array(r.data), verbosity: VerbosityLevel.ERRORS,
    wasmUrl: `${BASE}wasm/`, cMapUrl: `${BASE}cmaps/`, standardFontDataUrl: `${BASE}standard_fonts/`, iccUrl: `${BASE}iccs/`,
  }).promise;
}

// Le dernier PDF feuilleté reste ouvert : passer d'une page à l'autre ne relit pas le fichier.
let kept: { key: string; doc: PDFDocumentProxy } | null = null;
let queue: Promise<unknown> = Promise.resolve();   // une page à la fois : un dossier de gros scans ne doit pas saturer la mémoire

/** Libère le PDF gardé ouvert (fermeture de la visionneuse). */
export function closePdf() { queue = queue.then(() => { const k = kept; kept = null; return k?.doc.loadingTask.destroy(); }).catch(() => {}); }

/** Page (à partir de 1) en JPEG, `size` pixels sur le grand côté ; null si le fichier n'est pas un PDF. Rejette s'il est protégé ou abîmé. */
export function pdfPage(source: PdfSource, page: number, size: number, keep = false): Promise<PdfPage | null> {
  const run = async () => {
    const key = JSON.stringify(source);
    const reuse = kept?.key === key;
    const doc = reuse ? kept!.doc : await open(source);
    if (!doc) return null;
    if (keep && !reuse) { void kept?.doc.loadingTask.destroy(); kept = { key, doc }; }
    try {
      const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: size / Math.max(base.width, base.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      await p.render({ canvas, viewport }).promise;
      const jpeg = canvas.toDataURL("image/jpeg", size > 1000 ? 0.88 : 0.78).split(",")[1];
      canvas.width = canvas.height = 0;
      p.cleanup();
      return { jpeg, pages: doc.numPages };
    } finally {
      if (kept?.doc !== doc) void doc.loadingTask.destroy();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

const failed = new Set<number>();
/** Vignette d'un PDF de la bibliothèque : première page, enregistrée pour les fois suivantes. */
export async function pdfThumb(id: number): Promise<string | null> {
  if (failed.has(id)) return null;
  try {
    const p = await pdfPage({ file: id }, 1, 400);
    if (!p) return null;
    void api.storePdfThumb(id, p.jpeg).catch(() => {});
    return p.jpeg;
  } catch (err) {
    failed.add(id);
    console.warn("PDF illisible :", err instanceof Error ? err.message : err);
    return null;
  }
}
