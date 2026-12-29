import { useEffect, useState, type RefObject } from 'react';

/** Largeur qui fait tenir un dessin (proportion largeur/hauteur donnée) en entier dans sa zone. Écrans étroits : la zone suit le dessin, il n'y a rien à calculer. */
export function useFitWidth(ref: RefObject<HTMLElement>): ((ratio: number) => number) | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current, wide = window.matchMedia('(min-width: 1280px)');
    if (!el) return;
    const measure = () => setSize((s) => {
      if (!wide.matches) return null;
      const w = el.offsetWidth, h = el.offsetHeight;
      return s && s.w === w && s.h === h ? s : { w, h };
    });
    const o = new ResizeObserver(measure);
    o.observe(el);
    wide.addEventListener('change', measure);
    return () => { o.disconnect(); wide.removeEventListener('change', measure); };
  }, [ref]);
  return size && ((ratio) => Math.min(size.w, Math.max(0, size.h - 56) * ratio));
}
