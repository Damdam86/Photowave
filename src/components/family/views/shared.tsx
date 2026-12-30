// Ce que partagent les vues de la page Famille : appels, portraits, tirage avec marge blanche, étiquette de preuve, puces.
import { tr } from "@/lib/i18n";
import React, { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { yearOfPerson } from '@/lib/fuzzyDate';
import type { PersonStats } from '@/hooks/useFamilyStats';
import { initialsFor, toneFor, type FamilyPerson } from '../utils';
import { splitName } from '../Roster';
import type { AddKind } from '../PersonPanel';

export const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
export const desktop = () => typeof window !== 'undefined' && !!window.electronAPI;

export type People = Record<string, FamilyPerson>;
export interface ViewProps {
  people: People; focus: string; root?: string; stats: Record<string, PersonStats>;
  idOf: (label: string) => string | null; onPick: (label: string) => void;
  /** Ajouter un proche à quelqu'un ; absent hors de l'application de bureau. */
  onAdd?: (label: string, kind: AddKind) => void;
}

export type Proof = 'act' | 'source' | 'maybe' | 'none';
export interface FactRow {
  key: string; kind: 'birth' | 'union' | 'event' | 'death'; type: string; eventId: string | null; date: string; end?: string; place: string; text: string; private: boolean;
  partner: { id: string; name: string } | null; role: string | null; owner?: { id: string; name: string } | null; from: number | null; year: number | null; age: number | null;
  docs: ({ file: number; label: string | null } | { document: string; label: string | null })[]; sources: number; proof: Proof; people: number;
}
export interface Facts {
  person: { id: string; name: string; given: string; surname: string; gender: string | null; profession: string; notes: string; living: string; birthYear: number | null; deathYear: number | null };
  nickname: { id: string; given: string | null; surname: string | null } | null; rows: FactRow[]; sources: number; documents: number;
}
export interface Photo { id: number; name: string; from: number; year: number; date: string; place: string; age: number | null }
export interface Context { items: { label: string; from: number; year: number; date: string; place: string; otherId: string; age: number | null }[]; photos: Photo[] }

/** Relit les faits de la personne à chaque changement de `refresh`. */
export function useFacts(id: string | null, refresh: unknown): [Facts | null, () => Promise<void>] {
  const [facts, setFacts] = useState<Facts | null>(null);
  const load = async () => { if (!id || !desktop()) return; const r = await invoke('genealogy:facts', id); if (r?.success) setFacts(r); };
  useEffect(() => {
    let off = false;
    setFacts((f) => (f?.person.id === id ? f : null));
    if (id && desktop()) invoke('genealogy:facts', id).then((r) => { if (!off && r?.success) setFacts(r); }).catch(() => {});
    return () => { off = true; };
  }, [id, refresh]);
  return [facts, load];
}
export function useContext(id: string | null, refresh: unknown): Context | null {
  const [data, setData] = useState<Context | null>(null), shown = useRef(id);
  useEffect(() => {
    let off = false;
    if (shown.current !== id) { shown.current = id; setData(null); }
    if (id && desktop()) invoke('genealogy:context', id).then((r) => { if (!off && r?.success) setData(r); }).catch(() => {});
    return () => { off = true; };
  }, [id, refresh]);
  return data;
}

const jpeg = (b64?: string | null) => (b64 ? `data:image/jpeg;base64,${b64}` : null);
export function useThumb(fileId: number | null): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let off = false; setSrc(null); if (fileId != null) api.getThumbnail(fileId).then((t) => { if (!off) setSrc(jpeg(t)); }).catch(() => {}); return () => { off = true; }; }, [fileId]);
  return src;
}

/** Portraits des personnes affichées (libellé → image) : visage reconnu, sinon une de leurs photos. */
export function usePortraits(labels: string[], idOf: ViewProps['idOf'], refresh: unknown): Record<string, string> {
  const [found, setFound] = useState<Record<string, string>>({});
  const key = labels.join('\n');
  useEffect(() => {
    if (!desktop()) return;
    let off = false;
    const ids = new Map(labels.map((l) => [idOf(l), l] as const).filter((e): e is [string, string] => !!e[0]));
    if (!ids.size) return;
    invoke('genealogy:portraits', [...ids.keys()]).then(async (r) => {
      if (off || !r?.success) return;
      const list = Object.entries(r.portraits as Record<string, { face?: string; file?: number }>);
      const out = Object.fromEntries(list.filter(([, p]) => p.face).map(([id, p]) => [ids.get(id)!, jpeg(p.face)!]));
      setFound((f) => ({ ...f, ...out }));
      for (const [id, p] of list) if (p.file) { const t = await api.getThumbnail(p.file).catch(() => null); if (off) return; if (t) setFound((f) => ({ ...f, [ids.get(id)!]: jpeg(t)! })); }
    }).catch(() => {});
    return () => { off = true; };
  }, [key, refresh]);
  return found;
}

/** Un petit tirage : photo avec marge blanche, ou initiales sur fond gris chaud. */
export function Print({ name, src, size, className = '' }: { name: string; src?: string | null; size: number; className?: string }) {
  const edge = size > 70 ? 4 : size > 40 ? 3 : 2;
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center overflow-hidden font-semibold ${className}`} style={{ width: size, height: size, border: `${edge}px solid #ece7dc`, background: toneFor(name), color: '#ece7dc', fontSize: Math.max(9, size * 0.28) }}>
      {src ? <img src={src} alt="" draggable={false} className="h-full w-full object-cover" /> : initialsFor([splitName(name).given.split(' ')[0], splitName(name).surname].filter(Boolean).join(' '))}
    </span>
  );
}

export function Name({ name, className = '' }: { name: string; className?: string }) {
  const { surname, given } = splitName(name);
  return <span className={className} title={name}><b className="font-semibold">{surname}</b>{given && ` ${given}`}</span>;
}

export const town = (place?: string | null) => (place ?? '').split(',')[0].trim();
export function years(p?: FamilyPerson): string {
  if (!p) return '';
  const b = yearOfPerson(p, 'birth'), d = yearOfPerson(p, 'death');
  return b || d ? `${b ?? '?'} –${d ? ` ${d}` : ''}` : '';
}
/** « 6 mai 1867 · Cluny » : date et lieu du mariage d'un couple. */
export const wedding = (people: People, a?: string, b?: string) => { const u = a && b ? people[a]?.unions?.find((x) => x.with === b) : undefined; return u ? [u.date, town(u.place)].filter(Boolean).join(' · ') : ''; };
export const spousesOf = (people: People, x: string) => [...new Set([...(people[x]?.unions ?? []).map((u) => u.with), ...(people[x]?.spouse ? [people[x].spouse!] : [])])].filter((s) => people[s]);

const PROOF: Record<Proof, [string, string, string]> = {
  act: [tr("acte"), tr("L'acte est joint."), 'bg-brand-success/20 text-brand-success'], source: [tr("source"), tr("Une source est citée, sans l'acte."), 'bg-brand-success/20 text-brand-success'],
  maybe: [tr("à préciser"), tr("La fiche cite une source, sans dire pour quel fait."), 'bg-muted text-muted-foreground'], none: [tr("sans preuve"), tr("Ni acte joint, ni source citée."), 'bg-amber-500/15 pw-warn'],
};
export function ProofTag({ proof }: { proof: Proof }) {
  const [label, title, style] = PROOF[proof];
  return <span title={title} className={`inline-block whitespace-nowrap rounded-full px-2 py-px text-[11px] ${style}`}>{label}</span>;
}

export function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return <button type="button" aria-pressed={on} title={title} onClick={onClick} className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs transition-colors ${on ? 'border-brand bg-brand/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>{children}</button>;
}
export const box = 'rounded-md border border-border bg-card';
export const addLink = 'text-sm text-brand hover:underline';
