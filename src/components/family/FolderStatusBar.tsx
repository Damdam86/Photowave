// Barre d'état du dossier : les grands totaux (individus, unions, lieux, noms, prénoms, sources, documents, photos).
import { LOCALE, tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Counts { people: number; unions: number; places: number; surnames: number; givenNames: number; sources: number; documents: number; photos: number }
const ITEMS: [keyof Counts, string, string][] = [
  ['people', tr("individu"), tr("individus")], ['unions', tr("union"), tr("unions")], ['places', tr("lieu"), tr("lieux")], ['surnames', tr("nom"), tr("noms")],
  ['givenNames', tr("prénom"), tr("prénoms")], ['sources', tr("source"), tr("sources")], ['documents', tr("document"), tr("documents")], ['photos', tr("photo liée"), tr("photos liées")],
];

export function FolderStatusBar({ refreshKey }: { refreshKey: unknown }) {
  const [c, setC] = useState<Counts | null>(null);
  useEffect(() => {
    if (!window.electronAPI) return;
    let off = false;
    invoke('genealogy:folder-counts').then((r) => { if (!off && r?.success) setC(r.counts); }).catch(() => {});
    return () => { off = true; };
  }, [refreshKey]);
  if (!c || c.people === 0) return null;
  return (
    <p className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 tabular-nums" aria-label={tr("Contenu du dossier")}>
      {ITEMS.filter(([k]) => c[k] > 0).map(([k, one, many]) => <span key={k}><strong className="text-foreground">{c[k].toLocaleString(LOCALE)}</strong> {c[k] > 1 ? many : one}</span>)}
    </p>
  );
}
