// Les champs essentiels d'une personne, à corriger sans quitter la liste : naissance, décès, sexe, profession.
import { tr } from "@/lib/i18n";
import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { PlaceInput } from '../PlaceInput';
import { years, type Mini, type PersonCard } from './types';

export type Patch = Partial<Pick<PersonCard, 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'profession'>> & { gender?: string | null; living?: boolean | null };

export function PersonQuickEdit({ card, onPatch, onOpen, wanted = [] }: { card: PersonCard; onPatch: (p: Patch) => void; onOpen: (id: string) => void; wanted?: string[] }) {
  const [v, setV] = useState({ gender: card.gender, living: card.living, birth_date: card.birth_date, birth_place: card.birth_place, death_date: card.death_date, death_place: card.death_place, profession: card.profession });
  const put = (p: Patch) => { setV((x) => ({ ...x, ...p } as typeof x)); onPatch(p); };
  const mark = (k: string) => (wanted.includes(k) ? 'rounded-md ring-1 ring-amber-500/60' : '');
  const text = (k: 'birth_date' | 'death_date' | 'profession', label: string, hint: string) => (
    <label className="block text-xs"><span className="text-muted-foreground">{label}</span><div className={`mt-1 ${mark(k)}`}><Input className="h-8 text-sm" value={v[k]} placeholder={hint} aria-label={`${label}, ${card.name}`} onChange={(e) => put({ [k]: e.target.value })} /></div></label>
  );
  const place = (k: 'birth_place' | 'death_place', label: string) => (
    <div className="block text-xs"><span className="text-muted-foreground">{label}</span><div className={`mt-1 ${mark(k)}`}><PlaceInput value={v[k]} ariaLabel={`${label}, ${card.name}`} onChange={(t) => put({ [k]: t })} /></div></div>
  );
  const names = (l: (Mini | null)[]) => l.filter((m): m is Mini => !!m).map((m) => m.name + years(m)).join(', ');
  const toggle = (on: boolean) => `rounded border px-2 py-0.5 text-xs ${on ? 'border-brand bg-brand/15 text-brand' : 'border-border text-muted-foreground'}`;
  return (
    <section aria-label={card.name} className="min-w-0 rounded-lg border border-border p-3">
      <button type="button" className="flex max-w-full items-center gap-1.5 text-sm font-medium hover:underline" title={tr("Ouvrir cette fiche")} onClick={() => onOpen(card.id)}><span className="truncate">{card.name}</span><ExternalLink size={12} className="shrink-0 text-muted-foreground" /></button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {text('birth_date', tr("Naissance"), tr("12 mars 1890, vers 1900…"))}{place('birth_place', tr("Lieu de naissance"))}
        {!(v.living && !v.death_date) && <>{text('death_date', tr("Décès"), tr("12 mars 1960, avant 1945…"))}{place('death_place', tr("Lieu de décès"))}</>}
        {text('profession', tr("Profession"), '')}
        <div className="flex flex-wrap items-end gap-1 pb-1">
          {([['M', tr("Homme")], ['F', tr("Femme")]] as const).map(([g, l]) => <button key={g} type="button" aria-pressed={v.gender === g} className={`${toggle(v.gender === g)} ${v.gender ? '' : mark('gender')}`} onClick={() => put({ gender: g })}>{l}</button>)}
          {!v.death_date && ([[true, tr("Vivant(e)")], [false, tr("Décédé(e)")]] as const).map(([l, t]) => { const on = v.living != null && !!v.living === l; return <button key={t} type="button" aria-pressed={on} className={`${toggle(on)} ${v.living == null ? mark('status') : ''}`} onClick={() => put({ living: l })}>{t}</button>; })}
        </div>
      </div>
      <dl className="mt-2 space-y-0.5 text-xs text-muted-foreground">
        {([[tr("Parents"), names(card.parents)], [tr("Unions"), names(card.unions.map((u) => u.partner))], [tr("Enfants"), names(card.children)]] as const).filter(([, t]) => t).map(([l, t]) => <div key={l}><dt className="inline">{l} : </dt><dd className="inline text-foreground">{t}</dd></div>)}
      </dl>
    </section>
  );
}
