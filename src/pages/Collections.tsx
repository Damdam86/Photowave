import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Calendar, Users, MapPin, Pencil, Trash2, Check, X, FolderPlus, Images, FolderOpen, Sparkles, Search, BookOpen } from "lucide-react";
import { AlbumBookForm } from "@/components/family/AlbumBookForm";
import { describeRule } from "@/lib/smartRule";
import { api, LibraryFile, Person, VirtualAlbum, detectGender } from "@/lib/api";
import { toast } from "sonner";

const TOP = 20;
const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type Col = 'years' | 'persons' | 'locations';

export default function Collections() {
  // Recherche et « tout afficher » par colonne : on montre d'abord les plus fréquents (top 20).
  const [query, setQuery] = useState<Record<Col, string>>({ years: '', persons: '', locations: '' });
  const [expanded, setExpanded] = useState<Record<Col, boolean>>({ years: false, persons: false, locations: false });
  const [bookOf, setBookOf] = useState<VirtualAlbum | null>(null);   // album à transformer en livre
  const pick = <T,>(col: Col, list: T[], nameOf: (x: T) => string) => {
    const q = norm(query[col].trim());
    const found = q ? list.filter(x => norm(nameOf(x)).includes(q)) : list;
    const shown = q || expanded[col] ? found : found.slice(0, TOP);
    return { shown, found: found.length, hidden: found.length - shown.length };
  };
  const ColumnTools = ({ col, total, hidden, label }: { col: Col; total: number; hidden: number; label: string }) => (
    <>
      {total > TOP && (
        <div className="relative mb-3">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={query[col]} onChange={e => setQuery(prev => ({ ...prev, [col]: e.target.value }))}
            placeholder={tr("Chercher {0}…", label)} aria-label={tr("Chercher {0}", label)} className="pl-8 h-9" />
        </div>
      )}
      {!query[col].trim() && total > TOP && (
        <Button variant="ghost" size="sm" className="w-full mt-2 text-muted-foreground"
          onClick={() => setExpanded(prev => ({ ...prev, [col]: !prev[col] }))}>
          {expanded[col] ? tr("Réduire aux {0} premiers", TOP) : tr("Afficher les {0} autres", hidden || total - TOP)}
        </Button>
      )}
    </>
  );

  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [valbums, setValbums] = useState<VirtualAlbum[]>([]);

  // Edit person state
  const [editingPerson, setEditingPerson] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // Virtual album state
  const [newAlbumName, setNewAlbumName] = useState('');
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [editingValb, setEditingValb] = useState<number | null>(null);
  const [editValbName, setEditValbName] = useState('');
  const [deleteValbConfirm, setDeleteValbConfirm] = useState<number | null>(null);

  useEffect(() => {
    document.title = "PhotoWave — Collections";
    loadAll();
  }, []);

  const loadAll = async () => {
    const [allFiles, allPersons, allValbums] = await Promise.all([
      api.listAllFiles({ limit: 1000000, sort: 'taken_date' }),
      api.listPersons(),
      api.listValbums(),
    ]);
    // Auto-detect gender for persons that have none
    const toUpdate = allPersons.filter(p => p.gender == null);
    for (const p of toUpdate) {
      const g = detectGender(p.name);
      if (g) {
        await api.updatePersonGender(p.name, g);
        p.gender = g;
      }
    }
    setFiles(allFiles);
    setPersons(allPersons);
    setValbums(allValbums);
  };

  const groups = useMemo(() => {
    const byYear = new Map<string, number>();
    const byLocation = new Map<string, number>();

    for (const f of files) {
      if (f.taken_date) {
        const y = new Date(f.taken_date).getFullYear().toString();
        byYear.set(y, (byYear.get(y) || 0) + 1);
      }
      if (f.location?.trim()) {
        byLocation.set(f.location.trim(), (byLocation.get(f.location.trim()) || 0) + 1);
      }
    }
    const toSortedArr = (m: Map<string, number>) =>
      Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
    return { years: toSortedArr(byYear), locations: toSortedArr(byLocation) };
  }, [files]);

  const personCounts = useMemo(() => {
    const counts = new Map<string, number>();
    files.forEach(f => f.people.forEach(p => counts.set(p, (counts.get(p) || 0) + 1)));
    return counts;
  }, [files]);

  const sortedPersons = useMemo(() => persons
    .map(p => ({ p, count: personCounts.get(p.name) || p.photo_count || 0 }))
    .sort((a, b) => b.count - a.count || a.p.name.localeCompare(b.p.name, 'fr')), [persons, personCounts]);
  const yearsView = pick('years', groups.years, ([y]) => y);
  const personsView = pick('persons', sortedPersons, x => x.p.name);
  const placesView = pick('locations', groups.locations, ([l]) => l);

  // ─── Person handlers ──────────────────────────────────────────────────────

  const startEdit = (name: string) => {
    setEditingPerson(name);
    setEditNameValue(name);
  };

  const commitRename = async (oldName: string) => {
    const newName = editNameValue.trim();
    if (!newName || newName === oldName) { setEditingPerson(null); return; }
    const res = await api.renamePerson(oldName, newName);
    if (res.success) {
      toast.success(tr("Renommé : {0} → {1}", oldName, newName));
      setEditingPerson(null);
      loadAll();
    } else {
      toast.error(res.error || tr("Erreur lors du renommage"));
    }
  };

  const confirmDelete = async (name: string) => {
    const res = await api.deletePerson(name);
    if (res.success) {
      toast.success(tr("{0} supprimé", name));
      setDeleteConfirm(null);
      loadAll();
    } else {
      toast.error(res.error || tr("Erreur lors de la suppression"));
    }
  };

  // ─── Virtual album handlers ────────────────────────────────────────────────

  const handleCreateAlbum = async () => {
    const name = newAlbumName.trim();
    if (!name) return;
    const res = await api.createValb(name);
    if ((res as any).error) {
      toast.error((res as any).error);
    } else {
      toast.success(tr("Album \"{0}\" créé", name));
      setNewAlbumName('');
      setCreateAlbumOpen(false);
      setValbums(prev => [...prev, res as VirtualAlbum]);
    }
  };

  const startEditValb = (v: VirtualAlbum) => {
    setEditingValb(v.id);
    setEditValbName(v.name);
  };

  const commitRenameValb = async (id: number) => {
    const name = editValbName.trim();
    if (!name) { setEditingValb(null); return; }
    const res = await api.renameValb(id, name);
    if (res.success) {
      toast.success(tr("Album renommé"));
      setValbums(prev => prev.map(v => v.id === id ? { ...v, name } : v));
    } else {
      toast.error(res.error || tr("Erreur"));
    }
    setEditingValb(null);
  };

  const confirmDeleteValb = async (id: number) => {
    const res = await api.deleteValb(id);
    if (res.success) {
      toast.success(tr("Album supprimé"));
      setValbums(prev => prev.filter(v => v.id !== id));
    } else {
      toast.error(res.error || tr("Erreur"));
    }
    setDeleteValbConfirm(null);
  };

  const genderIcon = (g?: 'M' | 'F' | null) => {
    if (g === 'M') return <span className="text-muted-foreground text-xs font-bold">♂</span>;
    if (g === 'F') return <span className="text-brand text-xs font-bold">♀</span>;
    return null;
  };

  return (
    <main className="min-h-screen px-4 py-8 md:px-8">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">{tr("Collections")}</h1>
        <p className="text-muted-foreground mt-1">{tr("Parcourez vos photos par année, personnes et lieu.")}</p>
      </header>

      <section className="grid gap-6 md:grid-cols-3">
        {/* Années */}
        <Card className="card-dark border-0">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-brand">
              <Calendar className="w-5 h-5" />
              {tr("Années")}
              <Badge variant="secondary" className="ml-auto">{groups.years.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {groups.years.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{tr("Aucune donnée.")}</p>
            ) : (
              <>{ColumnTools({ col: "years", total: groups.years.length, hidden: groups.years.length - yearsView.shown.length, label: tr("une année") })}
              <ul className="space-y-1">
                {yearsView.shown.map(([year, count]) => (
                  <li key={year}>
                    <NavLink
                      to={`/library?year=${encodeURIComponent(year)}`}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-brand/5 transition-[color,background-color,border-color,box-shadow,opacity,transform] border border-transparent hover:border-brand/20"
                    >
                      <span className="font-medium text-brand-boost">{year}</span>
                      <Badge variant="outline" className="text-xs">{tr("{0} photo{1}", count, count > 1 ? "s" : "")}</Badge>
                    </NavLink>
                  </li>
                ))}
              </ul></>
            )}
          </CardContent>
        </Card>

        {/* Personnes */}
        <Card className="card-dark border-0">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-brand-boost">
              <Users className="w-5 h-5" />
              {tr("Personnes")}
              <Badge variant="secondary" className="ml-auto">{persons.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {persons.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{tr("Aucune personne taguée.")}</p>
            ) : (
              <>{ColumnTools({ col: "persons", total: sortedPersons.length, hidden: personsView.hidden, label: tr("une personne") })}
              <ul className="space-y-1">
                {personsView.shown.map(({ p: person, count }) => {
                  const isEditing = editingPerson === person.name;
                  return (
                    <li key={person.id} className="group">
                      {isEditing ? (
                        <div className="flex items-center gap-1 p-1">
                          <Input
                            value={editNameValue}
                            onChange={e => setEditNameValue(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') commitRename(person.name);
                              if (e.key === 'Escape') setEditingPerson(null);
                            }}
                            className="h-7 text-sm flex-1"
                            autoFocus
                          />
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => commitRename(person.name)}>
                            <Check className="w-3.5 h-3.5 text-green-500" />
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setEditingPerson(null)}>
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 p-2 rounded-lg hover:bg-brand-boost/5 transition-[color,background-color,border-color,box-shadow,opacity,transform] border border-transparent hover:border-brand-boost/20">
                          <NavLink
                            to={`/library?people=${encodeURIComponent(person.name)}`}
                            className="flex items-center gap-2 flex-1 min-w-0"
                          >
                            {genderIcon(person.gender)}
                            <span className="font-medium text-brand-boost truncate">{person.name}</span>
                            <Badge variant="outline" className="text-xs shrink-0 ml-auto">{count}</Badge>
                          </NavLink>
                          <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            <Button
                              size="sm" variant="ghost" className="h-6 w-6 p-0"
                              onClick={() => startEdit(person.name)}
                              title={tr("Renommer")}
                            >
                              <Pencil className="w-3 h-3" />
                            </Button>
                            <Button
                              size="sm" variant="ghost" className="h-6 w-6 p-0 hover:text-destructive"
                              onClick={() => setDeleteConfirm(person.name)}
                              title={tr("Supprimer")}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul></>
            )}
          </CardContent>
        </Card>

        {/* Lieux */}
        <Card className="card-dark border-0">
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-3 text-brand-accent">
              <MapPin className="w-5 h-5" />
              {tr("Lieux")}
              <Badge variant="secondary" className="ml-auto">{groups.locations.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {groups.locations.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{tr("Aucun lieu défini.")}</p>
            ) : (
              <>{ColumnTools({ col: "locations", total: groups.locations.length, hidden: placesView.hidden, label: tr("un lieu") })}
              <ul className="space-y-1">
                {placesView.shown.map(([loc, count]) => (
                  <li key={loc}>
                    <NavLink
                      to={`/library?location=${encodeURIComponent(loc)}`}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-brand-accent/5 transition-[color,background-color,border-color,box-shadow,opacity,transform] border border-transparent hover:border-brand-accent/20"
                    >
                      <span className="font-medium text-brand-accent truncate">{loc}</span>
                      <Badge variant="outline" className="text-xs shrink-0 ml-2">{tr("{0} photo{1}", count, count > 1 ? "s" : "")}</Badge>
                    </NavLink>
                  </li>
                ))}
              </ul></>
            )}
          </CardContent>
        </Card>
      </section>

      {/* ─── Virtual Albums ───────────────────────────────────────────────────── */}
      <section className="mt-8">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
              <Images className="w-5 h-5 text-brand" />
              {tr("Albums")}
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tr("Regroupez vos photos sans les dupliquer. Ajoutez-y des photos depuis la bibliothèque.")}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 border-brand/30 hover:border-brand text-brand"
            onClick={() => setCreateAlbumOpen(true)}
          >
            <FolderPlus className="w-4 h-4" />
            {tr("Nouvel album")}
          </Button>
        </div>

        {valbums.length === 0 ? (
          <div className="card-dark rounded-xl p-12 text-center border border-dashed border-border">
            <FolderOpen className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground text-sm">{tr("Aucun album créé.")}</p>
            <p className="text-muted-foreground text-xs mt-1">{tr("Créez un album « Chine », « Papa »… puis ajoutez-y des photos depuis la bibliothèque.")}</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {valbums.map(v => (
              <div key={v.id} className="group card-dark rounded-xl border border-border overflow-hidden hover:border-brand/30 transition-colors">
                {editingValb === v.id ? (
                  <div className="p-3 flex items-center gap-2">
                    <Input
                      value={editValbName}
                      onChange={e => setEditValbName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') commitRenameValb(v.id);
                        if (e.key === 'Escape') setEditingValb(null);
                      }}
                      className="h-7 text-sm flex-1"
                      autoFocus
                    />
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0 shrink-0" onClick={() => commitRenameValb(v.id)}>
                      <Check className="w-3.5 h-3.5 text-green-500" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0 shrink-0" onClick={() => setEditingValb(null)}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <NavLink
                      to={`/library?valb=${v.id}`}
                      className="block p-4 hover:bg-brand/5 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-foreground truncate">{v.name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {tr("{0} photo{1}", v.file_count, v.file_count !== 1 ? 's' : '')}
                          </p>
                          {v.rule && <p className="text-xs text-brand mt-1 line-clamp-2">{describeRule(v.rule)}</p>}
                        </div>
                        <div className="w-8 h-8 rounded-lg bg-brand/10 flex items-center justify-center shrink-0" title={v.rule ? tr("Album intelligent : il se remplit tout seul") : tr("Album")}>
                          {v.rule ? <Sparkles className="w-4 h-4 text-brand" /> : <Images className="w-4 h-4 text-brand" />}
                        </div>
                      </div>
                    </NavLink>
                    <div className="px-3 pb-3 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      {v.file_count > 0 && <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-muted-foreground hover:text-foreground px-2" onClick={() => setBookOf(v)}>
                        <BookOpen className="w-3 h-3" />{tr("En faire un livre")}
                      </Button>}
                      <Button
                        size="sm" variant="ghost" className="h-6 gap-1 text-xs text-muted-foreground hover:text-foreground px-2"
                        onClick={() => startEditValb(v)}
                      >
                        <Pencil className="w-3 h-3" />{tr("Renommer")}
                      </Button>
                      <Button
                        size="sm" variant="ghost" className="h-6 gap-1 text-xs text-muted-foreground hover:text-destructive px-2"
                        onClick={() => setDeleteValbConfirm(v.id)}
                      >
                        <Trash2 className="w-3 h-3" />{tr("Supprimer")}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <Dialog open={!!bookOf} onOpenChange={() => setBookOf(null)}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Faire un livre de cet album")}</DialogTitle></DialogHeader>
          {bookOf && <AlbumBookForm albumId={bookOf.id} />}
        </DialogContent>
      </Dialog>

      {/* Delete person confirmation dialog */}
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Supprimer « {0} » ?", deleteConfirm)}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {tr("Cette personne sera retirée de toutes les photos. Cette action est irréversible.")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>{tr("Annuler")}</Button>
            <Button variant="destructive" onClick={() => deleteConfirm && confirmDelete(deleteConfirm)}>
              {tr("Supprimer")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create album dialog */}
      <Dialog open={createAlbumOpen} onOpenChange={setCreateAlbumOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Créer un album")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{tr("Donnez un nom à votre album (ex : « Chine », « Papa », « Été 2023 »).")}</p>
            <Input
              placeholder={tr("Nom de l'album…")}
              value={newAlbumName}
              onChange={e => setNewAlbumName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreateAlbum(); }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCreateAlbumOpen(false); setNewAlbumName(''); }}>{tr("Annuler")}</Button>
            <Button onClick={handleCreateAlbum} disabled={!newAlbumName.trim()}>{tr("Créer")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete album confirmation dialog */}
      <Dialog open={!!deleteValbConfirm} onOpenChange={() => setDeleteValbConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Supprimer l'album ?")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {tr("L'album sera supprimé mais les photos resteront dans votre bibliothèque.")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteValbConfirm(null)}>{tr("Annuler")}</Button>
            <Button variant="destructive" onClick={() => deleteValbConfirm && confirmDeleteValb(deleteValbConfirm)}>
              {tr("Supprimer")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
