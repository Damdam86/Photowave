// Saisie à partir d'un acte (naissance, mariage, décès) et saisie de plusieurs proches d'un coup.
// Un acte crée d'un seul geste les personnes, leurs liens, les dates et lieux, les témoins et la citation : tout ou rien.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PlaceInput } from './PlaceInput';
import type { ActDraft } from './AiActReader';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);

type ActType = 'birth' | 'marriage' | 'death';
interface Known { id: string; name: string; birth: string }
interface Slot { name: string; id: string }   // id vide : nouvelle personne

const FIELDS: Record<ActType, { key: string; label: string; main?: boolean; gender?: boolean }[]> = {
  birth: [{ key: 'child', label: tr("L'enfant"), main: true, gender: true }, { key: 'father', label: tr("Père") }, { key: 'mother', label: tr("Mère") }],
  marriage: [
    { key: 'groom', label: tr("L'époux"), main: true }, { key: 'bride', label: tr("L'épouse"), main: true },
    { key: 'groomFather', label: tr("Père de l'époux") }, { key: 'groomMother', label: tr("Mère de l'époux") },
    { key: 'brideFather', label: tr("Père de l'épouse") }, { key: 'brideMother', label: tr("Mère de l'épouse") },
  ],
  death: [{ key: 'deceased', label: tr("Le défunt"), main: true, gender: true }, { key: 'father', label: tr("Père") }, { key: 'mother', label: tr("Mère") }, { key: 'spouse', label: tr("Conjoint(e)") }],
};
const TITLES: Record<ActType, string> = { birth: tr("Acte de naissance"), marriage: tr("Acte de mariage"), death: tr("Acte de décès") };

function PersonSlot({ label, value, known, onChange }: { label: string; value: Slot; known: Known[]; onChange: (v: Slot) => void }) {
  const q = value.name.trim().toLowerCase();
  const matches = useMemo(() => (q.length < 3 ? [] : known.filter((k) => k.name.toLowerCase() === q || k.name.toLowerCase().startsWith(q)).slice(0, 6)), [q, known]);
  return (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground">{label}</label>
      <Input value={value.name} aria-label={label} className="h-8 text-sm" placeholder={tr("Prénom Nom (vide : on ne crée rien)")}
        onChange={(e) => onChange({ name: e.target.value, id: '' })} />
      {matches.length > 0 && (
        <select aria-label={tr("{0} : personne déjà dans l'arbre ?", label)} className="w-full h-7 text-xs rounded-md border border-border bg-background px-1"
          value={value.id} onChange={(e) => { const k = known.find((x) => x.id === e.target.value); onChange(k ? { name: k.name, id: k.id } : { name: value.name, id: '' }); }}>
          <option value="">{tr("Nouvelle personne")}</option>
          {matches.map((k) => <option key={k.id} value={k.id}>{tr("Déjà dans l'arbre : {0}{1}", k.name, k.birth ? ` (${k.birth})` : '')}</option>)}
        </select>
      )}
    </div>
  );
}

const spec = (s: Slot, gender?: string) => (s.id ? { id: s.id } : s.name.trim() ? { name: s.name.trim(), ...(gender ? { gender } : {}) } : null);

export function ActDialog({ open, onOpenChange, onDone, initial }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: (personId: string) => void; initial?: ActDraft | null }) {
  const [type, setType] = useState<ActType>('birth');
  const [slots, setSlots] = useState<Record<string, Slot>>({});
  const [gender, setGender] = useState('');
  const [date, setDate] = useState('');
  const [place, setPlace] = useState('');
  const [witnesses, setWitnesses] = useState('');
  const [srcTitle, setSrcTitle] = useState('');
  const [srcPage, setSrcPage] = useState('');
  const [known, setKnown] = useState<Known[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setSlots({}); setGender(''); setDate(''); setPlace(''); setWitnesses(''); setSrcTitle(''); setSrcPage(''); setError('');
    if (initial && initial.type) {                                   // brouillon issu de la lecture d'un acte : à relire avant d'enregistrer
      setType(initial.type);
      setSlots(Object.fromEntries(Object.entries(initial.slots).map(([k, v]) => [k, { name: v, id: '' }])));
      setDate(initial.date); setPlace(initial.place); setWitnesses(initial.witnesses); setSrcTitle(initial.sourceTitle ?? '');
    }
    invoke('pg:persons:list').then((l: any[]) => setKnown((l ?? []).map((p) => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(' '), birth: p.birth_date ?? '' })))).catch(() => {});
  }, [open]);
  const changeType = (t: ActType) => { setType(t); setSlots({}); setGender(''); setError(''); };

  const slot = (k: string): Slot => slots[k] ?? { name: '', id: '' };
  const submit = async () => {
    setBusy(true); setError('');
    const people: Record<string, unknown> = {};
    for (const f of FIELDS[type]) { const s = spec(slot(f.key), f.gender ? gender || undefined : undefined); if (s) people[f.key] = s; }
    const w = witnesses.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const [n, ...r] = l.split(/\s*[,;]\s*/); return { person: { name: n }, role: r.join(' ').trim() || (type === 'marriage' ? tr("témoin") : type === 'birth' ? tr("déclarant") : tr("déclarant")) };
    });
    const r = await invoke('genealogy:record-act', {
      type, date: date.trim(), place: place.trim(), people, witnesses: w,
      source: srcTitle.trim() ? { title: srcTitle.trim(), kind: 'acte', page: srcPage.trim() || undefined } : undefined,
    });
    setBusy(false);
    if (!r?.success) { setError(r?.error || tr("Enregistrement impossible")); return; }
    toast.success(tr("Acte enregistré : {0} personne{1} créée{2}{3}", r.created.length, r.created.length > 1 ? 's' : '', r.created.length > 1 ? 's' : '', r.sourceId ? tr(", source citée") : ''));
    onOpenChange(false); onDone(r.mainPersonId);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileText size={16} />{tr("Saisir un acte")}</DialogTitle>
          <DialogDescription>{tr("Recopiez l'acte une fois : personnes, liens, date, lieu, témoins et source sont créés ensemble. Si une erreur survient, rien n'est enregistré.")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1" role="tablist" aria-label={tr("Type d'acte")}>
          {(Object.keys(TITLES) as ActType[]).map((t) => (
            <button key={t} role="tab" aria-selected={type === t} type="button" onClick={() => changeType(t)}
              className={`text-xs px-3 py-1.5 rounded-md border ${type === t ? 'border-brand bg-brand/15 text-brand' : 'border-border'}`}>{TITLES[t]}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {FIELDS[type].map((f) => <PersonSlot key={f.key} label={f.label} value={slot(f.key)} known={known} onChange={(v) => setSlots((s) => ({ ...s, [f.key]: v }))} />)}
          {FIELDS[type].some((f) => f.gender) && (
            <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-gender">{tr("Sexe de la personne principale")}</label>
              <select id="act-gender" className="w-full h-8 text-sm rounded-md border border-border bg-background px-1" value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="">{tr("Non précisé")}</option><option value="F">{tr("Féminin")}</option><option value="M">{tr("Masculin")}</option>
              </select></div>
          )}
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-date">{tr("Date de l'acte")}</label><Input id="act-date" className="h-8 text-sm" value={date} onChange={(e) => setDate(e.target.value)} placeholder={tr("12 juin 1890, 3 prairial an XI…")} /></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-place">{tr("Lieu")}</label><PlaceInput id="act-place" ariaLabel={tr("Lieu")} value={place} onChange={setPlace} /></div>
        </div>
        <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-wit">{tr("Témoins et déclarants (un par ligne : « Nom, rôle »)")}</label>
          <Textarea id="act-wit" rows={2} value={witnesses} onChange={(e) => setWitnesses(e.target.value)} placeholder={tr("Pierre Voisin, déclarant\nPaul Martin, témoin")} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-src">{tr("Source (registre)")}</label><Input id="act-src" className="h-8 text-sm" value={srcTitle} onChange={(e) => setSrcTitle(e.target.value)} placeholder={tr("Naissances, Mâcon, 1890")} /></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="act-page">{tr("Page ou numéro d'acte")}</label><Input id="act-page" className="h-8 text-sm" value={srcPage} onChange={(e) => setSrcPage(e.target.value)} placeholder={tr("acte n° 214")} /></div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Annuler")}</Button><Button onClick={submit} disabled={busy}>{tr("Enregistrer l'acte")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const BULK_KINDS: { id: string; label: string }[] = [
  { id: 'child', label: tr("Enfants") }, { id: 'sibling', label: tr("Frères et sœurs") }, { id: 'spouse', label: tr("Conjoints") }, { id: 'father', label: tr("Père") }, { id: 'mother', label: tr("Mère") },
];

export function BulkAddDialog({ open, onOpenChange, personId, personName, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; personId: string; personName: string; onDone: () => void }) {
  const [kind, setKind] = useState('child');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setText(''); setError(''); setKind('child'); } }, [open]);
  const n = text.split(/\r?\n/).filter((l) => l.trim()).length;
  const submit = async () => {
    setBusy(true); setError('');
    const r = await invoke('genealogy:bulk-add', { personId, kind, text });
    setBusy(false);
    if (!r?.success) { setError(r?.error || tr("Ajout impossible")); return; }
    toast.success(tr("{0} personne{1} ajoutée{2}", r.people.length, r.people.length > 1 ? 's' : '', r.people.length > 1 ? 's' : ''));
    onOpenChange(false); onDone();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users size={16} />{tr("Ajouter plusieurs proches à {0}", personName)}</DialogTitle>
          <DialogDescription>{tr("Une personne par ligne : « Prénom Nom », « Prénom Nom, 1952 » ou « Prénom Nom (12 juin 1952) ». 40 au plus à la fois.")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 flex-wrap" role="tablist" aria-label={tr("Type de proche")}>
          {BULK_KINDS.map((k) => (
            <button key={k.id} role="tab" aria-selected={kind === k.id} type="button" onClick={() => setKind(k.id)}
              className={`text-xs px-2.5 py-1 rounded-full border ${kind === k.id ? 'border-brand bg-brand/15 text-brand' : 'border-border'}`}>{k.label}</button>
          ))}
        </div>
        <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label={tr("Liste des proches")} placeholder={tr("Marie Dupont, 1950\nPaul Dupont (12 juin 1952)\nLouise Dupont")} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Annuler")}</Button><Button onClick={submit} disabled={busy || n === 0}>{tr("Ajouter {0}", n > 0 ? n : '')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Recensement d'un foyer : toute la feuille en une seule saisie ───────────────────────────────────────────
const CENSUS_REL = [['head', tr("Chef de ménage")], ['spouse', tr("Conjoint(e)")], ['child', tr("Enfant")], ['other', tr("Autre")]] as const;
interface CensusRow { name: string; relation: string; age: string; occupation: string }
const emptyRow = (relation = 'child'): CensusRow => ({ name: '', relation, age: '', occupation: '' });

export function CensusDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: (headId: string) => void }) {
  const [year, setYear] = useState('');
  const [place, setPlace] = useState('');
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<CensusRow[]>([emptyRow('head'), emptyRow('spouse'), emptyRow(), emptyRow()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setYear(''); setPlace(''); setSource(''); setRows([emptyRow('head'), emptyRow('spouse'), emptyRow(), emptyRow()]); setError(''); } }, [open]);
  const set = (i: number, patch: Partial<CensusRow>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const filled = rows.filter((r) => r.name.trim());
  const submit = async () => {
    setBusy(true); setError('');
    const r = await invoke('genealogy:record-census', {
      year: Number(year), place, source: source.trim() ? { title: source.trim() } : undefined,
      rows: filled.map((x) => ({ name: x.name.trim(), relation: x.relation, age: x.age === '' ? null : Number(x.age), occupation: x.occupation.trim() || undefined })),
    });
    setBusy(false);
    if (!r?.success) { setError(r?.error || tr("Enregistrement impossible")); return; }
    toast.success(tr("Foyer enregistré : {0} nouvelle{1} personne{2}{3}", r.created.length, r.created.length > 1 ? 's' : '', r.created.length > 1 ? 's' : '', r.reused.length ? tr(", {0} déjà présente{1} ({2})", r.reused.length, r.reused.length > 1 ? 's' : '', r.reused.join(', ')) : ''));
    onOpenChange(false); onDone(r.headId);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users size={16} />{tr("Recensement d'un foyer")}</DialogTitle>
          <DialogDescription>{tr("Saisissez toute la feuille d'un coup : les personnes, leurs liens avec le chef de ménage, la profession et l'âge (la naissance est estimée « vers … »). Une personne déjà présente de même nom et de naissance voisine est réutilisée, et le bilan vous le dit.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[6rem_1fr_1fr] gap-2">
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="cen-year">{tr("Année")}</label><Input id="cen-year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} placeholder="1901" /></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="cen-place">{tr("Lieu")}</label><PlaceInput id="cen-place" ariaLabel={tr("Lieu du recensement")} value={place} onChange={setPlace} /></div>
          <div className="space-y-1"><label className="text-xs text-muted-foreground" htmlFor="cen-src">{tr("Source (facultatif)")}</label><Input id="cen-src" value={source} onChange={(e) => setSource(e.target.value)} placeholder={tr("Recensement de Lyon 1901, AD du Rhône")} /></div>
        </div>
        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1" role="group" aria-label={tr("Personnes du foyer")}>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_11rem_4.5rem_1fr] gap-2">
              <Input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder={tr("Prénom Nom")} aria-label={tr("Nom, ligne {0}", i + 1)} className="h-8 text-sm" />
              <select value={r.relation} onChange={(e) => set(i, { relation: e.target.value })} aria-label={tr("Lien, ligne {0}", i + 1)} className="h-8 text-sm rounded-md border border-input bg-background px-2">
                {CENSUS_REL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <Input value={r.age} inputMode="numeric" onChange={(e) => set(i, { age: e.target.value })} placeholder={tr("Âge")} aria-label={tr("Âge, ligne {0}", i + 1)} className="h-8 text-sm" />
              <Input value={r.occupation} onChange={(e) => set(i, { occupation: e.target.value })} placeholder={tr("Profession")} aria-label={tr("Profession, ligne {0}", i + 1)} className="h-8 text-sm" />
            </div>
          ))}
        </div>
        <div><Button type="button" variant="ghost" size="sm" disabled={rows.length >= 40} onClick={() => setRows((rs) => [...rs, emptyRow()])}>{tr("+ Ajouter une ligne")}</Button></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Annuler")}</Button><Button onClick={submit} disabled={busy || filled.length === 0 || !year.trim()}>{tr("Enregistrer le foyer ({0})", filled.length)}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
