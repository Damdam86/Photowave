import { LOCALE, tr } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { QuickActions } from "@/components/QuickActions";
import { AdvancedSearch, SearchFilters } from "@/components/AdvancedSearch";
import { FaceTagging } from "@/components/FaceTagging";
import { FaceBubble } from '@/components/FaceBubble';
import { PhotoThumb, getThumb, forgetThumb } from "@/components/PhotoThumb";
import { toast } from "sonner";
import {
  FolderOpen, RefreshCw, Star, Tag, Users, MapPin, X, Sparkles, Plus, Grid3X3, Grid2X2, Rows3,
  ZoomIn, ZoomOut, Maximize, Play, Pause, RotateCcw, RotateCw, CalendarClock, FilePen, ScrollText, Undo2, ChevronDown, ChevronLeft, ChevronUp, ChevronRight, Wand2, AlertTriangle, PartyPopper, ScanFace, SlidersHorizontal, ListOrdered,
} from "lucide-react";
import { rememberPreview, thumbAtFullSize } from '@/lib/previewCache';
import { api, isDateUncertain, Album, LibraryFile, FileMetadata, FaceTag, VirtualAlbum, SmartRule, Facets, PersonOnFile, LifeEventInfo, Person, ActView, ActType, ActCounts } from "@/lib/api";
import { describeRule } from "@/lib/smartRule";
import { ActCard } from "@/components/ActCard";
import { GroupPhotoDialog } from '@/components/GroupPhotoDialog';
import { RetouchDialog } from '@/components/RetouchDialog';
import { ActDetails } from "@/components/ActDetails";
import { ACT_LABELS, actSummary } from "@/lib/acts";
import { closePdf, pdfPage } from "@/lib/pdf";

const PAGE_SIZE = 120;
const SLIDE_MS = 4000;
const EMPTY_FILTERS: SearchFilters = {
  query: '', dateRange: {}, camera: '', rating: [0],
  people: [], tags: [], location: '', fileType: '', orientation: '', hasGPS: null,
};

interface ScanProgress {
  albumId: number;
  processed: number;
  total: number;
  status: 'scanning' | 'done';
}

/** Filtres de l'écran → filtres appliqués par la base (sur TOUTE la bibliothèque, pas seulement sur ce qui est affiché). */
function toServerFilter(f: SearchFilters, extra: { undated?: boolean; noPeople?: boolean; eventId?: string | null; sure?: boolean; acts?: ActView | null; actType?: ActType | null }): Record<string, any> {
  const s: Record<string, any> = {};
  if (f.query.trim()) s.query = f.query.trim();
  if (f.rating[0] > 0) s.rating = f.rating[0];
  if (f.dateRange.from) s.dateFrom = f.dateRange.from.getTime();
  if (f.dateRange.to) s.dateTo = f.dateRange.to.getTime();
  if (f.camera) s.camera = f.camera;
  if (f.location) s.location = f.location;
  if (f.fileType) s.fileType = f.fileType;
  if (f.orientation) s.orientation = f.orientation;
  if (f.hasGPS !== null) s.hasGPS = f.hasGPS;
  if (f.people.length) s.people = f.people;
  if (f.tags?.length) s.tags = f.tags;
  if (extra.undated) s.undated = true;
  if (extra.sure) s.certainDate = true;
  if (extra.noPeople) s.noPeople = true;
  if (extra.acts) s.acts = extra.acts;
  if (extra.actType && extra.acts !== 'suggest') s.actType = extra.actType;
  if (extra.eventId) s.eventId = extra.eventId;
  return s;
}

/** Règle d'album intelligent correspondant aux filtres en cours (null s'il n'y a rien à enregistrer). */
function filtersToRule(f: SearchFilters): SmartRule | null {
  const r: SmartRule = {};
  if (f.tags?.length) r.tags = f.tags;
  if (f.people.length) r.people = f.people;
  if (f.rating[0] > 0) r.minRating = f.rating[0];
  if (f.dateRange.from) r.yearFrom = f.dateRange.from.getFullYear();
  if (f.dateRange.to) r.yearTo = f.dateRange.to.getFullYear();
  if (f.query.trim()) r.query = f.query.trim();
  return Object.keys(r).length ? r : null;
}

const EVENT_LABELS: Record<string, string> = {
  birth: tr("Naissance"), death: tr("Décès"), baptism: tr("Baptême"), marriage: tr("Mariage"), residence: tr("Résidence"), occupation: tr("Profession"),
  military: tr("Service militaire"), migration: tr("Migration"), education: tr("Études"), burial: tr("Inhumation"), other: tr("Événement"),
  'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès"),
};
const eventTitle = (e: LifeEventInfo) => `${EVENT_LABELS[e.event_type] ?? e.event_type} · ${e.person_name}${e.event_date ? ` · ${e.event_date}` : ''}`;

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
};

export default function Library({ acts = false }: { acts?: boolean }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  // Albums
  const [albums, setAlbums] = useState<Album[]>([]);
  const [currentAlbumId, setCurrentAlbumId] = useState<number | null>(null);
  const [valbums, setValbums] = useState<VirtualAlbum[]>([]);
  const [currentValbId, setCurrentValbId] = useState<number | null>(null);
  const [albumsLoaded, setAlbumsLoaded] = useState(false);

  // Photos affichées : chargées par pages depuis la base, selon les filtres.
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [crossAlbumMode, setCrossAlbumMode] = useState(false);
  // « Toutes les photos » : vue de l'ensemble des bibliothèques, par défaut (mémorisée)
  const [looseCount, setLooseCount] = useState(0);
  const [showAll, setShowAllState] = useState<boolean>(() => { try { return localStorage.getItem('pw.library.all') !== '0'; } catch { return true; } });
  const setShowAll = (v: boolean) => { setShowAllState(v); try { localStorage.setItem('pw.library.all', v ? '1' : '0'); } catch { /* stockage indisponible */ } };
  const [reloadTick, setReloadTick] = useState(0);
  const reqRef = useRef(0);
  const [valbShown, setValbShown] = useState(PAGE_SIZE);
  const [thumbVersion, setThumbVersion] = useState<Record<number, number>>({});
  const [facets, setFacets] = useState<Facets>({ cameras: [], locations: [], years: [], people: [] });
  const [undatedCount, setUndatedCount] = useState(0);
  const [undatedMode, setUndatedMode] = useState(false);
  const [noPeopleMode, setNoPeopleMode] = useState(false);
  const [eventId, setEventId] = useState<string | null>(null);
  const [eventInfo, setEventInfo] = useState<LifeEventInfo | null>(null);
  const [peopleInfo, setPeopleInfo] = useState<PersonOnFile[]>([]);

  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);

  // UI state
  const [sortBy, setSortBy] = useState('taken_date');
  const [gridSize, setGridSize] = useState('medium');
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const urlDriven = useRef(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Visionneuse
  const [previewItem, setPreviewItem] = useState<LibraryFile | null>(null);
  const [previewImages, setPreviewImages] = useState<ReadonlyMap<number, string>>(new Map());
  // PDF ouvert dans la visionneuse : page affichée, nombre de pages, échec éventuel
  const [pdf, setPdf] = useState<{ page: number; pages: number; image: string | null; error: boolean }>({ page: 1, pages: 0, image: null, error: false });
  const [previewThumb, setPreviewThumb] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  // Étiquetage des visages sur la grande photo : le calque suit exactement l'image (position, taille, zoom, déplacement).
  const [tagMode, setTagMode] = useState(false);
  const [showFaceBoxes, setShowFaceBoxes] = useState(false);
  const [overlayHost, setOverlayHost] = useState<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [imgBox, setImgBox] = useState({ l: 0, t: 0, w: 0, h: 0 });
  const measureImg = useCallback(() => { const i = imgRef.current; if (i) setImgBox({ l: i.offsetLeft, t: i.offsetTop, w: i.offsetWidth, h: i.offsetHeight }); }, []);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [playing, setPlaying] = useState(false);

  // Actes et documents : même écran, autre contenu (voir acts.cjs)
  const [actView, setActView] = useState<ActView>('acts');
  const [actCounts, setActCounts] = useState<ActCounts>({ acts: 0, todo: 0, suggest: 0, types: [], years: [], people: [] });
  const [actType, setActType] = useState<ActType | null>(null);
  const [actIds, setActIds] = useState<number[]>([]);

  // Dialogues
  const [smartOpen, setSmartOpen] = useState(false);
  const [smartName, setSmartName] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [dateValue, setDateValue] = useState('');

  // Venu d'une année de « Personnes, lieux, années » : on ne montre que les dates sûres, comme le nombre annoncé.
  const sure = searchParams.get('sure') === '1' && filters.dateRange.from?.getFullYear() === Number(searchParams.get('year'));
  const serverFilter = useMemo(() => toServerFilter(filters, { sure, undated: undatedMode, noPeople: noPeopleMode, eventId, acts: acts ? actView : null, actType }), [filters, sure, undatedMode, noPeopleMode, eventId, acts, actView, actType]);
  const filterKey = JSON.stringify(serverFilter);
  const manyPlaces = albums.length + (looseCount > 0 ? 1 : 0) > 1;       // plusieurs dossiers, ou un dossier et des photos ajoutées seules
  const allPhotosView = !crossAlbumMode && (acts || albums.length === 0 || (showAll && manyPlaces));
  const scopeAll = crossAlbumMode || allPhotosView;
  const albumScope = scopeAll ? null : currentAlbumId;

  // ─── Init ──────────────────────────────────────────────────────────────────

  const [persons, setPersons] = useState<Person[]>([]);
  const refreshSideData = useCallback(() => {
    api.listPersons().then(setPersons).catch(() => {});
    api.getFacets(null).then(setFacets).catch(() => {});
    api.countFiles(null, { undated: true }).then(setUndatedCount).catch(() => {});
    api.listValbums().then(setValbums).catch(() => {});
    api.actCounts().then(r => { if (r.success) setActCounts(r); }).catch(() => {});
  }, []);

  const loadAlbums = async () => {
    const [list, stats] = await Promise.all([api.listAlbums(), api.getStats().catch(() => null)]);
    setLooseCount(stats?.loose ?? 0);
    setAlbums(list);
    setAlbumsLoaded(true);
    setCurrentAlbumId(cur => (list.length > 0 && cur === null ? list[0].id : cur));
    refreshSideData();
  };

  useEffect(() => {
    document.title = acts ? tr("PhotoWave — Actes et documents") : tr("PhotoWave — Photos");
    loadAlbums();

    window.electronAPI.on('scan:progress', (_event: any, progress: ScanProgress) => {
      setScanProgress(progress);
      if (progress.status === 'done') {
        if ((progress as { error?: string }).error) toast.error((progress as { error?: string }).error as string);
        setTimeout(() => setScanProgress(null), 2000);
        loadAlbums();
        setReloadTick(t => t + 1);
      }
    });
    window.electronAPI.on('menu:add-library', () => handleAddLibrary());

    return () => {
      window.electronAPI.removeAllListeners('scan:progress');
      window.electronAPI.removeAllListeners('menu:add-library');
    };
  }, []);

  // Filtres venant de l'adresse (liens depuis Collections, Tags, Famille…)
  useEffect(() => {
    const year = searchParams.get('year');
    const people = searchParams.get('people');
    const location = searchParams.get('location');
    const valb = searchParams.get('valb');
    const tag = searchParams.get('tag');
    const undated = searchParams.get('undated') === '1';
    const noPeople = searchParams.get('noPeople') === '1';
    const event = searchParams.get('event');

    if (!year && !people && !location && !valb && !tag && !undated && !noPeople && !event) {
      setCrossAlbumMode(false);
      setCurrentValbId(null);
      setUndatedMode(false); setNoPeopleMode(false); setEventId(null);
      if (urlDriven.current) { setFilters(EMPTY_FILTERS); urlDriven.current = false; }
      return;
    }
    urlDriven.current = true;
    setUndatedMode(undated); setNoPeopleMode(noPeople); setEventId(event);
    setSelectedIds(new Set());

    if (valb) {
      setCurrentValbId(parseInt(valb));
      setCrossAlbumMode(true);
      setFilters(EMPTY_FILTERS);
      return;
    }
    setCurrentValbId(null);
    setCrossAlbumMode(true);
    setActType(null); setActView('acts');
    setFilters({
      ...EMPTY_FILTERS,
      ...(year ? { dateRange: { from: new Date(parseInt(year), 0, 1), to: new Date(parseInt(year), 11, 31, 23, 59, 59) } } : {}),
      ...(people ? { people: [people] } : {}),
      ...(location ? { location } : {}),
      ...(tag ? { tags: [tag] } : {}),
    });
  }, [searchParams]);

  useEffect(() => {
    if (!eventId) { setEventInfo(null); return; }
    api.eventInfo(eventId).then(r => setEventInfo(r.event)).catch(() => setEventInfo(null));
  }, [eventId, reloadTick]);

  // Personnes de la photo ouverte, avec leur âge ce jour-là.
  const peopleKey = previewItem ? `${previewItem.id}:${previewItem.people.join('|')}:${previewItem.taken_date ?? ''}` : '';
  useEffect(() => {
    if (!previewItem) { setPeopleInfo([]); return; }
    let cancelled = false;
    api.peopleOnFile(previewItem.id).then(r => { if (!cancelled && r.success) setPeopleInfo(r.people); }).catch(() => {});
    return () => { cancelled = true; };
  }, [peopleKey]);

  // ─── Chargement des photos ─────────────────────────────────────────────────

  // Photos d'une bibliothèque ou résultat d'une recherche : la base filtre et pagine.
  useEffect(() => {
    if (currentValbId !== null) return;
    if (!scopeAll && currentAlbumId === null) return;
    const req = ++reqRef.current;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const [page, count] = await Promise.all([
          api.listFiles(albumScope as number, { offset: 0, limit: PAGE_SIZE, sort: sortBy, filter: serverFilter }),
          api.countFiles(albumScope, serverFilter),
        ]);
        if (req !== reqRef.current) return;
        setFiles(page);
        setTotal(count);
        setHasMore(page.length === PAGE_SIZE);
      } catch (err) {
        console.error('loadFiles error:', err);
        if (req === reqRef.current) toast.error(tr("Erreur lors du chargement des photos"));
      } finally {
        if (req === reqRef.current) setLoading(false);
      }
    }, filters.query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [albumScope, scopeAll, currentAlbumId, currentValbId, sortBy, filterKey, reloadTick]);

  // Album (manuel ou intelligent) : chargé en entier, puis affiché par tranches.
  useEffect(() => {
    if (currentValbId === null) return;
    const req = ++reqRef.current;
    setLoading(true);
    setValbShown(PAGE_SIZE);
    api.getValbFiles(currentValbId).then(list => {
      if (req !== reqRef.current) return;
      setFiles(list);
      setTotal(list.length);
      setHasMore(false);
    }).catch(() => {}).finally(() => { if (req === reqRef.current) setLoading(false); });
  }, [currentValbId, reloadTick]);

  const loadMore = useCallback(async () => {
    if (currentValbId !== null) { setValbShown(n => n + PAGE_SIZE); return; }
    if (loading || !hasMore) return;
    const req = reqRef.current;
    setLoading(true);
    try {
      const page = await api.listFiles(albumScope as number, { offset: files.length, limit: PAGE_SIZE, sort: sortBy, filter: serverFilter });
      if (req !== reqRef.current) return;
      setFiles(prev => [...prev, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } catch { toast.error(tr("Erreur lors du chargement des photos")); }
    finally { if (req === reqRef.current) setLoading(false); }
  }, [currentValbId, loading, hasMore, albumScope, files.length, sortBy, serverFilter]);

  // Filtrage local, uniquement pour un album (déjà chargé en entier).
  const valbFiltered = useMemo(() => {
    if (currentValbId === null) return files;
    let result = files;
    if (filters.query.trim()) {
      const q = filters.query.toLowerCase();
      result = result.filter(f => f.name.toLowerCase().includes(q) || (f.tags || []).some(t => t.toLowerCase().includes(q))
        || (f.people || []).some(p => p.toLowerCase().includes(q)) || (f.location || '').toLowerCase().includes(q));
    }
    if (filters.rating[0] > 0) result = result.filter(f => f.rating >= filters.rating[0]);
    if (filters.people.length) result = result.filter(f => filters.people.some(p => f.people.includes(p)));
    if (filters.tags?.length) result = result.filter(f => filters.tags.some(t => f.tags.includes(t)));
    return result;
  }, [files, filters, currentValbId]);

  const displayed = useMemo(
    () => (currentValbId !== null ? valbFiltered.slice(0, valbShown) : files),
    [currentValbId, valbFiltered, valbShown, files],
  );
  const moreToShow = currentValbId !== null ? valbShown < valbFiltered.length : hasMore;
  const shownTotal = currentValbId !== null ? valbFiltered.length : total;

  // Défilement progressif : la suite se charge quand on approche du bas.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !moreToShow || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) loadMoreRef.current(); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [moreToShow, displayed.length]);

  // ─── Actions ───────────────────────────────────────────────────────────────

  const handleAddLibrary = async () => {
    const result = await api.addAlbum();
    if (result) {
      toast.success(tr("Bibliothèque \"{0}\" ajoutée — scan en cours…", result.name));
      await loadAlbums();               // la liste des dossiers doit connaître le nouveau avant de le sélectionner
      setCurrentAlbumId(result.id);
      setReloadTick(t => t + 1);
    }
  };

  const handleRescan = async () => {
    if (currentAlbumId === null) return;
    await api.rescanAlbum(currentAlbumId);
    toast.success(tr("Rescan lancé…"));
  };

  const patchLocal = (fileId: number, patch: Partial<LibraryFile>) => {
    setFiles(prev => prev.map(f => (f.id === fileId ? { ...f, ...patch } : f)));
    setPreviewItem(prev => (prev && prev.id === fileId ? { ...prev, ...patch } : prev));
  };

  const handleMetadataUpdate = async (fileId: number, metadata: Partial<FileMetadata>) => {
    await api.updateMetadata(fileId, metadata);
    const f = files.find(x => x.id === fileId) ?? (previewItem?.id === fileId ? previewItem : undefined);
    if (!f) return;
    patchLocal(fileId, {
      rating: metadata.rating ?? f.rating,
      comments: metadata.comments ?? f.comments,
      is_favorite: metadata.isFavorite !== undefined ? (metadata.isFavorite ? 1 : 0) : f.is_favorite,
      tags: metadata.tags ?? f.tags,
      people: metadata.people ?? f.people,
      location: metadata.location ?? f.location,
      ...(metadata.faceTags !== undefined ? { face_tags: metadata.faceTags as LibraryFile['face_tags'] } : {}),
    });
    if (metadata.tags || metadata.people) refreshSideData();
  };

  // Un cadre dessiné à la main a un identifiant « tag_… » ; un visage reconnu automatiquement, celui de la ligne de la table des visages (UUID).
  const isRecognizedFace = (t: FaceTag) => !String(t.id).startsWith('tag_');
  const unassignFaces = async (tags: FaceTag[]) => {
    for (const t of tags) if (isRecognizedFace(t)) await window.electronAPI?.invoke('faces:unassign', String(t.id));
  };

  const handleFaceTagsChange = async (faceTags: FaceTag[], picked?: Person) => {
    if (!previewItem) return;
    if (picked) await window.electronAPI?.invoke('pg:media:link-person', { file_id: previewItem.id, person_id: picked.id });     // la bonne fiche, même parmi des homonymes
    const before: FaceTag[] = previewItem.face_tags || [];
    const removed = before.filter(b => !faceTags.some(t => t.id === b.id));
    await unassignFaces(removed);                      // défait aussi l'attribution côté reconnaissance de visages
    const peopleFromFaces = [...new Set(faceTags.map(t => t.person).filter(Boolean))];
    // Une personne dont on vient de retirer le dernier cadre n'est plus sur la photo ; les autres personnes de la photo sont conservées.
    const gone = new Set(removed.map(t => t.person).filter(p => p && !peopleFromFaces.includes(p)));
    const merged = [...new Set([...(previewItem.people || []).filter(p => !gone.has(p)), ...peopleFromFaces])];
    await handleMetadataUpdate(previewItem.id, { faceTags, people: merged });
  };

  /** Retire une personne de la photo ouverte (étiquette, cadres dessinés, attribution des visages reconnus). Le fichier n'est pas touché. */
  const removePersonFromPhoto = async (name: string) => {
    if (!previewItem) return;
    const tags: FaceTag[] = previewItem.face_tags || [];
    await unassignFaces(tags.filter(t => t.person === name));
    await handleMetadataUpdate(previewItem.id, { faceTags: tags.filter(t => t.person !== name), people: (previewItem.people || []).filter(p => p !== name) });
    toast.success(tr("{0} retiré(e) de cette photo", name));
  };

  const updatePreviewItem = (updates: any) => {
    if (!previewItem) return;
    const meta: FileMetadata = {};
    if (updates.rating !== undefined) meta.rating = updates.rating;
    if (updates.keywords !== undefined) meta.tags = updates.keywords;
    if (updates.people !== undefined) meta.people = updates.people;
    if (updates.location !== undefined) meta.location = updates.location;
    if (updates.gps_lat !== undefined) meta.gps_lat = updates.gps_lat;
    if (updates.gps_lon !== undefined) meta.gps_lon = updates.gps_lon;
    if (updates.comments !== undefined) meta.comments = updates.comments;
    handleMetadataUpdate(previewItem.id, meta);
  };

  const [retouch, setRetouch] = useState<LibraryFile | null>(null);
  const [revert, setRevert] = useState<LibraryFile | null>(null);
  const [original, setOriginal] = useState<{ of: number; src: string } | null>(null);        // l'original, le temps de le comparer
  const showOriginal = async (on: boolean) => {
    if (!on || !previewItem?.edited_from) { setOriginal(null); return; }
    const of = previewItem.id, src = await window.electronAPI?.invoke('files:get-preview', previewItem.edited_from);
    if (src) setOriginal({ of, src }); else toast.error(tr("L'original n'est plus sur le disque."));
  };
  const doRevert = async () => {
    if (!revert) return;
    const r = await window.electronAPI?.invoke('retouch:revert', revert.id);
    setRevert(null);
    if (!r?.success) { toast.error(r?.error || tr("Action impossible")); return; }
    toast.success(tr("L'original a repris sa place"));
    setRetouch(null); closeViewer(); setReloadTick(t => t + 1); void loadAlbums();
  };
  const [naming, setNaming] = useState<LibraryFile | null>(null);
  /** L'image de ces photos a changé : vignettes et aperçus gardés en mémoire à refaire. */
  const refreshImages = (ids: number[]) => {
    ids.forEach(forgetThumb);
    setThumbVersion(prev => { const n = { ...prev }; ids.forEach(i => { n[i] = (n[i] || 0) + 1; }); return n; });
    setPreviewImages(prev => { const n = new Map(prev); ids.forEach(i => n.delete(i)); return n; });
  };
  const rotate = async (ids: number[], turns: number) => {
    const res = await api.rotateFiles(ids, turns);
    if (!res.success) { toast.error(res.error || tr("Rotation impossible")); return; }
    refreshImages(ids);
    if (Math.abs(turns) % 2 === 1) {
      setFiles(prev => prev.map(f => (ids.includes(f.id) ? { ...f, width: f.height, height: f.width } : f)));
      setPreviewItem(prev => (prev && ids.includes(prev.id) ? { ...prev, width: prev.height, height: prev.width } : prev));
    }
  };

  const openDating = () => {
    if (!previewItem) return;
    const known = previewItem.taken_date && !isDateUncertain(previewItem) ? new Date(previewItem.taken_date).toLocaleDateString('fr-FR') : '';
    setDateValue(previewItem.date_text || known); setSelectedIds(new Set()); setDateOpen(true);
  };
  const applyDate = async () => {
    const ids = previewItem && selectedIds.size === 0 ? [previewItem.id] : Array.from(selectedIds);
    if (!dateValue || !ids.length) return;
    const res = await api.setFilesDate(ids, dateValue.trim());
    if (!res.success) { toast.error(res.error || tr("Date invalide")); return; }
    toast.success(tr("{0} photo{1} datée{2} : {3}", res.count, (res.count ?? 0) > 1 ? 's' : '', (res.count ?? 0) > 1 ? 's' : '', dateValue.trim()));
    setDateOpen(false);
    // La photo ouverte prend sa nouvelle date tout de suite (les âges se recalculent avec elle).
    if (previewItem && ids.includes(previewItem.id) && res.taken_date != null) setPreviewItem({ ...previewItem, taken_date: res.taken_date, date_text: res.date_text ?? null, date_source: 'user' });
    setSelectedIds(new Set());
    setReloadTick(t => t + 1);
    refreshSideData();
  };

  const afterActs = () => { setSelectedIds(new Set()); setReloadTick(t => t + 1); refreshSideData(); };
  const backToPhotos = async (ids: number[]) => {
    const r = await api.actRemove(ids);
    if (!r.success) { toast.error(r.error || tr("Erreur")); return; }
    toast.success(tr("{0} {0|fichier retiré|fichiers retirés} des actes", ids.length));
    afterActs();
  };
  const addActFiles = async () => {
    const r = await api.actAddFiles();
    if (!r.success) { toast.error(r.error || tr("Erreur")); return; }
    if (r.errors.length) toast.error(tr("{0} {0|fichier n'a pas pu être ajouté|fichiers n'ont pas pu être ajoutés} : {1}", r.errors.length, r.errors.slice(0, 3).join(', ')));
    if (!r.ids.length) return;
    toast.success(tr("{0} {0|document ajouté|documents ajoutés}", r.ids.length), { duration: 8000, ...(r.ids.length === 1 ? { action: { label: tr("Décrire…"), onClick: () => setActIds(r.ids) } } : {}) });
    setActView('todo');
    afterActs();
  };
  /** Classe tout de suite (un geste suffit pour nettoyer le fil) ; la description vient quand on veut. */
  const setAside = async (ids: number[]) => {
    const r = await api.actSetAside(ids);
    if (!r.success) { toast.error(r.error || tr("Erreur")); return; }
    toast.success(tr("{0} {0|fichier rangé|fichiers rangés} avec les actes", ids.length), {
      duration: 8000, action: { label: tr("Décrire…"), onClick: () => setActIds(ids) }, cancel: { label: tr("Annuler##défaire"), onClick: () => { void backToPhotos(ids); } },
    });
    closeViewer();
    afterActs();
  };

  const smartRule = useMemo(() => filtersToRule(filters), [filters]);
  const openSmartDialog = () => {
    setSmartName(smartRule?.tags?.length === 1 ? smartRule.tags[0][0].toUpperCase() + smartRule.tags[0].slice(1)
      : smartRule?.people?.length === 1 ? smartRule.people[0] : '');
    setSmartOpen(true);
  };
  const createSmartAlbum = async () => {
    if (!smartRule || !smartName.trim()) return;
    const res: any = await api.createValb(smartName.trim(), smartRule);
    if (res?.error) { toast.error(res.error); return; }
    toast.success(tr("Album « {0} » créé — il se remplit tout seul ({1} photo{2} pour l'instant)", smartName.trim(), res.file_count, res.file_count > 1 ? 's' : ''));
    setSmartOpen(false);
    refreshSideData();
  };

  // ─── Rattacher des photos à un événement de vie ────────────────────────────
  const [eventOpen, setEventOpen] = useState(false);
  const [evPeople, setEvPeople] = useState<Person[]>([]);
  const [evPerson, setEvPerson] = useState('');
  const [evExisting, setEvExisting] = useState<{ id: string; event_type: string; event_date: string | null; place_label: string | null }[]>([]);
  const [evChoice, setEvChoice] = useState('_new');
  const [evType, setEvType] = useState('marriage');
  const [evDate, setEvDate] = useState('');
  const [evPlace, setEvPlace] = useState('');

  const openEventDialog = () => {
    setEvPerson(''); setEvExisting([]); setEvChoice('_new'); setEvDate(''); setEvPlace(''); setEvType('marriage');
    api.listPersons().then(setEvPeople).catch(() => setEvPeople([]));
    setEventOpen(true);
  };
  useEffect(() => {
    if (!evPerson) { setEvExisting([]); return; }
    window.electronAPI.invoke('genealogy:events-list', evPerson).then((l: any) => { setEvExisting(Array.isArray(l) ? l : []); setEvChoice('_new'); }).catch(() => {});
  }, [evPerson]);
  const attachToEvent = async () => {
    const ids = Array.from(selectedIds);
    if (!evPerson || !ids.length) return;
    let id = evChoice;
    if (id === '_new') {
      const created = await window.electronAPI.invoke('genealogy:event-save', { personId: evPerson, patch: { event_type: evType, event_date: evDate || undefined, place_label: evPlace || undefined } });
      if (!created?.success) { toast.error(created?.error || tr("Événement non créé")); return; }
      id = created.event.id;
    }
    const res = await api.linkEventFiles(id, ids);
    if (!res.success) { toast.error(res.error || tr("Rattachement impossible")); return; }
    toast.success(tr("{0} photo{1} rattachée{2} à l'événement", ids.length, ids.length > 1 ? 's' : '', ids.length > 1 ? 's' : ''));
    setEventOpen(false); setSelectedIds(new Set());
    navigate(`/library?event=${id}`);
  };

  // ─── Visionneuse ───────────────────────────────────────────────────────────

  const openViewer = (file: LibraryFile) => { setPreviewItem(file); };
  const closeViewer = () => { closePdf(); setOriginal(null); setPreviewItem(null); setPlaying(false); setTagMode(false); setZoom(1); setPan({ x: 0, y: 0 }); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };

  const stepViewer = useCallback((dir: 1 | -1) => {
    if (!previewItem) return false;
    const i = displayed.findIndex(f => f.id === previewItem.id);
    const next = displayed[i + dir];
    if (next) { setPreviewItem(next); return true; }
    if (dir === 1 && moreToShow) loadMoreRef.current();
    return false;
  }, [previewItem, displayed, moreToShow]);

  // Change de photo : zoom remis à zéro, miniature (affichée en attendant la grande image) et grande image chargées.
  useEffect(() => {
    setZoom(1); setPan({ x: 0, y: 0 });
    if (!previewItem) { setPreviewThumb(null); return; }
    let cancelled = false;
    setPreviewThumb(null);
    getThumb(previewItem.id).then(b => { if (!cancelled) setPreviewThumb(b); });
    return () => { cancelled = true; };
  }, [previewItem?.id]);

  useEffect(() => {
    if (!previewItem) return;
    let cancelled = false;
    const load = (id: number) => {
      if (previewImages.has(id) || displayed.find(f => f.id === id)?.file_type === 'pdf') return;
      api.getPreview(id).then(b64 => {
        if (cancelled || !b64) return;
        setPreviewImages(prev => rememberPreview(prev, id, b64, previewItem.id));
      }).catch(() => {});
    };
    load(previewItem.id);
    const i = displayed.findIndex(f => f.id === previewItem.id);   // la suivante est préparée pour un passage instantané
    if (displayed[i + 1]) load(displayed[i + 1].id);
    return () => { cancelled = true; };
  }, [previewItem?.id, previewImages.get(previewItem?.id ?? -1)]);

  const isPdf = previewItem?.file_type === 'pdf';
  useEffect(() => { setPdf({ page: 1, pages: 0, image: null, error: false }); }, [previewItem?.id]);
  useEffect(() => {
    if (!previewItem || !isPdf) return;
    let cancelled = false;
    pdfPage({ file: previewItem.id }, pdf.page, 2400, true)
      .then(p => { if (!cancelled) setPdf(s => (p ? { ...s, pages: p.pages, image: p.jpeg } : { ...s, error: true })); })
      .catch(() => { if (!cancelled) setPdf(s => ({ ...s, error: true })); });
    return () => { cancelled = true; };
  }, [previewItem?.id, isPdf, pdf.page]);
  const turnPage = (dir: 1 | -1) => { setZoom(1); setPan({ x: 0, y: 0 }); setPdf(s => ({ ...s, page: Math.min(Math.max(1, s.page + dir), s.pages || 1) })); };

  // Diaporama
  useEffect(() => {
    if (!playing || !previewItem) return;
    const t = setTimeout(() => { if (!stepViewer(1)) setPlaying(false); }, SLIDE_MS);
    return () => clearTimeout(t);
  }, [playing, previewItem, stepViewer]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else viewerRef.current?.requestFullscreen?.().catch(() => toast.error(tr("Plein écran indisponible")));
  };
  const zoomBy = (factor: number) => setZoom(z => { const n = Math.min(8, Math.max(1, z * factor)); if (n === 1) setPan({ x: 0, y: 0 }); return n; });

  useEffect(() => {
    if (!previewItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e.target) || actIds.length > 0 || retouch || revert) return;       // la description d'un acte est ouverte par-dessus
      // Sur un bouton, Espace et Entrée gardent leur sens habituel (activer le bouton).
      if ((e.target as HTMLElement | null)?.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
      switch (e.key) {
        case 'ArrowRight': e.preventDefault(); stepViewer(1); break;
        case 'ArrowLeft': e.preventDefault(); stepViewer(-1); break;
        case ' ': e.preventDefault(); setPlaying(p => !p); break;
        case 'PageDown': if (isPdf) { e.preventDefault(); turnPage(1); } break;
        case 'PageUp': if (isPdf) { e.preventDefault(); turnPage(-1); } break;
        case 'r': if (isPdf) break; e.preventDefault(); rotate([previewItem.id], 1); break;
        case 'R': if (isPdf) break; e.preventDefault(); rotate([previewItem.id], -1); break;
        case 'f': e.preventDefault(); toggleFullscreen(); break;
        case '+': case '=': e.preventDefault(); zoomBy(1.4); break;
        case '-': e.preventDefault(); zoomBy(1 / 1.4); break;
        case '0': e.preventDefault(); setZoom(1); setPan({ x: 0, y: 0 }); break;
        case 't': case 'T': if (isPdf) break; e.preventDefault(); setTagMode(t => !t); break;
        case 'n': case 'N': e.preventDefault(); setShowFaceBoxes(v => !v); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewItem, stepViewer, isPdf, actIds, retouch, revert]);

  // ─── Rendu ─────────────────────────────────────────────────────────────────

  const currentAlbum = albums.find(a => a.id === currentAlbumId);
  const currentValb = valbums.find(v => v.id === currentValbId);
  // Le calque d'étiquetage doit rester exactement sur la photo : on le remesure au chargement, au redimensionnement et au changement de photo.
  useEffect(() => {
    if (!previewItem) return;
    measureImg();
    const ro = new ResizeObserver(measureImg);
    if (viewerRef.current) ro.observe(viewerRef.current);
    if (imgRef.current) ro.observe(imgRef.current);
    window.addEventListener('resize', measureImg);
    return () => { ro.disconnect(); window.removeEventListener('resize', measureImg); };
  }, [previewItem?.id, previewImages, previewThumb, pdf.image, measureImg]);
  useEffect(() => { setTagMode(false); }, [previewItem?.id]);

  const namedFaces = useMemo(() => ((previewItem?.face_tags || []) as FaceTag[]).filter(t => t.person), [previewItem?.face_tags]);
  const comparing = !!original && original.of === previewItem?.id;
  const bigImage = !previewItem ? null : comparing ? original.src : isPdf ? pdf.image : previewImages.get(previewItem.id);
  const viewerSrc = bigImage ? `data:image/jpeg;base64,${bigImage}` : previewItem && previewThumb ? thumbAtFullSize(previewThumb, isPdf ? null : previewItem.width, previewItem.height) : null;
  const viewerIndex = previewItem ? displayed.findIndex(f => f.id === previewItem.id) : -1;
  const toSavedItem = (f: LibraryFile) => ({
    id: String(f.id), name: f.name, ext: f.file_type, kind: 'image' as const, width: f.width, height: f.height,
    rating: f.rating, keywords: f.tags, people: f.people, location: f.location,
    exif: f.e_make ? { Make: f.e_make, Model: f.e_model } : undefined,
  });

  if (albumsLoaded && albums.length === 0 && looseCount === 0 && !loading && !acts) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-6 max-w-md">
          <div className="w-24 h-24 bg-brand/10 rounded-3xl flex items-center justify-center mx-auto">
            <FolderOpen className="w-12 h-12 text-brand" />
          </div>
          <h1 className="text-3xl font-bold">{tr("Bienvenue dans PhotoWave")}</h1>
          <p className="text-muted-foreground">
            {tr("Ajoutez un dossier de photos pour commencer. L'application scanera automatiquement toutes vos images.")}
          </p>
          <Button size="lg" onClick={handleAddLibrary} className="bg-gradient-primary text-brand-contrast">
            <Plus className="w-5 h-5 mr-2" />
            {tr("Ajouter une bibliothèque")}
          </Button>
        </div>
      </div>
    );
  }

  const gridCols = gridSize === 'small' ? 'grid-cols-6' : gridSize === 'medium' ? 'grid-cols-4' : 'grid-cols-2';
  const title = acts ? tr("Actes et documents") : currentValbId
    ? (currentValb?.name ?? 'Album')
    : eventId ? (eventInfo ? `${eventTitle(eventInfo)}` : tr("Événement"))
    : noPeopleMode ? tr("Photos à identifier")
    : undatedMode ? tr("Photos à dater")
    : crossAlbumMode ? tr("Recherche") : allPhotosView ? tr("Toutes les photos") : (currentAlbum?.name || tr("Bibliothèque"));
  const hasActiveFilters = !!actType || JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto p-6 space-y-6">

        {/* En-tête */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            {manyPlaces && albums.length > 0 && !crossAlbumMode && !acts && (
              <Select value={allPhotosView ? '_all' : String(currentAlbumId)} onValueChange={v => { if (v === '_all') setShowAll(true); else { setShowAll(false); setCurrentAlbumId(Number(v)); } }}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder={tr("Bibliothèque")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Toutes les photos ({0})", albums.reduce((n, a) => n + (a.total || 0), looseCount))}</SelectItem>
                  {albums.map(a => (
                    <SelectItem key={a.id} value={String(a.id)}>{a.name} ({a.total})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {acts ? (
              <Button onClick={addActFiles} variant="outline" size="sm" title={tr("PDF ou images, où qu'ils soient sur l'ordinateur. Ils restent à leur place.")}>
                <Plus className="w-4 h-4 mr-2" />
                {tr("Ajouter des documents…")}
              </Button>
            ) : (
              <Button onClick={handleAddLibrary} variant="outline" size="sm">
                <Plus className="w-4 h-4 mr-2" />
                {tr("Ajouter un dossier")}
              </Button>
            )}
            {currentAlbumId && !scopeAll && (
              <Button onClick={handleRescan} variant="ghost" size="sm">
                <RefreshCw className="w-4 h-4 mr-2" />
                {tr("Actualiser")}
              </Button>
            )}
          </div>

          <div className="text-center flex-1 min-w-[200px]">
            <h1 className="text-3xl font-bold text-foreground flex items-center justify-center gap-2">
              {currentValb?.rule && <Sparkles className="w-6 h-6 text-brand" aria-label={tr("Album intelligent")} />}
              {title}
            </h1>
            <p className="text-sm text-muted-foreground">
              {acts ? tr("{0} {0|document|documents}", shownTotal ?? '…') : tr("{0} photo{1}", shownTotal ?? '…', (shownTotal ?? 0) !== 1 ? 's' : '')}
              {currentValb?.rule && <>{" "}{tr("· album intelligent : {0}", describeRule(currentValb.rule))}{" "}<button className="text-brand underline" onClick={() => navigate(`/collections?edit=${currentValb.id}`)}>{tr("Modifier")}</button></>}
              {selectedIds.size > 0 && tr(" • {0} sélectionnée{1}", selectedIds.size, selectedIds.size > 1 ? 's' : '')}
            </p>
            {(crossAlbumMode || undatedMode || noPeopleMode || eventId) && (
              <button
                className="text-xs text-brand underline mt-0.5"
                onClick={() => {
                  setCrossAlbumMode(false); setCurrentValbId(null); setUndatedMode(false); setNoPeopleMode(false); setEventId(null); setFilters(EMPTY_FILTERS);
                  if (acts) { navigate('/acts'); return; }
                  if (currentValbId !== null) { navigate('/collections'); return; }
                  if (searchParams.toString()) window.history.replaceState(null, '', window.location.pathname + '#/library');
                }}
              >
                {acts ? tr("Voir tous les actes") : currentValbId !== null ? tr("Tous les albums") : tr("Retour à la bibliothèque")}
              </button>
            )}
          </div>

          <div className="flex gap-2 flex-wrap justify-end">
            {undatedCount > 0 && currentValbId === null && !acts && (
              <Button
                variant={undatedMode ? 'default' : 'outline'} size="sm" className="h-10 gap-1.5"
                onClick={() => { setUndatedMode(m => !m); setCrossAlbumMode(true); }}
                title={tr("Photos dont la date n'est qu'une estimation (scans, photos sans date de prise de vue)")}
              >
                <CalendarClock className="w-4 h-4" />{tr("À dater ({0})", undatedCount)}
              </Button>
            )}
            {smartRule && currentValbId === null && !acts && (
              <Button variant="outline" size="sm" className="h-10 gap-1.5" onClick={openSmartDialog}
                title={tr("Enregistre ces filtres : l'album se remplira tout seul avec les futures photos qui correspondent")}>
                <Sparkles className="w-4 h-4" />{tr("Enregistrer en album")}
              </Button>
            )}
            <Select
              value={filters.dateRange.from ? String(filters.dateRange.from.getFullYear()) : '_all'}
              onValueChange={v => {
                if (v === '_all') setFilters(prev => ({ ...prev, dateRange: {} }));
                else {
                  const y = parseInt(v);
                  setFilters(prev => ({ ...prev, dateRange: { from: new Date(y, 0, 1), to: new Date(y, 11, 31, 23, 59, 59) } }));
                }
              }}
            >
              <SelectTrigger className="w-28"><SelectValue placeholder={tr("Année")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">{acts ? tr("Années") : tr("Toutes")}</SelectItem>
                {(acts && actView !== 'suggest' ? actCounts.years : facets.years).map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>

            <Select value={gridSize} onValueChange={setGridSize}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="small"><Grid3X3 className="w-4 h-4 inline mr-1" />{tr("Petit")}</SelectItem>
                <SelectItem value="medium"><Grid2X2 className="w-4 h-4 inline mr-1" />{tr("Moyen")}</SelectItem>
                <SelectItem value="large"><Rows3 className="w-4 h-4 inline mr-1" />{tr("Grand")}</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="taken_date">{acts ? tr("Date de l'acte") : tr("Date de prise")}</SelectItem>
                <SelectItem value="name">{tr("Nom")}</SelectItem>
                {!acts && <SelectItem value="rating">{tr("Note")}</SelectItem>}
                <SelectItem value="modified_at">{tr("Modifié")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {scanProgress && (
          <div className="bg-brand/10 border border-brand/20 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-brand font-medium">
                {scanProgress.status === 'done' ? tr("✓ Scan terminé") : tr("Scan en cours… {0} / {1}", scanProgress.processed, scanProgress.total)}
              </span>
            </div>
            <Progress value={scanProgress.total ? (scanProgress.processed / scanProgress.total) * 100 : 0} className="h-1.5" />
          </div>
        )}

        <AdvancedSearch
          filters={filters}
          onFiltersChange={setFilters}
          placeholder={acts ? tr("Rechercher une personne, un type d'acte, un lieu…") : undefined}
          availableCameras={facets.cameras}
          availablePeople={acts ? actCounts.people : facets.people}
          availableLocations={facets.locations}
        />

        {acts && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tr("Filtrer les actes")}>
            {([['acts', tr("Tous ({0})", actCounts.acts)], ['todo', tr("À décrire ({0})", actCounts.todo)], ['suggest', tr("Peut-être des actes ({0})", actCounts.suggest)]] as [ActView, string][]).map(([v, label]) => (
              <Button key={v} size="sm" variant={actView === v ? 'default' : 'outline'} aria-pressed={actView === v} onClick={() => { setSelectedIds(new Set()); setActView(v); }}>{label}</Button>
            ))}
            {actView !== 'suggest' && actCounts.types.length > 0 && (
              <Select value={actType ?? '_all'} onValueChange={v => setActType(v === '_all' ? null : v as ActType)}>
                <SelectTrigger className="h-9 w-52" aria-label={tr("Type d'acte")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">{tr("Tous les types")}</SelectItem>
                  {(Object.keys(ACT_LABELS) as ActType[]).map(t => { const n = actCounts.types.find(x => x.type === t)?.n; return n ? <SelectItem key={t} value={t}>{ACT_LABELS[t]} ({n})</SelectItem> : null; })}
                </SelectContent>
              </Select>
            )}
            {actView === 'suggest' && <p className="basis-full text-sm text-muted-foreground">{tr("Les PDF de vos dossiers, et les images qui ressemblent à des actes d'après leur nom, leur dossier ou parce qu'elles sont jointes à une fiche. Sélectionnez ceux qui en sont.")}</p>}
          </div>
        )}

        {/* Grille */}
        {displayed.length === 0 && !loading && (
          <div className="card-dark rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
            {acts && !hasActiveFilters ? (actView === 'acts' ? tr("Aucun acte pour l'instant. Ajoutez des PDF ou des images avec le bouton ci-dessus, ou sélectionnez vos actes dans la bibliothèque puis « C'est un acte ».") : actView === 'todo' ? tr("Tous vos actes sont décrits.") : tr("Rien ne ressemble à un acte parmi vos photos."))
              : undatedMode ? tr("Toutes vos photos ont une date. Bravo !")
              : noPeopleMode ? tr("Toutes vos photos ont une personne identifiée. Bravo !")
              : eventId ? tr("Aucune photo n’est encore rattachée à cet événement.")
              : hasActiveFilters ? acts ? tr("Aucun acte ne correspond à cette recherche.") : tr("Aucune photo ne correspond à ces filtres.")
              : currentValb?.rule ? tr("Aucune photo ne correspond (encore) à la règle de cet album.")
              : tr("Aucune photo ici pour l’instant.")}
          </div>
        )}
        <div className={`grid gap-4 ${gridCols}`}>
          {displayed.map(file => {
            const isSelected = selectedIds.has(file.id);
            const uncertainDate = isDateUncertain(file);
            return (
              <Card
                key={file.id}
                className={`group relative overflow-hidden cursor-pointer transition-[box-shadow,transform] duration-150 card-dark pw-print ${isSelected ? 'ring-2 ring-brand' : ''}`}
                style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 260px' }}
                onClick={() => {
                  if (selectedIds.size === 0) { openViewer(file); return; }
                  setSelectedIds(prev => { const next = new Set(prev); if (next.has(file.id)) next.delete(file.id); else next.add(file.id); return next; });
                }}
              >
                <div className="aspect-square relative overflow-hidden rounded-t-lg bg-muted">
                  <PhotoThumb
                    fileId={file.id}
                    alt={file.name}
                    version={thumbVersion[file.id] || 0}
                    className="w-full h-full object-cover"
                    fallback={<div className="w-full h-full flex items-center justify-center"><span className="text-xs text-muted-foreground uppercase font-bold">{file.file_type}</span></div>}
                  />

                  {/* Pastille de sélection */}
                  <div
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={tr("Sélectionner {0}", file.name)}
                    className={`absolute top-2 left-2 w-6 h-6 rounded-full border-2 flex items-center justify-center z-10 transition-[color,background-color,border-color,box-shadow,opacity,transform] ${isSelected ? 'bg-brand border-brand' : 'border-white/80 bg-black/20 opacity-70 group-hover:opacity-100'}`}
                    onClick={e => {
                      e.stopPropagation();
                      setSelectedIds(prev => { const next = new Set(prev); if (next.has(file.id)) next.delete(file.id); else next.add(file.id); return next; });
                    }}
                  >
                    {isSelected && <div className="w-2.5 h-2.5 bg-white rounded-full" />}
                  </div>

                  {uncertainDate && !acts && (
                    <div className="absolute top-2 right-2 rounded-full bg-black/55 p-1 text-white" title={tr("Date incertaine : elle vient du fichier, pas de la prise de vue")}>
                      <CalendarClock className="w-3.5 h-3.5" />
                    </div>
                  )}

                  {/* Indicateurs toujours visibles : personnes, mots-clés, lieu, note */}
                  {(file.tags.length > 0 || file.people.length > 0 || file.location || file.rating > 0) && (
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-6 pb-1.5 flex gap-1 flex-wrap text-white">
                      {file.people.length > 0 && (
                        <Badge className="text-[10px] px-1.5 h-5 bg-brand border-transparent text-brand-contrast" title={file.people.join(', ')}><Users className="w-2.5 h-2.5 mr-0.5" />{file.people.length}</Badge>
                      )}
                      {file.tags.length > 0 && (
                        <Badge className="text-[10px] px-1.5 h-5 bg-black/55 border-white/20 text-white" title={file.tags.join(', ')}><Tag className="w-2.5 h-2.5 mr-0.5" />{file.tags.length}</Badge>
                      )}
                      {file.location && (
                        <Badge className="text-[10px] px-1.5 h-5 bg-black/55 border-white/20 text-white" title={file.location}><MapPin className="w-2.5 h-2.5 mr-0.5" />{file.location.slice(0, 10)}</Badge>
                      )}
                      {file.rating > 0 && (
                        <Badge className="text-[10px] px-1.5 h-5 bg-black/55 border-white/20 text-white"><Star className="w-2.5 h-2.5 mr-0.5" />{file.rating}</Badge>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-2">
                  <p className="text-xs font-medium truncate">{(acts && actSummary(file)) || file.name}</p>
                  {acts ? (
                    <p className="text-xs text-muted-foreground truncate">{actView === 'suggest' ? '' : file.act_type ? file.act_date || file.name : tr("À décrire")}</p>
                  ) : file.taken_date && (
                    <p className="text-xs text-muted-foreground">{file.date_text || (uncertainDate ? tr("Date inconnue") : new Date(file.taken_date).toLocaleDateString(LOCALE))}</p>
                  )}
                </div>
              </Card>
            );
          })}
        </div>

        {moreToShow && (
          <div ref={sentinelRef} className="flex justify-center py-6 text-sm text-muted-foreground" aria-live="polite">
            {loading ? tr("Chargement…") : <Button variant="ghost" size="sm" onClick={() => loadMore()}>{tr("Afficher la suite")}</Button>}
          </div>
        )}

        {/* Barre de sélection */}
        {selectedIds.size > 0 && (
          <div className="fixed bottom-6 left-[calc(var(--menu-w)+16px)] right-4 mx-auto w-fit max-w-[calc(100vw-var(--menu-w)-32px)] flex flex-wrap justify-center items-center gap-2 px-4 py-2.5 rounded-xl bg-card border border-border shadow-2xl z-50 whitespace-nowrap">
            <span className="text-sm font-medium text-foreground">
              {tr("{0} photo{1} sélectionnée{2}", selectedIds.size, selectedIds.size > 1 ? 's' : '', selectedIds.size > 1 ? 's' : '')}
            </span>
            <div className="w-px h-4 bg-border" />
            {!acts && (
            <Select
              value=""
              onValueChange={async (v) => {
                if (!v || v === '_empty') return;
                const albumId = parseInt(v);
                const ids = Array.from(selectedIds);
                const res = await api.addFilesToValb(albumId, ids);
                if (res.success) {
                  const albumName = valbums.find(a => a.id === albumId)?.name ?? 'album';
                  toast.success(tr("{0} photo{1} ajoutée{2} à « {3} »", ids.length, ids.length > 1 ? 's' : '', ids.length > 1 ? 's' : '', albumName));
                  api.listValbums().then(setValbums).catch(() => {});
                } else {
                  toast.error(res.error || tr("Erreur"));
                }
              }}
            >
              <SelectTrigger className="h-8 w-48 text-sm border-brand/30 hover:border-brand">
                <SelectValue placeholder={tr("Ajouter à un album…")} />
              </SelectTrigger>
              <SelectContent>
                {valbums.filter(v => !v.rule).length === 0
                  ? <SelectItem value="_empty" disabled>{tr("Aucun album manuel")}</SelectItem>
                  : valbums.filter(v => !v.rule).map(v => (
                      <SelectItem key={v.id} value={String(v.id)}>{v.name} ({v.file_count})</SelectItem>
                    ))}
              </SelectContent>
            </Select>
            )}
            {!files.some(f => f.file_type === 'pdf' && selectedIds.has(f.id)) && (<>
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0" title={tr("Tourner à gauche")} aria-label={tr("Tourner à gauche")} onClick={() => rotate(Array.from(selectedIds), -1)}><RotateCcw className="w-4 h-4" /></Button>
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0" title={tr("Tourner à droite")} aria-label={tr("Tourner à droite")} onClick={() => rotate(Array.from(selectedIds), 1)}><RotateCw className="w-4 h-4" /></Button>
            </>)}
            {!acts && (
              <>
                <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={openEventDialog}>
                  <PartyPopper className="w-4 h-4" />{tr("Événement…")}
                </Button>
                <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => { setDateValue(''); setDateOpen(true); }}>
                  <CalendarClock className="w-4 h-4" />{tr("Dater…")}
                </Button>
              </>
            )}
            {(!acts || actView === 'suggest') ? (
              <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => setAside(Array.from(selectedIds))} title={tr("Retire ces fichiers du fil de photos et les range avec les actes")}>
                <ScrollText className="w-4 h-4" />{tr("C'est un acte")}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => setActIds(Array.from(selectedIds))}>
                <ScrollText className="w-4 h-4" />{tr("Décrire…")}
              </Button>
            )}
            {acts && (
              <Button size="sm" variant="ghost" className="h-8 gap-1" title={tr("Les photos reviennent dans le fil. Aucun fichier n'est supprimé ni déplacé.")} onClick={() => backToPhotos(Array.from(selectedIds))}>
                <Undo2 className="w-4 h-4" />{actView === 'suggest' ? tr("Pas un acte") : tr("Retirer des actes")}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => navigate('/tools?tab=rename', { state: { ids: Array.from(selectedIds) } })}>
              <FilePen className="w-4 h-4" />{tr("Renommer…")}
            </Button>
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground" title={tr("Désélectionner")} aria-label={tr("Désélectionner")} onClick={() => setSelectedIds(new Set())}>
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}

        <ActDetails fileIds={actIds} open={actIds.length > 0} onOpenChange={o => { if (!o) setActIds([]); }}
          onSaved={() => { setSelectedIds(new Set()); closeViewer(); setReloadTick(t => t + 1); refreshSideData(); }} />

        <GroupPhotoDialog file={naming} onClose={() => setNaming(null)} />
        <RetouchDialog file={retouch} onClose={() => setRetouch(null)} onSaved={(id) => { refreshImages([id]); setRetouch(null); closeViewer(); setReloadTick(t => t + 1); void loadAlbums(); }} onRevert={() => setRevert(retouch)} />
        <Dialog open={!!revert} onOpenChange={(o) => { if (!o) setRevert(null); }}>
          <DialogContent>
            <DialogHeader><DialogTitle>{tr("Revenir à l'original ?")}</DialogTitle></DialogHeader>
            <DialogDescription>{tr("La version retouchée va à la corbeille de l'ordinateur et l'original reprend sa place. Les personnes, la date, la légende et les mots-clés sont gardés.")}</DialogDescription>
            <DialogFooter><Button variant="outline" onClick={() => setRevert(null)}>{tr("Annuler")}</Button><Button onClick={doRevert}>{tr("Revenir à l'original")}</Button></DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Dater */}
        <Dialog open={dateOpen} onOpenChange={setDateOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{tr("Dater {0}", selectedIds.size > 1 ? tr("ces {0} photos", selectedIds.size) : tr("cette photo"))}</DialogTitle></DialogHeader>
            <DialogDescription>
              {tr("Pour des photos scannées ou sans date de prise de vue. Écrivez ce que vous savez : une année suffit. Cette date ne sera pas écrasée par un nouveau scan.")}
            </DialogDescription>
            <Input value={dateValue} onChange={e => setDateValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && dateValue.trim()) void applyDate(); }}
              autoFocus placeholder={tr("1941, vers 1950, juin 1962, 12/06/1987")} aria-label={tr("Date de prise de vue")} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setDateOpen(false)}>{tr("Annuler")}</Button>
              <Button onClick={applyDate} disabled={!dateValue.trim()}>{tr("Appliquer")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Événement de vie */}
        <Dialog open={eventOpen} onOpenChange={setEventOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{tr("Rattacher {0} à un événement", selectedIds.size > 1 ? tr("ces {0} photos", selectedIds.size) : tr("cette photo"))}</DialogTitle></DialogHeader>
            <DialogDescription>{tr("Un mariage, une naissance, des vacances… L'événement vit dans la fiche de la personne concernée, et ses photos s'y retrouvent.")}</DialogDescription>
            <div className="space-y-3">
              <Select value={evPerson} onValueChange={setEvPerson}>
                <SelectTrigger aria-label={tr("Personne concernée")}><SelectValue placeholder={tr("Personne concernée…")} /></SelectTrigger>
                <SelectContent>{evPeople.map(pp => <SelectItem key={pp.id} value={pp.id}>{pp.name}</SelectItem>)}</SelectContent>
              </Select>
              {evPerson && (
                <Select value={evChoice} onValueChange={setEvChoice}>
                  <SelectTrigger aria-label={tr("Événement")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_new">{tr("+ Nouvel événement")}</SelectItem>
                    {evExisting.map(ev => <SelectItem key={ev.id} value={ev.id}>{EVENT_LABELS[ev.event_type] ?? ev.event_type}{ev.event_date ? ` · ${ev.event_date}` : ''}{ev.place_label ? ` · ${ev.place_label}` : ''}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              {evPerson && evChoice === '_new' && (
                <div className="space-y-2">
                  <Select value={evType} onValueChange={setEvType}>
                    <SelectTrigger aria-label={tr("Type d'événement")}><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(EVENT_LABELS).filter(([k]) => !['birth', 'death'].includes(k) || true).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                  </Select>
                  <Input value={evDate} onChange={e => setEvDate(e.target.value)} placeholder={tr("Date : 18 juin 1988, vers 1950, été 1975…")} aria-label={tr("Date de l'événement")} />
                  <Input value={evPlace} onChange={e => setEvPlace(e.target.value)} placeholder={tr("Lieu (facultatif)")} aria-label={tr("Lieu de l'événement")} />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEventOpen(false)}>{tr("Annuler")}</Button>
              <Button onClick={attachToEvent} disabled={!evPerson}>{tr("Rattacher")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Album intelligent */}
        <Dialog open={smartOpen} onOpenChange={setSmartOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{tr("Enregistrer en album intelligent")}</DialogTitle></DialogHeader>
            <DialogDescription>
              {tr("Cet album contiendra toujours les photos qui correspondent à :")}{" "}<strong>{smartRule ? describeRule(smartRule) : ''}</strong>{tr(". Les nouvelles photos qui correspondent y entreront toutes seules.")}
            </DialogDescription>
            <Input placeholder={tr("Nom de l'album (ex : Montagne)")} value={smartName} onChange={e => setSmartName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') createSmartAlbum(); }} autoFocus aria-label={tr("Nom de l'album")} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setSmartOpen(false)}>{tr("Annuler")}</Button>
              <Button onClick={createSmartAlbum} disabled={!smartName.trim()}>{tr("Créer l'album")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Visionneuse */}
        <Dialog open={!!previewItem} onOpenChange={(o) => { if (!o) closeViewer(); }}>
          <DialogContent className="max-w-7xl max-h-[95vh] p-0 bg-card border-border"
            onOpenAutoFocus={(e) => { e.preventDefault(); viewerRef.current?.focus(); }}>
            <DialogTitle className="sr-only">{tr("Visionneuse : {0}", previewItem?.name)}</DialogTitle>
            <DialogDescription className="sr-only">{tr("Photo en grand avec ses mots-clés, ses personnes et son lieu. Flèches : photo précédente ou suivante. Espace : diaporama. R : tourner. F : plein écran. Plus et moins : zoom.")}</DialogDescription>

            {previewItem && (
              <div className="flex h-[85vh]">
                <div ref={viewerRef} tabIndex={-1} className="flex-1 bg-black flex items-center justify-center relative overflow-hidden select-none outline-none"
                  onWheel={e => zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15)}>
                  {viewerSrc ? (
                    <img
                      ref={imgRef}
                      onLoad={measureImg}
                      src={viewerSrc}
                      alt={previewItem.name}
                      draggable={false}
                      className="max-w-full max-h-full object-contain"
                      style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, cursor: zoom > 1 ? 'grab' : 'zoom-in', transition: dragRef.current ? 'none' : 'transform 120ms ease-out' }}
                      onDoubleClick={() => { if (zoom > 1) { setZoom(1); setPan({ x: 0, y: 0 }); } else setZoom(2.5); }}
                      onPointerDown={e => { if (zoom > 1) { dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; (e.target as Element).setPointerCapture(e.pointerId); } }}
                      onPointerMove={e => { const d = dragRef.current; if (d) setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }); }}
                      onPointerUp={() => { dragRef.current = null; }}
                    />
                  ) : (
                    <div className="text-center text-white">
                      <div className="text-4xl font-bold mb-2">{previewItem.file_type.toUpperCase()}</div>
                      <div className="text-lg">{previewItem.name}</div>
                      {isPdf && <div className="mt-2 text-sm text-white/70">{pdf.error ? tr("Ce PDF ne peut pas être affiché : il est protégé, abîmé ou introuvable.") : tr("Chargement…")}</div>}
                    </div>
                  )}

                  {viewerSrc && (
                    <div ref={setOverlayHost} className="absolute"
                      style={{ left: imgBox.l, top: imgBox.t, width: imgBox.w, height: imgBox.h, pointerEvents: 'none',
                        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: dragRef.current ? 'none' : 'transform 120ms ease-out' }} />
                  )}
                  {viewerSrc && !isPdf && !tagMode && !comparing && overlayHost && namedFaces.length > 0 && (
                    <FaceBubble tags={namedFaces} people={peopleInfo} overlayHost={overlayHost} zoom={zoom}
                      onOpenPerson={id => { closeViewer(); navigate(`/family?person=${id}`); }} />
                  )}

                  {viewerIndex > 0 && (
                    <Button variant="secondary" size="sm" aria-label={tr("Photo précédente")} className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 p-0 rounded-full bg-black/50 border-0 text-white hover:bg-black/70" onClick={() => stepViewer(-1)}>
                      <ChevronLeft className="w-5 h-5" />
                    </Button>
                  )}
                  {(viewerIndex < displayed.length - 1 || moreToShow) && viewerIndex >= 0 && (
                    <Button variant="secondary" size="sm" aria-label={tr("Photo suivante")} className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 p-0 rounded-full bg-black/50 border-0 text-white hover:bg-black/70" onClick={() => stepViewer(1)}>
                      <ChevronRight className="w-5 h-5" />
                    </Button>
                  )}

                  <Button onClick={closeViewer} variant="secondary" size="sm" aria-label={tr("Fermer")} className="absolute top-4 right-4 bg-black/50 border-0 text-white hover:bg-black/70">
                    <X className="w-4 h-4" />
                  </Button>

                  {/* Barre d'outils de la visionneuse */}
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-white" role="toolbar" aria-label={tr("Outils de la visionneuse")}>
                    {isPdf ? (<>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" disabled={pdf.page <= 1} title={tr("Page précédente (Page préc.)")} aria-label={tr("Page précédente")} onClick={() => turnPage(-1)}><ChevronUp className="w-4 h-4" /></Button>
                      <span className="text-xs text-center tabular-nums whitespace-nowrap" aria-live="polite">{tr("Page {0} sur {1}", pdf.page, pdf.pages || '…')}</span>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" disabled={pdf.page >= pdf.pages} title={tr("Page suivante (Page suiv.)")} aria-label={tr("Page suivante")} onClick={() => turnPage(1)}><ChevronDown className="w-4 h-4" /></Button>
                    </>) : (<>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={tr("Tourner à gauche (Maj+R)")} aria-label={tr("Tourner à gauche")} onClick={() => rotate([previewItem.id], -1)}><RotateCcw className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={tr("Tourner à droite (R)")} aria-label={tr("Tourner à droite")} onClick={() => rotate([previewItem.id], 1)}><RotateCw className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="sm" className="h-8 px-2 gap-1.5 text-white hover:bg-white/20 hover:text-white" title={tr("Recadrer, redresser, raviver")} onClick={() => { setPlaying(false); setRetouch(previewItem); }}><SlidersHorizontal className="w-4 h-4" />{tr("Retoucher")}</Button>
                    <Button variant="ghost" size="sm" className="h-8 px-2 gap-1.5 text-white hover:bg-white/20 hover:text-white" title={tr("Imprimer ou envoyer la photo avec les noms de chacun")} onClick={() => { setPlaying(false); setNaming(previewItem); }}><ListOrdered className="w-4 h-4" />{tr("Avec les noms")}</Button>
                    </>)}
                    <span className="w-px h-4 bg-white/30 mx-1" />
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={tr("Zoom arrière (−)")} aria-label={tr("Zoom arrière")} onClick={() => zoomBy(1 / 1.4)}><ZoomOut className="w-4 h-4" /></Button>
                    <span className="text-xs w-12 text-center tabular-nums whitespace-nowrap">{Math.round(zoom * 100)} %</span>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={tr("Zoom avant (+)")} aria-label={tr("Zoom avant")} onClick={() => zoomBy(1.4)}><ZoomIn className="w-4 h-4" /></Button>
                    <span className="w-px h-4 bg-white/30 mx-1" />
                    {!isPdf && (<>
                    <Button variant="ghost" size="sm" aria-pressed={tagMode} className={`h-8 px-2 gap-1 text-xs text-white hover:bg-white/20 hover:text-white ${tagMode ? 'bg-white/25' : ''}`} title={tr("Tagger un visage sur la photo (T)")} aria-label={tr("Tagger un visage sur la photo")} onClick={() => setTagMode(t => !t)}><ScanFace className="w-4 h-4" />{tr("Tagger")}</Button>
                    <Button variant="ghost" size="sm" aria-pressed={showFaceBoxes} className={`h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white ${showFaceBoxes ? 'bg-white/25' : ''}`} title={tr("Afficher les noms sur la photo (N)")} aria-label={tr("Afficher les noms sur la photo")} onClick={() => setShowFaceBoxes(v => !v)}><Users className="w-4 h-4" /></Button>
                    <span className="w-px h-4 bg-white/30 mx-1" />
                    </>)}
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={playing ? tr("Arrêter le diaporama (Espace)") : tr("Lancer le diaporama (Espace)")} aria-label={playing ? tr("Arrêter le diaporama") : tr("Lancer le diaporama")} onClick={() => setPlaying(p => !p)}>
                      {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </Button>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-white hover:bg-white/20 hover:text-white" title={tr("Plein écran (F)")} aria-label={fullscreen ? tr("Quitter le plein écran") : tr("Plein écran")} onClick={toggleFullscreen}><Maximize className="w-4 h-4" /></Button>
                    <span className="text-xs text-white/70 px-2 tabular-nums whitespace-nowrap">{viewerIndex >= 0 ? `${viewerIndex + 1} / ${shownTotal ?? displayed.length}` : ''}</span>
                  </div>
                </div>

                {/* Panneau d'informations */}
                <div className="w-96 bg-card border-l border-border overflow-y-auto">
                  <div className="p-6 border-b border-border">
                    <h3 className="text-lg font-bold truncate">{previewItem.name}</h3>
                    {previewItem.original_name && <p className="text-xs text-muted-foreground truncate">{tr("Nom d'origine : {0}", previewItem.original_name)}</p>}
                    <p className="text-sm text-muted-foreground">
                      {previewItem.file_type.toUpperCase()}
                      {previewItem.width && previewItem.height && ` • ${previewItem.width}×${previewItem.height}`}
                    </p>
                    {!!previewItem.edited_from && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground"><span>{tr("Photo retouchée")}</span>
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" aria-pressed={comparing} onClick={() => showOriginal(!comparing)}>{comparing ? tr("Voir la retouche") : tr("Voir l'original")}</Button>
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setRevert(previewItem)}>{tr("Revenir à l'original")}</Button>
                      </div>
                    )}
                    <div className="flex items-center gap-2 mt-1">
                      {!acts && (<>
                      {previewItem.taken_date && (
                        <p className="text-sm text-muted-foreground" title={isDateUncertain(previewItem) ? tr("C'est la date du fichier ou du scan, pas celle de la prise de vue.") : undefined}>
                          {previewItem.date_text || (isDateUncertain(previewItem) ? tr("Date inconnue (fichier du {0})", new Date(previewItem.taken_date).toLocaleDateString(LOCALE)) : new Date(previewItem.taken_date).toLocaleString(LOCALE))}
                        </p>
                      )}
                      <Button variant="ghost" size="sm" className="h-6 px-2 text-xs gap-1" onClick={openDating}>
                        <CalendarClock className="w-3 h-3" />{tr("Dater")}
                      </Button>
                      </>)}
                      <Button variant="ghost" size="sm" className="h-6 px-2 text-xs gap-1" onClick={() => (acts && actView !== 'suggest' ? setActIds([previewItem.id]) : void setAside([previewItem.id]))}>
                        <ScrollText className="w-3 h-3" />{acts && actView !== 'suggest' ? tr("Décrire l'acte") : tr("C'est un acte")}
                      </Button>
                    </div>
                  </div>

                  {acts && <div className="px-6 pt-5 empty:hidden"><ActCard fileId={previewItem.id} version={reloadTick} onLeave={closeViewer} /></div>}

                  {peopleInfo.length > 0 && (
                    <div className="px-6 pt-5" aria-label={tr("Personnes sur cette photo")}>
                      <h4 className="font-semibold mb-2 flex items-center gap-2 text-sm"><Users className="w-4 h-4 text-brand" />{tr("Sur cette photo")}</h4>
                      <div className="flex flex-wrap gap-1.5">
                        {peopleInfo.map(pp => (
                          <span key={pp.id} className={`inline-flex items-center rounded-full border text-xs ${pp.warning ? 'border-amber-500/50 text-amber-300' : 'border-border'}`}>
                            <button type="button" onClick={() => { closeViewer(); navigate(`/family?person=${pp.id}`); }}
                              title={pp.warning === 'before-birth' ? tr("{0} n’était pas encore né(e) à cette date : mauvaise date ou mauvaise personne ?", pp.name)
                                : pp.warning === 'after-death' ? tr("{0} était déjà décédé(e) à cette date.", pp.name) : tr("Ouvrir la fiche de {0}", pp.name)}
                              className="inline-flex items-center gap-1.5 rounded-l-full pl-2.5 pr-1.5 py-1 hover:bg-muted">
                              {pp.warning && <AlertTriangle className="w-3 h-3" />}
                              <span className="font-medium">{pp.name}</span>
                              {pp.age != null && <span className="text-muted-foreground">{tr("{0} {0|an|ans}", pp.age)}</span>}
                            </button>
                            <button type="button" aria-label={tr("Retirer {0} de cette photo", pp.name)} title={tr("{0} n'est pas sur cette photo : la retirer", pp.name)}
                              onClick={() => removePersonFromPhoto(pp.name)} className="rounded-r-full px-1.5 py-1 text-muted-foreground hover:bg-destructive/20 hover:text-destructive">
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      {!acts && peopleInfo.some(pp => !pp.dateReliable) && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {peopleInfo.some(pp => pp.warning) ? tr("Âges non affichés : la date ne va pas avec les personnes présentes. C'est sans doute celle du scan.") : tr("Âges non affichés : on ne sait pas quand la photo a été prise.")}{" "}
                          <button type="button" className="font-medium text-brand hover:underline" onClick={openDating}>{tr("Dater la photo")}</button>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="p-6">
                    <QuickActions item={toSavedItem(previewItem)} onUpdate={updatePreviewItem} availablePeople={facets.people} />
                  </div>

                  {viewerSrc && !isPdf && !comparing && (
                    <div className="p-6 border-t border-border">
                      <h4 className="font-semibold mb-3 flex items-center gap-2 text-sm">
                        <Users className="w-4 h-4 text-brand" />
                        {tr("Qui est sur cette photo ?")}
                      </h4>
                      <FaceTagging
                        existingTags={previewItem.face_tags || []}
                        availablePeople={persons}
                        onTagsChange={handleFaceTagsChange}
                        overlayHost={overlayHost}
                        zoom={zoom}
                        selecting={tagMode}
                        onSelectingChange={setTagMode}
                        onWheelZoom={zoomBy}
                        showBoxes={showFaceBoxes}
                      />
                    </div>
                  )}

                  {(previewItem.e_make || previewItem.e_model) && (
                    <div className="p-6 border-t border-border">
                      <h4 className="font-semibold mb-3 flex items-center gap-2 text-sm">
                        <Wand2 className="w-4 h-4 text-brand" />
                        {tr("Appareil photo")}
                      </h4>
                      <div className="space-y-1 text-sm">
                        {previewItem.e_make && <div className="flex justify-between"><span className="text-muted-foreground">{tr("Marque")}</span><span>{previewItem.e_make}</span></div>}
                        {previewItem.e_model && <div className="flex justify-between"><span className="text-muted-foreground">{tr("Modèle")}</span><span>{previewItem.e_model}</span></div>}
                        {previewItem.e_lens && <div className="flex justify-between"><span className="text-muted-foreground">{tr("Objectif")}</span><span>{previewItem.e_lens}</span></div>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
