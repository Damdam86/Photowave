// Sources d'une information : « d'où vient cette date, ce mariage ? » Une source (acte, registre, livre, témoignage…)
// peut étayer plusieurs informations ; chaque citation précise la page et le degré de confiance.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { BookMarked, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, type CitationRow, type SourceRow } from '@/lib/api';

export const SOURCE_KINDS: Record<string, string> = {
  acte: tr("Acte d'état civil"), registre: tr("Registre (paroissial, matricule…)"), recensement: tr("Recensement"), livre: tr("Livre, article"),
  site: tr("Site web, base en ligne"), temoignage: tr("Témoignage"), photo: tr("Photo, document de famille"), autre: tr("Autre"),
};
export const QUALITY: Record<number, string> = { 0: tr("Non évaluée"), 1: tr("Douteuse"), 2: tr("Plausible"), 3: tr("Certaine") };
const QUALITY_COLOR: Record<number, string> = { 0: 'hsl(var(--muted-foreground))', 1: 'hsl(0 75% 60%)', 2: 'hsl(38 95% 52%)', 3: 'hsl(142 72% 42%)' };

interface Props {
  targetType: 'person' | 'event' | 'union';
  targetId: string;
  label?: string;
  /** Nombre déjà connu (évite un appel pour afficher le badge). */
  count?: number;
  onChanged?: () => void;
  defaultOpen?: boolean;
}

export function Citations({ targetType, targetId, label = tr("Sources"), count, onChanged, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [items, setItems] = useState<CitationRow[]>([]);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [choice, setChoice] = useState('_new');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('acte');
  const [reference, setReference] = useState('');
  const [page, setPage] = useState('');
  const [quality, setQuality] = useState(0);

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([api.listCitations(targetType, targetId), api.listSources()]);
    setItems(c.citations ?? []);
    setSources(s.sources ?? []);
  }, [targetType, targetId]);
  useEffect(() => { if (open) load().catch(() => {}); }, [open, load]);

  const add = async () => {
    let sourceId = choice;
    if (choice === '_new') {
      if (!title.trim()) return;
      const r = await api.saveSource({ title: title.trim(), kind, reference: reference.trim() || null });
      if (!r.success || !r.source) { toast.error(r.error || tr("Source non créée")); return; }
      sourceId = r.source.id;
    }
    const res = await api.addCitation(sourceId, targetType, targetId, { page: page.trim() || undefined, quality });
    if (!res.success) { toast.error(res.error || tr("Citation non enregistrée")); return; }
    setTitle(''); setReference(''); setPage(''); setQuality(0); setChoice('_new');
    await load(); onChanged?.();
  };
  const remove = async (id: string) => { await api.deleteCitation(id); await load(); onChanged?.(); };
  const n = open ? items.length : (count ?? items.length);

  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <BookMarked size={11} className={n > 0 ? 'text-brand' : ''} />{label}{n > 0 ? ` (${n})` : tr(" : aucune")}
      </button>
      {open && (
        <div className="mt-1.5 rounded-lg border border-border p-2 space-y-2 bg-muted/20">
          {items.length === 0 && <p className="text-[11px] text-muted-foreground">{tr("Aucune source pour l'instant. Noter d'où vient une information la rend vérifiable.")}</p>}
          <ul className="space-y-1">
            {items.map((c) => (
              <li key={c.id} className="text-xs flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium">{c.source_title}</span>
                  <span className="text-muted-foreground"> · {SOURCE_KINDS[c.source_kind] ?? c.source_kind}{c.page ? ` · ${c.page}` : ''}</span>
                  <span className="ml-1.5" style={{ color: QUALITY_COLOR[c.quality] }} title={tr("Fiabilité de l'information")}>● {QUALITY[c.quality]}</span>
                  {c.source_reference && <div className="text-[10px] text-muted-foreground truncate">{c.source_reference}</div>}
                </div>
                <button type="button" className="text-muted-foreground hover:text-destructive shrink-0" title={tr("Retirer cette citation")} aria-label={tr("Retirer cette citation")} onClick={() => remove(c.id)}><Trash2 size={12} /></button>
              </li>
            ))}
          </ul>
          <form className="space-y-1.5 border-t border-border pt-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <select className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={tr("Source")}>
              <option value="_new">{tr("+ Nouvelle source…")}</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
            {choice === '_new' && (
              <>
                <Input className="h-8 text-xs" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Titre : Acte de mariage, Dijon, 1950")} aria-label={tr("Titre de la source")} />
                <div className="flex gap-1.5">
                  <select className="h-8 rounded-md border border-input bg-background px-2 text-xs w-44" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr("Type de source")}>
                    {Object.entries(SOURCE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <Input className="h-8 text-xs flex-1" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={tr("Cote ou adresse (facultatif)")} aria-label={tr("Cote ou adresse")} />
                </div>
              </>
            )}
            <div className="flex gap-1.5">
              <Input className="h-8 text-xs flex-1" value={page} onChange={(e) => setPage(e.target.value)} placeholder={tr("Page, vue, acte n° (facultatif)")} aria-label={tr("Page")} />
              <select className="h-8 rounded-md border border-input bg-background px-2 text-xs w-32" value={quality} onChange={(e) => setQuality(Number(e.target.value))} aria-label={tr("Fiabilité")}>
                {[0, 1, 2, 3].map((q) => <option key={q} value={q}>{QUALITY[q]}</option>)}
              </select>
            </div>
            <div className="flex justify-end"><Button type="submit" size="sm" className="h-7 gap-1 text-xs" disabled={choice === '_new' && !title.trim()}><Plus size={12} />{tr("Ajouter")}</Button></div>
          </form>
        </div>
      )}
    </div>
  );
}
