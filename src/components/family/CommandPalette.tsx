// « Aller à… » (Ctrl+K ou ⌘K) : on tape un nom (sans accents, « st » pour « saint ») et on saute à la personne ;
// on peut aussi lancer n'importe quel outil sans chercher dans les menus. Comme dans les logiciels de généalogie, tout est au clavier.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { matchesName } from '@/lib/nameMatch';
import { User } from 'lucide-react';

export interface PaletteCommand { id: string; label: string; hint?: string; icon?: React.ReactNode; run: () => void }
export interface PalettePerson { label: string; years: string; generation?: number }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint').trim();

export function CommandPalette({ open, onOpenChange, people, commands, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; people: PalettePerson[]; commands: PaletteCommand[]; onPick: (label: string) => void;
}) {
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open]);
  const nq = norm(q);
  const normed = useMemo(() => people.map((p) => ({ p, n: norm(p.label) })), [people]);
  const matches = useMemo(() => {
    if (!nq) return [];
    const starts = normed.filter((x) => x.n.startsWith(nq) || x.n.split(' ').some((w) => w.startsWith(nq)));
    const got = new Set(starts), inside = normed.filter((x) => !got.has(x) && (matchesName(x.p.label, q) || (nq.length >= 3 && x.n.includes(nq))));
    return [...starts, ...inside].slice(0, 30).map((x) => x.p);
  }, [normed, nq, q]);
  const cmds = useMemo(() => commands.filter((c) => !nq || norm(c.label).includes(nq) || (c.hint && norm(c.hint).includes(nq))), [commands, nq]);
  const run = (fn: () => void) => { onOpenChange(false); window.setTimeout(fn, 60); };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} shouldFilter={false} title={tr("Aller à…")} description={tr("Chercher une personne ou lancer un outil")}>
      <CommandInput value={q} onValueChange={setQ} placeholder={tr("Nom d'une personne, ou une action (acte, lieux, export…)")} aria-label={tr("Aller à")} />
      <CommandList aria-label={tr("Résultats")}>
        {matches.length === 0 && cmds.length === 0 && <CommandEmpty>{tr("Personne ni outil ne correspond à « {0} ».", q)}</CommandEmpty>}
        {matches.length > 0 && (
          <CommandGroup heading={tr("Personnes")}>
            {matches.map((p) => (
              <CommandItem key={p.label} value={`p-${p.label}`} onSelect={() => run(() => onPick(p.label))}>
                <User className="mr-2 h-4 w-4 text-muted-foreground" /><span>{p.label}</span>
                {p.years && <span className="ml-2 text-xs text-muted-foreground">{p.years}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {cmds.length > 0 && (
          <CommandGroup heading={tr("Actions et outils")}>
            {cmds.map((c) => (
              <CommandItem key={c.id} value={`c-${c.id}`} onSelect={() => run(c.run)}>
                {c.icon && <span className="mr-2 text-muted-foreground">{c.icon}</span>}<span>{c.label}</span>
                {c.hint && <span className="ml-auto text-xs text-muted-foreground">{c.hint}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
