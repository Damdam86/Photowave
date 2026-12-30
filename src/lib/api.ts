// Typed wrapper around window.electronAPI.invoke

export interface Album {
  id: number;
  name: string;
  path: string;
  total: number;
  last_scan: number;
  created_at: number;
}

export interface FaceTag {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  person: string;
}

export interface LibraryFile {
  id: number;
  album_id: number;
  name: string;
  path: string;
  size: number;
  file_type: string;
  width?: number;
  height?: number;
  taken_date?: number;
  modified_at?: number;
  is_favorite: number;
  rating: number;
  comments?: string;
  location?: string;
  gps_lat?: number;
  gps_lon?: number;
  e_make?: string;
  e_model?: string;
  e_lens?: string;
  tags: string[];
  people: string[];
  face_tags?: FaceTag[];
  /** Date telle que saisie quand elle est partielle ou approximative (« vers 1941 »). */
  date_text?: string | null;
  /** Présents seulement dans la vue des actes. */
  act_type?: ActType | null; act_title?: string | null; act_date?: string | null; act_people?: string[];
  /** Nom d'origine d'une photo renommée par PhotoWave. */
  original_name?: string | null;
  /** 'exif' | 'file' (date devinée d'après le fichier) | 'user' (saisie) | null (inconnu). */
  date_source?: string | null;
  /** Photo retouchée : identifiant de l'original. */
  edited_from?: number | null;
}

export type ActType = 'birth' | 'baptism' | 'marriage' | 'contract' | 'death' | 'burial' | 'census' | 'military' | 'family-book' | 'other';
export interface ActInfo {
  file_id: number; type: ActType | null; title: string | null; date_text: string | null; place: string | null;
  /** Date et lieu connus de l'arbre, utilisés quand l'acte ne les précise pas. */
  tree: { date: string | null; place: string | null };
  people: ActPerson[]; others: ActPerson[];
}
export interface ActPerson { id: string; name: string; role: string | null; linked: boolean; acts: number }
export interface ActCounts { acts: number; todo: number; suggest: number; types: { type: ActType; n: number }[]; years: number[]; people: string[] }
export type ActView = 'acts' | 'todo' | 'suggest';

export type RenamePiece = 'date' | 'event' | 'place' | 'people' | 'original';
export interface RenameOptions { pieces: RenamePiece[]; style: 'spaces' | 'compact'; firstGivenOnly: boolean }
export interface RenameItem {
  id: number; from: string; to: string | null; dir: string;
  status: 'ready' | 'incomplete' | 'blocked'; missing: ('date' | 'date-doubt' | 'subject' | 'act-type' | 'act-people')[]; reason: string | null;
}
export interface RenamePlan {
  success: boolean; error?: string; items: RenameItem[]; cloud: string[];
  counts: { total: number; ready: number; same: number; incomplete: number; blocked: number };
}
export interface RenameBatch { batch: string; ts: number; total: number; active: number; from: string; to: string }

export interface Person {
  id: string; // UUID
  name: string;
  photo_count: number;
  gender?: 'M' | 'F' | null;
  birth_year?: number | null;
  death_year?: number | null;
}

export interface SmartRule {
  tags?: string[];
  people?: string[];
  minRating?: number;
  /** Fiches désignées : l'identifiant survit à un changement de nom (`people` porte alors les noms à afficher). */
  personIds?: string[];
  /** Toutes les personnes sur la même photo, au lieu d'au moins une. */
  together?: boolean;
  yearFrom?: number;
  yearTo?: number;
  /** Jours AAAA-MM-JJ. */
  dateFrom?: string;
  dateTo?: string;
  /** Seulement les photos dont la date est connue, et non devinée d'après le fichier. */
  sure?: boolean;
  location?: string;
  /** Photos prises ailleurs que dans ces lieux. */
  awayFrom?: string[];
  query?: string;
  favorite?: boolean;
}

export interface AlbumIdea {
  ref: string;
  kind: 'couple' | 'family' | 'trip' | 'travels' | 'place' | 'wedding' | 'day' | 'person' | 'tag' | 'favorites';
  rule: SmartRule;
  count: number;
  cover: number[];
  people?: { id: string; name: string; given: string; surname: string }[];
  place?: string;
  from?: string;
  to?: string;
  tag?: string;
}
export interface PhotoIndex { years: { year: number; count: number }[]; places: { place: string; count: number }[]; undated: number }

export interface VirtualAlbum {
  id: number;
  name: string;
  file_count: number;
  created_at: number;
  /** Album intelligent : règle qui le remplit seul. null = album manuel. */
  rule?: SmartRule | null;
  /** Quelques photos pour la couverture. */
  cover?: number[];
}

export interface ConsistencyIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  personId: string;
  otherId?: string | null;
  message: string;
  /** Identifie l'alerte d'un contrôle à l'autre. */
  ref: string;
}

export interface DuplicatePair {
  a: string;
  b: string;
  names: [string, string];
  confidence: 'high' | 'medium';
  reason: string;
  level: 'likely' | 'possible' | 'unlikely';
  why: { ok: boolean; text: string }[];
}

export interface Birthday {
  personId: string;
  name: string;
  date: string;
  inDays: number;
  age: number;
  dead: boolean;
}

export interface PersonOnFile {
  id: string;
  name: string;
  birth_date: string | null;
  /** Âge à la date de la photo (null si la naissance est inconnue ou postérieure). */
  age: number | null;
  dateReliable: boolean;
  warning: 'before-birth' | 'after-death' | null;
}

export interface TimelinePhoto { fileId: number; name: string; taken_date: number; year: number; reliable: boolean; age: number | null }

export interface HomeTodo {
  photos: number;
  people: number;
  toIdentify: number;
  toResearch: number;
  openResearch: number;
  undated: number;
  issues: number;
  duplicates: number;
  birthdays: Birthday[];
  onThisDay: { id: number; name: string; yearsAgo: number }[];
}

export interface LifeEventInfo {
  id: string; person_id: string; person_name: string; event_type: string; event_date: string | null;
  place_label: string | null; description: string | null; photo_count: number;
}

export interface FamilySheetChild { id: string; name: string; birth_date: string | null; death_date: string | null }
export interface FamilySheet {
  unionId: string | null;
  partner: { id: string; name: string } | null;
  kind: string | null;
  start_date: string | null;
  end_date: string | null;
  place: string | null;
  children: FamilySheetChild[];
}

export interface SourceRow { id: string; title: string; author: string | null; kind: string; reference: string | null; notes: string | null; usage: number }
export interface CitationRow {
  id: string; source_id: string; target_type: 'person' | 'event' | 'union'; target_id: string;
  page: string | null; quality: number; note: string | null; source_title: string; source_kind: string; source_author: string | null; source_reference: string | null;
}

export interface EvolutionCandidate {
  faceId: string; fileId: number; fileName: string; takenDate: number; year: number; age: number | null;
  reliable: boolean; quality: number; thumb: string | null;
}

export interface Facets {
  cameras: string[];
  locations: string[];
  years: number[];
  people: string[];
}

export interface Tag {
  id: number;
  name: string;
  photo_count: number;
}

export interface CameraStats {
  make: string;
  model: string;
  count: number;
}

export interface MonthStats {
  month: string;
  count: number;
}

export interface AppStats {
  photos: number;
  /** Photos ajoutées sans leur dossier (depuis un GEDCOM). */
  loose?: number;
  albums: number;
  persons: number;
  tags: number;
  cameras: CameraStats[];
  byMonth: MonthStats[];
  recentFiles: { id: number; name: string; taken_date: number }[];
  topRated: { id: number; name: string; rating: number }[];
}

export interface FileMetadata {
  rating?: number;
  comments?: string;
  isFavorite?: boolean;
  tags?: string[];
  people?: string[];
  location?: string;
  gps_lat?: number;
  gps_lon?: number;
  faceTags?: FaceTag[];
}

// ─── Gender detection from French / common first names ───────────────────────

const MALE_NAMES = new Set([
  'jean','pierre','paul','robert','michel','jacques','andré','louis','henri','françois',
  'philippe','patrick','christophe','nicolas','stéphane','laurent','olivier','julien',
  'thomas','antoine','alexandre','maxime','romain','guillaume','charles','marc','luc',
  'bruno','claude','rené','gérard','daniel','bernard','raymond','maurice','albert',
  'roger','marcel','gaston','lucien','georges','armand','léon','edmond','fernand',
  'alfred','gustave','eugène','victor','émile','théodore','raphaël','gabriel','samuel',
  'hugo','baptiste','arthur','ethan','noah','léo','lucas','enzo','mathieu','sébastien',
  'florian','yannick','arnaud','frédéric','thierry','xavier','benoit','cyrille','damien',
  'jonathan','kevin','quentin','valentin','vincent','rémi','simon','alexis','clément',
  'adrien','pierre-yves','jean-luc','jean-paul','jean-pierre','jean-marie','jean-claude',
  'come','côme','edouard','édouard','thibaut','thibault','gauthier','enguerrand',
]);

const FEMALE_NAMES = new Set([
  'marie','anne','sophie','isabelle','catherine','christine','sylvie','nathalie',
  'françoise','martine','brigitte','monique','chantal','nicole','élisabeth','véronique',
  'sandrine','stéphanie','valérie','céline','aurélie','julie','emma','lucie','clara',
  'léa','manon','camille','alice','charlotte','anaïs','mathilde','clémence','margot',
  'inès','zoé','pauline','laure','élodie','amélie','mélanie','laura','marina','émilie',
  'virginie','florence','fabienne','patricia','corinne','laurence','anne-marie',
  'marie-claude','marie-france','marie-hélène','marie-laure','marie-line','marie-noëlle',
  'marie-paule','marie-pierre','marie-thérèse','béatrice','delphine','marianne',
  'hélène','geneviève','angélique','madeleine','odette','simone','yvonne','colette',
  'denise','jeannine','germaine','bernadette','thérèse','jacqueline','yvette','suzanne',
  'claudette','mireille','françoise','henriette','andrée','renée','micheline','marcelle',
  'adèle','victoire','elise','élise','elisa','élisa','luna','maya','jade','lola',
  'eva','lisa','chloe','chloé','sarah','sara','ambre','justine','océane','paulette',
  'ghislaine','solange','fernande','georgette','louisette','marceline',
]);

export function detectGender(fullName: string): 'M' | 'F' | null {
  const first = fullName.trim().split(/[\s-]+/)[0].toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, ''); // strip accents for matching
  const firstAccented = fullName.trim().split(/[\s-]+/)[0].toLowerCase();

  if (FEMALE_NAMES.has(firstAccented) || FEMALE_NAMES.has(first)) return 'F';
  if (MALE_NAMES.has(firstAccented) || MALE_NAMES.has(first)) return 'M';
  return null;
}

// ─── API ─────────────────────────────────────────────────────────────────────

const inv = (channel: string, ...args: any[]) =>
  window.electronAPI.invoke(channel, ...args);

export const api = {
  // Libraries
  listAlbums: (): Promise<Album[]> => inv('library:list'),
  addAlbum: (): Promise<{ id: number; path: string; name: string } | null> => inv('library:add'),
  rescanAlbum: (albumId: number): Promise<{ success: boolean }> => inv('library:rescan', albumId),
  removeAlbum: (albumId: number): Promise<{ success: boolean; error?: string }> => inv('library:remove', albumId),

  // Virtual albums
  listValbums: (): Promise<VirtualAlbum[]> => inv('valbums:list'),
  createValb: (name: string, rule?: SmartRule | null): Promise<VirtualAlbum & { error?: string }> => inv('valbums:create', { name, rule: rule ?? null }),
  renameValb: (id: number, name: string): Promise<{ success: boolean; error?: string }> => inv('valbums:rename', { id, name }),
  updateValb: (id: number, name: string, rule?: SmartRule | null): Promise<{ success: boolean; error?: string }> => inv('valbums:update', { id, name, rule: rule ?? null }),
  previewRule: (rule: SmartRule): Promise<{ success: boolean; count: number; ids: number[] }> => inv('valbums:preview', rule),
  albumIdeas: (): Promise<{ success: boolean; ideas: AlbumIdea[]; home: string | null; dismissed: number }> => inv('valbums:ideas'),
  dismissAlbumIdea: (ref: string): Promise<{ success: boolean; error?: string }> => inv('valbums:idea-dismiss', ref),
  restoreAlbumIdeas: (): Promise<{ success: boolean; error?: string }> => inv('valbums:ideas-restore'),
  photoIndex: (): Promise<{ success: boolean } & PhotoIndex> => inv('files:index'),
  deleteValb: (id: number): Promise<{ success: boolean; error?: string }> => inv('valbums:delete', id),
  addFilesToValb: (albumId: number, fileIds: number[]): Promise<{ success: boolean; error?: string }> => inv('valbums:add-files', { albumId, fileIds }),
  removeFilesFromValb: (albumId: number, fileIds: number[]): Promise<{ success: boolean; error?: string }> => inv('valbums:remove-files', { albumId, fileIds }),
  getValbFiles: (albumId: number): Promise<LibraryFile[]> => inv('valbums:get-files', albumId),

  // Files
  listFiles: (albumId: number, opts: {
    offset?: number;
    limit?: number;
    sort?: string;
    filter?: Record<string, any>;
  } = {}): Promise<LibraryFile[]> => inv('files:list', { albumId, ...opts }),

  listAllFiles: (opts: {
    offset?: number;
    limit?: number;
    sort?: string;
    filter?: Record<string, any>;
  } = {}): Promise<LibraryFile[]> => inv('files:list', { albumId: null, ...opts }),

  countFiles: (albumId: number | null, filter: Record<string, any> = {}): Promise<number> => inv('files:count', { albumId, filter }),
  getFacets: (albumId: number | null = null): Promise<Facets> => inv('files:facets', albumId),
  /** Dater des photos (date saisie, jamais écrasée par un nouveau scan). `date` : ISO ou millisecondes. */
  setFilesDate: (fileIds: number[], date: string | number): Promise<{ success: boolean; count?: number; taken_date?: number; date_text?: string | null; error?: string }> => inv('files:set-date', { fileIds, date }),
  /** Tourner des photos par quarts de tour (+1 = sens horaire). */
  rotateFiles: (fileIds: number[], turns: number): Promise<{ success: boolean; count?: number; error?: string }> => inv('files:rotate', { fileIds, turns }),

  // Photos ↔ famille
  peopleOnFile: (fileId: number): Promise<{ success: boolean; people: PersonOnFile[] }> => inv('files:people-info', fileId),
  personTimeline: (personId: string): Promise<{ success: boolean; person: { id: string; name: string; birthYear: number | null } | null; photos: TimelinePhoto[] }> => inv('genealogy:person-timeline', personId),
  eventInfo: (eventId: string): Promise<{ success: boolean; event: LifeEventInfo | null }> => inv('genealogy:event-info', eventId),
  eventPhotoCounts: (personId: string): Promise<{ success: boolean; counts: Record<string, number> }> => inv('genealogy:event-counts', personId),
  linkEventFiles: (eventId: string, fileIds: number[]): Promise<{ success: boolean; linked?: number; error?: string }> => inv('genealogy:event-link-files', { eventId, fileIds }),
  homeTodo: (): Promise<{ success: boolean; todo: HomeTodo }> => inv('home:todo'),

  // Évolution d'un visage (vidéo)
  faceEvolution: (personId: string, includeUncertain = false): Promise<{ success: boolean; person?: { id: string; name: string } | null; candidates: EvolutionCandidate[]; selected: string[]; gaps: { fromYear: number; toYear: number }[]; error?: string }> =>
    inv('faces:evolution', { personId, includeUncertain }),
  /** Portrait aligné (yeux, nez, bouche toujours au même endroit) d'un visage confirmé, en JPEG base64. */
  faceEvolutionFrame: (faceId: string, size = 480): Promise<{ success: boolean; jpeg?: string; error?: string }> => inv('faces:evolution-frame', { faceId, size }),
  saveBlob: (data: Uint8Array, ext: 'webm' | 'gif', name: string): Promise<{ success: boolean; path?: string; canceled?: boolean; error?: string }> => inv('files:save-blob', { data, ext, name }),

  // Familles, sources et citations
  familySheets: (personId: string): Promise<{ success: boolean; person?: { id: string; name: string }; sheets: FamilySheet[] }> => inv('genealogy:family-sheets', personId),
  listSources: (): Promise<{ success: boolean; sources: SourceRow[] }> => inv('sources:list'),
  saveSource: (patch: Partial<SourceRow>, id?: string): Promise<{ success: boolean; source?: SourceRow; error?: string }> => inv('sources:save', { id, patch }),
  deleteSource: (id: string): Promise<{ success: boolean }> => inv('sources:delete', id),
  listCitations: (type: 'person' | 'event' | 'union', id: string): Promise<{ success: boolean; citations: CitationRow[] }> => inv('citations:list', { type, id }),
  citationCounts: (personId: string): Promise<{ success: boolean; counts: { person: number; event: Record<string, number>; union: Record<string, number> } }> => inv('citations:counts', personId),
  addCitation: (sourceId: string, type: 'person' | 'event' | 'union', targetId: string, extra: { page?: string; quality?: number; note?: string } = {}): Promise<{ success: boolean; citation?: CitationRow; error?: string }> =>
    inv('citations:add', { sourceId, type, targetId, ...extra }),
  updateCitation: (id: string, patch: { page?: string; quality?: number; note?: string }): Promise<{ success: boolean; error?: string }> => inv('citations:update', { id, patch }),
  deleteCitation: (id: string): Promise<{ success: boolean }> => inv('citations:delete', id),

  // Généalogie : outils
  checkTree: (): Promise<{ success: boolean; issues: ConsistencyIssue[] }> => inv('genealogy:check'),
  findDuplicatePeople: (): Promise<{ success: boolean; duplicates: DuplicatePair[] }> => inv('genealogy:duplicates'),
  mergePeople: (keepId: string, dropId: string): Promise<{ success: boolean; error?: string }> => inv('genealogy:merge', { keepId, dropId }),
  upcomingBirthdays: (days = 30): Promise<{ success: boolean; birthdays: Birthday[] }> => inv('genealogy:birthdays', days),
  addRelative: (personId: string, kind: 'father' | 'mother' | 'parent' | 'spouse' | 'child' | 'sibling', person: { name: string; gender?: 'M' | 'F' | null; birth_date?: string; otherParentId?: string; existingId?: string }): Promise<{ success: boolean; personId?: string; name?: string; error?: string }> =>
    inv('genealogy:add-relative', { personId, kind, person }),
  /** « Est-ce lui ? » : personnes déjà présentes qui ressemblent à celle qu'on va ajouter. */
  lookalikes: (personId: string, kind: string, name: string, birth_date?: string): Promise<{ success: boolean; candidates: { id: string; name: string; birth: string; birthYear: number | null; sure: boolean }[] }> =>
    inv('genealogy:lookalikes', { personId, kind, name, birth_date }),
  /** Frères et sœurs de `childId` à qui proposer le parent `parentId` qui vient d'être ajouté. */
  siblingCandidates: (childId: string, parentId: string): Promise<{ success: boolean; candidates: { id: string; name: string; parents: string[] }[]; error?: string }> =>
    inv('genealogy:sibling-candidates', { childId, parentId }),
  applyParent: (parentId: string, childIds: string[]): Promise<{ success: boolean; error?: string }> => inv('genealogy:apply-parent', { parentId, childIds }),

  getThumbnail: (fileId: number): Promise<string | null> => inv('files:get-thumbnail', fileId),
  /** Grande image (2400 px au plus, à l'endroit) pour la visionneuse. */
  getPreview: (fileId: number): Promise<string | null> => inv('files:get-preview', fileId),

  updateMetadata: (fileId: number, metadata: FileMetadata): Promise<{ success: boolean }> =>
    inv('files:update-metadata', { fileId, metadata }),

  bulkUpdateMetadata: (fileIds: number[], metadata: FileMetadata): Promise<{ success: boolean }> =>
    inv('files:bulk-update', { fileIds, metadata }),

  exportPickFolder: (): Promise<{ success: boolean; destDir?: string; error?: string }> =>
    inv('files:export'),

  copyFiles: (fileIds: number[], destDir: string): Promise<{ success: boolean; copied: number; errors: string[] }> =>
    inv('files:copy-to', { fileIds, destDir }),

  renameFiles: (fileIds: number[], pattern: string): Promise<{ success: boolean; renamed: number; errors: string[] }> =>
    inv('files:rename-batch', { fileIds, pattern }),
  renamePlan: (fileIds: number[] | null, options: RenameOptions): Promise<RenamePlan> => inv('files:rename-plan', { fileIds, options }),
  renameApply: (items: { id: number; to: string }[], options: RenameOptions): Promise<{ success: boolean; error?: string; batch: string; renamed: number; errors: { name: string; error: string }[] }> =>
    inv('files:rename-apply', { items, options }),
  renameUndo: (batch: string): Promise<{ success: boolean; error?: string; restored: number; errors: { name: string; error: string }[] }> => inv('files:rename-undo', batch),
  actAddFiles: (): Promise<{ success: boolean; ids: number[]; errors: string[]; error?: string }> => inv('acts:add-files'),
  pdfData: (fileId: number): Promise<{ success: boolean; data?: Uint8Array }> => inv('files:pdf-data', fileId),
  documentPdfData: (id: string): Promise<{ success: boolean; data?: Uint8Array }> => inv('documents:pdf-data', id),
  documentPreview: (id: string): Promise<{ success: boolean; jpeg?: string | null }> => inv('documents:preview', id),
  storePdfThumb: (id: number, jpeg: string): Promise<{ success: boolean }> => inv('files:store-pdf-thumb', { id, jpeg }),
  actCounts: (): Promise<{ success: boolean } & ActCounts> => inv('acts:counts'),
  actGet: (fileId: number): Promise<{ success: boolean; act: ActInfo | null }> => inv('acts:get', fileId),
  actKnown: (type: ActType, people: string[]): Promise<{ success: boolean; date?: string | null; place?: string | null }> => inv('acts:known', { type, people }),
  actSetAside: (fileIds: number[]): Promise<{ success: boolean; count: number; error?: string }> => inv('acts:set-aside', fileIds),
  actRemove: (fileIds: number[]): Promise<{ success: boolean; count: number; error?: string }> => inv('acts:remove', fileIds),
  actSave: (input: { fileIds: number[]; type: ActType; title: string; date: string; place: string; people: string[]; others: { id: string; role: string }[]; complete: boolean }): Promise<{ success: boolean; saved: number; error?: string }> =>
    inv('acts:save', input),
  renameHistory: (): Promise<RenameBatch[]> => inv('files:rename-history'),

  // Persons
  listPersons: (): Promise<Person[]> => inv('persons:list'),
  createPerson: (name: string): Promise<Person> => inv('persons:create', name),
  renamePerson: (oldName: string, newName: string): Promise<{ success: boolean; error?: string }> =>
    inv('persons:rename', { oldName, newName }),
  deletePerson: (name: string): Promise<{ success: boolean; error?: string }> =>
    inv('persons:delete', name),
  updatePersonGender: (name: string, gender: 'M' | 'F' | null): Promise<{ success: boolean }> =>
    inv('persons:update-gender', { name, gender }),

  // Stats
  getStats: (): Promise<AppStats> => inv('db:stats'),

  // Tags
  listTags: (): Promise<Tag[]> => inv('tags:list'),
  renameTag: (oldName: string, newName: string): Promise<{ success: boolean; error?: string }> =>
    inv('tags:rename', { oldName, newName }),
  deleteTag: (name: string): Promise<{ success: boolean; error?: string }> =>
    inv('tags:delete', name),
};

/** La date affichée est celle du fichier ou du scan, pas celle de la prise de vue. */
export const isDateUncertain = (f: { date_source?: string | null; taken_date?: number | null; modified_at?: number | null }) =>
  f.date_source === 'file' || f.date_source === 'scan' || (f.date_source == null && f.taken_date != null && f.taken_date === f.modified_at);
