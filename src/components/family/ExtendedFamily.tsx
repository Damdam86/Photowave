// Famille étendue d'une personne : grands-parents, oncles et tantes, cousins, neveux et nièces, petits-enfants, beaux-parents.
// Calculée à la demande depuis les liens de parenté ; un clic ouvre la fiche.

import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Users } from 'lucide-react';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Rel { id: string; name: string; birth: string; birthYear: number | null; deathYear: number | null }
interface Data { grandparents: Rel[]; greatGrandparents: Rel[]; inLaws: Rel[]; auntsUncles: Rel[]; cousins: Rel[]; nephewsNieces: Rel[]; grandchildren: Rel[] }
const GROUPS: [keyof Data, string][] = [
  ['grandparents', tr("Grands-parents")], ['greatGrandparents', tr("Arrière-grands-parents")], ['auntsUncles', tr("Oncles et tantes")], ['cousins', tr("Cousins et cousines")],
  ['nephewsNieces', tr("Neveux et nièces")], ['grandchildren', tr("Petits-enfants")], ['inLaws', tr("Beaux-parents")],
];

export function ExtendedFamily({ personId, onOpen }: { personId: string; onOpen: (id: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    let off = false;
    setData(null); setOpen(new Set());
    invoke('genealogy:relatives', personId).then((r) => { if (!off && r?.success) setData(r); }).catch(() => {});
    return () => { off = true; };
  }, [personId]);
  if (!data) return null;
  const shown = GROUPS.filter(([k]) => data[k].length > 0);
  if (shown.length === 0) return null;
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 }}>
      <div className="flex items-center gap-2 mb-2"><Users size={13} className="text-brand" /><span className="eyebrow">{tr("Famille étendue")}</span></div>
      <ul className="space-y-0.5">
        {shown.map(([k, label]) => (
          <li key={k}>
            <button type="button" aria-expanded={open.has(k)} onClick={() => toggle(k)} className="w-full flex items-center gap-1.5 text-sm py-1 hover:text-brand">
              {open.has(k) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{label}<span className="ml-auto text-xs text-muted-foreground tabular-nums">{data[k].length}</span>
            </button>
            {open.has(k) && (
              <ul className="pl-5 pb-1 max-h-56 overflow-y-auto">
                {data[k].map((r) => (
                  <li key={r.id}><button type="button" className="text-xs py-0.5 hover:text-brand text-left" onClick={() => onOpen(r.id)}>{r.name}<span className="text-muted-foreground">{r.birthYear || r.deathYear ? ` (${r.birthYear ?? '?'}${r.deathYear ? `–${r.deathYear}` : ''})` : ''}</span></button></li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
