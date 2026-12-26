// Recherche avancée : tous les critères se cumulent ; chaque résultat ouvre la fiche.

import { tr } from "@/lib/i18n";
import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Row { id: string; name: string; gender: string | null; birth_date: string | null; death_date: string | null; profession: string | null; birth_place: string | null; death_place: string | null; photos: number }
const EVENT_CHOICES: [string, string][] = [['', tr("N'importe quel événement")], ['baptism', tr("Baptême")], ['marriage', tr("Mariage")], ['burial', tr("Inhumation")], ['military', tr("Service militaire")], ['residence', tr("Résidence")], ['occupation', tr("Profession")], ['migration', tr("Migration")], ['birth-registration', tr("Déclaration de naissance")], ['death-registration', tr("Déclaration de décès")]];
const FLAGS: [string, string][] = [['noParents', tr("Sans parents connus")], ['noSources', tr("Sans aucune source")], ['hasPhotos', tr("Avec photos")], ['deadEnd', tr("Branche sans suite")]];

export function AdvancedSearchDialog({ open, onOpenChange, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; onOpenPerson: (id: string) => void }) {
  const [c, setC] = useState<Record<string, any>>({});
  const [rows, setRows] = useState<Row[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: unknown) => setC((o) => ({ ...o, [k]: v }));
  const text = (k: string, label: string, ph = '') => (
    <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor={`as-${k}`}>{label}</label>
      <Input id={`as-${k}`} className="h-8 text-sm" value={c[k] ?? ''} placeholder={ph} onChange={(e) => set(k, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') run(); }} /></div>
  );
  const run = async () => {
    setError('');
    const r = await invoke('genealogy:search-people', c);
    if (!r?.success) { setError(r?.error || tr("Recherche impossible")); return; }
    setRows(r.people); setTruncated(r.truncated);
  };
  const years = (a: string, b: string, label: string) => (
    <div className="space-y-1"><span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1"><Input aria-label={tr("{0} : de", label)} className="h-8 text-sm" inputMode="numeric" placeholder={tr("de")} value={c[a] ?? ''} onChange={(e) => set(a, e.target.value)} /><span className="text-xs">{tr("à")}</span><Input aria-label={tr("{0} : à", label)} className="h-8 text-sm" inputMode="numeric" placeholder={tr("à")} value={c[b] ?? ''} onChange={(e) => set(b, e.target.value)} /></div></div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Search size={16} />{tr("Recherche avancée")}</DialogTitle>
          <DialogDescription>{tr("Remplissez ce que vous savez : les critères se cumulent. Un lieu cherche partout (naissance, décès, événements, mariages).")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-3">
          {text('text', tr("Nom ou prénom"))}{text('place', tr("Lieu"), 'Mâcon')}{text('profession', tr("Profession"))}
          {years('birthFrom', 'birthTo', tr("Né(e) entre"))}{years('deathFrom', 'deathTo', tr("Décédé(e) entre"))}
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="as-ev">{tr("A un événement")}</label>
            <select id="as-ev" className="w-full h-8 text-sm rounded-md border border-border bg-background px-1" value={c.hasEvent ?? ''} onChange={(e) => set('hasEvent', e.target.value)}>{EVENT_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="as-g">{tr("Sexe")}</label>
            <select id="as-g" className="w-full h-8 text-sm rounded-md border border-border bg-background px-1" value={c.gender ?? ''} onChange={(e) => set('gender', e.target.value)}><option value="">{tr("Tous")}</option><option value="F">{tr("Féminin")}</option><option value="M">{tr("Masculin")}</option></select></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="as-s">{tr("Vie##vivant ou décédé")}</label>
            <select id="as-s" className="w-full h-8 text-sm rounded-md border border-border bg-background px-1" value={c.status ?? ''} onChange={(e) => set('status', e.target.value)}><option value="">{tr("Tous")}</option><option value="dead">{tr("Décédés")}</option><option value="living">{tr("Vivants ou inconnus")}</option></select></div>
          {text('notes', tr("Mot dans les notes"))}
        </div>
        <div className="flex flex-wrap gap-3">
          {FLAGS.map(([k, l]) => <label key={k} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={!!c[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>)}
        </div>
        <div className="flex gap-2"><Button onClick={run}>{tr("Chercher")}</Button><Button variant="ghost" onClick={() => { setC({}); setRows(null); }}>{tr("Effacer")}</Button></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {rows && (
          <div aria-live="polite">
            <p className="text-xs text-muted-foreground mb-1">{tr("{0} résultat{1}{2}", rows.length, rows.length > 1 ? 's' : '', truncated ? tr(" (liste tronquée : précisez la recherche)") : '')}</p>
            <ul className="divide-y divide-border border border-border rounded-md max-h-72 overflow-y-auto">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted flex justify-between gap-3" onClick={() => { onOpenChange(false); onOpenPerson(r.id); }}>
                    <span className="font-medium">{r.name}</span>
                    <span className="text-xs text-muted-foreground truncate">{[r.birth_date && `° ${r.birth_date}${r.birth_place ? ` ${r.birth_place}` : ''}`, r.death_date && `† ${r.death_date}${r.death_place ? ` ${r.death_place}` : ''}`, r.profession].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
              {rows.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">{tr("Personne ne correspond à ces critères.")}</li>}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
