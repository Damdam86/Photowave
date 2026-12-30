// Les photos par personne, par lieu et par année : la porte d'entrée « généalogie » vers les photos.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, MapPin, MoreVertical, Pencil, Search, TreePine, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, detectGender, type Person, type PhotoIndex } from "@/lib/api";
import { tr } from "@/lib/i18n";

const TOP = 20;
const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const years = (p: Person) => (p.birth_year || p.death_year ? `${p.birth_year ?? "?"}-${p.death_year ?? ""}` : "");
const ROW = "flex min-w-0 flex-1 items-baseline gap-2 rounded-md px-2 py-2 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Une liste courte, avec sa recherche et la suite à la demande. */
function Column<T>({ icon, title, items, nameOf, search, empty, children }: { icon: React.ReactNode; title: string; items: T[]; nameOf: (x: T) => string; search: string; empty: string; children: (x: T) => React.ReactNode }) {
  const [q, setQ] = useState(""), [shown, setShown] = useState(TOP);
  const words = norm(q.trim()), found = words ? items.filter((x) => norm(nameOf(x)).includes(words)) : items, list = found.slice(0, shown);
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">{icon}{title}<span className="ml-auto text-sm font-normal text-muted-foreground">{items.length}</span></h2>
      {items.length > TOP && <div className="relative mb-2"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input value={q} onChange={(e) => { setQ(e.target.value); setShown(TOP); }} placeholder={search} aria-label={search} className="h-9 pl-8" /></div>}
      {list.length ? <ul>{list.map(children)}</ul> : <p className="py-6 text-sm text-muted-foreground">{items.length ? tr("Rien de ce nom.") : empty}</p>}
      {found.length > shown && <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setShown((n) => n + 100)}>{tr("Afficher la suite ({0})", found.length - shown)}</Button>}
    </section>
  );
}
const Count = ({ n }: { n: number }) => <span className="ml-auto shrink-0 text-xs text-muted-foreground">{tr("{0} {0|photo|photos}", n)}</span>;

export default function FamilyPhotos() {
  const [persons, setPersons] = useState<Person[]>([]), [index, setIndex] = useState<PhotoIndex | null>(null);
  const [renaming, setRenaming] = useState<Person | null>(null), [name, setName] = useState(""), [toDelete, setToDelete] = useState<Person | null>(null);

  const load = useCallback(async () => {
    const [people, x] = await Promise.all([api.listPersons(), api.photoIndex()]);
    setPersons(people); if (x.success) setIndex(x);
    // Le prénom donne le genre des personnes ajoutées depuis une photo.
    for (const p of people) { const g = p.gender == null ? detectGender(p.name) : null; if (g) await api.updatePersonGender(p.name, g); }
  }, []);
  useEffect(() => { document.title = tr("PhotoWave — Personnes, lieux, années"); load().catch(() => toast.error(tr("Erreur lors du chargement des photos"))); }, [load]);
  const sorted = useMemo(() => [...persons].sort((a, b) => b.photo_count - a.photo_count || a.name.localeCompare(b.name)), [persons]);

  const rename = async () => {
    const to = name.trim();
    if (!renaming || !to || to === renaming.name) { setRenaming(null); return; }
    const r = await api.renamePerson(renaming.name, to);
    if (!r.success) { toast.error(r.error || tr("Erreur lors du renommage")); return; }
    toast.success(tr("Renommé : {0} → {1}", renaming.name, to)); setRenaming(null); await load();
  };
  const remove = async () => {
    if (!toDelete) return;
    const r = await api.deletePerson(toDelete.name);
    if (!r.success) { toast.error(r.error || tr("Erreur lors de la suppression")); return; }
    toast.success(tr("{0} supprimé", toDelete.name)); setToDelete(null); await load();
  };

  return (
    <main className="min-h-screen px-4 py-8 md:px-8">
      <header className="mb-6">
        <h1 className="text-3xl font-bold">{tr("Personnes, lieux, années")}</h1>
        <p className="mt-1 text-muted-foreground">{tr("Retrouvez les photos de votre famille par personne, par lieu ou par année.")}</p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr_1fr]">
        <Column icon={<Users className="h-5 w-5 text-brand" aria-hidden />} title={tr("Personnes")} items={sorted} nameOf={(p) => p.name} search={tr("Chercher une personne…")} empty={tr("Aucune personne taguée.")}>
          {(p) => <li key={p.id} className="flex items-center">
            <Link to={`/library?people=${encodeURIComponent(p.name)}`} className={ROW}><span className="truncate font-medium">{p.name}</span><span className="shrink-0 text-xs text-muted-foreground">{years(p)}</span><Count n={p.photo_count} /></Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={tr("Actions sur {0}", p.name)}><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><Link to={`/family?person=${encodeURIComponent(p.id)}`}><TreePine className="mr-2 h-4 w-4" />{tr("Voir dans l'arbre")}</Link></DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setName(p.name); setRenaming(p); }}><Pencil className="mr-2 h-4 w-4" />{tr("Renommer")}</DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onSelect={() => setToDelete(p)}><Trash2 className="mr-2 h-4 w-4" />{tr("Supprimer")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>}
        </Column>
        <Column icon={<MapPin className="h-5 w-5 text-brand" aria-hidden />} title={tr("Lieux")} items={index?.places ?? []} nameOf={(x) => x.place} search={tr("Chercher un lieu…")} empty={tr("Aucun lieu défini.")}>
          {(x) => <li key={x.place} className="flex"><Link to={`/library?location=${encodeURIComponent(x.place)}`} className={ROW}><span className="truncate font-medium" title={x.place}>{x.place}</span><Count n={x.count} /></Link></li>}
        </Column>
        <div className="min-w-0">
          <Column icon={<Calendar className="h-5 w-5 text-brand" aria-hidden />} title={tr("Années")} items={index?.years ?? []} nameOf={(x) => String(x.year)} search={tr("Chercher une année…")} empty={tr("Aucune photo datée.")}>
            {(x) => <li key={x.year} className="flex"><Link to={`/library?year=${x.year}&sure=1`} className={ROW}><span className="font-medium">{x.year}</span><Count n={x.count} /></Link></li>}
          </Column>
          {!!index?.undated && <p className="mt-3 px-1 text-sm text-muted-foreground">{tr("{0} {0|photo n'a|photos n'ont} pas de date sûre.", index.undated)}{" "}<Link to="/library?undated=1" className="text-brand underline">{tr("Les dater")}</Link></p>}
        </div>
      </div>

      <Dialog open={!!renaming} onOpenChange={() => setRenaming(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Renommer")}</DialogTitle><DialogDescription>{renaming?.name}</DialogDescription></DialogHeader>
          <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void rename(); }} aria-label={tr("Nom")} autoFocus />
          <DialogFooter><Button variant="outline" onClick={() => setRenaming(null)}>{tr("Annuler")}</Button><Button onClick={rename} disabled={!name.trim()}>{tr("Enregistrer")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!toDelete} onOpenChange={() => setToDelete(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Supprimer « {0} » ?", toDelete?.name)}</DialogTitle>
            <DialogDescription>{tr("Cette personne sera retirée de l'arbre et de toutes les photos.")}</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setToDelete(null)}>{tr("Annuler")}</Button><Button variant="destructive" onClick={remove}>{tr("Supprimer")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
