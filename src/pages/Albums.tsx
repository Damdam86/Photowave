// Albums : les vôtres d'abord, puis des idées toutes prêtes tirées de l'arbre, des lieux et des dates.
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, FolderPlus, MoreVertical, Pencil, Plus, Search, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AlbumCover } from "@/components/albums/AlbumCover";
import { AlbumEditor, type AlbumDraft } from "@/components/albums/AlbumEditor";
import { AlbumBookForm } from "@/components/family/AlbumBookForm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, type AlbumIdea, type Person, type VirtualAlbum } from "@/lib/api";
import { tr } from "@/lib/i18n";
import { describeRule, ideaName, ideaReason } from "@/lib/smartRule";

const IDEAS = 8, SEARCH_FROM = 12;
const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const GRID = "grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";

export default function Albums() {
  const [params, setParams] = useSearchParams();
  const [albums, setAlbums] = useState<VirtualAlbum[] | null>(null);
  const [ideas, setIdeas] = useState<AlbumIdea[]>([]), [home, setHome] = useState<string | null>(null), [dismissed, setDismissed] = useState(0);
  const [persons, setPersons] = useState<Person[]>([]), [places, setPlaces] = useState<string[]>([]), [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState<AlbumDraft | null>(null), [bookOf, setBookOf] = useState<VirtualAlbum | null>(null), [toDelete, setToDelete] = useState<VirtualAlbum | null>(null);
  const [query, setQuery] = useState(""), [allIdeas, setAllIdeas] = useState(false);

  const load = useCallback(async () => {
    const [list, i] = await Promise.all([api.listValbums(), api.albumIdeas()]);
    setAlbums(list ?? []);
    if (i?.success) { setIdeas(i.ideas); setHome(i.home); setDismissed(i.dismissed); }
  }, []);
  useEffect(() => {
    document.title = tr("PhotoWave — Albums");
    load().catch(() => { setAlbums([]); toast.error(tr("Impossible de charger les albums")); });
    api.listPersons().then(setPersons).catch(() => {});
    api.photoIndex().then((x) => { if (x.success) setPlaces(x.places.map((p) => p.place)); }).catch(() => {});
    api.listTags().then((l) => setTags(l.map((t) => t.name))).catch(() => {});
  }, [load]);

  // « Modifier » depuis un album ouvert.
  const edit = params.get("edit");
  useEffect(() => {
    if (!edit || !albums) return;
    const v = albums.find((x) => x.id === Number(edit));
    if (v) setDraft({ id: v.id, name: v.name, rule: v.rule ?? null });
    setParams({}, { replace: true });
  }, [edit, albums, setParams]);

  const adjust = (i: AlbumIdea) => setDraft({ name: ideaName(i), rule: { ...i.rule, ...(i.rule.personIds ? { people: i.rule.personIds.map((id) => persons.find((p) => p.id === id)?.name ?? i.people?.find((p) => p.id === id)?.name ?? "") } : {}) } });
  const create = async (i: AlbumIdea) => {
    const name = ideaName(i), r = await api.createValb(name, i.rule).catch(() => ({ error: tr("Action impossible") })) as { error?: string };
    if (r.error) { toast.error(r.error); adjust(i); return; }
    toast.success(tr("Album « {0} » créé", name));
    await load();
  };
  const dismiss = async (i: AlbumIdea) => { const r = await api.dismissAlbumIdea(i.ref); if (!r.success) { toast.error(r.error || tr("Action impossible")); return; } await load(); };
  const restore = async () => { await api.restoreAlbumIdeas(); await load(); };
  const remove = async () => {
    if (!toDelete) return;
    const r = await api.deleteValb(toDelete.id);
    if (!r.success) { toast.error(r.error || tr("Erreur")); return; }
    toast.success(tr("Album supprimé")); setToDelete(null); await load();
  };

  const shown = (albums ?? []).filter((v) => norm(v.name).includes(norm(query.trim())));
  return (
    <main className="min-h-screen px-4 py-8 md:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{tr("Albums")}</h1>
          <p className="mt-1 max-w-2xl text-muted-foreground">{tr("Une photo peut être dans plusieurs albums : vos fichiers ne sont ni déplacés, ni copiés.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(albums?.length ?? 0) > SEARCH_FROM && <div className="relative"><Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" aria-hidden /><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Chercher un album…")} aria-label={tr("Chercher un album…")} className="w-56 pl-8" /></div>}
          <Button onClick={() => setDraft({ name: "", rule: null })}><Plus className="mr-1.5 h-4 w-4" />{tr("Nouvel album")}</Button>
        </div>
      </header>

      {!albums ? <p className="py-8 text-sm text-muted-foreground">{tr("Chargement…")}</p> : albums.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <FolderPlus className="mx-auto mb-3 h-9 w-9 text-muted-foreground" aria-hidden />
          <p className="text-sm">{ideas.length ? tr("Pas encore d'album. Prenez une idée ci-dessous, ou composez le vôtre.") : tr("Pas encore d'album. Composez le premier : une personne, un lieu, une période…")}</p>
        </div>
      ) : (
        <ul className={GRID} data-testid="albums">
          {shown.map((v) => (
            <li key={v.id} className="group relative overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-brand/50">
              <Link to={`/library?valb=${v.id}`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <AlbumCover ids={v.cover ?? []} className="h-44" />
                <div className="p-4 pr-12">
                  <p className="truncate font-semibold" title={v.name}>{v.name}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">{tr("{0} {0|photo|photos}", v.file_count)}{v.rule && <span className="inline-flex items-center gap-1 text-brand"><Sparkles className="h-3 w-3" aria-hidden />{tr("se remplit tout seul")}</span>}</p>
                  {v.rule && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{describeRule(v.rule)}</p>}
                </div>
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="absolute bottom-3 right-2 h-8 w-8" aria-label={tr("Actions sur l'album {0}", v.name)}><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setDraft({ id: v.id, name: v.name, rule: v.rule ?? null })}><Pencil className="mr-2 h-4 w-4" />{v.rule ? tr("Modifier le nom et les filtres") : tr("Renommer")}</DropdownMenuItem>
                  {v.file_count > 0 && <DropdownMenuItem onSelect={() => setBookOf(v)}><BookOpen className="mr-2 h-4 w-4" />{tr("En faire un livre")}</DropdownMenuItem>}
                  <DropdownMenuItem className="text-destructive" onSelect={() => setToDelete(v)}><Trash2 className="mr-2 h-4 w-4" />{tr("Supprimer")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
          {!shown.length && <li className="text-sm text-muted-foreground">{tr("Aucun album de ce nom.")}</li>}
        </ul>
      )}

      {(ideas.length > 0 || dismissed > 0) && <section className="mt-12" aria-labelledby="ideas">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="ideas" className="text-xl font-semibold">{tr("Idées d'albums")}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{tr("Trouvées sur votre ordinateur, à partir de votre arbre, des lieux et des dates.")}</p>
          </div>
          {dismissed > 0 && <Button variant="ghost" size="sm" onClick={restore}>{tr("Revoir les idées écartées ({0})", dismissed)}</Button>}
        </div>
        {ideas.length === 0 ? <p className="text-sm text-muted-foreground">{tr("Plus d'idée pour l'instant.")}</p> : <ul className={GRID} data-testid="ideas">
          {(allIdeas ? ideas : pickIdeas(ideas)).map((i) => (
            <li key={i.ref} className="relative overflow-hidden rounded-xl border border-dashed border-border">
              <AlbumCover ids={i.cover} className="h-32" />
              <Button variant="secondary" size="icon" className="absolute right-2 top-2 h-7 w-7" aria-label={tr("Écarter l'idée {0}", ideaName(i))} title={tr("Écarter cette idée")} onClick={() => dismiss(i)}><X className="h-3.5 w-3.5" /></Button>
              <div className="p-4">
                <p className="truncate font-medium" title={ideaName(i)}>{ideaName(i)}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{tr("{0} {0|photo|photos}", i.count)} · {ideaReason(i)}</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => create(i)}>{tr("Créer")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => adjust(i)}><SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />{tr("Ajuster##idée")}</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>}
        {ideas.length > IDEAS && <Button variant="outline" size="sm" className="mt-4" onClick={() => setAllIdeas((x) => !x)}>{allIdeas ? tr("Moins d'idées") : tr("Voir les {0} idées", ideas.length)}</Button>}
      </section>}

      <AlbumEditor draft={draft} persons={persons} places={places} tags={tags} home={home} onClose={() => setDraft(null)} onSaved={() => { void load(); }} />

      <Dialog open={!!bookOf} onOpenChange={() => setBookOf(null)}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Faire un livre de cet album")}</DialogTitle></DialogHeader>
          {bookOf && <AlbumBookForm albumId={bookOf.id} />}
        </DialogContent>
      </Dialog>
      <Dialog open={!!toDelete} onOpenChange={() => setToDelete(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Supprimer « {0} » ?", toDelete?.name)}</DialogTitle>
            <DialogDescription>{tr("L'album sera supprimé mais les photos resteront dans votre bibliothèque.")}</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setToDelete(null)}>{tr("Annuler")}</Button><Button variant="destructive" onClick={remove}>{tr("Supprimer")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

/** Les premières idées montrent chaque sorte tour à tour, plutôt que six couples d'affilée. */
function pickIdeas(ideas: AlbumIdea[]): AlbumIdea[] {
  const kinds = new Map<string, AlbumIdea[]>();
  for (const i of ideas) kinds.set(i.kind, [...(kinds.get(i.kind) ?? []), i]);
  const out: AlbumIdea[] = [];
  for (let n = 0; out.length < Math.min(IDEAS, ideas.length); n++) for (const l of kinds.values()) if (l[n] && out.length < IDEAS) out.push(l[n]);
  return out;
}
