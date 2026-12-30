// Compléter une fiche sans quitter la liste : les champs manquants sont encadrés, puis on passe à la suivante.
import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { needLabel, type Need } from '@/lib/profile';
import { PlaceInput } from '../PlaceInput';
import { PersonQuickEdit, type Patch } from './PersonQuickEdit';
import { invoke, type PersonCard } from './types';

const FIELD: Partial<Record<Need, string>> = { gender: 'gender', birthDate: 'birth_date', birthPlace: 'birth_place', deathDate: 'death_date', deathPlace: 'death_place', status: 'status' };

export function CompleteProfile({ person, onClose, onSaved, onNext, onOpen }: { person: { id: string; missing: Need[] } | null; onClose: () => void; onSaved: () => Promise<void> | void; onNext: (() => void) | null; onOpen: (id: string) => void }) {
  const [card, setCard] = useState<PersonCard | null>(null), [patch, setPatch] = useState<Patch>({}), [busy, setBusy] = useState(false);
  const [wedding, setWedding] = useState<{ start_date?: string; place?: string }>({});      // la première union : c'est elle que compte le pourcentage
  useEffect(() => {
    setCard(null); setPatch({}); setWedding({});
    if (!person) return;
    let off = false;
    invoke('genealogy:issue-help', { personId: person.id }).then((r) => { if (!off) { if (r?.success) setCard(r.people[0]); else { toast.error(r?.error || tr("Personne introuvable")); onClose(); } } });
    return () => { off = true; };
  }, [person?.id]);
  const union = card?.unions[0], unionLacks: Need[] = person?.missing.filter((n) => n === 'unionDate' || n === 'unionPlace') ?? [];
  const changed = Object.keys(patch).length + Object.keys(wedding).length > 0;
  const save = async (next: boolean) => {
    if (!person) return;
    setBusy(true);
    try {
      if (Object.keys(patch).length) {
        const r = await invoke('genealogy:update-person', { id: person.id, patch });
        if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return; }
      }
      if (union && Object.keys(wedding).length) {
        const r = await invoke('genealogy:union-update', { id: union.id, patch: wedding });
        if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return; }
      }
      if (next && onNext) onNext(); else onClose();
      if (changed) await onSaved();
    } finally { setBusy(false); }
  };
  const elsewhere = person?.missing.filter((n) => !FIELD[n] && !unionLacks.includes(n)) ?? [];
  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{tr("Compléter la fiche")}</DialogTitle></DialogHeader>
        <DialogDescription>{tr("Ce qui manque est encadré. Une date approximative vaut mieux que rien : « vers 1850 », « avant 1792 ».")}</DialogDescription>
        {!card || !person ? <p className="py-8 text-center text-sm text-muted-foreground">{tr("Chargement…")}</p> : <PersonQuickEdit key={card.id} card={card} wanted={person.missing.flatMap((n) => (FIELD[n] ? [FIELD[n]!] : []))} onOpen={onOpen} onPatch={(p) => setPatch((x) => ({ ...x, ...p }))} />}
        {card && union && unionLacks.length > 0 && (
          <section key={union.id} aria-label={tr("Union")} className="rounded-lg border border-border p-3 text-xs">
            <p className="text-sm font-medium">{tr("Union avec {0}", union.partner?.name ?? '?')}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="block"><span className="text-muted-foreground">{tr("Date d'union")}</span><div className={`mt-1 ${union.date ? '' : 'rounded-md ring-1 ring-amber-500/60'}`}><Input className="h-8 text-sm" value={wedding.start_date ?? union.date} onChange={(e) => setWedding((x) => ({ ...x, start_date: e.target.value }))} /></div></label>
              <div><span className="text-muted-foreground">{tr("Lieu d'union")}</span><div className={`mt-1 ${union.place ? '' : 'rounded-md ring-1 ring-amber-500/60'}`}><PlaceInput value={wedding.place ?? union.place} ariaLabel={tr("Lieu d'union")} onChange={(t) => setWedding((x) => ({ ...x, place: t }))} /></div></div>
            </div>
          </section>)}
        {person && elsewhere.length > 0 && <p className="text-xs text-muted-foreground">{tr("À compléter dans la fiche : {0}.", elsewhere.map(needLabel).join(', '))} <button type="button" className="text-brand hover:underline" onClick={() => onOpen(person.id)}>{tr("Ouvrir la fiche")}</button></p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => save(false)}>{tr("Enregistrer et fermer")}</Button>
          {onNext && <Button disabled={busy} onClick={() => save(true)}>{changed ? tr("Enregistrer et passer à la suivante") : tr("Passer à la suivante")}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
