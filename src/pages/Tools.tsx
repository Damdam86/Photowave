import { tr } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { api, LibraryFile, Person } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import TagsInput from "@/components/TagsInput";
import {
  Tag, Users, MapPin, Star, CheckSquare, Square, Search,
  FolderOpen, FileText, Image as ImageIcon, Wrench,
} from "lucide-react";

export default function Tools() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  // Metadata
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [batchPeople, setBatchPeople] = useState<string[]>([]);
  const [batchPeopleInput, setBatchPeopleInput] = useState("");
  const [batchLocation, setBatchLocation] = useState("");
  const [batchRating, setBatchRating] = useState(0);
  const [metaMode, setMetaMode] = useState<"add" | "replace">("add");

  // Rename
  const [renamePattern, setRenamePattern] = useState("{date}_{name}");

  // Export
  const [destDir, setDestDir] = useState("");

  const loadData = async () => {
    setLoading(true);
    const [allFiles, allPersons] = await Promise.all([
      api.listAllFiles({ limit: 1000000, sort: "taken_date" }),
      api.listPersons(),
    ]);
    setFiles(allFiles);
    setPersons(allPersons);
    setLoading(false);
  };

  useEffect(() => { loadData(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter(f =>
      f.name.toLowerCase().includes(q) ||
      (f.location ?? "").toLowerCase().includes(q) ||
      f.people.some(p => p.toLowerCase().includes(q)) ||
      f.tags.some(t => t.toLowerCase().includes(q))
    );
  }, [files, search]);

  const toggle = (id: number) => setSelectedIds(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const toggleAll = () => {
    if (selectedIds.size === filtered.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map(f => f.id)));
  };

  const selectedFileIds = Array.from(selectedIds);
  const allPeopleNames = persons.map(p => p.name);
  const allSelected = filtered.length > 0 && selectedIds.size === filtered.length;

  // ── Metadata apply ─────────────────────────────────────────────────────────
  const handleBulkMetadata = async () => {
    if (!selectedIds.size) { toast.error(tr("Aucune photo sélectionnée")); return; }
    if (!batchTags.length && !batchPeople.length && !batchLocation.trim() && !batchRating) {
      toast.error(tr("Aucune métadonnée à appliquer")); return;
    }
    setProcessing(true);
    setProgress(0);
    try {
      const total = selectedFileIds.length;
      for (let i = 0; i < total; i++) {
        const id = selectedFileIds[i];
        const file = files.find(f => f.id === id);
        const meta: Record<string, any> = {};
        if (batchTags.length)
          meta.tags = metaMode === "add" ? [...new Set([...(file?.tags ?? []), ...batchTags])] : batchTags;
        if (batchPeople.length)
          meta.people = metaMode === "add" ? [...new Set([...(file?.people ?? []), ...batchPeople])] : batchPeople;
        if (batchLocation.trim()) meta.location = batchLocation.trim();
        if (batchRating) meta.rating = batchRating;
        await api.updateMetadata(id, meta);
        setProgress(Math.round(((i + 1) / total) * 100));
      }
      toast.success(tr("Appliqué à {0} photo(s)", total));
      loadData();
    } finally { setProcessing(false); setProgress(0); }
  };

  // ── Export ─────────────────────────────────────────────────────────────────
  const handlePickDest = async () => {
    const res = await api.exportPickFolder();
    if (res.success && res.destDir) setDestDir(res.destDir);
  };

  const handleExport = async () => {
    if (!selectedIds.size) { toast.error(tr("Aucune photo sélectionnée")); return; }
    if (!destDir) { toast.error(tr("Choisissez un dossier de destination")); return; }
    setProcessing(true);
    try {
      const res = await api.copyFiles(selectedFileIds, destDir);
      if (res.success) {
        toast.success(tr("{0} photo(s) exportée(s)", res.copied));
        if (res.errors.length) toast.warning(tr("{0} erreur(s) : {1}", res.errors.length, res.errors.slice(0, 3).join(", ")));
      }
    } finally { setProcessing(false); }
  };

  // ── Rename ─────────────────────────────────────────────────────────────────
  const handleRename = async () => {
    if (!selectedIds.size) { toast.error(tr("Aucune photo sélectionnée")); return; }
    setProcessing(true);
    try {
      const res = await api.renameFiles(selectedFileIds, renamePattern);
      if (res.success) {
        toast.success(tr("{0} fichier(s) renommé(s)", res.renamed));
        if (res.errors.length) toast.warning(tr("{0} erreur(s)", res.errors.length));
        loadData();
      }
    } finally { setProcessing(false); }
  };

  const addBatchPerson = (val: string) => {
    const v = val.trim();
    if (v && !batchPeople.includes(v)) setBatchPeople(p => [...p, v]);
    setBatchPeopleInput("");
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Left: file picker */}
      <div className="w-72 flex-shrink-0 panel-dark border-r border-border flex flex-col">
        <div className="p-4 border-b border-border">
          <div className="flex items-center gap-2 mb-3">
            <ImageIcon className="h-4 w-4 text-brand" />
            <span className="font-medium text-sm text-foreground">{tr("Sélection")}</span>
            {selectedIds.size > 0 && (
              <Badge variant="secondary" className="ml-auto text-xs">{selectedIds.size}</Badge>
            )}
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input className="pl-8 h-8 text-sm" placeholder={tr("Filtrer…")} value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Button variant="outline" size="sm" className="h-8 w-8 p-0 flex-shrink-0" onClick={toggleAll} title={allSelected ? tr("Désélectionner tout") : tr("Tout sélectionner")}>
              {allSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">{tr("{0} photo{1}", filtered.length, filtered.length !== 1 ? "s" : "")}</p>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {loading ? (
            Array.from({ length: 10 }).map((_, i) => <div key={i} className="h-10 rounded-lg skeleton mb-1" />)
          ) : filtered.map(f => (
            <div
              key={f.id}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-[color,background-color,border-color,box-shadow,opacity,transform] text-sm ${selectedIds.has(f.id) ? "bg-brand/15 border border-brand/30 text-foreground" : "hover:bg-accent text-muted-foreground hover:text-foreground"}`}
              onClick={() => toggle(f.id)}
            >
              <Checkbox checked={selectedIds.has(f.id)} onCheckedChange={() => toggle(f.id)} onClick={e => e.stopPropagation()} className="flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate text-xs">{f.name}</div>
                <div className="text-xs opacity-60">{f.file_type?.toUpperCase()}{f.width && f.height ? ` · ${f.width}×${f.height}` : ""}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right: operations */}
      <div className="flex-1 overflow-y-auto p-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <Wrench className="h-7 w-7 text-brand" />
            {tr("Outils")}
          </h1>
          <p className="text-muted-foreground mt-1">{tr("Métadonnées, export et renommage en lot.")}</p>
        </div>

        <Tabs defaultValue="metadata">
          <TabsList className="mb-6">
            <TabsTrigger value="metadata" className="gap-2"><Tag className="h-4 w-4" />{tr("Métadonnées")}</TabsTrigger>
            <TabsTrigger value="export" className="gap-2"><FolderOpen className="h-4 w-4" />{tr("Exporter")}</TabsTrigger>
            <TabsTrigger value="rename" className="gap-2"><FileText className="h-4 w-4" />{tr("Renommer")}</TabsTrigger>
          </TabsList>

          {/* Metadata tab */}
          <TabsContent value="metadata">
            <div className="card-dark rounded-xl p-6 space-y-6 max-w-xl">
              {/* Mode */}
              <div className="flex items-center gap-3">
                <Label className="text-sm text-muted-foreground">{tr("Mode :")}</Label>
                <Button size="sm" variant={metaMode === "add" ? "default" : "outline"} onClick={() => setMetaMode("add")}>{tr("Ajouter")}</Button>
                <Button size="sm" variant={metaMode === "replace" ? "default" : "outline"} onClick={() => setMetaMode("replace")}>{tr("Remplacer")}</Button>
                <span className="text-xs text-muted-foreground">
                  {metaMode === "add" ? tr("Fusionne avec l'existant") : tr("Écrase l'existant")}
                </span>
              </div>

              {/* Rating */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-sm"><Star className="h-4 w-4 text-brand" />{tr("Note")}</Label>
                <div className="flex gap-1">
                  {[0,1,2,3,4,5].map(r => (
                    <button key={r} onClick={() => setBatchRating(r)}>
                      {r === 0 ? (
                        <span className={`text-xs px-2 py-1 rounded border transition-colors ${batchRating === 0 ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{tr("Aucune")}</span>
                      ) : (
                        <Star className={`h-6 w-6 ${batchRating >= r ? "fill-brand text-brand" : "text-muted-foreground"}`} />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tags */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-sm"><Tag className="h-4 w-4 text-brand" />{tr("Mots-clés")}</Label>
                <TagsInput value={batchTags} onChange={setBatchTags} placeholder={tr("Tag + Entrée")} />
              </div>

              {/* People */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-sm"><Users className="h-4 w-4" />{tr("Personnes")}</Label>
                <div className="flex gap-2">
                  <input
                    list="sug-people"
                    placeholder={tr("Personne + Entrée")}
                    value={batchPeopleInput}
                    onChange={e => setBatchPeopleInput(e.target.value)}
                    className="flex h-9 flex-1 rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onKeyDown={e => { if (e.key === "Enter") { addBatchPerson(batchPeopleInput); } }}
                  />
                  <datalist id="sug-people">{allPeopleNames.map(p => <option key={p} value={p} />)}</datalist>
                </div>
                <div className="flex flex-wrap gap-1">
                  {batchPeople.map(p => (
                    <Badge key={p} variant="secondary" className="cursor-pointer hover:bg-destructive/20" onClick={() => setBatchPeople(prev => prev.filter(x => x !== p))}>
                      {p} ×
                    </Badge>
                  ))}
                </div>
              </div>

              {/* Location */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-sm"><MapPin className="h-4 w-4 text-brand-accent" />{tr("Lieu")}</Label>
                <Input placeholder={tr("Ex: Paris, France")} value={batchLocation} onChange={e => setBatchLocation(e.target.value)} />
              </div>

              {processing && <Progress value={progress} className="h-1.5" />}

              <Button className="w-full" style={{ background: "var(--gradient-primary)" }} onClick={handleBulkMetadata} disabled={processing || !selectedIds.size}>
                {processing ? tr("Traitement… {0}%", progress) : tr("Appliquer à {0} photo{1}", selectedIds.size, selectedIds.size !== 1 ? "s" : "")}
              </Button>
            </div>
          </TabsContent>

          {/* Export tab */}
          <TabsContent value="export">
            <div className="card-dark rounded-xl p-6 space-y-6 max-w-xl">
              <div>
                <h2 className="text-base font-semibold mb-1">{tr("Exporter vers un dossier")}</h2>
                <p className="text-sm text-muted-foreground">{tr("Copie les photos sélectionnées dans un dossier de votre choix.")}</p>
              </div>
              <div className="flex gap-2">
                <Input value={destDir} readOnly placeholder={tr("Dossier de destination…")} className="flex-1" />
                <Button variant="outline" onClick={handlePickDest}>{tr("Choisir…")}</Button>
              </div>
              {selectedIds.size === 0 && (
                <p className="text-sm text-muted-foreground">{tr("Sélectionnez des photos dans le panneau gauche.")}</p>
              )}
              <Button
                className="w-full"
                style={{ background: "var(--gradient-primary)" }}
                onClick={handleExport}
                disabled={processing || !selectedIds.size || !destDir}
              >
                {processing ? tr("Copie en cours…") : tr("Exporter {0} photo{1}", selectedIds.size, selectedIds.size !== 1 ? "s" : "")}
              </Button>
            </div>
          </TabsContent>

          {/* Rename tab */}
          <TabsContent value="rename">
            <div className="card-dark rounded-xl p-6 space-y-6 max-w-xl">
              <div>
                <h2 className="text-base font-semibold mb-1">{tr("Renommer les fichiers")}</h2>
                <p className="text-sm text-muted-foreground">{tr("Renomme les fichiers sur disque selon un motif.")}</p>
              </div>
              <div className="space-y-2">
                <Label>{tr("Motif de nommage")}</Label>
                <Select value={renamePattern} onValueChange={setRenamePattern}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="{date}_{name}">{tr("2024-01-15_IMG_001.jpg")}</SelectItem>
                    <SelectItem value="{date}_{counter}">{tr("2024-01-15_0001.jpg")}</SelectItem>
                    <SelectItem value="Photo_{date}_{counter}">{tr("Photo_2024-01-15_0001.jpg")}</SelectItem>
                    <SelectItem value="{name}_{counter}">{tr("IMG_001_0001.jpg")}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {tr("Variables :")}{" "}<code className="bg-muted px-1 rounded">{tr("{date}")}</code>{" "}{tr("date de prise,")}{" "}
                  <code className="bg-muted px-1 rounded">{tr("{name}")}</code>{" "}{tr("nom original,")}{" "}
                  <code className="bg-muted px-1 rounded">{tr("{counter}")}</code>{" "}{tr("numéro séquentiel")}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-sm text-foreground">
                {tr("⚠️ Cette opération renomme les fichiers physiques sur disque. Difficilement réversible.")}
              </div>
              <Button variant="destructive" className="w-full" onClick={handleRename} disabled={processing || !selectedIds.size}>
                {processing ? tr("Renommage…") : tr("Renommer {0} fichier{1}", selectedIds.size, selectedIds.size !== 1 ? "s" : "")}
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
