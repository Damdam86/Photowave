// Bibliothèque des sources : tout ce qui étaye l'arbre, avec le nombre d'informations qui s'y appuient.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { BookMarked, Check, Pencil, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, type SourceRow } from '@/lib/api';
import { SOURCE_KINDS } from './Citations';

export function SourcesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [editing, setEditing] = useState<{ id: string; title: string; reference: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => api.listSources().then((r) => setSources(r.sources ?? [])).catch(() => {}), []);
  useEffect(() => { if (open) load(); }, [open, load]);

  const save = async () => {
    if (!editing || !editing.title.trim()) return;
    const r = await api.saveSource({ title: editing.title.trim(), reference: editing.reference.trim() || null }, editing.id);
    if (!r.success) { toast.error(r.error || tr("Enregistrement impossible")); return; }
    setEditing(null); load();
  };
  const remove = async (id: string) => { await api.deleteSource(id); setConfirm(null); toast.success(tr("Source supprimée avec ses citations")); load(); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><BookMarked size={16} />{tr("Sources de l'arbre")}</DialogTitle></DialogHeader>
        <DialogDescription>
          {tr("Actes, registres, livres, témoignages… Une source s'ajoute depuis la fiche d'une personne, d'un événement ou d'une union (onglets Vie et Familles). Elles sont écrites dans l'export GEDCOM et relues à l'import.")}
        </DialogDescription>
        {sources.length === 0 ? <p className="text-sm text-muted-foreground py-6 text-center">{tr("Aucune source pour l'instant.")}</p> : (
          <ul className="max-h-[50vh] overflow-auto divide-y divide-border">
            {sources.map((s) => (
              <li key={s.id} className="py-2.5 flex items-start justify-between gap-3">
                {editing?.id === s.id ? (
                  <div className="flex-1 space-y-1.5">
                    <Input className="h-8 text-sm" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} aria-label={tr("Titre")} />
                    <Input className="h-8 text-sm" value={editing.reference} onChange={(e) => setEditing({ ...editing, reference: e.target.value })} placeholder={tr("Cote ou adresse")} aria-label={tr("Cote ou adresse")} />
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{s.title}</div>
                    <div className="text-xs text-muted-foreground">{SOURCE_KINDS[s.kind] ?? s.kind}{s.author ? ` · ${s.author}` : ''}{s.reference ? ` · ${s.reference}` : ''}</div>
                    <div className="text-xs text-muted-foreground">{s.usage === 0 ? tr("Pas encore citée") : tr("Étaye {0} information{1}", s.usage, s.usage > 1 ? 's' : '')}</div>
                  </div>
                )}
                <div className="flex gap-1 shrink-0">
                  {editing?.id === s.id ? (
                    <>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-green-500" aria-label={tr("Enregistrer")} onClick={save}><Check size={13} /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={tr("Annuler")} onClick={() => setEditing(null)}><X size={13} /></Button>
                    </>
                  ) : confirm === s.id ? (
                    <>
                      <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => remove(s.id)}>{tr("Supprimer{0}", s.usage ? tr(" ({0} citation{1})", s.usage, s.usage > 1 ? 's' : '') : '')}</Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setConfirm(null)}>{tr("Annuler")}</Button>
                    </>
                  ) : (
                    <>
                      <Button size="icon" variant="ghost" className="h-7 w-7" title={tr("Modifier")} aria-label={tr("Modifier {0}", s.title)} onClick={() => setEditing({ id: s.id, title: s.title, reference: s.reference ?? '' })}><Pencil size={12} /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" title={tr("Supprimer")} aria-label={tr("Supprimer {0}", s.title)} onClick={() => setConfirm(s.id)}><Trash2 size={12} /></Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
