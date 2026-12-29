// PhotoWave — Famille (genealogy module)

import { GENEART_READY } from "@/lib/geneart";
import { NBSP, tr } from "@/lib/i18n";
import { FolderStatusBar } from '@/components/family/FolderStatusBar';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Crown, ChevronLeft, ChevronRight, Sparkles, Download, Upload, Printer, BookMarked, CalendarDays, Replace, ClipboardList, Landmark, FileText, Users, MapPin, ChevronDown, Wrench, UserPlus, GitMerge, GitCompareArrows, Undo2, History as HistoryIcon } from 'lucide-react';
import { toast } from 'sonner';

import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { useFamilyData } from '@/hooks/useFamilyData';
import { api } from '@/lib/api';
import type { FamilyRelationshipType } from '@/lib/storage';

import { FamilyTree, type TreeStyle } from '@/components/family/FamilyTree';
import { LineageTree } from '@/components/family/LineageTree';
import { PedigreeTree } from '@/components/family/PedigreeTree';
import { PersonPanel } from '@/components/family/PersonPanel';
import { PersonRecords } from '@/components/family/PersonRecords';
import { FamilyChecks } from '@/components/family/FamilyChecks';
import { FamilySheets } from '@/components/family/FamilySheets';
import { SourcesDialog } from '@/components/family/SourcesDialog';
import { DateConverter } from '@/components/family/DateTools';
import { ActsToFindDialog } from '@/components/family/ActsToFind';
import { FindReplaceDialog, ResearchDialog } from '@/components/family/GenealogistTools';
import { ExportReports } from '@/components/family/ExportReports';
import { ParentToSiblingsDialog, readAuto, writeAuto, type ParentOffer } from '@/components/family/ParentToSiblings';
import type { RelationKind } from '@/components/family/PersonPanel';
import { ImportMergeDialog } from '@/components/family/ImportMerge';
import { CommandPalette } from '@/components/family/CommandPalette';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { GedcomPreview, type GedcomPreviewData } from '@/components/family/GedcomPreview';
import { FamilyFilm } from '@/components/family/FamilyFilm';
import { TreeChat } from '@/components/family/TreeChat';
import { KinshipDialog } from '@/components/family/KinshipDialog';
import { HistoryDialog } from '@/components/family/HistoryDialog';
import { ActDialog, BulkAddDialog, CensusDialog } from '@/components/family/ActEntry';
import { DRAFT_ACT_EVENT, type ActDraft } from '@/components/family/AiActReader';
import { AdvancedSearchDialog } from '@/components/family/AdvancedSearch';
import { PlacesDialog } from '@/components/family/PlacesIndex';
import { Roster } from '@/components/family/Roster';
import { UnlinkedStrip } from '@/components/family/UnlinkedStrip';
import { CompletenessStrip } from '@/components/family/CompletenessStrip';
import { FamilyTimeline } from '@/components/family/FamilyTimeline';
import { FamilyStats } from '@/components/family/FamilyStats';
import { completenessFor, fmt, type Gender } from '@/components/family/utils';

export default function Family() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    familyPeople, currentPerson, rootPerson,
    getCurrentPersonData, getSiblings, getPersonId, getLabelOf, loadFamilyData,
    navigateTo, goToPrevious, goToNext, setAsRoot,
    canGoBack, canGoForward,
    addRelationship, changeRelationship, renamePerson, deletePersonFromTree, deletePersonEverywhere, setPersonGender, updatePersonDetails,
  } = useFamilyData();
  const inDesktop = typeof window !== 'undefined' && !!window.electronAPI;

  const [filter, setFilter] = useState('');
  const [hoverName, setHoverName] = useState<string | null>(null);
  const [treeStyle, setTreeStyle] = useState<TreeStyle | 'timeline' | 'stats' | 'descendants' | 'hourglass' | 'pedigree' | 'film'>('vertical');
  const [showRings, setShowRings] = useState(true);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});

  const [dbPersons, setDbPersons] = useState<Array<{
    name: string; gender?: Gender; photoCount?: number; born?: number; died?: number;
  }>>([]);

  useEffect(() => {
    document.title = tr("PhotoWave — Famille");
    loadDbPersons();
  }, []);

  useEffect(() => {
    if (!currentPerson || !familyPeople[currentPerson]) return;
    const fp = familyPeople[currentPerson];
    const visible = [
      currentPerson,
      ...(fp.parents ?? []),
      ...(fp.children ?? []),
      ...(fp.spouse ? [fp.spouse] : []),
    ].filter(Boolean);
    visible.forEach(async (name) => {
      if (thumbnails[name]) return;
      try {
        const files = await api.listAllFiles({ filter: { people: [name] }, limit: 1 });
        if (files[0]) {
          const thumb = await api.getThumbnail(files[0].id);
          if (thumb) setThumbnails((prev) => ({ ...prev, [name]: thumb }));
        }
      } catch { /* ignore */ }
    });
  }, [currentPerson, familyPeople]);

  const loadDbPersons = async () => {
    try {
      const persons = await api.listPersons();
      setDbPersons((persons as any[]).map(p => ({ ...p, photoCount: p.photo_count ?? p.photoCount ?? 0 })));
    } catch (e) {
      console.warn('[Family] api.listPersons failed:', e);
    }
  };

  const stats = useMemo(() => {
    const out: Record<string, {
      photos?: number; gender?: Gender;
      completeness?: number; born?: number; died?: number;
    }> = {};
    dbPersons.forEach((p) => {
      const inTree = !!familyPeople[p.name];
      const fp = familyPeople[p.name];
      const hasRelations = !!(fp && (
        (fp.parents?.length ?? 0) > 0 || (fp.children?.length ?? 0) > 0 || fp.spouse
      ));
      const completeness = completenessFor(p.name, {
        isInTree: inTree,
        gender: p.gender,
        photos: p.photoCount,
        hasRelations,
        hasBirthDate: !!(fp as any)?.birthDate,
        hasNotes: !!(fp as any)?.notes,
        hasLifeStatus: !!(fp as any)?.deathDate || (fp as any)?.isAlive === true,
        researchDone: !!(fp as any)?.researchDone,
      });
      out[p.name] = { photos: p.photoCount, gender: p.gender, completeness, born: p.born, died: p.died };
    });
    Object.keys(familyPeople).forEach((name) => {
      if (out[name]) return;
      const fp = familyPeople[name];
      const hasRelations = !!(
        (fp.parents?.length ?? 0) > 0 || (fp.children?.length ?? 0) > 0 || fp.spouse
      );
      out[name] = {
        completeness: completenessFor(name, {
          isInTree: true, hasRelations,
          hasBirthDate: !!(fp as any).birthDate,
          hasNotes: !!(fp as any).notes,
          hasLifeStatus: !!(fp as any).deathDate || (fp as any).isAlive === true,
          researchDone: !!(fp as any).researchDone,
        }),
      };
    });
    return out;
  }, [dbPersons, familyPeople]);

  const currentPersonData = currentPerson ? getCurrentPersonData() : null;
  const siblings = currentPerson ? getSiblings(currentPerson) : [];

  const linkedCount = Object.keys(familyPeople).length;
  const generations = linkedCount > 0
    ? Math.max(...Object.values(familyPeople).map((p) => p.generation)) -
      Math.min(...Object.values(familyPeople).map((p) => p.generation)) + 1
    : 0;
  const totalPhotos = dbPersons.reduce((s, p) => s + (p.photoCount ?? 0), 0);

  const unlinked = dbPersons.filter((p) => !familyPeople[p.name]);
  const profileComplete = Object.keys(familyPeople).filter((n) => (stats[n]?.completeness ?? 0) >= 100).length;
  const completenessValues = Object.keys(familyPeople).map((n) => stats[n]?.completeness ?? 0);

  // Add-relation dialog
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newA, setNewA] = useState('');
  const [newB, setNewB] = useState('');
  const [newType, setNewType] = useState<FamilyRelationshipType>('parent');
  const allKnownPeople = useMemo(
    () => [...new Set([...dbPersons.map((p) => p.name), ...Object.keys(familyPeople)])].sort(),
    [dbPersons, familyPeople],
  );

  const handleAddRelation = async () => {
    if (!newA.trim() || !newB.trim()) { toast.error(tr("Veuillez saisir les deux noms")); return; }
    const [a, b, type] = [newA.trim(), newB.trim(), newType];
    toast.success(tr("Relation ajoutée"));
    setNewA(''); setNewB('');
    setIsAddOpen(false);
    const model = await addRelationship(a, b, type);
    // « A est le parent de B » ou « A est l'enfant de B » : le nouveau parent est proposé aux frères et sœurs de l'enfant.
    if (model && inDesktop && (type === 'parent' || type === 'child')) {
      const [parentName, childName] = type === 'parent' ? [a, b] : [b, a];
      const parentId = getPersonId(parentName), childId = getPersonId(childName);
      if (parentId && childId) await offerParentToSiblings(childId, childName, parentId, parentName);
    }
  };

  const handleRename = async (oldName: string, newName: string) => {
    if (inDesktop) {
      // Renommage par identifiant (gère les homonymes) ; l'arbre est rechargé depuis la base.
      await renamePerson(oldName, newName);
      toast.success(tr("Renommé : {0} → {1}", oldName, newName));
      loadDbPersons();
      return;
    }
    const res = await api.renamePerson(oldName, newName);
    if (res?.success) {
      renamePerson(oldName, newName);
      toast.success(tr("Renommé : {0} → {1}", oldName, newName));
      loadDbPersons();
    } else {
      toast.error((res as any)?.error || tr("Erreur lors du renommage"));
    }
  };

  const handleUpdateGender = async (name: string, gender: 'M' | 'F' | null) => {
    if (inDesktop) {
      const ok = await setPersonGender(name, gender);
      if (ok) { toast.success(tr("Genre mis à jour")); loadDbPersons(); }
      else toast.error(tr("Erreur lors de la mise à jour du genre"));
      return;
    }
    const res = await api.updatePersonGender(name, gender);
    if (res?.success) { toast.success(tr("Genre mis à jour")); loadDbPersons(); }
    else toast.error(tr("Erreur lors de la mise à jour du genre"));
  };

  const handleUpdateDetails = (name: string, details: {
    birthDate?: string; deathDate?: string; birthPlace?: string; deathPlace?: string;
    notes?: string; isAlive?: boolean; profession?: string; researchDone?: boolean;
    birthLat?: number; birthLon?: number; deathLat?: number; deathLon?: number;
  }) => {
    updatePersonDetails(name, details);
  };

  const [gedcomPreview, setGedcomPreview] = useState<GedcomPreviewData | null>(null);
  const [gedcomBusy, setGedcomBusy] = useState(false);
  // Étape 1 : choisir le fichier et voir ce qu'il contient ; étape 2 (après confirmation) : l'importer.
  const handleImportGedcom = async () => {
    const pre = await window.electronAPI?.invoke('genealogy:gedcom-preview');
    if (!pre || pre.error === 'Annulé') return;
    if (!pre.success) { toast.error(pre.error || tr("Fichier illisible")); return; }
    setGedcomPreview(pre.preview);
  };
  const findGedcomPhotos = async () => {
    const r = await window.electronAPI?.invoke('genealogy:gedcom-media-folder');
    if (r?.success) setGedcomPreview((p) => (p ? { ...p, media: r.media } : p));
    else if (r && r.error !== 'Annulé') toast.error(r.error);
  };
  const confirmGedcomImport = async (photos: boolean) => {
    setGedcomBusy(true);
    try { await runGedcomImport(photos); } finally { setGedcomBusy(false); setGedcomPreview(null); }
  };
  const runGedcomImport = async (photos: boolean) => {
    const res = await window.electronAPI?.invoke('genealogy:import-gedcom', { confirmPreview: true, photos });
    if (!res) return;
    if (res.error === 'Annulé') return;
    if (!res.success) { toast.error(res.error || tr("Échec de l'import")); return; }
    const media = res.report?.media;
    const mediaText = media ? [media.photos ? tr("{0} photo(s) rattachée(s), réunies dans l'album « {1} »", media.photos, media.album) : '', media.documents ? tr("{0} document(s) rangé(s) dans les actes", media.documents) : ''].filter(Boolean).join(' · ') : '';
    if (media && res.report.skipped === 'already-imported') { toast.success(mediaText || tr("Aucune photo à ajouter : elles étaient déjà rattachées.")); await loadFamilyData(); return; }
    if (res.report?.skipped === 'already-imported') { toast.info(tr("Ce fichier GEDCOM a déjà été importé.")); return; }
    const r = res.report;
    toast.success(tr("Import terminé : {0} personne(s), {1} union(s), {2} événement(s)", r.people, r.unions, r.events), mediaText ? { description: mediaText } : undefined);
    if (r.warnings?.length) toast.warning(tr("{0} avertissement(s) : {1}", r.warnings.length, r.warnings.slice(0, 3).join(' · ')));
    await loadFamilyData();
    loadDbPersons();
    // Les personnes créées avant l'import existent maintenant en double : on propose de les rapprocher.
    const m = await window.electronAPI?.invoke('genealogy:import-matches');
    if (m?.success && m.groups.length > 0) { toast.info(tr("{0} de vos fiches d'avant ressemblent à des personnes importées.", m.groups.length)); setMergeOpen(true); }
  };

  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const handleDelete = async () => {
    if (!deleteConfirm) return;
    if (inDesktop) {
      const ok = await deletePersonEverywhere(deleteConfirm);
      if (ok) { toast.success(tr("{0} supprimé", deleteConfirm)); loadDbPersons(); }
      setDeleteConfirm(null);
      return;
    }
    const res = await api.deletePerson(deleteConfirm);
    if (res?.success) {
      deletePersonFromTree(deleteConfirm);
      toast.success(tr("{0} supprimé", deleteConfirm));
      loadDbPersons();
    } else {
      toast.error((res as any)?.error || tr("Erreur"));
    }
    setDeleteConfirm(null);
  };

  // Ajout d'un proche en une étape (père, mère, conjoint, enfant, frère/sœur).
  const [checksKey, setChecksKey] = useState(0);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [calendarsOpen, setCalendarsOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(false);
  const [actsOpen, setActsOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [actOpen, setActOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [actDraft, setActDraft] = useState<ActDraft | null>(null);
  // La lecture d'un acte par l'IA (depuis un document joint) ouvre « Saisir un acte » avec le résultat à relire.
  useEffect(() => {
    const onDraft = (e: Event) => { setActDraft((e as CustomEvent<ActDraft>).detail); setActOpen(true); };
    window.addEventListener(DRAFT_ACT_EVENT, onDraft);
    return () => window.removeEventListener(DRAFT_ACT_EVENT, onDraft);
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [censusOpen, setCensusOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [kinshipOpen, setKinshipOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  // Parents communs : après l'ajout d'un parent, on propose le même parent aux frères et sœurs qui n'en ont pas.
  const [parentOffer, setParentOffer] = useState<ParentOffer | null>(null);
  const [autoParents, setAutoParents] = useState(readAuto);
  const [relationAction, setRelationAction] = useState<{ action: 'remove' | 'reverse'; kind: RelationKind; other: string } | null>(null);
  const refreshAfterTreeChange = async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); };
  const applyParentToSiblings = async (parentId: string, ids: string[]) => {
    const r = await api.applyParent(parentId, ids);
    if (!r.success) { toast.error(r.error || tr("Ajout impossible")); return; }
    toast.success(tr("Parent ajouté à {0} personne{1}", ids.length, ids.length > 1 ? 's' : ''));
    await refreshAfterTreeChange();
  };
  const offerParentToSiblings = async (childId: string, childName: string, parentId: string, parentName: string) => {
    const r = await api.siblingCandidates(childId, parentId);
    if (!r.success || r.candidates.length === 0) return;
    if (autoParents) { await applyParentToSiblings(parentId, r.candidates.map((c) => c.id)); return; }
    setParentOffer({ childName, parentId, parentName, candidates: r.candidates });
  };
  const confirmRelationChange = async () => {
    if (!relationAction || !currentPerson) return;
    const { action, kind, other } = relationAction;
    setRelationAction(null);
    // `kind` = rôle de l'autre personne par rapport à la personne affichée.
    const model = await changeRelationship(action, other, currentPerson, kind === 'parent' ? 'parent' : kind === 'child' ? 'child' : kind);
    if (model) { toast.success(action === 'remove' ? tr("Lien retiré") : tr("Lien inversé")); loadDbPersons(); setChecksKey((k) => k + 1); }
  };
  const handleAddRelative = async (kind: 'father' | 'mother' | 'spouse' | 'child' | 'sibling', name: string, birth?: string, existingId?: string) => {
    const id = currentPerson ? getPersonId(currentPerson) : null;
    if (!id) { toast.error(tr("Cette personne n'est pas encore enregistrée")); return false; }
    const res = await api.addRelative(id, kind, { name, birth_date: birth, existingId });
    if (!res.success) { toast.error(res.error || tr("Ajout impossible")); return false; }
    toast.success(existingId ? tr("{0} relié(e)", res.name) : tr("{0} ajouté(e)", res.name));
    await refreshAfterTreeChange();
    if ((kind === 'father' || kind === 'mother') && res.personId) await offerParentToSiblings(id, currentPerson, res.personId, res.name ?? name);
    return true;
  };
  const undoLast = async () => {
    if (!window.electronAPI) return;
    const r = await window.electronAPI.invoke('history:undo');
    if (!r?.success) { toast.info(r?.error || tr("Rien à annuler")); return; }
    toast.success(tr("Annulé : {0}", r.label));
    await refreshAfterTreeChange();
  };
  // Raccourcis : Ctrl+K / ⌘K = aller à…, Alt+← / Alt+→ = personne précédente / suivante (comme un navigateur).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undoLast(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (e.altKey && e.key === 'ArrowLeft' && canGoBack) { e.preventDefault(); goToPrevious(); }
      else if (e.altKey && e.key === 'ArrowRight' && canGoForward) { e.preventDefault(); goToNext(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canGoBack, canGoForward, goToPrevious, goToNext]);
  const openPersonById = (id: string) => { const label = getLabelOf(id); if (label) navigateTo(label); else toast.info(tr("Cette personne n'est pas encore dans l'arbre")); };

  // Lien direct vers une personne (depuis une photo, l'accueil…) : /family?person=<identifiant>
  const wantedPerson = searchParams.get('person');
  useEffect(() => {
    if (!wantedPerson) return;
    const label = getLabelOf(wantedPerson);
    if (!label) return;           // l'arbre n'est peut-être pas encore chargé : on réessaie à son chargement
    navigateTo(label);
    setSearchParams({}, { replace: true });
  }, [wantedPerson, familyPeople]);

  const TREE_STYLES: { id: TreeStyle | 'timeline' | 'stats' | 'descendants' | 'hourglass' | 'pedigree' | 'film'; label: string }[] = [
    { id: 'vertical', label: tr("Familial") },
    { id: 'pedigree', label: tr("Ascendance") },
    ...(inDesktop ? [{ id: 'film' as const, label: tr("Film (carte)") }] : []),
    { id: 'hourglass', label: tr("Sablier") },
    { id: 'descendants', label: tr("Descendants") },
    { id: 'orbital', label: tr("Orbital") },
    { id: 'solar', label: tr("Solaire") },
    { id: 'sunburst', label: tr("Sunburst") },
    { id: 'constellation', label: tr("Constellation") },
    { id: 'timeline', label: tr("Chronologie") },
    { id: 'stats', label: tr("Statistiques") },
  ];

  return (
    <div className="min-h-screen" data-screen-label="Famille">
      <div className="px-7 py-5 pb-16 max-w-[1480px] mx-auto flex flex-col gap-4">

        {/* Header */}
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div className="flex-1 min-w-0" style={{ minWidth: 380 }}>
            <div className="eyebrow mb-1">{tr("Famille · Arbre généalogique")}</div>
            <h1 className="text-2xl font-medium tracking-tight">
              {tr("{0} personnes liées, {1} génération{2}", linkedCount, generations, generations > 1 ? 's' : '')}
            </h1>
            <p className="text-xs text-muted-foreground mt-1.5">
              <span className="text-brand tabular-nums font-mono">{profileComplete}</span>{" "}{tr("fiche{0} complète{1} ·", profileComplete > 1 ? 's' : '', profileComplete > 1 ? 's' : '', profileComplete)}
              <span className="tabular-nums font-mono"> {fmt(totalPhotos)}</span>{" "}{tr("photo{0} avec une personne identifiée ·", totalPhotos > 1 ? 's' : '', totalPhotos)}
              <span className="tabular-nums font-mono"> {unlinked.length}</span>{" "}{tr("personne{0} identifiée{1} sur des photos mais pas encore dans l'arbre", unlinked.length > 1 ? 's' : '', unlinked.length > 1 ? 's' : '', unlinked.length)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2 max-w-full">
            <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Search */}
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input className="pl-8 w-48 h-9 text-sm" placeholder={tr("Filtrer…")}
                     value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>

            {/* Tree style tabs */}
            <div className="flex gap-0.5 border border-border rounded-lg p-1">
              {TREE_STYLES.map((s) => (
                <button key={s.id}
                  onClick={() => setTreeStyle(s.id)}
                  className="text-[11px] px-2 py-1 rounded-md transition-colors"
                  style={{
                    background: treeStyle === s.id ? 'hsl(var(--muted))' : 'transparent',
                    color: treeStyle === s.id ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))',
                  }}>
                  {s.label}
                </button>
              ))}
            </div>

            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setPaletteOpen(true)}
                    title={tr("Aller à une personne ou lancer un outil, au clavier : Ctrl+K (⌘K sur Mac)")} aria-label={tr("Aller à… (Ctrl+K)")}>
              <Search size={13} />{tr("Aller à…")}<kbd className="ml-1 text-[10px] text-muted-foreground border border-border rounded px-1">{tr("Ctrl K")}</kbd>
            </Button>

            {inDesktop && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={undoLast} title={tr("Annuler la dernière modification (Ctrl+Z)")} aria-label={tr("Annuler la dernière modification")}><Undo2 size={13} />{tr("Annuler##défaire")}</Button>
            )}
            {inDesktop && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" className="gap-1.5"><Wrench size={13} />{tr("Outils")}<ChevronDown size={12} /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuItem onSelect={() => setSearchOpen(true)}><Search size={14} className="mr-2" />{tr("Recherche avancée")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setPlacesOpen(true)}><MapPin size={14} className="mr-2" />{tr("Index des lieux")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSourcesOpen(true)}><BookMarked size={14} className="mr-2" />{tr("Sources et registres")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setActsOpen(true)}><Landmark size={14} className="mr-2" />{tr("Actes à chercher")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setResearchOpen(true)}><ClipboardList size={14} className="mr-2" />{tr("Journal des recherches")}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setChatOpen(true)}><Sparkles size={14} className="mr-2" />{tr("Discuter avec mon arbre (IA)…")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setKinshipOpen(true)}><GitCompareArrows size={14} className="mr-2" />{tr("Parenté et liens cachés…")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setMergeOpen(true)}><GitMerge size={14} className="mr-2" />{tr("Fusionner après un import…")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setHistoryOpen(true)}><HistoryIcon size={14} className="mr-2" />{tr("Historique des modifications…")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setReplaceOpen(true)}><Replace size={14} className="mr-2" />{tr("Rechercher et remplacer")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCalendarsOpen(true)}><CalendarDays size={14} className="mr-2" />{tr("Convertisseur de calendriers")}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => { const next = !autoParents; setAutoParents(next); writeAuto(next); toast.info(next ? tr("Un parent ajouté sera appliqué automatiquement aux frères et sœurs sans parent.") : tr("On vous demandera avant d'ajouter un parent aux frères et sœurs.")); }}>
                      <Users size={14} className="mr-2" />{tr("Parents des frères et sœurs : {0}", autoParents ? tr("automatique ✓") : tr("me demander"))}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setExportOpen(true)}
                        title={tr("Rapports PDF (fiche, ascendance, descendance), export GEDCOM, branche, sauvegarde")}>
                  <Download size={13} />{tr("Exporter / Imprimer")}
                </Button>
                <Button size="sm" variant="outline" className="gap-1.5" disabled={!GENEART_READY} onClick={() => navigate(`/geneart${currentPerson && getPersonId(currentPerson) ? `?root=${getPersonId(currentPerson)}` : ''}`)}
                        title={tr("Envoyer l'arbre à GeneArt pour en faire une affiche (à partir de la personne sélectionnée)")}>
                  <Printer size={13} />{tr("Affiche")}{!GENEART_READY && <span className="text-[10px] font-normal">({tr("À venir")})</span>}
                </Button>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="gap-1.5 bg-brand hover:bg-brand/90 text-white"><Plus size={13} />{tr("Ajouter")}<ChevronDown size={12} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem onSelect={() => setIsAddOpen(true)}><UserPlus size={14} className="mr-2" />{tr("Une personne ou une relation…")}</DropdownMenuItem>
                {inDesktop && <>
                  <DropdownMenuItem onSelect={() => { setActDraft(null); setActOpen(true); }}><FileText size={14} className="mr-2" />{tr("Saisir un acte (naissance, mariage, décès)…")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setCensusOpen(true)}><Users size={14} className="mr-2" />{tr("Recensement d'un foyer…")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setBulkOpen(true)} disabled={!currentPerson}><Users size={14} className="mr-2" />{tr("Plusieurs proches d'un coup…")}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={handleImportGedcom}><Upload size={14} className="mr-2" />{tr("Importer un fichier GEDCOM…")}</DropdownMenuItem>
                </>}
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{tr("Ajouter une relation")}</DialogTitle>
                  <DialogDescription>{tr("Les personnes taguées dans vos photos sont suggérées automatiquement.")}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>{tr("Première personne")}</Label>
                    <input list="sug-a" value={newA} onChange={(e) => setNewA(e.target.value)}
                           placeholder={tr("Nom existant ou nouveau nom…")}
                           className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    <datalist id="sug-a">{allKnownPeople.map((p) => <option key={p} value={p} />)}</datalist>
                    <p className="text-[10px] text-muted-foreground">{tr("Tapez un nouveau nom pour créer une personne sans photo.")}</p>
                  </div>
                  <div className="space-y-2">
                    <Label>{tr("Type de relation")}</Label>
                    <Select value={newType} onValueChange={(v) => setNewType(v as FamilyRelationshipType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="parent">{tr("est parent de")}</SelectItem>
                        <SelectItem value="child">{tr("est enfant de")}</SelectItem>
                        <SelectItem value="spouse">{tr("est conjoint(e) de")}</SelectItem>
                        <SelectItem value="sibling">{tr("est frère/sœur de")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{tr("Seconde personne")}</Label>
                    <input list="sug-b" value={newB} onChange={(e) => setNewB(e.target.value)}
                           placeholder={tr("Nom…")}
                           className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    <datalist id="sug-b">{allKnownPeople.map((p) => <option key={p} value={p} />)}</datalist>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setIsAddOpen(false)}>{tr("Annuler")}</Button>
                  <Button onClick={handleAddRelation}>{tr("Ajouter")}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            </div>
          </div>
        </div>

        <FolderStatusBar refreshKey={Object.keys(familyPeople).length} />

        {/* Main 3-col layout */}
        <div className="grid gap-4 items-start grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)_330px]">

          {/* LEFT — roster */}
          <Roster
            familyPeople={familyPeople}
            focusName={currentPerson ?? ''}
            rootName={rootPerson ?? undefined}
            filter={filter}
            stats={stats}
            onPick={(n) => navigateTo(n)}
            onHover={setHoverName}
            hoverName={hoverName}
          />

          {/* CENTER — tree */}
          <div className="bg-card border border-border rounded-xl overflow-hidden relative" style={{
            minHeight: 640,
            paddingTop: 48, // la barre d'outils flottante ne doit pas masquer la rangée du haut
            background: 'radial-gradient(circle at 50% 55%, hsl(var(--card)), hsl(var(--background)) 65%)',
          }}>
            {/* Toolbar overlay */}
            <div className="absolute inset-x-3 top-3 z-10 flex items-center justify-between pointer-events-none">
              <div className="flex gap-1.5 pointer-events-auto">
                {currentPerson && (
                  <Badge variant="outline" className="gap-1.5 bg-card/80 backdrop-blur-sm">
                    <Crown size={10} className="text-brand-accent" />
                    {tr("Racine:")}{" "}<strong>{(rootPerson ?? currentPerson).split(' ')[0]}</strong>
                  </Badge>
                )}
              </div>
              <div className="flex gap-1 pointer-events-auto">
                <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Précédent")} disabled={!canGoBack} onClick={goToPrevious}>
                  <ChevronLeft size={14} />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Suivant")} disabled={!canGoForward} onClick={goToNext}>
                  <ChevronRight size={14} />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Anneaux")} aria-pressed={showRings}
                        onClick={() => setShowRings((v) => !v)}>
                  <Sparkles size={13} />
                </Button>
              </div>
            </div>

            {treeStyle === 'timeline' ? (
              <FamilyTimeline
                familyPeople={familyPeople}
                focusName={currentPerson ?? ''}
                onFocus={(n) => navigateTo(n)}
              />
            ) : treeStyle === 'stats' ? (
              <FamilyStats
                familyPeople={familyPeople}
                stats={stats}
                thumbnails={thumbnails}
              />
            ) : treeStyle === 'film' ? (
              <FamilyFilm onOpenPerson={openPersonById} />
            ) : currentPerson && treeStyle === 'pedigree' ? (
              <PedigreeTree familyPeople={familyPeople} focusName={currentPerson} onFocus={(n) => navigateTo(n)} />
            ) : currentPerson && (treeStyle === 'descendants' || treeStyle === 'hourglass') ? (
              <LineageTree
                familyPeople={familyPeople}
                focusName={currentPerson}
                rootName={rootPerson ?? undefined}
                mode={treeStyle}
                onFocus={(n) => navigateTo(n)}
                hoverName={hoverName}
                onHover={setHoverName}
              />
            ) : currentPerson ? (
              <FamilyTree
                familyPeople={familyPeople}
                focusName={currentPerson}
                rootName={rootPerson ?? undefined}
                stats={stats}
                hoverName={hoverName}
                onHover={setHoverName}
                onFocus={(n) => navigateTo(n)}
                treeStyle={treeStyle as TreeStyle}
                showRings={showRings}
                showLabels="name"
                thumbnails={thumbnails}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full gap-4" style={{ minHeight: 640 }}>
                <div className="text-sm text-muted-foreground">{tr("Aucune personne sélectionnée")}</div>
                <Button onClick={() => setIsAddOpen(true)} className="gap-1.5">
                  <Plus size={13} />{tr("Première relation")}
                </Button>
              </div>
            )}
          </div>

          {/* RIGHT — person panel */}
          {currentPerson && currentPersonData ? (
            <div className="lg:col-span-2 xl:col-span-1">
            <PersonPanel
              name={currentPerson}
              isRoot={rootPerson === currentPerson}
              generation={currentPersonData.generation}
              gender={stats[currentPerson]?.gender}
              photos={stats[currentPerson]?.photos}
              completeness={stats[currentPerson]?.completeness ?? 100}
              parents={currentPersonData.parents ?? []}
              children={currentPersonData.children ?? []}
              siblings={siblings}
              spouse={currentPersonData.spouse ?? null}
              birthDate={(currentPersonData as any).birthDate}
              deathDate={(currentPersonData as any).deathDate}
              birthYear={(currentPersonData as any).birthYear}
              deathYear={(currentPersonData as any).deathYear}
              birthPlace={(currentPersonData as any).birthPlace}
              deathPlace={(currentPersonData as any).deathPlace}
              notes={(currentPersonData as any).notes}
              isAlive={(currentPersonData as any).isAlive}
              profession={(currentPersonData as any).profession}
              researchDone={(currentPersonData as any).researchDone}
              deadEnd={(currentPersonData as any).deadEnd}
              isPrivate={currentPersonData.private}
              privateFields={currentPersonData.privateFields}
              sosaTafel={(currentPersonData as any).sosaTafel}
              onPick={(n) => navigateTo(n)}
              onOpenById={openPersonById}
              onChangeRelation={(action, kind, other) => setRelationAction({ action, kind, other })}
              personId={getPersonId(currentPerson)}
              onViewPhotos={(n, year) => navigate(`/library?people=${encodeURIComponent(n)}${year ? `&year=${year}` : ''}`)}
              onSetRoot={(n) => { setAsRoot(n); toast.success(tr("Racine définie")); }}
              onRename={handleRename}
              onDelete={(n) => setDeleteConfirm(n)}
              onUpdateGender={handleUpdateGender}
              onUpdateDetails={handleUpdateDetails}
              onAddRelative={inDesktop ? handleAddRelative : undefined}
              familiesContent={inDesktop && getPersonId(currentPerson)
                ? <FamilySheets personId={getPersonId(currentPerson)!} personName={currentPerson} onOpenPerson={openPersonById}
                    onChanged={async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); }} />
                : undefined}
              lifeContent={inDesktop && getPersonId(currentPerson)
                ? <PersonRecords personId={getPersonId(currentPerson)!} personName={currentPerson} />
                : undefined}
            />
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl p-4 text-sm text-muted-foreground">
              {tr("Sélectionne une personne dans le répertoire ou l'arbre pour voir son profil.")}
            </div>
          )}
        </div>

        {inDesktop && (
          <FamilyChecks
            refreshKey={checksKey}
            onOpenPerson={openPersonById}
            onChanged={async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); }}
            nameOf={(id) => getLabelOf(id) ?? ''}
          />
        )}

        {/* Bottom row */}
        <div className="grid grid-cols-[1.4fr_1fr] gap-4">
          <UnlinkedStrip
            unlinked={unlinked.map((p) => ({
              name: p.name, gender: p.gender, photos: p.photoCount,
              completeness: stats[p.name]?.completeness,
            }))}
            onLink={(n) => { setNewB(n); setIsAddOpen(true); }}
          />
          <CompletenessStrip completenessValues={completenessValues} />
        </div>
      </div>

      <SourcesDialog open={sourcesOpen} onOpenChange={setSourcesOpen} />
      <DateConverter open={calendarsOpen} onOpenChange={setCalendarsOpen} />
      <ExportReports open={exportOpen} onOpenChange={setExportOpen} currentPersonId={currentPerson ? getPersonId(currentPerson) : null} />
      <ImportMergeDialog open={mergeOpen} onOpenChange={setMergeOpen} onDone={async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); }} />
      <ParentToSiblingsDialog offer={parentOffer} onApply={applyParentToSiblings} onClose={() => setParentOffer(null)} />
      <Dialog open={!!relationAction} onOpenChange={(o) => { if (!o) setRelationAction(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{relationAction?.action === 'reverse' ? tr("Inverser ce lien ?") : tr("Retirer ce lien ?")}</DialogTitle>
            <DialogDescription>
              {relationAction && currentPerson && (relationAction.action === 'reverse'
                ? <><strong>{relationAction.other}</strong>{" "}{tr("était indiqué(e) comme {0} de", relationAction.kind === 'parent' ? tr("parent") : tr("enfant"))}{" "}<strong>{currentPerson}</strong>{NBSP}{tr("; ce sera l'inverse :")}{" "}{relationAction.kind === 'parent' ? <><strong>{currentPerson}</strong>{" "}{tr("deviendra le parent de")}{" "}<strong>{relationAction.other}</strong></> : <><strong>{currentPerson}</strong>{" "}{tr("deviendra l'enfant de")}{" "}<strong>{relationAction.other}</strong></>}.</>
                : <>{tr("Le lien entre")}{" "}<strong>{currentPerson}</strong>{" "}{tr("et")}{" "}<strong>{relationAction.other}</strong>{" "}{tr("({0}) sera retiré. Personne n'est supprimé : fiches et photos sont conservées (une personne qui n'a plus aucun lien sort de l'arbre et reste dans la liste des personnes non liées).", relationAction.kind === 'parent' ? tr("parent") : relationAction.kind === 'child' ? tr("enfant") : relationAction.kind === 'spouse' ? tr("union") : tr("fratrie"))}</>)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRelationAction(null)}>{tr("Annuler")}</Button>
            <Button variant={relationAction?.action === 'remove' ? 'destructive' : 'default'} onClick={confirmRelationChange}>{relationAction?.action === 'reverse' ? tr("Inverser") : tr("Retirer le lien")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onPick={(l) => navigateTo(l)}
        people={Object.entries(familyPeople).map(([label, p]) => ({ label, years: [p.birthYear ?? '', p.deathYear ?? ''].some(Boolean) ? `${p.birthYear ?? '?'} – ${p.deathYear ?? ''}` : '' }))}
        commands={[
          { id: 'act', label: tr("Saisir un acte"), hint: tr("naissance, mariage, décès"), icon: <FileText size={14} />, run: () => { setActDraft(null); setActOpen(true); } },
          { id: 'census', label: tr("Recensement d'un foyer"), hint: tr("toute la feuille en une saisie"), icon: <Users size={14} />, run: () => setCensusOpen(true) },
          { id: 'kinship', label: tr("Parenté et liens cachés"), hint: tr("lien entre deux personnes, implexe"), icon: <GitCompareArrows size={14} />, run: () => setKinshipOpen(true) },
          { id: 'bulk', label: tr("Ajouter plusieurs proches"), hint: tr("à la personne affichée"), icon: <Users size={14} />, run: () => setBulkOpen(true) },
          { id: 'add', label: tr("Ajouter une personne ou une relation"), icon: <UserPlus size={14} />, run: () => setIsAddOpen(true) },
          { id: 'search', label: tr("Recherche avancée"), hint: tr("lieu, période, profession…"), icon: <Search size={14} />, run: () => setSearchOpen(true) },
          { id: 'places', label: tr("Index des lieux"), icon: <MapPin size={14} />, run: () => setPlacesOpen(true) },
          { id: 'sources', label: tr("Sources et registres"), icon: <BookMarked size={14} />, run: () => setSourcesOpen(true) },
          { id: 'research', label: tr("Journal des recherches"), icon: <ClipboardList size={14} />, run: () => setResearchOpen(true) },
          { id: 'merge', label: tr("Fusionner après un import"), hint: tr("fiches d'avant ↔ personnes importées"), icon: <GitMerge size={14} />, run: () => setMergeOpen(true) },
          { id: 'replace', label: tr("Rechercher et remplacer"), icon: <Replace size={14} />, run: () => setReplaceOpen(true) },
          { id: 'cal', label: tr("Convertisseur de calendriers"), hint: tr("républicain, julien, hébreu"), icon: <CalendarDays size={14} />, run: () => setCalendarsOpen(true) },
          { id: 'export', label: tr("Exporter / Imprimer"), hint: tr("PDF, GEDCOM"), icon: <Download size={14} />, run: () => setExportOpen(true) },
          { id: 'import', label: tr("Importer un fichier GEDCOM"), icon: <Upload size={14} />, run: () => { handleImportGedcom(); } },
        ].filter((c) => inDesktop || ['add'].includes(c.id))} />
      <ActDialog open={actOpen} initial={actDraft} onOpenChange={(o) => { setActOpen(o); if (!o) setActDraft(null); }} onDone={async (id) => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); openPersonById(id); }} />
      <GedcomPreview preview={gedcomPreview} busy={gedcomBusy} onFindPhotos={findGedcomPhotos} onConfirm={confirmGedcomImport} onCancel={() => setGedcomPreview(null)} />
      <TreeChat open={chatOpen} onOpenChange={setChatOpen} focusId={currentPerson ? getPersonId(currentPerson) ?? undefined : undefined} onOpenPerson={openPersonById} />
      <KinshipDialog open={kinshipOpen} onOpenChange={setKinshipOpen} initialA={currentPerson ? getPersonId(currentPerson) ?? undefined : undefined} onOpenPerson={openPersonById} />
      <HistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} onChanged={refreshAfterTreeChange} />
      <CensusDialog open={censusOpen} onOpenChange={setCensusOpen} onDone={async (id) => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); openPersonById(id); }} />
      <BulkAddDialog open={bulkOpen} onOpenChange={setBulkOpen} personId={currentPerson ? getPersonId(currentPerson) ?? '' : ''} personName={currentPerson ?? ''} onDone={async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); }} />
      <AdvancedSearchDialog open={searchOpen} onOpenChange={setSearchOpen} onOpenPerson={openPersonById} />
      <PlacesDialog open={placesOpen} onOpenChange={setPlacesOpen} onOpenPerson={openPersonById} />
      <ActsToFindDialog open={actsOpen} onOpenChange={setActsOpen} onOpenPerson={openPersonById} />
      <ResearchDialog open={researchOpen} onOpenChange={setResearchOpen} onOpenPerson={openPersonById} />
      <FindReplaceDialog open={replaceOpen} onOpenChange={setReplaceOpen} onChanged={async () => { await loadFamilyData(); loadDbPersons(); setChecksKey((k) => k + 1); }} />

      {/* Delete confirm */}
      <Dialog open={!!deleteConfirm} onOpenChange={(open) => { if (!open) setDeleteConfirm(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Supprimer « {0} » ?", deleteConfirm)}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{tr("Sera retiré de toutes les photos et de l'arbre.")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>{tr("Annuler")}</Button>
            <Button variant="destructive" onClick={handleDelete}>{tr("Supprimer")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
