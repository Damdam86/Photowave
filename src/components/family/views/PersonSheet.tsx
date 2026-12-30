// La fiche en plein écran : l'identité en haut, les événements à gauche, le détail au milieu, l'acte joint à droite pour recopier en le lisant.
import { tr } from "@/lib/i18n";
import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DocumentViewer } from '@/components/DocumentViewer';
import { fatherMother } from '@/lib/generations';
import { needLabel } from '@/lib/profile';
import { EVENT_LABELS, UNION_KINDS, eventLabel } from '@/lib/eventLabels';
import type { FamilyPerson } from '../utils';
import { Citations } from '../Citations';
import { DateHint } from '../DateTools';
import { Documents } from '../Documents';
import { EventPeople } from '../GenealogistTools';
import { PersonRecords } from '../PersonRecords';
import { PlaceInput } from '../PlaceInput';
import { PrivateToggle } from '../Private';
import { Print, ProofTag, box, invoke, town, useFacts, usePortraits, years, type FactRow, type ViewProps } from './shared';

type Draft = { key: string; type: string; date: string; end: string; place: string; text: string };
const NEW = 'new', blank: Draft = { key: NEW, type: 'residence', date: '', end: '', place: '', text: '' };
const TYPES = ['baptism', 'residence', 'occupation', 'census', 'military', 'education', 'graduation', 'migration', 'emigration', 'immigration', 'burial', 'cremation', 'other'];
const titleOf = (r: FactRow) => (r.kind === 'birth' ? tr("Naissance") : r.kind === 'death' ? tr("Décès") : r.kind === 'union' ? tr("{0} avec {1}", UNION_KINDS[r.type] ?? r.type, r.partner!.name) : `${eventLabel(r.type)}${r.role ? ` (${tr(r.role)})` : ''}`);
const draftOf = (r: FactRow): Draft => ({ key: r.key, type: r.type, date: r.date, end: r.end ?? '', place: r.place, text: r.text });

const Labeled = ({ label, extra, children }: { label: string; extra?: React.ReactNode; children: React.ReactNode }) => <div className="min-w-0"><div className="mb-1 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">{label}{extra}</div>{children}</div>;

/** Champ d'identité enregistré en le quittant ; il reprend la valeur de la base quand elle change. */
function Field({ label, value, onSave, extra }: { label: string; value: string; onSave: (v: string) => void; extra?: React.ReactNode }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <Labeled label={label} extra={extra}><Input aria-label={label} className="h-9" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== value.trim()) onSave(v.trim()); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setV(value); }} /></Labeled>;
}

interface Props extends ViewProps {
  id: string; refresh: unknown; start?: string; onStarted: () => void; onOpenById: (id: string) => void; onChanged: () => Promise<void> | void;
  onDetails: (name: string, details: Partial<FamilyPerson>) => void; onPhotos: (name: string) => void; onSetRoot: (name: string) => void; onDelete: (name: string) => void;
}

export function PersonSheet({ people, focus, root, stats, idOf, onPick, onAdd, id, refresh, start, onStarted, onOpenById, onChanged, onDetails, onPhotos, onSetRoot, onDelete }: Props) {
  const p = people[focus], [facts, reload] = useFacts(id, refresh), portrait = usePortraits([focus], idOf, stats)[focus], profile = stats[focus]?.profile;
  const [father, mother] = fatherMother(p.parents, people);
  const [draft, setDraft] = useState<Draft | null>(null), [tab, setTab] = useState<'details' | 'people' | 'sources'>('details'), dateRef = useRef<HTMLInputElement>(null);
  const row = facts?.rows.find((r) => r.key === draft?.key), base = row ? draftOf(row) : blank;
  const dirty = !!draft && (['type', 'date', 'end', 'place', 'text'] as const).some((k) => draft[k] !== base[k]) && (draft.key === NEW ? !!(draft.date || draft.place || draft.text) : !!row);
  const readOnly = !!row?.role;

  const store = async (d: Draft): Promise<string | null> => {
    const r = await invoke('genealogy:fact-save', { personId: id, key: d.key === NEW ? null : d.key, patch: { type: d.type, date: d.date, place: d.place, text: d.text, ...(d.key.startsWith('union:') ? { end: d.end } : {}) } });
    if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return null; }
    return r.key;
  };
  const after = async () => { await reload(); await onChanged(); };
  // Rien n'est perdu : changer d'événement, de personne ou de vue enregistre ce qui était en cours de saisie.
  const pending = useRef<Draft | null>(null);
  pending.current = dirty && !readOnly ? draft : null;
  const saveRef = useRef({ store, onChanged });
  saveRef.current = { store, onChanged };
  useEffect(() => {
    const { store: keep } = saveRef.current;
    setDraft(null); setTab('details');
    return () => { const d = pending.current; if (d) { pending.current = null; void keep(d).then((k) => { if (k) { toast.success(tr("Modification en cours enregistrée")); void saveRef.current.onChanged(); } }); } };
  }, [id]);
  useEffect(() => {
    if (!facts || facts.person.id !== id) return;
    if (start) { const r = facts.rows.find((x) => x.key === start); setDraft(r ? draftOf(r) : blank); onStarted(); if (start === NEW) setTimeout(() => dateRef.current?.focus(), 0); return; }
    if (!draft) { const r = facts.rows.find((x) => x.proof === 'act') ?? facts.rows[0]; setDraft(r ? draftOf(r) : blank); return; }
    // La base a changé (annulation, autre écran) : le détail suit, sauf ce que l'on est en train de taper.
    if (!pending.current && draft.key !== NEW) setDraft(row ? draftOf(row) : facts.rows[0] ? draftOf(facts.rows[0]) : blank);
  }, [facts, start, id]);

  const save = async () => { if (!draft) return null; const key = await store(draft); if (!key) return null; setDraft({ ...draft, key }); pending.current = null; await after(); return key; };
  const open = async (next: Draft) => { if (pending.current && !(await save())) return; setDraft(next); setTab('details'); if (next.key === NEW) setTimeout(() => dateRef.current?.focus(), 0); };
  const saveNext = async () => { const place = draft?.place ?? ''; if (dirty && !(await save())) return; setDraft({ ...blank, place }); setTab('details'); setTimeout(() => dateRef.current?.focus(), 0); };
  const ident = async (patch: Record<string, unknown>) => { const r = await invoke('genealogy:update-person', { id, patch }); if (!r?.success) toast.error(r?.error || tr("Enregistrement impossible")); await after(); };
  const nickname = async (v: string) => {
    if (facts?.nickname) await invoke('genealogy:name-remove', facts.nickname.id);
    if (v) { const r = await invoke('genealogy:name-add', { personId: id, name: { kind: 'surnom', given: v, surname: '' } }); if (r?.success === false) toast.error(r.error); }
    await after();
  };
  const remove = async () => { if (!row || row.kind !== 'event') return; await invoke('genealogy:event-delete', row.eventId); setDraft(null); toast.success(tr("Événement supprimé (Ctrl+Z pour annuler)")); await after(); };
  /** Événement qui porte témoins et pièces de ce fait, créé au besoin (`made` : vient d'être créé). */
  const carrier = async (key: string) => { const known = facts?.rows.find((r) => r.key === key)?.eventId, r = await invoke('genealogy:fact-event', { personId: id, key }); if (!r?.success) { toast.error(r?.error || tr("Action impossible")); return null; } return { eventId: r.eventId as string, made: !known }; };
  const attach = async () => {
    const key = dirty || draft?.key === NEW ? await save() : draft?.key;
    if (!key) return;
    const c = key.startsWith('union:') ? { eventId: '', made: false } : await carrier(key);
    if (!c) return;
    const r = await invoke('documents:add', key.startsWith('union:') ? { type: 'union', id: key.slice(6) } : { type: 'event', id: c.eventId });
    if (!r?.success) { if (c.made) await invoke('genealogy:event-delete', c.eventId); if (r?.error && r.error !== 'Annulé') toast.error(r.error); }
    else if (r.refused?.length) toast.warning(tr("Fichier non joint : {0}", r.refused[0].reason));
    await after();
  };
  const prepare = async () => { if (draft && await carrier(draft.key)) await after(); };
  const secret = (field: string) => !!p.privateFields?.includes(field);
  const setSecret = (field: string, on: boolean) => { onDetails(focus, { privateFields: on ? [...(p.privateFields ?? []), field] : (p.privateFields ?? []).filter((f) => f !== field) }); };
  const [notes, setNotes] = useState(p.notes ?? '');
  useEffect(() => setNotes(p.notes ?? ''), [focus, p.notes]);

  if (!facts || !draft) return <div className="grid h-full place-items-center text-sm text-muted-foreground">{tr("Chargement…")}</div>;
  const f = facts.person, set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const parent = (x: string | undefined, kind: 'father' | 'mother', label: string) => <Labeled label={label}>{x
    ? <button type="button" onClick={() => onPick(x)} className="h-9 w-full truncate rounded-md border border-input bg-background px-3 text-left text-sm hover:border-brand" title={tr("Ouvrir la fiche de {0}", x)}>{x}<span className="text-muted-foreground">, {years(people[x]) || tr("dates inconnues")}</span></button>
    : <button type="button" disabled={!onAdd} onClick={() => onAdd?.(focus, kind)} className="h-9 w-full rounded-md border border-dashed border-border px-3 text-left text-sm text-muted-foreground hover:border-brand">{tr("+ Ajouter")}</button>}</Labeled>;
  const pages = row?.docs.map((d) => ('file' in d ? { file: d.file } : { document: d.document })) ?? [];
  const types = draft.key.startsWith('event:') && !TYPES.includes(draft.type) ? [draft.type, ...TYPES] : TYPES;
  const target = row?.kind === 'union' ? { type: 'union' as const, id: row.key.slice(6) } : row?.eventId ? { type: 'event' as const, id: row.eventId } : null;
  const tabs: [typeof tab, string][] = draft.key === NEW ? [['details', tr("Détails")]] : [['details', tr("Détails")], ['people', `${tr("Témoins")}${row?.people ? ` ${row.people}` : ''}`], ['sources', `${tr("Sources et actes")}${row && row.sources + row.docs.length ? ` ${row.sources + row.docs.length}` : ''}`]];

  return (
    <div className="flex flex-col gap-3 xl:h-full xl:min-h-0" data-testid="view-sheet">
      <section aria-label={tr("Identité")} className="flex flex-wrap items-start gap-5 rounded-xl border border-border bg-card p-4">
        <button type="button" onClick={() => onPhotos(focus)} title={tr("Voir ses photos")}><Print name={focus} src={portrait} size={116} /></button>
        <div className="grid min-w-[420px] flex-1 grid-cols-2 gap-x-4 gap-y-2.5 lg:grid-cols-[1.2fr_1.5fr_0.7fr_1.2fr]">
          <Field label={tr("Nom de naissance")} value={f.surname} onSave={(v) => ident({ surname: v })} />
          <Field label={tr("Prénoms")} value={f.given} onSave={(v) => ident({ given: v })} />
          <Labeled label={tr("Sexe")}><select aria-label={tr("Sexe")} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={f.gender ?? ''} onChange={(e) => ident({ gender: e.target.value || null })}><option value="">{tr("Inconnu")}</option><option value="M">{tr("Homme")}</option><option value="F">{tr("Femme")}</option></select></Labeled>
          <Field label={tr("Surnom")} value={facts.nickname ? [facts.nickname.given, facts.nickname.surname].filter(Boolean).join(' ') : ''} onSave={nickname} />
          <Field label={tr("Profession")} value={f.profession} onSave={(v) => ident({ profession: v })} extra={!p.private && <PrivateToggle on={secret('profession')} what={tr("Profession")} onChange={(on) => setSecret('profession', on)} />} />
          {parent(father, 'father', tr("Père"))}
          <Labeled label={tr("Sosa")}><div className="flex h-9 items-center rounded-md border border-border px-3 font-mono text-sm text-muted-foreground">{p.sosaTafel ?? '—'}</div></Labeled>
          {parent(mother, 'mother', tr("Mère"))}
        </div>
        <div className="flex w-56 flex-col gap-1 border-l border-border pl-5">
          <div className="flex items-start justify-between"><span className="eyebrow">{tr("Fiche complète à")}</span>
            <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={tr("Autres actions sur la fiche")} className="-mr-1 -mt-1 grid h-7 w-7 place-items-center rounded hover:bg-muted"><MoreHorizontal size={16} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem onSelect={() => void ident(p.isAlive ? { living: false } : { living: true, death_date: null, death_place: null })}>{p.isAlive ? tr("Cette personne est décédée") : tr("Cette personne est vivante")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDetails(focus, { private: !p.private })}>{p.private ? tr("Rendre la fiche visible dans les exports") : tr("Rendre toute la fiche privée")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDetails(focus, { researchDone: !p.researchDone })}>{p.researchDone ? tr("Reprendre les recherches") : tr("Marquer les recherches comme terminées")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDetails(focus, { deadEnd: !p.deadEnd })}>{p.deadEnd ? tr("Rouvrir la branche") : tr("Clore la branche (pas d'ancêtres à trouver)")}</DropdownMenuItem>
                {root !== focus && <DropdownMenuItem onSelect={() => onSetRoot(focus)}>{tr("En faire la personne de départ de l'arbre")}</DropdownMenuItem>}
                <DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(focus)}>{tr("Supprimer la personne…")}</DropdownMenuItem>
              </DropdownMenuContent></DropdownMenu></div>
          <span className="text-3xl font-semibold tabular-nums">{profile?.value ?? 100} %</span>
          <p className="text-[13px] leading-snug text-muted-foreground">{profile?.missing.length ? tr("Il manque : {0}.", profile.missing.map((n) => needLabel(n).toLowerCase()).join(', ')) : tr("Rien ne manque.")}</p>
          <p className="text-xs text-muted-foreground">{[p.isAlive ? tr("Vivant(e)") : '', p.private ? tr("Fiche privée") : '', p.researchDone ? tr("Recherches terminées") : '', p.deadEnd ? tr("Branche close") : ''].filter(Boolean).join(' · ')}</p>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-[minmax(300px,1fr)_minmax(0,1.6fr)] xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(300px,1fr)_minmax(0,1.6fr)_minmax(280px,1.1fr)] xl:grid-rows-[minmax(0,1fr)]">
        <div className="space-y-3 xl:overflow-y-auto">
          <section className="rounded-xl border border-border bg-card" aria-label={tr("Événements")}>
            <div className="flex items-center justify-between px-3 py-2.5"><h3 className="eyebrow">{tr("Événements")} {facts.rows.length}</h3><button type="button" className="text-sm text-brand hover:underline" onClick={() => open(blank)}>{tr("+ Ajouter")}</button></div>
            <table className="w-full table-fixed text-sm">
              <thead className="border-b border-border text-left text-xs text-muted-foreground"><tr><th className="px-3 py-1.5 font-medium">{tr("Événement")}</th><th className="w-14 font-medium">{tr("Année")}</th><th className="w-10 font-medium">{tr("Âge")}</th><th className="w-[88px] font-medium">{tr("Preuve")}</th></tr></thead>
              <tbody>
                {facts.rows.map((r) => <tr key={r.key} aria-selected={r.key === draft.key} onClick={() => { if (r.key !== draft.key) void open(draftOf(r)); }} className={`cursor-pointer border-b border-border last:border-0 ${r.key === draft.key ? 'bg-brand/10' : 'hover:bg-muted/50'}`}>
                  <td className="px-3 py-2"><button type="button" className="block w-full truncate text-left" title={titleOf(r)}>{titleOf(r)}</button><span className="block truncate text-xs text-muted-foreground">{r.owner ? r.owner.name : town(r.place) || ' '}</span></td>
                  <td className="tabular-nums">{r.year ?? '—'}</td><td className="tabular-nums text-muted-foreground">{r.age ?? ''}</td><td><ProofTag proof={r.proof} /></td></tr>)}
                {draft.key === NEW && <tr className="bg-brand/10"><td colSpan={4} className="px-3 py-2">{tr("Nouvel événement")}</td></tr>}
              </tbody>
            </table>
          </section>
          <section className="rounded-xl border border-border bg-card p-4"><div className="mb-1.5 flex items-center gap-2"><h3 className="eyebrow">{tr("Notes")}</h3>{!p.private && <PrivateToggle on={secret('notes')} what={tr("Notes")} onChange={(on) => setSecret('notes', on)} />}</div>
            <Textarea aria-label={tr("Notes")} rows={3} value={notes} placeholder={tr("Biographie, anecdotes, sources…")} onChange={(e) => setNotes(e.target.value)} onBlur={() => { if (notes !== (p.notes ?? '')) onDetails(focus, { notes: notes || undefined }); }} /></section>
          <PersonRecords key={id} personId={id} personName={focus} rest />
        </div>

        <section className="flex min-h-0 flex-col rounded-xl border border-border bg-card p-4 xl:overflow-y-auto" aria-label={row ? titleOf(row) : tr("Nouvel événement")}>
          <div className="flex items-center gap-3"><h3 className="min-w-0 flex-1 truncate text-lg font-medium">{row ? titleOf(row) : tr("Nouvel événement")}</h3>
            {row && !row.role && !p.private && <PrivateToggle on={row.private} what={titleOf(row)} onChange={async (on) => { await invoke('genealogy:fact-save', { personId: id, key: row.key, patch: { private: on } }); await after(); }} />}
            {row?.kind === 'event' && !row.role && <button type="button" aria-label={tr("Supprimer cet événement")} title={tr("Supprimer cet événement")} className="text-muted-foreground hover:text-destructive" onClick={remove}><Trash2 size={15} /></button>}</div>
          <div role="tablist" className="mb-4 mt-2 flex gap-5 border-b border-border">
            {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 pb-2 text-sm ${tab === k ? 'border-brand font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>)}
          </div>
          {readOnly && row && tab === 'details' && <div className="space-y-2 text-sm"><p>{tr("Cet événement est noté sur la fiche de {0}.", row.owner!.name)}</p><p className="text-muted-foreground">{[row.date, row.place].filter(Boolean).join(' · ')}</p>{row.text && <p className="whitespace-pre-line">{row.text}</p>}<Button size="sm" variant="outline" onClick={() => onOpenById(row.owner!.id)}>{tr("Ouvrir la fiche de {0}", row.owner!.name)}</Button></div>}
          {!readOnly && tab === 'details' && <form className="flex flex-1 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save().then((k) => k && toast.success(tr("Enregistré"))); }}>
            <div className="grid grid-cols-2 gap-3">
              {(draft.key === NEW || row?.kind === 'event') && <Labeled label={tr("Type")}><select aria-label={tr("Type")} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={draft.type} onChange={(e) => set({ type: e.target.value })}>{types.map((t) => <option key={t} value={t}>{EVENT_LABELS[t] ?? t}</option>)}</select></Labeled>}
              {row?.kind === 'union' && <Labeled label={tr("Type")}><select aria-label={tr("Type")} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={draft.type} onChange={(e) => set({ type: e.target.value })}>{Object.entries(UNION_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Labeled>}
              <Labeled label={tr("Date")}><Input ref={dateRef} aria-label={tr("Date")} className="h-9" value={draft.date} placeholder={tr("12 juin 1950, vers 1950, 18 brumaire an VIII…")} onChange={(e) => set({ date: e.target.value })} /><DateHint text={draft.date} /></Labeled>
              <Labeled label={tr("Lieu")}><PlaceInput className="[&_input]:h-9" value={draft.place} ariaLabel={tr("Lieu")} placeholder={tr("Mâcon, Saône-et-Loire, France")} onChange={(t) => set({ place: t })} /></Labeled>
              {row?.kind === 'union' && <Labeled label={tr("Fin de l'union (divorce, séparation)")}><Input aria-label={tr("Fin de l'union (divorce, séparation)")} className="h-9" value={draft.end} onChange={(e) => set({ end: e.target.value })} /></Labeled>}
            </div>
            <Labeled label={tr("Texte de l'acte, notes")}><Textarea aria-label={tr("Texte de l'acte, notes")} className="min-h-[150px] leading-relaxed" rows={8} value={draft.text} placeholder={tr("Recopiez l'acte ici, en le lisant à droite…")} onChange={(e) => set({ text: e.target.value })} /></Labeled>
            <div className="flex flex-wrap items-center gap-2"><Button type="submit" disabled={!dirty} className="bg-brand text-white hover:bg-brand/90">{tr("Enregistrer")}</Button><Button type="button" variant="outline" onClick={saveNext}>{dirty ? tr("Enregistrer et saisir le suivant") : tr("Saisir un autre événement")}</Button>
              {dirty && <span className="text-xs text-muted-foreground">{tr("Modifié")}</span>}</div>
          </form>}
          {tab === 'people' && row && (row.eventId
            ? <EventPeople key={row.eventId} defaultOpen eventId={row.eventId} ownerId={row.owner?.id ?? id} count={row.people} onChanged={() => void after()} />
            : <div className="space-y-2 text-sm text-muted-foreground"><p>{tr("Témoins, déclarants, parrain et marraine : l'événement apparaîtra aussi sur leur fiche.")}</p><Button size="sm" variant="outline" onClick={prepare}>{tr("Ajouter des témoins")}</Button></div>)}
          {tab === 'sources' && row && <div className="space-y-3">
            {target ? <><Citations key={`c${target.id}`} defaultOpen targetType={target.type} targetId={target.id} count={row.sources} onChanged={() => void after()} />{!row.role && <Documents key={`d${target.id}:${row.docs.length}`} defaultOpen targetType={target.type} targetId={target.id} onChanged={() => void after()} title={tr("Actes et documents")} />}</>
              : <Button size="sm" variant="outline" onClick={prepare}>{tr("Citer une source pour ce fait")}</Button>}
            {row.proof === 'maybe' && <p className="text-xs text-muted-foreground">{tr("Une source est citée pour toute la fiche (« Sources de la fiche », à gauche). Citez-la ici pour dire qu'elle prouve ce fait.")}</p>}
            {row.docs.some((d) => 'file' in d) && <p className="text-xs text-muted-foreground">{tr("Les actes classés dans la page Actes apparaissent à droite.")}</p>}
          </div>}
        </section>

        <section className="flex min-h-[420px] flex-col rounded-xl border border-border bg-card p-3 lg:col-span-2 xl:col-span-1 xl:min-h-0" aria-label={tr("Acte joint")}>
          <div className="mb-2 flex items-center justify-between"><h3 className="eyebrow">{tr("Acte joint")}</h3>{!readOnly && <button type="button" onClick={attach} className="inline-flex items-center gap-1 text-sm text-brand hover:underline"><Paperclip size={13} />{pages.length ? tr("Joindre un autre fichier…") : tr("Joindre l'acte…")}</button>}</div>
          {pages.length ? <DocumentViewer sources={pages} className="min-h-0 flex-1 rounded-md" /> : <div className={`${box} grid flex-1 place-items-center border-dashed p-6 text-center text-sm text-muted-foreground`}><p>{tr("Joignez la photo ou le PDF de l'acte : vous pourrez le lire ici en remplissant les champs.")}</p></div>}
        </section>
      </div>
    </div>
  );
}
