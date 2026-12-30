// PhotoWave — Famille (genealogy module)

import { GENEART_READY } from "@/lib/geneart";
import { NBSP, tr } from "@/lib/i18n";
import { FolderStatusBar } from '@/components/family/FolderStatusBar';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Crown, ChevronLeft, ChevronRight, Sparkles, Download, Upload, Printer, BookMarked, CalendarDays, Replace, ClipboardList, Landmark, ListChecks, PanelLeft, PanelRight, FileText, Users, MapPin, ChevronDown, Wrench, UserPlus, GitMerge, GitCompareArrows, Undo2, History as HistoryIcon } from 'lucide-react';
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
import { useFamilyStats } from '@/hooks/useFamilyStats';
import { api, type ConsistencyIssue, type DuplicatePair } from '@/lib/api';
import type { FamilyRelationshipType } from '@/lib/storage';

import { FamilyTree, type TreeStyle } from '@/components/family/FamilyTree';
import { LineageTree } from '@/components/family/LineageTree';
import { PedigreeTree } from '@/components/family/PedigreeTree';
import { PersonPanel, QuickAdd, type AddKind } from '@/components/family/PersonPanel';
import { Nucleus } from '@/components/family/views/Nucleus';
import { Extended } from '@/components/family/views/Extended';
import { Navigator } from '@/components/family/views/Navigator';
import { PersonSheet } from '@/components/family/views/PersonSheet';
import { LifeResearch } from '@/components/family/views/LifeResearch';
import { Chip } from '@/components/family/views/shared';
import { PersonRecords } from '@/components/family/PersonRecords';
import { PersonIssues } from '@/components/family/PersonIssues';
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
import { FamilyTimeline } from '@/components/family/FamilyTimeline';
import { FamilyStats } from '@/components/family/FamilyStats';
import { fmt, type Gender } from '@/components/family/utils';

type Tab = 'family' | 'sheet' | 'life' | 'charts';
type View = 'nucleus' | 'extended' | 'pedigree' | 'descendants' | 'hourglass' | TreeStyle | 'film' | 'timeline' | 'stats';
const VIEW_KEY = 'pw-family-view';
const FAMILY_VIEWS: { id: View; label: string }[] = [
  { id: 'nucleus', label: tr("Noyau") }, { id: 'extended', label: tr("Famille élargie") }, { id: 'pedigree', label: tr("Ascendance") }, { id: 'descendants', label: tr("Descendance") }, { id: 'hourglass', label: tr("Sablier") },
];
const CHART_VIEWS: { id: View; label: string }[] = [
  { id: 'orbital', label: tr("Orbital") }, { id: 'solar', label: tr("Solaire") }, { id: 'sunburst', label: tr("Sunburst") }, { id: 'constellation', label: tr("Constellation") },
  { id: 'film', label: tr("Film (carte)") }, { id: 'timeline', label: tr("Chronologie") }, { id: 'stats', label: tr("Statistiques") },
];
const readView = (): { tab: Tab; family: View; charts: View; panel: 'guide' | 'details' } => { const d = { tab: 'family' as Tab, family: 'nucleus' as View, charts: 'orbital' as View, panel: 'guide' as const }; try { return { ...d, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return d; } };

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

  const [hoverName, setHoverName] = useState<string | null>(null);
  // Quatre onglets autour de la même personne ; la dernière vue utilisée est retenue.
  const [place, setPlace] = useState(readView);
  const goTo = (patch: Partial<typeof place>) => setPlace((p) => { const n = { ...p, ...patch }; try { localStorage.setItem(VIEW_KEY, JSON.stringify(n)); } catch { /* préférence non conservée */ } return n; });
  const [sheetStart, setSheetStart] = useState<string | undefined>();
  const openSheet = (key?: string) => { setSheetStart(key); goTo({ tab: 'sheet' }); };
  const [showRings, setShowRings] = useState(true);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});

  const { dbPersons, loadDbPersons, stats, unlinked } = useFamilyStats(familyPeople, getLabelOf);
  useEffect(() => { document.title = tr("PhotoWave — Famille"); }, []);

  useEffect(() => {
    if (!currentPerson || !familyPeople[currentPerson]) return;
    const fp = familyPeople[currentPerson];
    if (place.tab !== 'charts') return;       // les autres vues cherchent elles-mêmes leurs portraits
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
  }, [currentPerson, familyPeople, place.tab]);

  const currentPersonData = currentPerson ? getCurrentPersonData() : null;
  const siblings = currentPerson ? getSiblings(currentPerson) : [];

  const linkedCount = Object.keys(familyPeople).length;
  const generations = linkedCount > 0
    ? Math.max(...Object.values(familyPeople).map((p) => p.generation)) -
      Math.min(...Object.values(familyPeople).map((p) => p.generation)) + 1
    : 0;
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
  // Contrôles de l'arbre : la fiche ouverte montre les siens, la page « À vérifier et relier » montre tout.
  const [checks, setChecks] = useState<{ issues: ConsistencyIssue[]; duplicates: DuplicatePair[] }>({ issues: [], duplicates: [] });
  useEffect(() => {
    if (!inDesktop) return;
    let off = false;
    const timer = window.setTimeout(() => {
      Promise.all([api.checkTree(), api.findDuplicatePeople()]).then(([c, d]) => { if (!off) setChecks({ issues: c?.issues ?? [], duplicates: d?.duplicates ?? [] }); }).catch(() => {});
    }, 500);
    return () => { off = true; window.clearTimeout(timer); };
  }, [checksKey, familyPeople, inDesktop]);
  // Répertoire et fiche se masquent pour donner tout l'écran à l'arbre ; le choix est retenu.
  const [shown, setShown] = useState<{ roster: boolean; panel: boolean }>(() => { try { return { roster: true, panel: true, ...JSON.parse(localStorage.getItem('pw-family-sides') || '{}') }; } catch { return { roster: true, panel: true }; } });
  const side = (key: 'roster' | 'panel', what: string, Icon: typeof PanelLeft) => {
    const label = shown[key] ? tr("Masquer {0}", what) : tr("Afficher {0}", what);
    return (
      <Button variant="ghost" size="icon" className={`h-8 w-8 shrink-0 ${shown[key] ? '' : 'text-brand'}`} title={label} aria-label={label} aria-pressed={shown[key]}
        onClick={() => { const next = { ...shown, [key]: !shown[key] }; setShown(next); try { localStorage.setItem('pw-family-sides', JSON.stringify(next)); } catch { /* préférence non conservée */ } }}><Icon size={15} /></Button>
    );
  };
  const columns = shown.roster && shown.panel ? 'lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_350px] 2xl:grid-cols-[260px_minmax(0,1fr)_410px]'
    : shown.roster ? 'lg:grid-cols-[220px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)]' : shown.panel ? 'xl:grid-cols-[minmax(0,1fr)_350px] 2xl:grid-cols-[minmax(0,1fr)_410px]' : '';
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
  const [adding, setAdding] = useState<{ label: string; kind: AddKind } | null>(null);
  const askRelative = inDesktop ? (label: string, kind: AddKind) => setAdding({ label, kind }) : undefined;
  const handleAddRelative = async (kind: AddKind, name: string, birth?: string, existingId?: string, to = currentPerson) => {
    const id = to ? getPersonId(to) : null;
    if (!id) { toast.error(tr("Cette personne n'est pas encore enregistrée")); return false; }
    const res = await api.addRelative(id, kind, { name, birth_date: birth, existingId });
    if (!res.success) { toast.error(res.error || tr("Ajout impossible")); return false; }
    toast.success(existingId ? tr("{0} relié(e)", res.name) : tr("{0} ajouté(e)", res.name));
    await refreshAfterTreeChange();
    if ((kind === 'father' || kind === 'mother') && res.personId) await offerParentToSiblings(id, to, res.personId, res.name ?? name);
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
  // Depuis « À vérifier et relier » : ouvrir une fiche par son libellé, ou relier quelqu'un à l'arbre.
  const wantedLabel = searchParams.get('label'), wantedLink = searchParams.get('link');
  useEffect(() => {
    if (wantedLink) { setNewB(wantedLink); setIsAddOpen(true); setSearchParams({}, { replace: true }); }
    else if (wantedLabel && familyPeople[wantedLabel]) { navigateTo(wantedLabel); setSearchParams({}, { replace: true }); }
  }, [wantedLabel, wantedLink, familyPeople]);

  const TABS: { id: Tab; label: string }[] = [{ id: 'family', label: tr("Famille") }, ...(inDesktop ? [{ id: 'sheet' as const, label: tr("Fiche") }, { id: 'life' as const, label: tr("Vie et recherches") }] : []), { id: 'charts', label: tr("Graphiques") }];
  const tab: Tab = TABS.some((t) => t.id === place.tab) ? place.tab : 'family';
  const options = tab === 'charts' ? CHART_VIEWS.filter((v) => inDesktop || v.id !== 'film') : FAMILY_VIEWS, wantedView = tab === 'charts' ? place.charts : place.family;
  const view: View = options.some((v) => v.id === wantedView) ? wantedView : options[0].id;
  const personId = currentPerson ? getPersonId(currentPerson) : null, refresh = familyPeople;
  const viewPhotos = (n: string, year?: number) => navigate(`/library?people=${encodeURIComponent(n)}${year ? `&year=${year}` : ''}`);
  const common = { people: familyPeople, focus: currentPerson, root: rootPerson ?? undefined, stats, idOf: getPersonId, onPick: (n: string) => navigateTo(n), onAdd: askRelative };
  const issues = currentPerson ? <PersonIssues personId={personId} issues={checks.issues} duplicates={checks.duplicates} onFix={(ref) => navigate(`/family/todo?tab=issues&fix=${encodeURIComponent(ref)}`)} onOpenDuplicates={(a, b) => navigate(`/family/todo?tab=duplicates&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`)} /> : null;
  const ready = !!currentPerson && !!familyPeople[currentPerson];
  const roster = shown.roster && <Roster familyPeople={familyPeople} focusName={currentPerson ?? ''} rootName={rootPerson ?? undefined} stats={stats} onPick={(n) => navigateTo(n)} onHover={setHoverName} hoverName={hoverName} />;
  const nobody = (
    <div className="flex min-h-[420px] flex-col items-center justify-center gap-4 xl:h-full"><div className="text-sm text-muted-foreground">{tr("Aucune personne sélectionnée")}</div>
      <Button onClick={() => setIsAddOpen(true)} className="gap-1.5"><Plus size={13} />{tr("Première relation")}</Button></div>
  );

  return (
    <div className="min-h-screen xl:h-screen xl:overflow-hidden" data-screen-label="Famille">
      <div className="px-4 py-3 flex flex-col gap-3 xl:h-full">

        {/* Une ligne : les quatre onglets, et les gestes. Le reste de l'écran est pour la famille. */}
        <h1 className="sr-only">{tr("Famille")}</h1>
        <div className="flex items-end justify-between gap-x-6 gap-y-2 flex-wrap border-b border-border">
          <div role="tablist" aria-label={tr("Vues de la famille")} className="flex">
            {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => goTo({ tab: t.id })}
              className={`-mb-px border-b-2 px-4 pb-2.5 pt-1 text-base transition-colors ${tab === t.id ? 'border-brand font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{t.label}</button>)}
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end pb-2">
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
                    <DropdownMenuItem onSelect={() => navigate('/family/todo')}><ListChecks size={14} className="mr-2" />{tr("À vérifier et relier")}</DropdownMenuItem>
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
                {GENEART_READY && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => navigate(`/geneart${currentPerson && getPersonId(currentPerson) ? `?root=${getPersonId(currentPerson)}` : ''}`)}
                        title={tr("Envoyer l'arbre à GeneArt pour en faire une affiche (à partir de la personne sélectionnée)")}>
                  <Printer size={13} />{tr("Affiche")}
                </Button>}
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

        {tab !== 'sheet' && <div className="flex items-center gap-2">
          {side('roster', tr("le répertoire"), PanelLeft)}
          {tab !== 'life' && <div role="group" aria-label={tr("Forme de l'arbre")} className="flex min-w-0 flex-wrap gap-1.5">
            {options.map((v) => <Chip key={v.id} on={view === v.id} onClick={() => goTo(tab === 'charts' ? { charts: v.id } : { family: v.id })}>{v.label}</Chip>)}
          </div>}
          <div className="ml-auto flex items-center gap-1">
            {rootPerson && <Badge variant="outline" className="mr-1 gap-1.5 whitespace-nowrap"><Crown size={10} className="text-brand-accent" />{tr("Racine:")}{" "}<strong>{rootPerson.split(' ')[0]}</strong></Badge>}
            <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Précédent")} aria-label={tr("Précédent")} disabled={!canGoBack} onClick={goToPrevious}><ChevronLeft size={14} /></Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Suivant")} aria-label={tr("Suivant")} disabled={!canGoForward} onClick={goToNext}><ChevronRight size={14} /></Button>
            {view === 'orbital' && <Button variant="ghost" size="icon" className="h-8 w-8" title={tr("Anneaux")} aria-label={tr("Anneaux")} aria-pressed={showRings} onClick={() => setShowRings((v) => !v)}><Sparkles size={13} /></Button>}
            {tab !== 'life' && side('panel', tr("la fiche"), PanelRight)}
          </div>
        </div>}

        {tab === 'sheet' ? <div className="xl:min-h-0 xl:flex-1">{ready && personId
          ? <PersonSheet {...common} id={personId} refresh={refresh} start={sheetStart} onStarted={() => setSheetStart(undefined)} onOpenById={openPersonById} onChanged={refreshAfterTreeChange} onDetails={handleUpdateDetails} onPhotos={viewPhotos}
              onSetRoot={(n) => { setAsRoot(n); toast.success(tr("Racine définie")); }} onDelete={setDeleteConfirm} />
          : nobody}</div>
        : tab === 'life' ? <div className={`grid gap-3 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)] ${shown.roster ? 'lg:grid-cols-[220px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)]' : ''}`}>{roster}{ready && personId
          ? <LifeResearch name={currentPerson} id={personId} refresh={refresh} onOpenById={openPersonById} onSheet={openSheet} onPhotos={viewPhotos} />
          : nobody}</div>
        : <div className={`grid gap-3 items-start grid-cols-1 xl:flex-1 xl:min-h-0 xl:grid-rows-[minmax(0,1fr)] ${columns}`}>
          {roster}

          {/* Au centre : la vue choisie. */}
          <div className="h-[680px] overflow-hidden rounded-xl border border-border bg-[hsl(var(--background))] xl:h-full">
            {view === 'timeline' ? <FamilyTimeline familyPeople={familyPeople} focusName={currentPerson ?? ''} onFocus={(n) => navigateTo(n)} />
              : view === 'stats' ? <FamilyStats familyPeople={familyPeople} stats={stats} thumbnails={thumbnails} />
              : view === 'film' ? <FamilyFilm onOpenPerson={openPersonById} />
              : !ready ? nobody
              : view === 'nucleus' ? <Nucleus {...common} refresh={refresh} onSheet={openSheet} onPhotos={viewPhotos} />
              : view === 'extended' ? <Extended {...common} />
              : view === 'pedigree' ? <PedigreeTree familyPeople={familyPeople} focusName={currentPerson} onFocus={(n) => navigateTo(n)} stats={stats} idOf={getPersonId} onAdd={askRelative} onWhere={(n) => { navigateTo(n); goTo({ tab: 'life' }); }} />
              : view === 'descendants' || view === 'hourglass' ? <LineageTree familyPeople={familyPeople} focusName={currentPerson} rootName={rootPerson ?? undefined} mode={view} onFocus={(n) => navigateTo(n)} hoverName={hoverName} onHover={setHoverName} />
              : <FamilyTree familyPeople={familyPeople} focusName={currentPerson} rootName={rootPerson ?? undefined} stats={stats} hoverName={hoverName} onHover={setHoverName} onFocus={(n) => navigateTo(n)} treeStyle={view as TreeStyle} showRings={showRings} showLabels="name" thumbnails={thumbnails} />}
          </div>

          {/* RIGHT — person panel */}
          {!shown.panel ? null : currentPerson && currentPersonData ? (
            <div className="lg:col-span-full xl:col-span-1 xl:h-full xl:overflow-y-auto">
            <div role="group" aria-label={tr("Contenu du panneau")} className="mb-2 flex gap-1.5"><Chip on={place.panel === 'guide'} onClick={() => goTo({ panel: 'guide' })}>{tr("Repères")}</Chip><Chip on={place.panel === 'details'} onClick={() => goTo({ panel: 'details' })}>{tr("Modifier")}</Chip></div>
            {place.panel === 'guide' ? <Navigator {...common} labelOf={getLabelOf} onSheet={() => (inDesktop ? openSheet() : goTo({ panel: 'details' }))} alerts={issues} /> : <PersonPanel
              alerts={issues}
              name={currentPerson}
              isRoot={rootPerson === currentPerson}
              generation={currentPersonData.generation}
              gender={stats[currentPerson]?.gender}
              photos={stats[currentPerson]?.photos}
              completeness={stats[currentPerson]?.completeness ?? 100}
              missing={stats[currentPerson]?.profile?.missing}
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
            />}
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl p-4 text-sm text-muted-foreground">
              {tr("Sélectionne une personne dans le répertoire ou l'arbre pour voir son profil.")}
            </div>
          )}
        </div>}

        <footer className="flex flex-wrap items-baseline gap-x-4"><span className="text-xs text-muted-foreground">{tr("{0} personnes liées, {1} génération{2}", linkedCount, generations, generations > 1 ? 's' : '')}</span><FolderStatusBar refreshKey={linkedCount} /></footer>
      </div>

      <Dialog open={!!adding} onOpenChange={(o) => { if (!o) setAdding(null); }}>
        <DialogContent className="max-w-md"><DialogHeader><DialogTitle>{tr("Ajouter un proche")}</DialogTitle><DialogDescription className="sr-only">{adding?.label}</DialogDescription></DialogHeader>
          {adding && <QuickAdd only={adding.kind} personId={getPersonId(adding.label)} personName={adding.label} onAdd={async (kind, name, birth, existing) => { const ok = await handleAddRelative(kind, name, birth, existing, adding.label); if (ok) setAdding(null); return ok; }} />}
        </DialogContent>
      </Dialog>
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
