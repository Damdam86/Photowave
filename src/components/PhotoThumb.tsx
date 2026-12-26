import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { pdfThumb } from "@/lib/pdf";

// Cache de miniatures borné : une bibliothèque de 20 000 photos ne doit pas tenir toutes ses miniatures en mémoire.
const MAX_CACHED = 800;
const cache = new Map<number, string>();
const inflight = new Map<number, Promise<string | null>>();

function remember(id: number, b64: string) {
  cache.delete(id);
  cache.set(id, b64);
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as number);
}

/** Miniature (base64 JPEG) depuis le cache, sinon depuis l'application ; pour un PDF jamais affiché, sa première page. */
export function getThumb(id: number): Promise<string | null> {
  const hit = cache.get(id);
  if (hit) { remember(id, hit); return Promise.resolve(hit); }
  let p = inflight.get(id);
  if (!p) {
    p = api.getThumbnail(id).then((b64) => b64 ?? pdfThumb(id)).then((b64) => { if (b64) remember(id, b64); return b64; }).catch(() => null).finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

/** À appeler quand une miniature a changé (rotation…). */
export function forgetThumb(id: number) { cache.delete(id); inflight.delete(id); }

interface Props {
  fileId: number;
  alt: string;
  /** Change quand la miniature doit être rechargée. */
  version?: number;
  className?: string;
  fallback?: React.ReactNode;
}

/** Charge la miniature seulement quand elle approche de l'écran, et la libère quand elle s'en éloigne. */
export function PhotoThumb({ fileId, alt, version = 0, className, fallback }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((entries) => setNear(entries.some((e) => e.isIntersecting)), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) { setSrc(null); return; }
    let cancelled = false;
    getThumb(fileId).then((b64) => { if (!cancelled) setSrc(b64); });
    return () => { cancelled = true; };
  }, [near, fileId, version]);

  return (
    <div ref={ref} className="w-full h-full">
      {src
        ? <img src={`data:image/jpeg;base64,${src}`} alt={alt} className={className} draggable={false} />
        : (fallback ?? null)}
    </div>
  );
}
