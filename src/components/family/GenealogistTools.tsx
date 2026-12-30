// Outils de généalogiste : témoins d'un événement, rubriques personnelles, journal des recherches, rechercher / remplacer.

import { NBSP, LOCALE, tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ClipboardList, Plus, Replace, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { PrivateToggle } from './Private';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const ROLES = [tr("témoin"), tr("parrain"), tr("marraine"), tr("conjoint"), tr("père"), tr("mère"), tr("fils"), tr("fille"), tr("frère"), tr("sœur"), tr("déclarant"), tr("autre")];

// ─── Témoins et personnes liées à un événement ──────────────────────────────
export function EventPeople({ eventId, ownerId, count, onChanged, defaultOpen = false }: { defaultOpen?: boolean; eventId: string; ownerId: string; count: number; onChanged: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const [people, setPeople] = useState<{ person_id: string; name: string; role: string }[]>([]);
  const [all, setAll] = useState<{ id: string; name: string }[]>([]);
  const [pick, setPick] = useState('');
  const [role, setRole] = useState(tr("témoin"));

  const load = useCallback(async () => {
    const [r, list] = await Promise.all([invoke('genealogy:event-people', eventId), api.listPersons()]);
    setPeople(r?.people ?? []);
    setAll((list ?? []).map((p: any) => ({ id: p.id, name: p.name })));
  }, [eventId]);
  useEffect(() => { if (open) load().catch(() => {}); }, [open, load]);

  const choices = useMemo(() => all.filter((p) => p.id !== ownerId && !people.some((x) => x.person_id === p.id)), [all, people, ownerId]);
  const add = async () => {
    if (!pick) return;
    const r = await invoke('genealogy:event-person-add', { eventId, personId: pick, role });
    if (!r?.success) { toast.error(r?.error || tr("Ajout impossible")); return; }
    setPick(''); await load(); onChanged();
  };
  const remove = async (personId: string) => { await invoke('genealogy:event-person-remove', { eventId, personId }); await load(); onChanged(); };
  const n = open ? people.length : count;

  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <Users size={11} className={n > 0 ? 'text-brand' : ''} />{tr("Témoins et personnes liées{0}", n > 0 ? ` (${n})` : '')}
      </button>
      {open && (
        <div className="mt-1.5 rounded-lg border border-border p-2 space-y-2 bg-muted/20">
          {people.length === 0 && <p className="text-[11px] text-muted-foreground">{tr("Personne d'autre. Ajoutez les témoins d'un mariage, le parrain d'un baptême, les membres du foyer d'un recensement : l'événement apparaîtra aussi dans leur fiche.")}</p>}
          <ul className="space-y-1">
            {people.map((p) => (
              <li key={p.person_id} className="text-xs flex items-center justify-between gap-2">
                <span><span className="font-medium">{p.name}</span> <span className="text-muted-foreground">· {tr(p.role)}</span></span>
                <button type="button" className="text-muted-foreground hover:text-destructive" aria-label={tr("Retirer {0}", p.name)} onClick={() => remove(p.person_id)}><X size={12} /></button>
              </li>
            ))}
          </ul>
          <form className="flex gap-1.5 flex-wrap" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <select className="h-8 flex-1 min-w-[140px] rounded-md border border-input bg-background px-2 text-xs" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={tr("Personne à lier")}>
              <option value="">{tr("Choisir une personne…")}</option>
              {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className="h-8 w-28 rounded-md border border-input bg-background px-2 text-xs" list="pw-roles" value={role} onChange={(e) => setRole(e.target.value)} aria-label={tr("Rôle")} />
            <datalist id="pw-roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist>
            <Button type="submit" size="sm" className="h-8 gap-1 text-xs" disabled={!pick}><Plus size={12} />{tr("Ajouter")}</Button>
          </form>
        </div>
      )}
    </div>
  );
}

// ─── Rubriques personnelles ──────────────────────────────────────────────────
export function CustomFields({ personId }: { personId: string }) {
  const [fields, setFields] = useState<{ id: string; label: string; value: string; private: number }[]>([]);
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const load = useCallback(async () => { const r = await invoke('genealogy:custom-list', personId); setFields(r?.fields ?? []); }, [personId]);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const add = async () => {
    const r = await invoke('genealogy:custom-save', { personId, field: { label, value } });
    if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return; }
    setLabel(''); setValue(''); load();
  };
  return (
    <div>
      {fields.length === 0 && <p className="text-xs text-muted-foreground mb-2">{tr("Ce que les champs habituels ne prévoient pas : numéro de matricule, surnom au village, signe particulier…")}</p>}
      <ul className="space-y-1 mb-2">
        {fields.map((f) => (
          <li key={f.id} className="text-sm flex items-start justify-between gap-2">
            <span><span className="text-muted-foreground">{f.label}{NBSP}: </span>{f.value}</span>
            <span className="flex gap-1.5 shrink-0 items-center"><PrivateToggle on={!!f.private} what={f.label} onChange={(v) => invoke('genealogy:custom-save', { personId, field: { id: f.id, label: f.label, value: f.value, private: v } }).then(load)} />
            <button type="button" className="text-muted-foreground hover:text-destructive shrink-0" aria-label={tr("Supprimer la rubrique {0}", f.label)} onClick={() => invoke('genealogy:custom-delete', f.id).then(load)}><Trash2 size={13} /></button></span>
          </li>
        ))}
      </ul>
      <form className="flex gap-1.5 flex-wrap" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Input className="h-8 text-sm w-40" placeholder={tr("Rubrique")} value={label} onChange={(e) => setLabel(e.target.value)} aria-label={tr("Nom de la rubrique")} />
        <Input className="h-8 text-sm flex-1 min-w-[120px]" placeholder={tr("Valeur")} value={value} onChange={(e) => setValue(e.target.value)} aria-label={tr("Valeur de la rubrique")} />
        <Button type="submit" size="sm" variant="outline" className="h-8 px-2" disabled={!label.trim() || !value.trim()} title={tr("Ajouter")}><Plus size={14} /></Button>
      </form>
    </div>
  );
}

// ─── Journal des recherches ──────────────────────────────────────────────────
interface Item { id: string; person_id: string | null; person_name: string | null; text: string; status: 'todo' | 'done'; created_at: number }

function ResearchList({ personId, onOpenPerson, compact }: { personId?: string; onOpenPerson?: (id: string) => void; compact?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  const load = useCallback(async () => { const r = await invoke('research:list', { personId: personId ?? null }); setItems(r?.items ?? []); }, [personId]);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const add = async () => {
    const r = await invoke('research:add', { personId: personId ?? null, text });
    if (!r?.success) { toast.error(r?.error || tr("Ajout impossible")); return; }
    setText(''); load();
  };
  const toggle = async (it: Item) => { await invoke('research:update', { id: it.id, patch: { status: it.status === 'todo' ? 'done' : 'todo' } }); load(); };
  const shown = items.filter((i) => filter === 'all' || i.status === filter);
  return (
    <div>
      {!compact && (
        <div className="flex gap-1 mb-2 text-xs" role="group" aria-label={tr("Filtrer les recherches")}>
          {([['all', tr("Toutes")], ['todo', tr("À faire")], ['done', tr("Faites")]] as const).map(([k, v]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className="px-2 py-1 rounded border" style={{ borderColor: filter === k ? 'hsl(var(--brand))' : 'hsl(var(--border))', background: filter === k ? 'hsl(var(--brand) / 0.15)' : 'transparent' }}>{v}</button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="text-xs text-muted-foreground mb-2">{personId ? tr("Notez ici ce que vous cherchez pour cette personne (acte à demander, registre à consulter…) et ce que vous avez trouvé.") : tr("Aucune recherche notée pour le moment.")}</p>}
      <ul className="space-y-1 mb-2 max-h-64 overflow-auto pr-1">
        {shown.map((it) => (
          <li key={it.id} className="text-sm flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={it.status === 'done'} onChange={() => toggle(it)} aria-label={it.status === 'done' ? tr("Marquer à refaire") : tr("Marquer comme faite")} />
            <span className={`flex-1 ${it.status === 'done' ? 'line-through text-muted-foreground' : ''}`}>
              {!personId && it.person_name && <button type="button" className="font-medium hover:underline mr-1" onClick={() => it.person_id && onOpenPerson?.(it.person_id)}>{it.person_name} ·</button>}
              {it.text}
              <span className="text-[10px] text-muted-foreground ml-1.5">{new Date(it.created_at * 1000).toLocaleDateString(LOCALE)}</span>
            </span>
            <button type="button" className="text-muted-foreground hover:text-destructive" aria-label={tr("Supprimer cette recherche")} onClick={() => invoke('research:delete', it.id).then(load)}><Trash2 size={12} /></button>
          </li>
        ))}
      </ul>
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Input className="h-8 text-sm flex-1" placeholder={personId ? tr("Ex. : acte de naissance, AD21, registre 1890") : tr("Nouvelle recherche générale…")} value={text} onChange={(e) => setText(e.target.value)} aria-label={tr("Nouvelle recherche")} />
        <Button type="submit" size="sm" variant="outline" className="h-8 px-2" disabled={!text.trim()} title={tr("Ajouter")}><Plus size={14} /></Button>
      </form>
    </div>
  );
}
export const PersonResearch = ({ personId }: { personId: string }) => <ResearchList personId={personId} compact />;

export function ResearchDialog({ open, onOpenChange, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; onOpenPerson: (id: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><ClipboardList size={16} />{tr("Journal des recherches")}</DialogTitle></DialogHeader>
        <DialogDescription>{tr("Tout ce que vous cherchez, pour toutes les personnes. Cochez ce qui est fait ; ouvrez la fiche d'un clic sur son nom.")}</DialogDescription>
        {open && <ResearchList onOpenPerson={(id) => { onOpenChange(false); onOpenPerson(id); }} />}
      </DialogContent>
    </Dialog>
  );
}

// ─── Rechercher / remplacer ──────────────────────────────────────────────────
const FIELDS: [string, string][] = [['place', tr("Lieux")], ['profession', tr("Professions")], ['surname', tr("Noms de famille")], ['given', tr("Prénoms")], ['notes', tr("Notes")]];
interface Preview { matches: number; applied: number; samples: { name?: string; before: string; after: string }[] }

export function FindReplaceDialog({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  const [field, setField] = useState('place');
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !find.trim()) { setPreview(null); setError(''); return; }
    let cancelled = false;
    const t = window.setTimeout(() => {
      invoke('genealogy:find-replace', { field, find, replace, matchCase, wholeWord, dryRun: true }).then((r) => {
        if (cancelled) return;
        if (r?.success) { setPreview(r); setError(''); } else { setPreview(null); setError(r?.error || ''); }
      });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [open, field, find, replace, matchCase, wholeWord]);

  const apply = async () => {
    const r = await invoke('genealogy:find-replace', { field, find, replace, matchCase, wholeWord, dryRun: false });
    if (!r?.success) { toast.error(r?.error || tr("Remplacement impossible")); return; }
    toast.success(tr("{0} modification{1} effectuée{2}", r.applied, r.applied > 1 ? 's' : '', r.applied > 1 ? 's' : ''));
    setFind(''); setPreview(null); onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Replace size={16} />{tr("Rechercher et remplacer")}</DialogTitle></DialogHeader>
        <DialogDescription>{tr("Corrigez d'un coup une abréviation (« St » → « Saint- »), une profession ou une faute répétée. Vous voyez d'abord ce qui changerait ; rien n'est modifié avant de confirmer. Un lieu corrigé qui existe déjà est fusionné avec lui.")}</DialogDescription>
        <div className="space-y-2">
          <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={field} onChange={(e) => setField(e.target.value)} aria-label={tr("Champ à corriger")}>
            {FIELDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder={tr("Chercher…")} aria-label={tr("Texte à chercher")} />
            <Input value={replace} onChange={(e) => setReplace(e.target.value)} placeholder={tr("Remplacer par…")} aria-label={tr("Remplacer par")} />
          </div>
          <div className="flex gap-4 text-xs">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />{tr("Respecter les majuscules")}</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} />{tr("Mot entier")}</label>
          </div>
        </div>
        {error && <p className="text-sm text-amber-500" role="alert">{error}</p>}
        {preview && (
          <div className="rounded-lg border border-border p-3 space-y-2" aria-label={tr("Aperçu des changements")}>
            <p className="text-sm font-medium">{preview.matches === 0 ? tr("Aucune correspondance.") : tr("{0} élément{1} à modifier", preview.matches, preview.matches > 1 ? 's' : '')}</p>
            <ul className="space-y-0.5 max-h-40 overflow-auto text-xs">
              {preview.samples.map((s, i) => <li key={i}>{s.name && <span className="text-muted-foreground">{s.name}{NBSP}: </span>}<span className="line-through text-muted-foreground">{s.before.length > 60 ? `${s.before.slice(0, 60)}…` : s.before}</span> → <strong>{s.after.length > 60 ? `${s.after.slice(0, 60)}…` : s.after}</strong></li>)}
            </ul>
            {preview.matches > preview.samples.length && <p className="text-[11px] text-muted-foreground">{tr("… et {0} autres.", preview.matches - preview.samples.length)}</p>}
            {preview.matches > 0 && <div className="flex justify-end"><Button size="sm" className="gap-1" onClick={apply}><Check size={13} />{tr("Remplacer ({0})", preview.matches)}</Button></div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
