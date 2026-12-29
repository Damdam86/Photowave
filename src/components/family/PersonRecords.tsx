// Fiche détaillée d'une personne (application de bureau) : autres noms, événements de vie, unions.
// Les données vivent dans la base SQLite ; les dates acceptent « vers 1950 », « juin 1975 », « entre 1940 et 1945 »…

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Trash2, Plus, Check, X, UserRound, CalendarClock, Heart, Images, BookMarked, ClipboardList, ListPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Fold } from './Fold';
import { Citations } from './Citations';
import { CustomFields, EventPeople, PersonResearch } from './GenealogistTools';
import { Documents } from './Documents';
import { PlaceInput } from './PlaceInput';
import { PrivateToggle } from './Private';

type NameRow = { id: string; kind: string; given: string | null; surname: string | null };
type EventRow = { id: string; person_id: string; event_type: string; event_date: string | null; place_label: string | null; description: string | null; private: number; role: string | null; owner_name: string; participants: number };
type UnionRow = { id: string; kind: string; start_date: string | null; end_date: string | null; place: string | null; private: number; partner_name: string };

const NAME_KINDS = [tr("naissance"), tr("mariage"), 'alias', tr("surnom"), tr("religieux")];
const EVENT_TYPES = ['baptism', 'marriage', 'residence', 'occupation', 'military', 'migration', 'education', 'burial', 'other'];
const EVENT_LABELS: Record<string, string> = {
  birth: tr("Naissance"), death: tr("Décès"), baptism: tr("Baptême"), christening: tr("Baptême"), marriage: tr("Mariage"), residence: tr("Résidence"),
  occupation: tr("Profession"), military: tr("Service militaire"), migration: tr("Migration"), emigration: tr("Émigration"), immigration: tr("Immigration"),
  education: tr("Études"), burial: tr("Inhumation"), cremation: tr("Crémation"), other: tr("Autre"), census: tr("Recensement"), graduation: tr("Diplôme"),
  'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès"),
};
const UNION_KINDS: Record<string, string> = { marriage: tr("Mariage"), partnership: tr("Union libre"), pacs: 'PACS', other: tr("Autre") };
const labelOf = (t: string) => EVENT_LABELS[t] ?? t;

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);

export function PersonRecords({ personId, personName }: { personId: string; personName: string }) {
  const [names, setNames] = useState<NameRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [unions, setUnions] = useState<UnionRow[]>([]);
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>({});
  const [citeCounts, setCiteCounts] = useState<{ person: number; event: Record<string, number> }>({ person: 0, event: {} });
  const [docCounts, setDocCounts] = useState<{ person: number; event: Record<string, number> }>({ person: 0, event: {} });
  const [more, setMore] = useState({ fields: 0, research: 0 });
  const navigate = useNavigate();

  const reload = useCallback(async () => {
    const [n, e, u, c, cc] = await Promise.all([
      invoke('genealogy:names-list', personId), invoke('genealogy:events-list', personId), invoke('genealogy:unions-list', personId),
      invoke('genealogy:event-counts', personId), invoke('citations:counts', personId),
    ]);
    invoke('documents:counts', personId).then((d) => setDocCounts({ person: d?.counts?.person ?? 0, event: d?.counts?.event ?? {} })).catch(() => {});
    Promise.all([invoke('genealogy:custom-list', personId), invoke('research:list', { personId })]).then(([f, l]) => setMore({ fields: f?.fields?.length ?? 0, research: l?.items?.length ?? 0 })).catch(() => {});
    setCiteCounts({ person: cc?.counts?.person ?? 0, event: cc?.counts?.event ?? {} });
    setPhotoCounts(c?.counts ?? {});
    setNames(Array.isArray(n) ? n : []); setEvents(Array.isArray(e) ? e : []); setUnions(Array.isArray(u) ? u : []);
  }, [personId]);

  useEffect(() => { reload().catch(() => {}); }, [reload]);

  const run = async (channel: string, payload: unknown, ok?: string) => {
    const res = await invoke(channel, payload);
    if (res?.success === false) { toast.error(res.error || tr("Action impossible")); return false; }
    if (ok) toast.success(ok);
    await reload();
    return true;
  };

  // ── Autres noms ──
  const [nameForm, setNameForm] = useState({ kind: tr("naissance"), given: '', surname: '' });
  const addName = async () => {
    if (!nameForm.given.trim() && !nameForm.surname.trim()) return;
    if (await run('genealogy:name-add', { personId, name: nameForm })) setNameForm({ ...nameForm, given: '', surname: '' });
  };

  // ── Événements ──
  const emptyEvent = { id: '', event_type: 'residence', event_date: '', place_label: '', description: '' };
  const [ev, setEv] = useState(emptyEvent);
  const saveEvent = async () => {
    const patch = { event_type: ev.event_type, event_date: ev.event_date, place_label: ev.place_label, description: ev.description };
    if (await run('genealogy:event-save', ev.id ? { id: ev.id, patch } : { personId, patch })) setEv(emptyEvent);
  };

  // ── Unions ──
  const [editUnion, setEditUnion] = useState<(UnionRow & { _k?: string }) | null>(null);
  const saveUnion = async () => {
    if (!editUnion) return;
    const { id, kind, start_date, end_date, place } = editUnion;
    if (await run('genealogy:union-update', { id, patch: { kind, start_date, end_date, place } }, tr("Union enregistrée"))) setEditUnion(null);
  };

  const small = 'h-8 text-sm';
  return (
    <div className="space-y-3" data-testid="person-records" aria-label={tr("Fiche détaillée de {0}", personName)}>
      <Fold id="evenements" count={events.length} open={events.length > 0} icon={<CalendarClock size={13} />} title={tr("Événements de vie")}>
        {events.length === 0 && <p className="text-xs text-muted-foreground mb-2">{tr("Baptême, résidence, métier, service militaire…")}</p>}
        <ul className="space-y-1.5 mb-3">
          {events.map((e) => (
            <li key={e.id} className="text-sm flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-medium">{labelOf(e.event_type)}</span>
                {e.role && <span className="ml-1.5 rounded bg-brand/15 text-brand px-1.5 py-0.5 text-[10px]">{tr("{0} · chez {1}", tr(e.role), e.owner_name)}</span>}
                {e.event_date && <span className="text-muted-foreground"> · {e.event_date}</span>}
                {e.place_label && <span className="text-muted-foreground"> · {e.place_label}</span>}
                {e.description && <p className="text-xs text-muted-foreground whitespace-pre-line">{e.description}</p>}
                <Citations targetType="event" targetId={e.id} count={citeCounts.event[e.id] ?? 0} onChanged={reload} />
                {!e.role && <Documents targetType="event" targetId={e.id} count={docCounts.event[e.id] ?? 0} onChanged={reload} />}
                {!e.role && <EventPeople eventId={e.id} ownerId={e.person_id} count={e.participants} onChanged={reload} />}
              </div>
              <div className="flex gap-1.5 shrink-0 items-center">
                {(photoCounts[e.id] ?? 0) > 0 && (
                  <button className="flex items-center gap-1 text-xs text-brand hover:underline" title={tr("Voir les photos de cet événement")}
                          onClick={() => navigate(`/library?event=${e.id}`)}><Images size={12} />{photoCounts[e.id]}</button>
                )}
                {e.role ? (
                  <button className="text-muted-foreground hover:text-destructive" title={tr("Me retirer de cet événement")} aria-label={tr("Retirer cette personne de l'événement")}
                          onClick={() => run('genealogy:event-person-remove', { eventId: e.id, personId })}><X size={13} /></button>
                ) : (<>
                <PrivateToggle on={!!e.private} what={labelOf(e.event_type)} onChange={(v) => run('genealogy:event-save', { id: e.id, patch: { private: v } })} />
                <button className="text-muted-foreground hover:text-foreground" title={tr("Modifier")}
                        onClick={() => setEv({ id: e.id, event_type: e.event_type, event_date: e.event_date ?? '', place_label: e.place_label ?? '', description: e.description ?? '' })}><Pencil size={13} /></button>
                <button className="text-muted-foreground hover:text-destructive" title={tr("Supprimer")}
                        onClick={() => run('genealogy:event-delete', e.id)}><Trash2 size={13} /></button>
                </>)}
              </div>
            </li>
          ))}
        </ul>
        <div className="space-y-1.5">
          <div className="flex gap-1.5">
            <Input className={`${small} w-36`} list="pw-event-types" value={ev.event_type} placeholder={tr("Type")}
                   onChange={(e) => setEv({ ...ev, event_type: e.target.value })} />
            <datalist id="pw-event-types">{EVENT_TYPES.map((t) => <option key={t} value={t}>{labelOf(t)}</option>)}</datalist>
            <Input className={small} value={ev.event_date} placeholder={tr("Date (ex. vers 1950)")} onChange={(e) => setEv({ ...ev, event_date: e.target.value })} />
          </div>
          <div className="flex gap-1.5">
            <PlaceInput value={ev.place_label} placeholder={tr("Lieu")} onChange={(t) => setEv((o) => ({ ...o, place_label: t }))} />
            <Input className={small} value={ev.description} placeholder={tr("Détail")} onChange={(e) => setEv({ ...ev, description: e.target.value })} />
            <Button size="sm" variant="outline" className="h-8 px-2" onClick={saveEvent} title={ev.id ? tr("Enregistrer") : tr("Ajouter")}>
              {ev.id ? <Check size={14} /> : <Plus size={14} />}
            </Button>
            {ev.id && <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => setEv(emptyEvent)} title={tr("Annuler")}><X size={14} /></Button>}
          </div>
        </div>
      </Fold>

      <Fold id="unions" count={unions.length} open={unions.length > 0} icon={<Heart size={13} />} title={tr("Unions")}>
        {unions.length === 0 && <p className="text-xs text-muted-foreground">{tr("Aucune union. Ajoutez une relation « conjoint(e) » depuis l'arbre.")}</p>}
        <ul className="space-y-2">
          {unions.map((u) => (editUnion?.id === u.id ? (
            <li key={u.id} className="space-y-1.5 text-sm">
              <div className="font-medium">{tr("avec {0}", u.partner_name)}</div>
              <div className="flex gap-1.5">
                <select value={editUnion.kind} onChange={(e) => setEditUnion({ ...editUnion, kind: e.target.value })}
                        className="h-8 rounded-md border border-input bg-background px-2 text-sm">
                  {Object.entries(UNION_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <Input className={small} placeholder={tr("Début (ex. 1975)")} value={editUnion.start_date ?? ''} onChange={(e) => setEditUnion({ ...editUnion, start_date: e.target.value })} />
                <Input className={small} placeholder={tr("Fin (divorce, décès…)")} value={editUnion.end_date ?? ''} onChange={(e) => setEditUnion({ ...editUnion, end_date: e.target.value })} />
              </div>
              <div className="flex gap-1.5">
                <PlaceInput placeholder={tr("Lieu")} value={editUnion.place ?? ''} onChange={(t) => setEditUnion((o) => (o ? { ...o, place: t } : o))} />
                <Button size="sm" variant="outline" className="h-8 px-2" onClick={saveUnion}><Check size={14} /></Button>
                <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => setEditUnion(null)}><X size={14} /></Button>
              </div>
            </li>
          ) : (
            <li key={u.id} className="flex items-start justify-between text-sm">
              <div>
                <span className="font-medium">{u.partner_name}</span>
                <span className="text-muted-foreground"> · {UNION_KINDS[u.kind] ?? u.kind}
                  {u.start_date && ` · ${u.start_date}`}{u.end_date && ` → ${u.end_date}`}{u.place && ` · ${u.place}`}</span>
              </div>
              <div className="flex gap-1.5 shrink-0 items-center">
                <PrivateToggle on={!!u.private} what={tr("union avec {0}", u.partner_name)} onChange={(v) => run('genealogy:union-update', { id: u.id, patch: { private: v } })} />
                <button className="text-muted-foreground hover:text-foreground" title={tr("Modifier")} onClick={() => setEditUnion(u)}><Pencil size={13} /></button>
              </div>
            </li>
          )))}
        </ul>
      </Fold>
      <Fold id="noms" count={names.length} open={names.length > 0} icon={<UserRound size={13} />} title={tr("Autres noms")}>
        {names.length === 0 && <p className="text-xs text-muted-foreground mb-2">{tr("Nom de naissance, nom d'épouse, surnom…")}</p>}
        <ul className="space-y-1 mb-2">
          {names.map((n) => (
            <li key={n.id} className="flex items-center justify-between text-sm">
              <span><span className="text-muted-foreground text-xs mr-2">{tr(n.kind ?? "")}</span>{[n.given, n.surname].filter(Boolean).join(' ')}</span>
              <button className="text-muted-foreground hover:text-destructive" title={tr("Supprimer")}
                      onClick={() => run('genealogy:name-remove', n.id)}><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
        <div className="flex gap-1.5 flex-wrap">
          <select value={nameForm.kind} onChange={(e) => setNameForm({ ...nameForm, kind: e.target.value })}
                  className="h-8 rounded-md border border-input bg-background px-2 text-sm">
            {NAME_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <Input className={`${small} w-28`} placeholder={tr("Prénom")} value={nameForm.given} onChange={(e) => setNameForm({ ...nameForm, given: e.target.value })} />
          <Input className={`${small} w-28`} placeholder={tr("Nom")} value={nameForm.surname} onChange={(e) => setNameForm({ ...nameForm, surname: e.target.value })} />
          <Button size="sm" variant="outline" className="h-8 px-2" onClick={addName} title={tr("Ajouter")}><Plus size={14} /></Button>
        </div>
      </Fold>
      <Fold id="journal" count={more.research} open={more.research > 0} icon={<ClipboardList size={13} />} title={tr("Journal de recherches")}>
        <PersonResearch personId={personId} />
      </Fold>
      <Fold id="rubriques" count={more.fields} open={more.fields > 0} icon={<ListPlus size={13} />} title={tr("Rubriques personnelles")}>
        <CustomFields personId={personId} />
      </Fold>
      <Fold id="sources" count={citeCounts.person + docCounts.person} open={false} icon={<BookMarked size={13} />} title={tr("Sources de la fiche")}>
        <p className="text-xs text-muted-foreground mb-1">{tr("D'où viennent les informations sur {0} (naissance, décès, filiation…) ?", personName.split(' ')[0])}</p>
        <Citations targetType="person" targetId={personId} label={tr("Sources")} count={citeCounts.person} onChanged={reload} />
        <Documents targetType="person" targetId={personId} count={docCounts.person} onChanged={reload} title={tr("Actes et documents")} />
      </Fold>
    </div>
  );
}
