// Barre d'état du dossier : les grands totaux (individus, unions, lieux, noms, prénoms, sources, documents, photos).
import React, { useEffect, useState } from 'react';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Counts { people: number; unions: number; places: number; surnames: number; givenNames: number; sources: number; documents: number; photos: number }
const ITEMS: [keyof Counts, string, string][] = [
  ['people', 'individu', 'individus'], ['unions', 'union', 'unions'], ['places', 'lieu', 'lieux'], ['surnames', 'nom', 'noms'],
  ['givenNames', 'prénom', 'prénoms'], ['sources', 'source', 'sources'], ['documents', 'document', 'documents'], ['photos', 'photo liée', 'photos liées'],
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
    <p className="text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5 mb-3 tabular-nums" aria-label="Contenu du dossier">
      {ITEMS.filter(([k]) => c[k] > 0).map(([k, one, many]) => <span key={k}><strong className="text-foreground">{c[k].toLocaleString('fr-FR')}</strong> {c[k] > 1 ? many : one}</span>)}
    </p>
  );
}
