// Personnes connues (par une photo, un acte ou un import) qui n'ont encore aucun lien dans l'arbre.
import { tr } from "@/lib/i18n";
import React, { useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import { initialsFor, toneFor, type Gender } from './utils';

interface Unlinked { id?: string; name: string; gender?: Gender; photos?: number }

export function UnlinkedStrip({ unlinked, onLink }: { unlinked: Unlinked[]; onLink: (name: string) => void }) {
  const [shown, setShown] = useState(60);
  if (unlinked.length === 0) return <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><CheckCircle2 size={16} className="text-green-500" />{tr("Toutes les personnes connues sont dans l'arbre.")}</p>;
  return (<>
    <p className="mb-2 text-xs text-muted-foreground">{tr("Ces personnes n'ont encore aucun lien de famille. Celles qui ont des photos viennent en premier.")}</p>
    <ul className="grid gap-x-6 sm:grid-cols-2">
      {unlinked.slice(0, shown).map((p, i) => (
        <li key={p.id ?? `${p.name}-${i}`} className="flex items-center gap-3 border-b border-border py-2">
          <Avatar name={p.name} initials={initialsFor(p.name)} tone={toneFor(p.name)} size={32} complete={100} gender={p.gender} />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" title={p.name}>{p.name}</div><div className="text-xs text-muted-foreground">{p.photos ? tr("{0} {0|photo|photos}", p.photos) : tr("aucune photo")}</div></div>
          <Button variant="outline" size="sm" className="gap-1" title={tr("Lier {0} à l'arbre", p.name)} onClick={() => onLink(p.name)}><Plus size={13} />{tr("Relier")}</Button>
        </li>
      ))}
    </ul>
    {unlinked.length > shown && <Button variant="ghost" size="sm" className="mt-3" onClick={() => setShown((n) => n + 120)}>{tr("Afficher la suite ({0})", unlinked.length - shown)}</Button>}
  </>);
}
