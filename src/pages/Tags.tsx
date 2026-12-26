import { tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, Tag } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Search, Tags as TagsIcon, Pencil, Trash2, Check, X, Sparkles } from "lucide-react";
import { toast } from "sonner";

export default function TagsPage() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [editValue, setEditValue] = useState("");
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const load = () => {
    setLoading(true);
    api.listTags().then(t => { setTags(t); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const filtered = tags.filter(t => t.name.toLowerCase().includes(search.toLowerCase()));

  const startEdit = (tag: Tag) => {
    setEditing({ id: tag.id, name: tag.name });
    setEditValue(tag.name);
  };

  const confirmEdit = async () => {
    if (!editing || !editValue.trim()) return;
    const res = await api.renameTag(editing.name, editValue.trim());
    if (res.success) {
      toast.success(tr("Tag renommé"));
      load();
    } else {
      toast.error(res.error ?? tr("Erreur"));
    }
    setEditing(null);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const res = await api.deleteTag(deleting.name);
    if (res.success) {
      toast.success(tr("Tag supprimé"));
      load();
    } else {
      toast.error(res.error ?? tr("Erreur"));
    }
    setDeleting(null);
  };

  const makeAlbum = async (tag: Tag) => {
    const name = tag.name.charAt(0).toUpperCase() + tag.name.slice(1);
    const res: any = await api.createValb(name, { tags: [tag.name] });
    if (res?.error) { toast.error(/UNIQUE/i.test(res.error) ? tr("Un album « {0} » existe déjà", name) : res.error); return; }
    toast.success(tr("Album « {0} » créé : il se remplit tout seul avec les photos « {1} »", name, tag.name));
    navigate(`/library?valb=${res.id}`);
  };

  const totalPhotos = tags.reduce((sum, t) => sum + t.photo_count, 0);

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <TagsIcon className="h-8 w-8 text-brand" />
            {tr("Mots-clés")}
          </h1>
          <p className="text-muted-foreground mt-1">
            {tr("{0} mot{1}-clé{2} — cliquez sur l'un d'eux pour voir ses photos, ou créez-en un album", tags.length, tags.length !== 1 ? "s" : "", tags.length !== 1 ? "s" : "")}
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-6 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={tr("Rechercher un tag…")}
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Table */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-12 rounded-lg skeleton" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-3">
          <TagsIcon className="h-12 w-12 opacity-20" />
          <p>{search ? tr("Aucun tag ne correspond à cette recherche.") : tr("Aucun tag créé pour l'instant.")}</p>
        </div>
      ) : (
        <div className="card-dark rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-4 py-3 font-medium text-muted-foreground">{tr("Tag")}</th>
                <th className="text-right px-4 py-3 font-medium text-muted-foreground">{tr("Photos")}</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map(tag => (
                <tr key={tag.id} className="border-b border-border/50 hover:bg-accent/50 transition-colors group">
                  <td className="px-4 py-3">
                    {editing?.id === tag.id ? (
                      <Input
                        value={editValue}
                        onChange={e => setEditValue(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") confirmEdit(); if (e.key === "Escape") setEditing(null); }}
                        className="h-7 text-sm max-w-[200px]"
                        autoFocus
                      />
                    ) : (
                      <button type="button" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-md"
                        title={tr("Voir les {0} photos « {1} »", tag.photo_count, tag.name)}
                        onClick={() => navigate(`/library?tag=${encodeURIComponent(tag.name)}`)}>
                        <Badge variant="secondary" className="cursor-pointer hover:bg-brand/10 hover:text-brand transition-colors underline-offset-2 hover:underline">
                          {tag.name}
                        </Badge>
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-muted-foreground">
                    {tag.photo_count}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {editing?.id === tag.id ? (
                        <>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-green-500 hover:text-green-400" onClick={confirmEdit}>
                            <Check className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setEditing(null)}>
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="sm" variant="ghost"
                            className="h-7 gap-1 px-2 text-xs opacity-60 group-hover:opacity-100 transition-opacity"
                            title={tr("Crée un album qui contiendra toujours les photos avec ce mot-clé")}
                            onClick={() => makeAlbum(tag)}
                          >
                            <Sparkles className="h-3.5 w-3.5" />{tr("Créer un album")}
                          </Button>
                          <Button
                            size="sm" variant="ghost"
                            className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => startEdit(tag)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="ghost"
                            className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity text-destructive hover:text-destructive"
                            onClick={() => setDeleting(tag)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Delete confirm */}
      <AlertDialog open={!!deleting} onOpenChange={open => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Supprimer le tag \"{0}\" ?", deleting?.name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Ce tag sera retiré de toutes les photos ({0} photo{1}). Cette action est irréversible.", deleting?.photo_count, (deleting?.photo_count ?? 0) !== 1 ? "s" : "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annuler")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">
              {tr("Supprimer")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
