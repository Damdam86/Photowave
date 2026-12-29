// Étiquetage des visages directement SUR LA GRANDE PHOTO de la visionneuse : on encadre un visage à la souris (zoom molette ou « + » pour être
// précis sur une photo de groupe), le nom se saisit juste à côté du cadre. Les cadres suivent le zoom et le déplacement de la photo.
// Le composant ne dessine pas la photo : il rend ses cadres dans `overlayHost`, un calque posé par la visionneuse sur l'image.

import { tr } from "@/lib/i18n";
import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { X, Users, Plus, Check } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { Person } from '@/lib/api';
import { matchesName, sameName } from '@/lib/nameMatch';
import { placeBeside } from '@/lib/placeBeside';

interface FaceTag {
  id: string;
  x: number; // % de l'image
  y: number; // % de l'image
  width: number; // % de l'image
  height: number; // % de l'image
  person: string;
}

interface FaceTaggingProps {
  existingTags?: FaceTag[];
  /** Toutes les personnes connues, qu'elles aient déjà une photo ou non. */
  availablePeople?: Person[];
  /** `picked` : la personne choisie dans la liste (utile s'il a des homonymes). */
  onTagsChange: (tags: FaceTag[], picked?: Person) => void;
  /** Calque posé sur la grande image (même cadre, même zoom). Sans lui, rien n'est dessiné. */
  overlayHost: HTMLElement | null;
  zoom?: number;
  selecting: boolean;
  onSelectingChange: (selecting: boolean) => void;
  /** Molette sur la photo pendant l'étiquetage (le calque couvre l'image, la visionneuse ne la reçoit pas). */
  onWheelZoom?: (factor: number) => void;
  /** Montrer les cadres et les noms même hors du mode « Tagger un visage ». */
  showBoxes?: boolean;
  className?: string;
}

const yearsOf = (p: Person) => (p.birth_year || p.death_year ? `${p.birth_year ?? '?'}–${p.death_year ?? ''}` : '');

export function FaceTagging({ existingTags = [], availablePeople = [], onTagsChange, overlayHost, zoom = 1, selecting, onSelectingChange, onWheelZoom, showBoxes = false, className }: FaceTaggingProps) {
  const [tags, setTags] = useState<FaceTag[]>(existingTags);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);      // cadre dessiné, en attente de son nom
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => { setTags(existingTags); }, [existingTags]);
  useEffect(() => { if (pendingId) window.setTimeout(() => inputRef.current?.focus(), 50); }, [pendingId]);

  const point = useCallback((e: React.PointerEvent) => {
    const r = overlayHost?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return { x: 0, y: 0 };
    return { x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) };
  }, [overlayHost]);

  const cancelPending = useCallback(() => {
    setTags((t) => t.filter((x) => x.id !== pendingId));
    setPendingId(null); setName('');
  }, [pendingId]);

  // Échap : annule le cadre en cours de nommage, puis quitte le mode « Tagger » (sans fermer la visionneuse).
  useEffect(() => {
    if (!selecting && !pendingId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (pendingId) cancelPending(); else onSelectingChange(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selecting, pendingId, cancelPending, onSelectingChange]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!selecting || pendingId || e.button !== 0) return;
    const p = point(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };
  const onPointerMove = (e: React.PointerEvent) => { if (drag) { const p = point(e); setDrag({ ...drag, x1: p.x, y1: p.y }); } };
  const onPointerUp = () => {
    if (!drag) return;
    const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
    setDrag(null);
    if (w < 0.8 || h < 0.8) return;                                  // simple clic : pas un cadre
    const tag: FaceTag = { id: `tag_${Date.now()}_${Math.random()}`, x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), width: w, height: h, person: '' };
    setTags((t) => [...t, tag]); setPendingId(tag.id); setName('');
  };

  const confirmName = (person: string | Person) => {
    // « NOM Prénom » tapé en entier désigne la fiche « Prénom NOM » : on ne crée jamais une seconde fiche pour elle.
    const same = typeof person === 'string' ? availablePeople.filter((p) => sameName(p.name, person)) : [person];
    if (same.length > 1) { toast.info(tr("Plusieurs personnes portent ce nom : choisissez dans la liste.")); return; }
    const picked = same[0], who = picked?.name ?? (person as string).trim();
    if (!who || !pendingId) return;
    const next = tags.map((t) => (t.id === pendingId ? { ...t, person: who } : t));
    setTags(next); onTagsChange(next, picked);
    setPendingId(null); setName('');
    toast.success(tr("Personne identifiée : {0}", who));
  };

  const removePerson = (person: string) => { const next = tags.filter((t) => t.person !== person); setTags(next); onTagsChange(next); };
  const removeTag = (id: string) => { const next = tags.filter((t) => t.id !== id); setTags(next); onTagsChange(next); };

  const matches = useMemo(() => {
    const q = name.trim();
    const list = q ? availablePeople.filter((p) => matchesName(p.name, q)) : availablePeople;
    return [...list].sort((a, b) => b.photo_count - a.photo_count || a.name.localeCompare(b.name)).slice(0, 12);      // d'abord ceux qu'on étiquette le plus
  }, [availablePeople, name]);

  // Position de la saisie, suivie à chaque image tant qu'elle est ouverte : le zoom et le déplacement de la photo sont animés.
  useEffect(() => {
    if (!pendingId || !overlayHost?.parentElement) { setSpot(null); return; }
    let raf = 0;
    const follow = () => {
      const tag = tags.find((t) => t.id === pendingId), box = boxRef.current, viewer = overlayHost.parentElement;
      if (tag && box && viewer) {
        const o = overlayHost.getBoundingClientRect(), v = viewer.getBoundingClientRect();
        const face = { left: o.left - v.left + (tag.x / 100) * o.width, top: o.top - v.top + (tag.y / 100) * o.height, width: (tag.width / 100) * o.width, height: (tag.height / 100) * o.height };
        const next = placeBeside(face, { width: box.offsetWidth, height: box.offsetHeight }, { width: v.width, height: v.height });
        setSpot((s) => (s && Math.abs(s.left - next.left) < 0.5 && Math.abs(s.top - next.top) < 0.5 ? s : next));
      }
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [pendingId, overlayHost, tags]);

  const b = 2 / zoom;                                               // épaisseur constante à l'écran, quel que soit le zoom
  const counter = (origin: string): React.CSSProperties => ({ transform: `scale(${1 / zoom})`, transformOrigin: origin });
  const visible = selecting || showBoxes || !!pendingId;
  const pending = tags.find((t) => t.id === pendingId);
  const named = tags.filter((t, i) => t.person && tags.findIndex((o) => o.person === t.person) === i);

  const overlay = overlayHost && createPortal(
    <div className="absolute inset-0" style={{ pointerEvents: selecting ? 'auto' : 'none', cursor: selecting && !pendingId ? 'crosshair' : 'default', touchAction: 'none' }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={(e) => onWheelZoom?.(e.deltaY < 0 ? 1.15 : 1 / 1.15)} data-testid="face-overlay">
      {drag && (
        <div className="absolute bg-brand/20 pointer-events-none" style={{ left: `${Math.min(drag.x0, drag.x1)}%`, top: `${Math.min(drag.y0, drag.y1)}%`, width: `${Math.abs(drag.x1 - drag.x0)}%`, height: `${Math.abs(drag.y1 - drag.y0)}%`, border: `${b}px solid hsl(var(--brand))` }} />
      )}
      {visible && tags.map((tag) => (
        <div key={tag.id} className="absolute"
          style={{ left: `${tag.x}%`, top: `${tag.y}%`, width: `${tag.width}%`, height: `${tag.height}%`, pointerEvents: 'none',
            border: `${b}px solid ${tag.id === pendingId ? 'hsl(var(--brand))' : tag.person ? 'rgb(34 197 94)' : 'rgb(249 115 22)'}`, background: tag.person ? 'rgb(34 197 94 / 0.12)' : 'rgb(249 115 22 / 0.15)' }}>
          {tag.person && (
            <div className={cn("absolute left-0 whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 text-[11px] text-white", tag.y < 4 ? 'top-full mt-0.5' : 'bottom-full mb-0.5')} style={counter(tag.y < 4 ? 'top left' : 'bottom left')}>{tag.person}</div>
          )}
          {selecting && tag.id !== pendingId && (
            <button type="button" aria-label={tr("Supprimer le cadre{0}", tag.person ? tr(" de {0}", tag.person) : '')} title={tr("Supprimer ce cadre")}
              className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600"
              style={{ pointerEvents: 'auto', transform: `translate(50%, -50%) scale(${1 / zoom})` }}
              onPointerDown={(e) => e.stopPropagation()} onClick={() => removeTag(tag.id)}>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>, overlayHost);

  // La saisie est posée dans le cadre de la visionneuse, hors de la photo : quel que soit l'endroit du visage, elle est entièrement visible.
  const viewer = overlayHost?.parentElement;
  const naming = pending && viewer && createPortal(
    <div ref={boxRef} className="absolute z-30 w-60 rounded-lg border border-brand/40 bg-card p-2.5 shadow-xl" role="dialog" aria-label={tr("Qui est-ce ?")}
      style={spot ?? { left: 0, top: 0, visibility: 'hidden' }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="mb-1.5 text-xs font-medium">{tr("Qui est-ce ?")}</div>
      <div className="flex gap-1.5">
        <Input ref={inputRef} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Nom de la personne…")} aria-label={tr("Nom de la personne")} className="h-8 text-sm"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmName(name); } }} />
        <Button size="sm" className="h-8 w-8 p-0 bg-brand hover:bg-brand/80" aria-label={tr("Valider le nom")} disabled={!name.trim()} onClick={() => confirmName(name)}><Check className="h-4 w-4" /></Button>
      </div>
      {matches.length > 0 && (
        <ul className="mt-1.5 max-h-36 overflow-y-auto" aria-label={tr("Personnes connues")}>
          {matches.map((p) => (
            <li key={p.id}><button type="button" className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => confirmName(p)}>{p.name}{yearsOf(p) && <span className="ml-1.5 text-xs text-muted-foreground">{yearsOf(p)}</span>}</button></li>
          ))}
        </ul>
      )}
      {name.trim() && matches.length === 0 && <p className="mt-1.5 text-xs text-muted-foreground">{tr("Personne à ce nom : valider créera une nouvelle fiche.")}</p>}
      <div className="mt-1.5 text-right"><button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={cancelPending}>{tr("Annuler")}</button></div>
    </div>, viewer);

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex gap-2">
        <Button variant={selecting ? 'default' : 'outline'} size="sm" aria-pressed={selecting} onClick={() => onSelectingChange(!selecting)}
          className={cn('flex items-center gap-2', selecting && 'bg-brand text-white')} title={tr("Raccourci : T")}>
          <Plus className="w-4 h-4" />{tr("Tagger un visage")}
        </Button>
      </div>
      {selecting && (
        <div className="p-3 bg-brand/10 rounded-lg border border-brand/20">
          <p className="text-sm text-brand">{tr("Sur la grande photo, cliquez et glissez pour encadrer un visage, puis choisissez son nom. Molette ou « + » pour zoomer sur un groupe. Échap pour terminer.")}</p>
        </div>
      )}
      {named.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium text-sm">{tr("Personnes taggées :")}</h4>
          <div className="flex flex-wrap gap-2">
            {named.map((tag) => (
              <Badge key={tag.id} variant="default" className="gap-2">
                <Users className="w-3 h-3" />{tag.person}
                <button aria-label={tr("Supprimer le cadre de {0}", tag.person)} onClick={() => removePerson(tag.person)} className="hover:bg-black/10 rounded-full p-0.5"><X className="w-3 h-3" /></button>
              </Badge>
            ))}
          </div>
        </div>
      )}
      {overlay}
      {naming}
    </div>
  );
}

export default FaceTagging;
