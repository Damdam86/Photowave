// Bulle au survol d'un visage déjà nommé : qui est-ce, quel âge sur la photo, et un clic pour ouvrir sa fiche.
// Elle ne pose rien sur la photo (glisser, zoomer et double-cliquer marchent comme avant) : on suit le pointeur et on
// compare sa position aux cadres. Affichée à taille fixe dans la visionneuse, elle ne grossit pas avec le zoom.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { tr } from '@/lib/i18n';
import type { PersonOnFile } from '@/lib/api';

interface Frame { id: string; x: number; y: number; width: number; height: number; person: string }
interface Props {
  tags: Frame[];
  people: PersonOnFile[];
  overlayHost: HTMLElement;
  zoom: number;
  onOpenPerson: (id: string) => void;
}

const WIDTH = 232, GAP = 8, ROOM = 110;       // ROOM : hauteur à prévoir sous le visage, sinon la bulle passe au-dessus
const GRACE = 220;                            // le temps d'aller du visage à la bulle

/** Le cadre nommé sous le pointeur (en % de l'image) ; si deux se chevauchent, le plus petit. */
export function faceAt<T extends Frame>(tags: T[], x: number, y: number): T | null {
  return tags.filter((t) => t.person && x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null;
}

export function FaceBubble({ tags, people, overlayHost, zoom, onOpenPerson }: Props) {
  const viewer = overlayHost.parentElement;
  const [open, setOpen] = useState<{ tag: Frame; left: number; top?: number; bottom?: number } | null>(null);
  const timer = useRef<number>();
  const keep = () => { window.clearTimeout(timer.current); timer.current = undefined; };
  const leave = () => { if (!timer.current) timer.current = window.setTimeout(() => { timer.current = undefined; setOpen(null); }, GRACE); };

  useEffect(() => {
    if (!viewer) return;
    const look = (e: PointerEvent) => {
      if ((e.target as Element).closest?.('[data-face-bubble]')) return keep();
      if (e.type === 'pointermove' && e.buttons) { keep(); return setOpen(null); }      // la photo est en train d'être déplacée
      const r = overlayHost.getBoundingClientRect(), v = viewer.getBoundingClientRect();
      const overPhoto = e.target instanceof HTMLImageElement || overlayHost.contains(e.target as Node);
      const tag = r.width && overPhoto ? faceAt(tags, ((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100) : null;
      if (!tag) return leave();
      keep();
      const top = r.top - v.top + (tag.y / 100) * r.height, bottom = top + (tag.height / 100) * r.height;
      const middle = r.left - v.left + ((tag.x + tag.width / 2) / 100) * r.width;
      const left = Math.max(GAP, Math.min(v.width - WIDTH - GAP, middle - WIDTH / 2));
      const below = bottom + ROOM < v.height;
      setOpen((o) => (o?.tag.id === tag.id ? o : below
        ? { tag, left, top: Math.max(GAP, bottom + GAP) }
        : { tag, left, bottom: Math.max(GAP, Math.min(v.height - ROOM, v.height - top + GAP)) }));
    };
    viewer.addEventListener('pointermove', look);
    viewer.addEventListener('pointerdown', look);          // écran tactile : on touche le visage
    viewer.addEventListener('pointerleave', leave);
    return () => {
      viewer.removeEventListener('pointermove', look);
      viewer.removeEventListener('pointerdown', look);
      viewer.removeEventListener('pointerleave', leave);
    };
  }, [viewer, overlayHost, tags]);

  // Autre zoom ou autre photo : la bulle ne serait plus au bon endroit.
  useEffect(() => { setOpen(null); }, [zoom, tags]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!open || !viewer) return null;
  const { tag, ...place } = open;
  const who = people.find((p) => p.name === tag.person);
  return (
    <>
      {createPortal(
        <div className="absolute rounded-sm ring-2 ring-brand/80 pointer-events-none"
          style={{ left: `${tag.x}%`, top: `${tag.y}%`, width: `${tag.width}%`, height: `${tag.height}%` }} />, overlayHost)}
      {createPortal(
        <div data-face-bubble className="absolute z-20 rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-xl animate-in fade-in-0 duration-100 motion-reduce:animate-none"
          style={{ ...place, width: WIDTH }} onPointerEnter={keep} onPointerLeave={leave}
          onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="text-sm font-semibold leading-snug">{tag.person}</div>
          {who?.age != null && (
            <div className="text-xs text-muted-foreground">
              {tr("{0} an{1}{2}", who.age, who.age > 1 ? 's' : '', who.dateReliable ? '' : ' (?)')} {tr("sur cette photo")}
            </div>
          )}
          {who?.warning && (
            <div className="mt-1 flex gap-1.5 text-xs text-amber-600 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {who.warning === 'before-birth' ? tr("Pas encore né(e) à cette date") : tr("Déjà décédé(e) à cette date")}
            </div>
          )}
          {who && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 rounded-sm text-xs font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              onClick={() => onOpenPerson(who.id)}>
              {tr("Voir sa fiche")}<ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>, viewer)}
    </>
  );
}
