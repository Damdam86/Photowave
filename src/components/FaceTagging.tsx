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
  availablePeople?: string[];
  onTagsChange: (tags: FaceTag[]) => void;
  /** Calque posé sur la grande image (même cadre, même zoom). Sans lui, rien n'est dessiné. */
  overlayHost: HTMLElement | null;
  zoom?: number;
  selecting: boolean;
  onSelectingChange: (selecting: boolean) => void;
  /** Montrer les cadres et les noms même hors du mode « Tagger un visage ». */
  showBoxes?: boolean;
  className?: string;
}

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function FaceTagging({ existingTags = [], availablePeople = [], onTagsChange, overlayHost, zoom = 1, selecting, onSelectingChange, showBoxes = false, className }: FaceTaggingProps) {
  const [tags, setTags] = useState<FaceTag[]>(existingTags);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);      // cadre dessiné, en attente de son nom
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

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

  const confirmName = (person: string) => {
    const who = person.trim();
    if (!who || !pendingId) return;
    const next = tags.map((t) => (t.id === pendingId ? { ...t, person: who } : t));
    setTags(next); onTagsChange(next);
    setPendingId(null); setName('');
    toast.success(tr("Personne identifiée : {0}", who));
  };

  const removePerson = (person: string) => { const next = tags.filter((t) => t.person !== person); setTags(next); onTagsChange(next); };
  const removeTag = (id: string) => { const next = tags.filter((t) => t.id !== id); setTags(next); onTagsChange(next); };

  const matches = useMemo(() => {
    const q = plain(name.trim());
    const list = q ? availablePeople.filter((p) => plain(p).includes(q)) : availablePeople;
    return list.slice(0, 8);
  }, [availablePeople, name]);

  const b = 2 / zoom;                                               // épaisseur constante à l'écran, quel que soit le zoom
  const counter = (origin: string): React.CSSProperties => ({ transform: `scale(${1 / zoom})`, transformOrigin: origin });
  const visible = selecting || showBoxes || !!pendingId;
  const pending = tags.find((t) => t.id === pendingId);
  const named = tags.filter((t, i) => t.person && tags.findIndex((o) => o.person === t.person) === i);

  const overlay = overlayHost && createPortal(
    <div className="absolute inset-0" style={{ pointerEvents: selecting ? 'auto' : 'none', cursor: selecting && !pendingId ? 'crosshair' : 'default', touchAction: 'none' }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} data-testid="face-overlay">
      {drag && (
        <div className="absolute bg-brand/20 pointer-events-none" style={{ left: `${Math.min(drag.x0, drag.x1)}%`, top: `${Math.min(drag.y0, drag.y1)}%`, width: `${Math.abs(drag.x1 - drag.x0)}%`, height: `${Math.abs(drag.y1 - drag.y0)}%`, border: `${b}px solid hsl(var(--brand))` }} />
      )}
      {visible && tags.map((tag) => (
        <div key={tag.id} className="absolute"
          style={{ left: `${tag.x}%`, top: `${tag.y}%`, width: `${tag.width}%`, height: `${tag.height}%`, pointerEvents: 'none',
            border: `${b}px solid ${tag.id === pendingId ? 'hsl(var(--brand))' : tag.person ? 'rgb(34 197 94)' : 'rgb(249 115 22)'}`, background: tag.person ? 'rgb(34 197 94 / 0.12)' : 'rgb(249 115 22 / 0.15)' }}>
          {tag.person && (
            <div className="absolute left-0 bottom-full mb-0.5 whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 text-[11px] text-white" style={counter('bottom left')}>{tag.person}</div>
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
      {pending && (
        <div className="absolute z-20 w-60 rounded-lg border border-brand/40 bg-card p-2.5 shadow-xl" role="dialog" aria-label={tr("Qui est-ce ?")}
          style={{ left: `${Math.min(pending.x, 70)}%`, pointerEvents: 'auto',
            // Cadre dans le bas de la photo : la saisie s'ouvre au-dessus, pour ne pas sortir de l'écran.
            ...(pending.y + pending.height > 60 ? { bottom: `${100 - pending.y}%`, marginBottom: 6, ...counter('bottom left') } : { top: `${pending.y + pending.height}%`, marginTop: 6, ...counter('top left') }) }}
          onPointerDown={(e) => e.stopPropagation()}>
          <div className="mb-1.5 text-xs font-medium">{tr("Qui est-ce ?")}</div>
          <div className="flex gap-1.5">
            <Input ref={inputRef} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Nom de la personne…")} aria-label={tr("Nom de la personne")} className="h-8 text-sm"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const exact = availablePeople.find((p) => plain(p) === plain(name.trim())); confirmName(exact ?? name); } }} />
            <Button size="sm" className="h-8 w-8 p-0 bg-brand hover:bg-brand/80" aria-label={tr("Valider le nom")} disabled={!name.trim()} onClick={() => confirmName(name)}><Check className="h-4 w-4" /></Button>
          </div>
          {matches.length > 0 && (
            <ul className="mt-1.5 max-h-36 overflow-y-auto" aria-label={tr("Personnes connues")}>
              {matches.map((p) => (
                <li key={p}><button type="button" className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => confirmName(p)}>{p}</button></li>
              ))}
            </ul>
          )}
          <div className="mt-1.5 text-right"><button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={cancelPending}>{tr("Annuler")}</button></div>
        </div>
      )}
    </div>, overlayHost);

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
    </div>
  );
}

export default FaceTagging;
