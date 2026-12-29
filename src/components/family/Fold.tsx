// Une rubrique de la fiche qu'on peut replier. Le choix est retenu pour toutes les fiches.
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const KEY = 'pw-rubriques';
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };

/** @param count  nombre d'éléments, visible même replié ; @param open  état tant que l'utilisateur n'a rien choisi */
export function Fold({ id, icon, title, count, open: initial = false, extra, children }: { id: string; icon: React.ReactNode; title: string; count?: number; open?: boolean; extra?: React.ReactNode; children: React.ReactNode }) {
  const [choice, setChoice] = useState<boolean | undefined>(() => read()[id]);
  const open = choice ?? initial;
  const toggle = () => { setChoice(!open); try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: !open })); } catch { /* préférence non retenue */ } };
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 pr-3">
        <button type="button" aria-expanded={open} onClick={toggle} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-4 py-2.5 text-left hover:bg-muted/40">
          <span className="text-brand">{icon}</span><span className="eyebrow truncate">{title}</span>
          {!!count && <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">{count}</span>}
          <ChevronDown size={13} className={`ml-auto shrink-0 text-muted-foreground transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>
        {extra}
      </div>
      {open && <div className="px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}
