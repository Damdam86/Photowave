// Champ « Lieu » pour la généalogie : propose les lieux déjà saisis puis la liste officielle des communes de France
// (actuelles et anciennes communes fusionnées), départements et quelques pays. Tout se passe sur l'ordinateur :
// rien de ce qui est tapé n'est envoyé sur Internet. Utilisable au clavier (↑ ↓ Entrée Échap) ; un lieu hors liste se saisit librement.

import { tr } from "@/lib/i18n";
import React, { useEffect, useId, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { Input } from '@/components/ui/input';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Suggestion { label: string; name: string; hint: string; source: 'arbre' | 'officiel' }

interface Props {
  value: string;
  onChange?: (text: string) => void;       // à chaque frappe (formulaires)
  onCommit?: (text: string) => void;       // choix d'une suggestion, Entrée ou sortie du champ, si le texte a changé
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
}

export function PlaceInput({ value, onChange, onCommit, placeholder = tr("Mâcon, Saône-et-Loire, France"), ariaLabel = tr("Lieu"), id, className }: Props) {
  const [text, setText] = useState(value ?? '');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);
  const committed = useRef(value ?? '');
  const listId = useId();

  useEffect(() => { setText(value ?? ''); committed.current = value ?? ''; }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const commit = (t: string) => { if (t !== committed.current) { committed.current = t; onCommit?.(t); } };
  const close = () => { setOpen(false); setActive(-1); };

  const type = (t: string) => {
    setText(t); onChange?.(t);
    window.clearTimeout(timer.current);
    if (t.trim().length < 2) { setItems([]); close(); return; }
    const mine = ++seq.current;
    timer.current = window.setTimeout(async () => {
      const r = await invoke('places:suggest', t).catch(() => null);
      if (mine !== seq.current) return;                 // une réponse plus récente existe
      const list: Suggestion[] = r?.success ? r.suggestions : [];
      setItems(list); setOpen(list.length > 0); setActive(-1);
    }, 120);
  };
  const pick = (s: Suggestion) => { seq.current++; setText(s.label); onChange?.(s.label); commit(s.label); setItems([]); close(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open && items.length) setOpen(true); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    else if (e.key === 'Enter') { if (open && active >= 0) { e.preventDefault(); pick(items[active]); } else { commit(text); close(); } }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); close(); }
  };
  const onBlur = (e: React.FocusEvent) => { if (!wrap.current?.contains(e.relatedTarget as Node)) { close(); commit(text); } };

  return (
    <div ref={wrap} className={`relative ${className ?? ''}`} onBlur={onBlur}>
      <Input id={id} role="combobox" aria-label={ariaLabel} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off" className="h-8 text-sm" placeholder={placeholder} value={text} onChange={(e) => type(e.target.value)} onKeyDown={onKeyDown} onFocus={() => items.length && setOpen(true)} />
      {open && (
        <ul id={listId} role="listbox" aria-label={tr("Lieux proposés")} className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto bg-card border border-border rounded-lg shadow-lg">
          {items.map((s, i) => (
            <li key={s.label + i} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setActive(i)}
              className={`flex items-start gap-2 px-3 py-1.5 text-sm cursor-pointer ${i === active ? 'bg-muted' : ''}`}>
              <MapPin size={13} className={`mt-0.5 shrink-0 ${s.source === 'arbre' ? 'text-brand' : 'text-muted-foreground'}`} />
              <span className="min-w-0"><span className="block truncate">{s.label}</span>{s.hint && <span className="block text-[11px] text-muted-foreground truncate">{s.hint}</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
