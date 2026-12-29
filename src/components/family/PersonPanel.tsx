// PersonPanel — right-hand detail panel for the focused person.

import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import {
  Film, Crown, Link2, MoreHorizontal, ChevronDown, Users, Pencil, Trash2, Images, Check, X, CalendarDays, MapPin, FileText, Heart, CheckCheck, Briefcase, UserPlus,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar } from './Avatar';
import { initialsFor, toneFor, completenessColor, fmt, type Gender } from './utils';
import { PlaceInput } from './PlaceInput';
import { api, type TimelinePhoto } from '@/lib/api';
import { PhotoThumb } from '@/components/PhotoThumb';
import { FaceEvolution } from './FaceEvolution';
import { DateHint } from './DateTools';
import { ActsToFind } from './ActsToFind';
import { SearchLinks } from './SearchLinks';
import { ExtendedFamily } from './ExtendedFamily';
import { LifeTimeline } from './LifeTimeline';
import { yearOf } from '@/lib/fuzzyDate';
import { PrivateToggle } from './Private';

export type AddKind = 'father' | 'mother' | 'spouse' | 'child' | 'sibling';
type Tab = 'identity' | 'photos' | 'life' | 'families' | 'relations';

interface PersonPanelProps {
  name: string;
  isRoot: boolean;
  generation: number;
  gender?: Gender;
  photos?: number;
  completeness: number;
  /** Ce qui est à vérifier sur cette personne, sous l'en-tête. */
  alerts?: React.ReactNode;
  parents: string[];
  children: string[];
  siblings: string[];
  spouse: string | null;
  birthDate?: string;
  deathDate?: string;
  birthYear?: number;
  deathYear?: number;
  birthPlace?: string;
  deathPlace?: string;
  notes?: string;
  isAlive?: boolean;
  profession?: string;
  researchDone?: boolean;
  deadEnd?: boolean;
  isPrivate?: boolean;
  privateFields?: string[];
  sosaTafel?: number;
  /** Identifiant de la personne (pour sa frise de photos par âge). */
  personId?: string | null;
  /** Contenu de l'onglet « Vie » (autres noms, événements, unions). */
  lifeContent?: React.ReactNode;
  /** Contenu de l'onglet « Familles » (couples, mariages, enfants communs). */
  familiesContent?: React.ReactNode;
  /** Ajoute un proche d'un seul geste (père, mère, conjoint, enfant, frère/sœur). */
  onAddRelative?: (kind: AddKind, name: string, birth?: string, existingId?: string) => Promise<boolean> | boolean | void;
  onPick: (name: string) => void;
  /** Ouvre la fiche d'une personne désignée par son identifiant (famille étendue). */
  onOpenById?: (id: string) => void;
  /** Corriger un lien : le retirer, ou l'inverser (parent ↔ enfant). `kind` est le rôle de l'autre personne par rapport à celle affichée. */
  onChangeRelation?: (action: 'remove' | 'reverse', kind: RelationKind, otherName: string) => void;
  onViewPhotos?: (name: string, year?: number) => void;
  onSetRoot?: (name: string) => void;
  onRename?: (oldName: string, newName: string) => void;
  onDelete?: (name: string) => void;
  onUpdateGender?: (name: string, gender: 'M' | 'F' | null) => void;
  onUpdateDetails?: (name: string, details: {
    birthDate?: string; deathDate?: string;
    birthPlace?: string; deathPlace?: string;
    notes?: string; isAlive?: boolean;
    profession?: string; researchDone?: boolean; deadEnd?: boolean; private?: boolean; privateFields?: string[];
    birthLat?: number; birthLon?: number;
    deathLat?: number; deathLon?: number;
  }) => void;
}

export function PersonPanel(props: PersonPanelProps) {
  const {
    name, isRoot, generation, gender, photos, completeness, alerts,
    parents, children, siblings, spouse,
    birthDate, deathDate, birthYear, deathYear, birthPlace, deathPlace, notes, isAlive,
    profession, researchDone, deadEnd, isPrivate, privateFields, sosaTafel, lifeContent, familiesContent, onAddRelative, personId,
    onPick, onOpenById, onChangeRelation, onViewPhotos, onSetRoot, onRename, onDelete, onUpdateGender, onUpdateDetails,
  } = props;

  const [isRenaming, setIsRenaming] = React.useState(false);
  const [renameValue, setRenameValue] = React.useState(name);
  const [notesValue, setNotesValue] = useState(notes || '');
  const [professionValue, setProfessionValue] = useState(profession || '');
  const [tab, setTab] = useState<Tab>('identity');
  const [evoOpen, setEvoOpen] = useState(false);
  const [photoThumbs, setPhotoThumbs] = useState<{ id: number; thumb: string | null }[]>([]);

  // Controlled date states — reset when person changes
  const [localBirthDate, setLocalBirthDate] = useState(birthDate || '');
  const [localDeathDate, setLocalDeathDate] = useState(deathDate || '');

  React.useEffect(() => { setRenameValue(name); setIsRenaming(false); }, [name]);
  React.useEffect(() => { setNotesValue(notes || ''); }, [notes]);
  React.useEffect(() => { setProfessionValue(profession || ''); }, [name, profession]);

  // Reset date fields when switching person
  useEffect(() => {
    setLocalBirthDate(birthDate || '');
    setLocalDeathDate(deathDate || '');
  }, [name, birthDate, deathDate]);

  useEffect(() => {
    let cancelled = false;
    api.listAllFiles({ filter: { people: [name] }, limit: 12 }).then(async (files) => {
      if (cancelled) return;
      const thumbs = await Promise.all(files.slice(0, 12).map(async f => ({
        id: f.id,
        thumb: await api.getThumbnail(f.id),
      })));
      if (!cancelled) setPhotoThumbs(thumbs);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [name, photos]);

  const commitRename = () => {
    const v = renameValue.trim();
    if (v && v !== name) onRename?.(name, v);
    setIsRenaming(false);
  };

  /** Cadenas d'un champ ; inutile quand toute la fiche est privée. */
  const lock = (field: string, what: string) => (isPrivate ? null : (
    <PrivateToggle on={!!privateFields?.includes(field)} what={what} onChange={(v) => onUpdateDetails?.(name, { privateFields: v ? [...(privateFields ?? []), field] : (privateFields ?? []).filter((f) => f !== field) })} />
  ));
  const saveDate = (field: 'birthDate' | 'deathDate', value: string) => {
    onUpdateDetails?.(name, { [field]: value || undefined });
  };

  const handleNotesSave = () => {
    onUpdateDetails?.(name, { notes: notesValue || undefined });
  };

  const handleProfessionSave = () => {
    onUpdateDetails?.(name, { profession: professionValue || undefined });
  };

  const toggleResearchDone = () => {
    onUpdateDetails?.(name, { researchDone: !researchDone });
  };

  const toggleLiving = () => {
    if (isAlive) {
      onUpdateDetails?.(name, { isAlive: false });
    } else {
      onUpdateDetails?.(name, { isAlive: true, deathDate: undefined, deathPlace: undefined });
      setLocalDeathDate('');
    }
  };

  const calcAge = (): number | null => {
    if (!birthDate) return null;
    const born = birthYear ?? yearOf(birthDate);
    const end = deathDate ? (deathYear ?? yearOf(deathDate)) : new Date().getFullYear();
    if (born == null || end == null) return null;
    const age = end - born;
    return age >= 0 ? age : null;
  };
  const age = calcAge();

  const cardStyle: React.CSSProperties = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignSelf: 'flex-start' }}>

      {/* Header */}
      <div style={{ ...cardStyle }}>
        <div className="flex items-center gap-3">
          <Avatar name={name} initials={initialsFor(name)} tone={toneFor(name)} size={64} complete={completeness} gender={gender} />
          <div className="flex-1 min-w-0">
            {isRenaming ? (
              <div className="flex gap-1 items-center">
                <Input value={renameValue}
                       onChange={(e) => setRenameValue(e.target.value)}
                       onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setIsRenaming(false); }}
                       className="h-8 text-sm" autoFocus />
                <Button variant="ghost" size="icon" className="h-8 w-8 text-green-500" onClick={commitRename}><Check size={13} /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setIsRenaming(false)}><X size={13} /></Button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-medium leading-snug tracking-tight">{name}</h3>
                  {isRoot && <Crown size={12} className="text-brand-accent shrink-0" />}
                  {isAlive && (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-green-500 border-green-500/30 bg-green-500/10 shrink-0">
                      {tr("Vivant(e)")}
                    </Badge>
                  )}
                  {onUpdateDetails && (
                    <Badge
                      variant="outline"
                      onClick={toggleResearchDone}
                      className={`text-[10px] px-1.5 py-0 shrink-0 cursor-pointer select-none gap-0.5 ${researchDone ? 'text-brand border-brand/30 bg-brand/10' : 'text-muted-foreground'}`}
                    >
                      <CheckCheck size={9} />
                      {researchDone ? tr("Complet") : tr("En cours")}
                    </Badge>
                  )}
                  {onUpdateDetails && (
                    <Badge
                      variant="outline"
                      onClick={() => onUpdateDetails?.(name, { deadEnd: !deadEnd })}
                      title={tr("Branche close : on sait qu'on ne trouvera pas d'ancêtres plus loin. La personne sort de la liste des ancêtres à rechercher.")}
                      className={`text-[10px] px-1.5 py-0 shrink-0 cursor-pointer select-none ${deadEnd ? 'text-amber-500 border-amber-500/40 bg-amber-500/10' : 'text-muted-foreground'}`}
                    >
                      {deadEnd ? tr("Branche close") : tr("Branche ouverte")}
                    </Badge>
                  )}
                  {onUpdateDetails && <PrivateToggle on={!!isPrivate} what={tr("toute la fiche")} onChange={(v) => onUpdateDetails(name, { private: v })} />}
                  <div className="flex gap-0.5 ml-auto">
                    {onRename && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" title={tr("Renommer")} onClick={() => setIsRenaming(true)}>
                        <Pencil size={11} />
                      </Button>
                    )}
                    {onDelete && (
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" title={tr("Supprimer")} onClick={() => onDelete(name)}>
                        <Trash2 size={11} />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                  <span>{tr("Génération {0}", generation)}</span>
                  {age !== null && (
                    <span className="font-mono text-[10px] bg-muted px-1.5 py-0.5 rounded">
                      {isAlive ? tr("{0} ans", age) : deathDate ? tr("†{0} ans", age) : tr("{0} ans", age)}
                    </span>
                  )}
                  {sosaTafel !== undefined && (
                    <span className="font-mono text-[10px] bg-muted px-1.5 py-0.5 rounded">{tr("n° Sosa {0}", sosaTafel)}</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Completeness bar */}
        <div className="mt-3">
          <div className="flex justify-between items-baseline mb-1">
            <span className="eyebrow">{tr("Profil")}</span>
            <span className="text-xs tabular-nums font-mono" style={{ color: completenessColor(completeness) }}>{completeness}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div style={{ width: `${completeness}%`, background: completenessColor(completeness), height: '100%', borderRadius: 999, transition: 'width .5s ease' }} />
          </div>
        </div>

        {/* Gender buttons */}
        <div className="mt-3">
          <div className="eyebrow mb-1.5">{tr("Genre")}</div>
          <div className="flex gap-1">
            {(['M', 'F', null] as const).map(g => (
              <button key={String(g)} onClick={() => onUpdateGender?.(name, g)}
                className="text-xs px-2.5 py-1 rounded border transition-colors"
                style={{
                  border: `1px solid ${gender === g ? 'hsl(var(--brand))' : 'hsl(var(--border))'}`,
                  background: gender === g ? 'hsl(var(--brand) / 0.15)' : 'transparent',
                  color: gender === g ? 'hsl(var(--brand))' : 'hsl(var(--muted-foreground))',
                  cursor: onUpdateGender ? 'pointer' : 'default',
                }}>
                {g === 'M' ? tr("♂ M") : g === 'F' ? tr("♀ F") : '—'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {alerts}

      {/* Onglets : une fiche courte à la fois plutôt qu'une colonne de 2 000 px */}
      <div role="tablist" aria-label={tr("Fiche de la personne")} className="grid grid-cols-5 gap-0.5 border border-border rounded-lg p-1 bg-card">
        {([['identity', tr("Identité")], ['photos', tr("Photos{0}", photos ? ` ${photos}` : '')], ['life', tr("Vie")], ['families', tr("Familles")], ['relations', tr("Proches {0}", parents.length + children.length + siblings.length + (spouse ? 1 : 0))]] as [Tab, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className="text-[11px] py-1.5 rounded-md transition-colors truncate"
            style={{ background: tab === id ? 'hsl(var(--muted))' : 'transparent', color: tab === id ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))', fontWeight: tab === id ? 600 : 400 }}>
            {label}
          </button>
        ))}
      </div>

      {/* Dates & Lieux */}
      {tab === 'identity' && onUpdateDetails && (
        <div style={{ ...cardStyle }}>
          <div className="flex items-center gap-2 mb-3">
            <CalendarDays size={13} className="text-brand" />
            <span className="eyebrow">{tr("Dates & Lieux")}</span>
          </div>

          {/* Naissance */}
          <div className="mb-3">
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="text-[11px] font-medium" style={{ color: 'hsl(var(--brand-accent))' }}>{tr("✦ Naissance")}</span>
              {lock('birth', tr("Naissance"))}
            </div>
            <div className="flex flex-col gap-1.5">
              <Input
                value={localBirthDate}
                onChange={(e) => setLocalBirthDate(e.target.value)}
                onBlur={(e) => saveDate('birthDate', e.target.value)}
                className="h-8 text-sm"
                placeholder={tr("12 juin 1950, vers 1950, 18 brumaire an VIII…")}
              />
              <PlaceInput value={birthPlace ?? ''} ariaLabel={tr("Lieu de naissance")} placeholder={tr("Lieu de naissance : Mâcon, Saône-et-Loire, France")} className="flex-1" onCommit={(t) => onUpdateDetails?.(name, { birthPlace: t })} />
            </div>
            <DateHint text={localBirthDate} />
          </div>

          {/* Décès */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">{tr("† Décès")}</span>
                {!isAlive && lock('death', tr("Décès"))}
              </div>
              <button
                onClick={toggleLiving}
                className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border transition-colors"
                style={{
                  border: `1px solid ${isAlive ? 'hsl(142 60% 50% / 0.5)' : 'hsl(var(--border))'}`,
                  background: isAlive ? 'hsl(142 60% 50% / 0.12)' : 'transparent',
                  color: isAlive ? 'hsl(142 60% 50%)' : 'hsl(var(--muted-foreground))',
                  cursor: 'pointer',
                }}
              >
                <Heart size={9} className={isAlive ? 'fill-current' : ''} />
                {tr("Vivant(e)")}
              </button>
            </div>
            {!isAlive && (
              <div className="flex flex-col gap-1.5">
                <Input
                  value={localDeathDate}
                  onChange={(e) => setLocalDeathDate(e.target.value)}
                  onBlur={(e) => saveDate('deathDate', e.target.value)}
                  className="h-8 text-sm"
                  placeholder={tr("1998, avant 2000, 4 mars 1500 julien…")}
                />
                <PlaceInput value={deathPlace ?? ''} ariaLabel={tr("Lieu de décès")} placeholder={tr("Lieu de décès")} className="flex-1" onCommit={(t) => onUpdateDetails?.(name, { deathPlace: t })} />
              </div>
            )}
            {!isAlive && <DateHint text={localDeathDate} />}
            {isAlive && (
              <div className="text-xs text-muted-foreground italic pl-1">
                {tr("Aucune date de décès — personne vivante.")}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Photos */}
      {tab === 'photos' && (
        <div style={{ ...cardStyle }}>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Images size={13} className="text-brand" />
              <span className="eyebrow">{tr("Photos au fil des années")}</span>
            </div>
            {onViewPhotos && (
              <button onClick={() => onViewPhotos(name)} className="text-[10px] text-brand hover:underline">
                {tr("Voir toutes les {0} photos →", fmt(photos))}
              </button>
            )}
          </div>
          {personId && typeof window !== 'undefined' && !!window.electronAPI && (
            <Button variant="outline" size="sm" className="w-full gap-1.5 mb-3" onClick={() => setEvoOpen(true)}>
              <Film size={13} />{tr("Voir son évolution en vidéo")}
            </Button>
          )}
          {personId && <FaceEvolution personId={personId} personName={name} open={evoOpen} onOpenChange={setEvoOpen} />}
          <AgeTimeline personId={personId ?? null} name={name} hasBirth={!!birthDate} onOpen={(year) => onViewPhotos?.(name, year)} fallback={photoThumbs} />
        </div>
      )}

      {/* Relations */}
      {tab === 'relations' && (<>
      <div style={{ ...cardStyle }}>
        <div className="flex flex-col gap-3">
          <RelationRow kind="parent" onChange={onChangeRelation} icon={<ChevronDown size={11} style={{ transform: 'rotate(180deg)' }} />} label={tr("Parents")} names={parents} onPick={onPick} empty={tr("Aucun parent lié")} />
          {spouse && <RelationRow kind="spouse" onChange={onChangeRelation} icon={<Link2 size={11} style={{ color: 'hsl(var(--brand-boost))' }} />} label={tr("Conjoint(e)")} names={[spouse]} onPick={onPick} />}
          <RelationRow kind="child" onChange={onChangeRelation} icon={<ChevronDown size={11} />} label={tr("Enfants")} names={children} onPick={onPick} empty={tr("Aucun enfant lié")} />
          <RelationRow kind="sibling" onChange={onChangeRelation} icon={<Users size={11} />} label={tr("Fratrie")} names={siblings} onPick={onPick} empty={tr("Aucune fratrie")} />
        </div>
      </div>
      {personId && typeof window !== 'undefined' && !!window.electronAPI && <LifeTimeline personId={personId} onOpen={onOpenById} />}
      {personId && onOpenById && typeof window !== 'undefined' && !!window.electronAPI && <ExtendedFamily personId={personId} onOpen={onOpenById} />}
      {onAddRelative && <QuickAdd personId={personId} personName={name} onAdd={onAddRelative} />}
      </>)}

      {tab === 'identity' && personId && typeof window !== 'undefined' && !!window.electronAPI && <ActsToFind personId={personId} refreshKey={[birthDate, deathDate, birthPlace, deathPlace, isAlive, spouse].join('|')} />}
      {tab === 'identity' && personId && typeof window !== 'undefined' && !!window.electronAPI && <SearchLinks personId={personId} name={name} />}

      {/* Profession */}
      {tab === 'identity' && onUpdateDetails && (
        <div style={{ ...cardStyle }}>
          <div className="flex items-center gap-2 mb-2">
            <Briefcase size={13} className="text-brand" />
            <span className="eyebrow">{tr("Profession")}</span>
            {lock('profession', tr("Profession"))}
          </div>
          <Input
            value={professionValue}
            onChange={(e) => setProfessionValue(e.target.value)}
            onBlur={handleProfessionSave}
            onKeyDown={(e) => { if (e.key === 'Enter') handleProfessionSave(); }}
            placeholder={tr("Avocat, agriculteur, institutrice…")}
            className="text-sm h-8"
          />
        </div>
      )}

      {/* Notes */}
      {tab === 'identity' && onUpdateDetails && (
        <div style={{ ...cardStyle }}>
          <div className="flex items-center gap-2 mb-2">
            <FileText size={13} className="text-brand" />
            <span className="eyebrow">{tr("Notes")}</span>
            {lock('notes', tr("Notes"))}
          </div>
          <Textarea
            value={notesValue}
            onChange={(e) => setNotesValue(e.target.value)}
            onBlur={handleNotesSave}
            placeholder={tr("Biographie, anecdotes, sources…")}
            className="text-sm resize-none"
            rows={4}
          />
        </div>
      )}

      {tab === 'families' && (familiesContent ?? <div style={cardStyle} className="text-xs text-muted-foreground">{tr("Les fiches famille sont disponibles dans l'application de bureau.")}</div>)}

      {tab === 'life' && (lifeContent ?? <div style={cardStyle} className="text-xs text-muted-foreground">{tr("Autres noms, événements et unions sont disponibles dans l'application de bureau.")}</div>)}

      {/* Actions */}
      <div className="flex gap-2">
        {onViewPhotos && (
          <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => onViewPhotos(name)}>
            <Images size={12} />{tr("Voir photos")}
          </Button>
        )}
        {onSetRoot && !isRoot && (
          <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => onSetRoot(name)}>
            <Crown size={12} />{tr("Racine")}
          </Button>
        )}
      </div>
    </div>
  );
}

export type RelationKind = 'parent' | 'child' | 'spouse' | 'sibling';

function RelationRow({
  icon, label, names, onPick, empty, kind, onChange,
}: {
  icon: React.ReactNode;
  label: string;
  names: string[];
  onPick: (name: string) => void;
  empty?: string;
  kind: RelationKind;
  onChange?: (action: 'remove' | 'reverse', kind: RelationKind, otherName: string) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-muted-foreground">{icon}</span>
        <span className="eyebrow">{label}</span>
        <span className="text-[10px] text-muted-foreground tabular-nums ml-auto">{names.length}</span>
      </div>
      {names.length === 0 ? (
        <div className="text-xs text-muted-foreground italic pl-4">{empty ?? '—'}</div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {names.map((n) => (
            <span key={n} className="inline-flex items-center rounded-full border border-border bg-muted/50 text-xs">
              <button onClick={() => onPick(n)} className="flex items-center gap-1.5 py-1 pl-2 pr-1.5 rounded-l-full hover:bg-muted transition-colors" title={tr("Ouvrir la fiche de {0}", n)}>
                <Avatar name={n} initials={initialsFor(n)} tone={toneFor(n)} size={20} complete={100} />
                {n.split(' ')[0]}
              </button>
              {onChange && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button aria-label={tr("Corriger le lien avec {0}", n)} title={tr("Corriger ce lien")} className="py-1 px-1.5 rounded-r-full text-muted-foreground hover:bg-muted hover:text-foreground">
                      <MoreHorizontal size={13} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-72">
                    <DropdownMenuItem onSelect={() => onPick(n)}>{tr("Ouvrir la fiche de {0}", n.split(' ')[0])}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {kind === 'parent' && <DropdownMenuItem onSelect={() => onChange('reverse', kind, n)}>{tr("En fait, {0} est son enfant (inverser)", n.split(' ')[0])}</DropdownMenuItem>}
                    {kind === 'child' && <DropdownMenuItem onSelect={() => onChange('reverse', kind, n)}>{tr("En fait, {0} est son parent (inverser)", n.split(' ')[0])}</DropdownMenuItem>}
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onChange('remove', kind, n)}>
                      {kind === 'spouse' ? tr("Ce n'est pas son conjoint : retirer l'union") : kind === 'sibling' ? tr("Retirer ce lien de fratrie") : tr("Ce n'est pas le bon lien : le retirer")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}


const ADD_LABELS: Record<AddKind, string> = { father: tr("Père"), mother: tr("Mère"), spouse: tr("Conjoint(e)"), child: tr("Enfant"), sibling: tr("Frère / sœur") };

/** Ajout d'un proche en une étape : « + Père », puis son nom et, si on le sait, sa naissance. */
function QuickAdd({ personId, personName, onAdd }: { personId: string | null; personName: string; onAdd: NonNullable<PersonPanelProps['onAddRelative']> }) {
  const [similar, setSimilar] = useState<{ id: string; name: string; birth: string; sure: boolean }[]>([]);
  const [kind, setKind] = useState<AddKind | null>(null);
  const [value, setValue] = useState('');
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setKind(null); setValue(''); setBirth(''); setSimilar([]); }, [personName]);

  const submit = async (existingId?: string, skipCheck = false) => {
    if (!kind || !value.trim() || busy) return;
    setBusy(true);
    try {
      if (!existingId && !skipCheck && personId && window.electronAPI) {
        const r = await window.electronAPI.invoke('genealogy:lookalikes', { personId, kind, name: value.trim(), birth_date: birth.trim() });
        if (r?.success && r.candidates.length > 0) { setSimilar(r.candidates); return; }
      }
      const ok = await onAdd(kind, value.trim(), birth.trim() || undefined, existingId);
      if (ok !== false) { setKind(null); setValue(''); setBirth(''); setSimilar([]); }
    } finally { setBusy(false); }
  };

  return (
    <div style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 }}>
      <div className="flex items-center gap-2 mb-2"><UserPlus size={13} className="text-brand" /><span className="eyebrow">{tr("Ajouter un proche à {0}", personName.split(' ')[0])}</span></div>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(ADD_LABELS) as AddKind[]).map((k) => (
          <button key={k} type="button" onClick={() => setKind(kind === k ? null : k)}
            className="text-xs px-2.5 py-1 rounded-full border transition-colors"
            style={{ borderColor: kind === k ? 'hsl(var(--brand))' : 'hsl(var(--border))', background: kind === k ? 'hsl(var(--brand) / 0.15)' : 'transparent', color: kind === k ? 'hsl(var(--brand))' : 'inherit' }}>
            + {ADD_LABELS[k]}
          </button>
        ))}
      </div>
      {kind && (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); submit(); }} onChange={() => similar.length && setSimilar([])}>
          <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={tr("Nom du {0} (prénom et nom)", ADD_LABELS[kind].toLowerCase())} aria-label={tr("Nom")} className="h-8 text-sm" />
          <Input value={birth} onChange={(e) => setBirth(e.target.value)} placeholder={tr("Naissance (facultatif) : 1950, 12 juin 1950, vers 1950…")} aria-label={tr("Naissance")} className="h-8 text-sm" />
          {similar.length > 0 && (
            <div role="group" aria-label={tr("Est-ce lui ?")} className="rounded-md border p-2 space-y-1.5" style={{ borderColor: 'hsl(var(--brand) / 0.5)', background: 'hsl(var(--brand) / 0.06)' }}>
              <p className="text-xs font-medium">{tr("Est-ce lui ? Une personne qui lui ressemble est déjà dans l'arbre :")}</p>
              {similar.map((s) => (
                <Button key={s.id} type="button" variant="outline" size="sm" className="w-full justify-start h-auto py-1 text-xs" disabled={busy} onClick={() => submit(s.id)}>
                  {tr("Oui, relier {0}{1}", s.name, s.birth ? tr(" (né(e) {0})", s.birth) : '')}
                </Button>
              ))}
              <Button type="button" variant="ghost" size="sm" className="w-full h-auto py-1 text-xs" disabled={busy} onClick={() => submit(undefined, true)}>{tr("Non, créer une nouvelle personne")}</Button>
            </div>
          )}
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setKind(null); setSimilar([]); }}>{tr("Annuler")}</Button>
            {similar.length === 0 && <Button type="submit" size="sm" disabled={!value.trim() || busy}>{tr("Ajouter")}</Button>}
          </div>
        </form>
      )}
    </div>
  );
}


const STAGES: { id: string; label: string; from: number; to: number }[] = [
  { id: 'baby', label: tr("Bébé"), from: 0, to: 2 },
  { id: 'child', label: tr("Enfance"), from: 3, to: 12 },
  { id: 'teen', label: tr("Adolescence"), from: 13, to: 19 },
  { id: 'young', label: tr("Jeune adulte"), from: 20, to: 34 },
  { id: 'adult', label: tr("Adulte"), from: 35, to: 59 },
  { id: 'senior', label: tr("Senior"), from: 60, to: 200 },
];

/** Les photos d'une personne rangées par âge : bébé, enfance… C'est « l'évolution d'une vie » en un coup d'œil. */
function AgeTimeline({ personId, name, hasBirth, onOpen, fallback }: {
  personId: string | null; name: string; hasBirth: boolean; onOpen: (year: number) => void;
  fallback: { id: number; thumb: string | null }[];
}) {
  const [photos, setPhotos] = useState<TimelinePhoto[] | null>(null);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  useEffect(() => {
    setPhotos(null);
    if (!personId) return;
    let cancelled = false;
    api.personTimeline(personId).then((r) => { if (cancelled || !r.success) return; setPhotos(r.photos); setBirthYear(r.person?.birthYear ?? null); }).catch(() => {});
    return () => { cancelled = true; };
  }, [personId, name]);

  if (!personId) {
    return fallback.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Aucune photo pour l'instant.")}</p> : (
      <div className="grid grid-cols-3 gap-1">{fallback.map(({ id, thumb }) => (
        <div key={id} className="aspect-square rounded overflow-hidden bg-muted">{thumb && <img src={`data:image/jpeg;base64,${thumb}`} alt="" className="w-full h-full object-cover" />}</div>))}</div>
    );
  }
  if (photos === null) return <p className="text-xs text-muted-foreground">{tr("Chargement…")}</p>;
  if (photos.length === 0) return <p className="text-xs text-muted-foreground">{tr("Aucune photo datée pour l'instant. Ouvrez une photo dans la bibliothèque et indiquez qui est dessus : elle apparaîtra ici, classée par âge.")}</p>;

  const withAge = photos.filter((p) => p.age != null);
  const noAge = photos.filter((p) => p.age == null);
  const groups = STAGES.map((st) => ({ ...st, items: withAge.filter((p) => p.age! >= st.from && p.age! <= st.to) })).filter((g) => g.items.length > 0);

  const Thumb = ({ p }: { p: TimelinePhoto }) => (
    <button type="button" onClick={() => onOpen(p.year)} className="shrink-0 w-16 text-left" title={`${p.name} · ${p.year}${p.reliable ? '' : tr(" (date incertaine)")}`}>
      <div className="w-16 h-16 rounded overflow-hidden bg-muted"><PhotoThumb fileId={p.fileId} alt={p.name} className="w-full h-full object-cover" /></div>
      <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{p.age != null ? tr("{0} an{1} · ", p.age, p.age > 1 ? 's' : '') : ''}{p.year}{p.reliable ? '' : ' ?'}</div>
    </button>
  );

  return (
    <div className="space-y-3">
      {!hasBirth && birthYear == null && (
        <p className="text-xs rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 px-2 py-1.5">
          {tr("Renseignez la date de naissance (onglet Identité) : les photos seront rangées par âge — bébé, enfance, adolescence…")}
        </p>
      )}
      {groups.map((g) => (
        <section key={g.id} aria-label={g.label}>
          <h4 className="text-xs font-medium mb-1">{g.label} <span className="text-muted-foreground font-normal">{tr("· {0}–{1} ans · {2} photo{3}", g.from, g.to >= 200 ? '…' : g.to, g.items.length, g.items.length > 1 ? 's' : '')}</span></h4>
          <div className="flex gap-1.5 overflow-x-auto pb-1">{g.items.slice(0, 12).map((p) => <Thumb key={p.fileId} p={p} />)}
            {g.items.length > 12 && <span className="text-[10px] text-muted-foreground self-center px-1">+{g.items.length - 12}</span>}</div>
        </section>
      ))}
      {noAge.length > 0 && (
        <section aria-label={tr("Sans âge connu")}>
          <h4 className="text-xs font-medium mb-1">{birthYear == null ? tr("Par année") : tr("Avant la naissance ou âge inconnu")} <span className="text-muted-foreground font-normal">· {noAge.length}</span></h4>
          <div className="flex gap-1.5 overflow-x-auto pb-1">{noAge.slice(0, 12).map((p) => <Thumb key={p.fileId} p={p} />)}</div>
        </section>
      )}
    </div>
  );
}
