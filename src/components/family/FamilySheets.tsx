// Fiches famille : pour chaque couple de la personne, le mariage (date, lieu) et les enfants communs.

import React, { useCallback, useEffect, useState } from 'react';
import { Heart, Pencil, Check, X, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, type FamilySheet } from '@/lib/api';
import { Citations } from './Citations';

const KINDS: Record<string, string> = { marriage: 'Mariage', partnership: 'Union libre', pacs: 'PACS', other: 'Autre union' };
const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);

interface Props {
  personId: string;
  personName: string;
  onOpenPerson: (personId: string) => void;
  /** Appelé quand l'arbre a changé (enfant ajouté…). */
  onChanged: () => void;
}

export function FamilySheets({ personId, personName, onOpenPerson, onChanged }: Props) {
  const [sheets, setSheets] = useState<FamilySheet[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [edit, setEdit] = useState<{ id: string; kind: string; start_date: string; end_date: string; place: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);   // clé de la fiche où l'on ajoute un enfant
  const [childName, setChildName] = useState('');
  const [childBirth, setChildBirth] = useState('');

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([api.familySheets(personId), api.citationCounts(personId)]);
    setSheets(r.sheets ?? []);
    setCounts(c.counts?.union ?? {});
  }, [personId]);
  useEffect(() => { setSheets(null); load().catch(() => setSheets([])); }, [load]);

  const saveUnion = async () => {
    if (!edit) return;
    const res = await invoke('genealogy:union-update', { id: edit.id, patch: { kind: edit.kind, start_date: edit.start_date, end_date: edit.end_date, place: edit.place } });
    if (res?.success === false) { toast.error(res.error || 'Enregistrement impossible'); return; }
    setEdit(null); await load(); onChanged();
  };

  const addChild = async (sheet: FamilySheet) => {
    if (!childName.trim()) return;
    const res = await api.addRelative(personId, 'child', { name: childName.trim(), birth_date: childBirth.trim() || undefined, otherParentId: sheet.partner?.id });
    if (!res.success) { toast.error(res.error || 'Ajout impossible'); return; }
    toast.success(`${res.name} ajouté(e)${sheet.partner ? `, enfant de ${personName.split(' ')[0]} et ${sheet.partner.name.split(' ')[0]}` : ''}`);
    setAdding(null); setChildName(''); setChildBirth(''); await load(); onChanged();
  };

  if (sheets === null) return <p className="text-xs text-muted-foreground">Chargement…</p>;
  if (sheets.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        Aucune famille pour l'instant. Ajoutez un conjoint ou un enfant depuis l'onglet « Proches » : le couple, le mariage et les enfants apparaîtront ici.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sheets.map((s) => {
        const key = s.unionId ?? `none:${s.partner?.id ?? 'solo'}`;
        const editing = edit && s.unionId && edit.id === s.unionId;
        return (
          <section key={key} aria-label={s.partner ? `Famille avec ${s.partner.name}` : 'Enfants sans autre parent connu'} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 mb-2">
              <Heart size={13} className="text-brand-boost shrink-0" />
              <div className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{personName}</span>
                {s.partner ? <> <span className="text-muted-foreground">et</span> <button type="button" className="font-medium hover:underline" onClick={() => onOpenPerson(s.partner!.id)}>{s.partner.name}</button></>
                  : <span className="text-muted-foreground"> · autre parent inconnu</span>}
              </div>
              {s.unionId && !editing && (
                <Button variant="ghost" size="icon" className="h-7 w-7" title="Modifier l'union" aria-label="Modifier l'union"
                  onClick={() => setEdit({ id: s.unionId!, kind: s.kind ?? 'marriage', start_date: s.start_date ?? '', end_date: s.end_date ?? '', place: s.place ?? '' })}><Pencil size={12} /></Button>
              )}
            </div>

            {editing && edit ? (
              <div className="space-y-1.5 mb-3">
                <select className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })} aria-label="Type d'union">
                  {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <div className="flex gap-1.5">
                  <Input className="h-8 text-sm" value={edit.start_date} onChange={(e) => setEdit({ ...edit, start_date: e.target.value })} placeholder="Date : 18 juin 1985, vers 1950…" aria-label="Date de l'union" />
                  <Input className="h-8 text-sm" value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })} placeholder="Lieu" aria-label="Lieu de l'union" />
                </div>
                <Input className="h-8 text-sm" value={edit.end_date} onChange={(e) => setEdit({ ...edit, end_date: e.target.value })} placeholder="Fin de l'union (divorce, séparation…), facultatif" aria-label="Fin de l'union" />
                <div className="flex gap-1 justify-end">
                  <Button variant="ghost" size="sm" onClick={() => setEdit(null)}><X size={12} />Annuler</Button>
                  <Button size="sm" onClick={saveUnion}><Check size={12} />Enregistrer</Button>
                </div>
              </div>
            ) : s.unionId && (
              <p className="text-xs text-muted-foreground mb-2">
                {KINDS[s.kind ?? 'marriage'] ?? s.kind}{s.start_date ? ` · ${s.start_date}` : ' · date inconnue'}{s.place ? ` · ${s.place}` : ''}{s.end_date ? ` · fin : ${s.end_date}` : ''}
              </p>
            )}
            {s.unionId && <Citations targetType="union" targetId={s.unionId} label="Sources de l'union" count={counts[s.unionId]} onChanged={load} />}

            <div className="mt-3">
              <div className="eyebrow mb-1.5">Enfants · {s.children.length}</div>
              {s.children.length === 0 ? <p className="text-xs text-muted-foreground italic">Aucun enfant enregistré.</p> : (
                <ul className="space-y-1">
                  {s.children.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => onOpenPerson(c.id)} className="w-full flex justify-between gap-2 text-sm rounded-md px-2 py-1 hover:bg-muted text-left">
                        <span className="truncate">{c.name}</span>
                        <span className="text-xs text-muted-foreground shrink-0">{c.birth_date ? `✦ ${c.birth_date}` : ''}{c.death_date ? ` † ${c.death_date}` : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {adding === key ? (
                <form className="mt-2 space-y-1.5" onSubmit={(e) => { e.preventDefault(); addChild(s); }}>
                  <Input autoFocus className="h-8 text-sm" value={childName} onChange={(e) => setChildName(e.target.value)} placeholder="Prénom et nom de l'enfant" aria-label="Nom de l'enfant" />
                  <Input className="h-8 text-sm" value={childBirth} onChange={(e) => setChildBirth(e.target.value)} placeholder="Naissance (facultatif)" aria-label="Naissance de l'enfant" />
                  <div className="flex gap-1 justify-end">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(null)}>Annuler</Button>
                    <Button type="submit" size="sm" disabled={!childName.trim()}>Ajouter l'enfant</Button>
                  </div>
                </form>
              ) : (
                <Button variant="ghost" size="sm" className="mt-1 h-7 gap-1 text-xs" onClick={() => { setAdding(key); setChildName(''); setChildBirth(''); }}>
                  <UserPlus size={12} />Ajouter un enfant{s.partner ? ` de ce couple` : ''}
                </Button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
