// Historique des modifications de la généalogie : voir ce qui a changé, annuler la dernière, ou revenir avant une modification.
import { LOCALE, tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { History, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Item { batch: number; ts: number; label: string; changes: number; about: string | null }

export function HistoryDialog({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => invoke('history:list').then((r) => setItems(r?.success ? r.items : [])).catch(() => setItems([]));
  useEffect(() => { if (open) { setItems(null); load(); } }, [open]);
  const revert = async (b: number) => {
    setBusy(true);
    const r = await invoke('history:undo-from', b);
    setBusy(false);
    if (!r?.success) { toast.error(r?.error || tr("Annulation impossible")); return; }
    toast.success(tr("{0} modification{1} annulée{2}", r.batches, r.batches > 1 ? 's' : '', r.batches > 1 ? 's' : ''));
    await load(); onChanged();
  };
  const fmt = (ts: number) => new Date(ts * 1000).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History size={16} />{tr("Historique des modifications")}</DialogTitle>
          <DialogDescription>{tr("Les 300 dernières modifications de la généalogie (90 jours). « Revenir avant » annule cette modification et toutes celles qui ont suivi. Les photos, visages et albums ne sont pas suivis ici.")}</DialogDescription>
        </DialogHeader>
        <ol className="max-h-80 overflow-y-auto divide-y divide-border" aria-label={tr("Modifications, de la plus récente à la plus ancienne")}>
          {items === null && <li className="py-3 text-sm text-muted-foreground">{tr("Chargement…")}</li>}
          {items?.length === 0 && <li className="py-3 text-sm text-muted-foreground">{tr("Aucune modification enregistrée pour l'instant.")}</li>}
          {items?.map((it) => (
            <li key={it.batch} className="flex items-center gap-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm truncate">{it.label}{it.about ? <span className="text-muted-foreground"> · {it.about}</span> : null}</p>
                <p className="text-xs text-muted-foreground">{tr("{0} · {1} changement{2}", fmt(it.ts), it.changes, it.changes > 1 ? 's' : '')}</p>
              </div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => revert(it.batch)} className="gap-1 shrink-0"><Undo2 size={12} />{tr("Revenir avant")}</Button>
            </li>
          ))}
        </ol>
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Fermer")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
