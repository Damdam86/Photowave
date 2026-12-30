// Ce qui est à vérifier sur CETTE personne, dans sa fiche. Rien à signaler : rien ne s'affiche.
import { tr } from "@/lib/i18n";
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ConsistencyIssue, DuplicatePair } from '@/lib/api';

export function PersonIssues({ personId, issues, duplicates, onFix, onOpenDuplicates }: { personId: string | null; issues: ConsistencyIssue[]; duplicates: DuplicatePair[]; onFix: (ref: string) => void; onOpenDuplicates: (a: string, b: string) => void }) {
  const mine = issues.filter((i) => i.personId === personId), dups = duplicates.filter((d) => d.a === personId || d.b === personId);
  if (!personId || (!mine.length && !dups.length)) return null;
  return (
    <section aria-label={tr("À vérifier sur cette fiche")} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
      <h4 className="flex items-center gap-1.5 font-medium"><AlertTriangle size={13} className="text-amber-500" />{tr("À vérifier sur cette fiche")}</h4>
      <ul className="mt-1.5 space-y-1">
        {mine.map((i, n) => <li key={`${i.code}-${n}`}>{i.message} <button type="button" className="font-medium text-brand hover:underline" onClick={() => onFix(i.ref)}>{tr("Régler…")}</button></li>)}
        {dups.length > 0 && <li>{tr("{0} {0|doublon possible|doublons possibles}", dups.length)} · <button type="button" className="font-medium text-brand hover:underline" onClick={() => onOpenDuplicates(dups[0].a, dups[0].b)}>{tr("Comparer")}</button></li>}
      </ul>
    </section>
  );
}
