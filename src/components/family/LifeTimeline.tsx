// Frise de vie : les grands moments d'une personne (avec son âge), et, en option, les repères historiques de son époque.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { historyBetween } from '@/lib/history';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Item { kind: string; label: string; year: number; date: string; age: number | null; otherId: string | null }
const DOT: Record<string, string> = { birth: 'bg-brand-success', death: 'bg-muted-foreground', child: 'bg-foreground/70', union: 'bg-brand', loss: 'bg-muted-foreground/60', event: 'bg-amber-500' };

export function LifeTimeline({ personId, onOpen }: { personId: string; onOpen?: (id: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [span, setSpan] = useState<[number, number] | null>(null);
  const [showHistory, setShowHistory] = useState(() => { try { return localStorage.getItem('pw-timeline-history') !== '0'; } catch { return true; } });
  useEffect(() => {
    let off = false;
    setItems(null);
    invoke('genealogy:life-timeline', personId).then((r) => {
      if (off || !r?.success) return;
      setItems(r.items);
      const b = r.person.birthYear, d = r.person.deathYear;
      const last = r.items.length ? r.items[r.items.length - 1].year : null;
      setSpan(b != null ? [b, d ?? Math.min(b + 100, Math.max(last ?? b, b)) ] : null);
    }).catch(() => {});
    return () => { off = true; };
  }, [personId]);
  const rows = useMemo(() => {
    if (!items) return [];
    const list: { key: string; year: number; node: React.ReactNode }[] = items.map((i, n) => ({
      key: `i${n}`, year: i.year,
      node: (
        <div className="flex items-baseline gap-2">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[i.kind] || 'bg-muted-foreground'}`} aria-hidden />
          <div className="min-w-0">
            {i.otherId && onOpen ? <button type="button" className="text-sm text-left hover:text-brand" onClick={() => onOpen(i.otherId!)}>{i.label}</button> : <span className="text-sm">{i.label}</span>}
            <span className="text-xs text-muted-foreground">{i.date && i.date !== String(i.year) ? ` · ${i.date}` : ''}{i.age != null && i.age >= 0 ? tr(" · {0} an{1}", i.age, i.age > 1 ? 's' : '') : ''}</span>
          </div>
        </div>
      ),
    }));
    if (showHistory && span) {
      historyBetween(span[0], span[1]).forEach((h, n) => list.push({
        key: `h${n}`, year: Math.max(h.from, span[0]),
        node: <div className="flex items-baseline gap-2 text-xs italic text-muted-foreground"><History size={11} className="mt-1 shrink-0" aria-hidden /><span>{h.label}{h.to ? ` (${h.from}–${h.to})` : ''}</span></div>,
      }));
    }
    return list.sort((a, b) => a.year - b.year || (a.key[0] === 'h' ? 1 : -1));
  }, [items, span, showHistory, onOpen]);
  if (!items || items.length === 0) return null;
  const toggle = (v: boolean) => { setShowHistory(v); try { localStorage.setItem('pw-timeline-history', v ? '1' : '0'); } catch { /* ignoré */ } };
  return (
    <div style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 }}>
      <div className="flex items-center gap-2 mb-2">
        <History size={13} className="text-brand" /><span className="eyebrow">{tr("Frise de vie")}</span>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer"><input type="checkbox" checked={showHistory} onChange={(e) => toggle(e.target.checked)} />{tr("Contexte historique")}</label>
      </div>
      <ol className="space-y-1.5 max-h-80 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[3rem_1fr] gap-2"><span className="text-xs tabular-nums text-muted-foreground text-right pt-0.5">{r.year}</span>{r.node}</li>
        ))}
      </ol>
    </div>
  );
}
