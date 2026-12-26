// « Quand on ajoute une génération, les parents valent pour toute la fratrie » : après avoir ajouté un parent à quelqu'un, on propose le même
// parent à ses frères et sœurs qui n'en ont pas, d'un seul clic. Tout est pré-coché ; rien n'est appliqué sans accord (sauf si on l'a demandé).

import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface ParentOffer { childName: string; parentId: string; parentName: string; candidates: { id: string; name: string; parents: string[] }[] }

const AUTO_KEY = 'pw-parents-to-siblings-auto';
export const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; } };
export const writeAuto = (on: boolean) => { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* préférence non conservée */ } };

export function ParentToSiblingsDialog({ offer, onApply, onClose }: { offer: ParentOffer | null; onApply: (parentId: string, ids: string[]) => Promise<void>; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (offer) { setPicked(new Set(offer.candidates.map((c) => c.id))); setAlways(false); setBusy(false); } }, [offer]);
  if (!offer) return null;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const apply = async () => { setBusy(true); if (always) writeAuto(true); await onApply(offer.parentId, [...picked]); onClose(); };
  const first = offer.parentName.split(' ')[0];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users size={16} />{tr("Même parent pour toute la fratrie ?")}</DialogTitle>
          <DialogDescription>
            <strong>{offer.parentName}</strong>{" "}{tr("vient d'être ajouté(e) comme parent de")}{" "}<strong>{offer.childName}</strong>{tr(". Ses frères et sœurs ci-dessous n'ont pas ce parent : s'ils ont bien les mêmes parents, ajoutez-le à tous d'un coup.")}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 max-h-60 overflow-y-auto" aria-label={tr("Frères et sœurs")}>
          {offer.candidates.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted cursor-pointer">
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-muted-foreground">{c.parents.length ? tr("a déjà : {0}", c.parents.join(', ')) : tr("aucun parent connu")}</span>
              </label>
            </li>
          ))}
        </ul>
        <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} />{tr("Toujours faire ainsi, sans me demander (modifiable dans le menu Outils de la page Famille)")}</label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{tr("Non, seulement {0}", offer.childName.split(' ')[0])}</Button>
          <Button onClick={apply} disabled={busy || picked.size === 0}>{tr("Ajouter {0} à {1} personne{2}", first, picked.size, picked.size > 1 ? 's' : '')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
