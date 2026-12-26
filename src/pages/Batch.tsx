import { useEffect, useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { api, LibraryFile, Person } from "@/lib/api";
import { FileText, Image as ImageIcon, FolderOpen, Tag, Users, MapPin, Star, CheckSquare, Square, Search } from "lucide-react";
import TagsInput from "@/components/TagsInput";

export default function Batch() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  // Metadata batch
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [batchPeople, setBatchPeople] = useState<string[]>([]);
  const [batchLocation, setBatchLocation] = useState('');
  const [batchRating, setBatchRating] = useState(0);
  const [metaMode, setMetaMode] = useState<'add' | 'replace'>('add');

  // Rename
  const [renamePattern, setRenamePattern] = useState('{date}_{name}');

  // Export
  const [destDir, setDestDir] = useState('');

  useEffect(() => {
    document.title = "PhotoWave — Batch Tools";
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    const [allFiles, allPersons] = await Promise.all([
      api.listAllFiles({ limit: 1000000 }),
      api.listPersons(),
    ]);
    setFiles(allFiles);
    setPersons(allPersons);
    setLoading(false);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter(f => f.name.toLowerCase().includes(q) || (f.location || '').toLowerCase().includes(q));
  }, [files, search]);

  const toggle = (id: number) => {
    setSelectedIds(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };
  const toggleAll = () => {
    if (selectedIds.size === filtered.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map(f => f.id)));
  };

  const selectedFileIds = Array.from(selectedIds);
  const allPeopleNames = persons.map(p => p.name);

  // ── Bulk metadata ──────────────────────────────────────────────────────────
  const handleBulkMetadata = async () => {
    if (!selectedIds.size) { toast.error('Aucune photo sélectionnée'); return; }
    if (!batchTags.length && !batchPeople.length && !batchLocation.trim() && !batchRating) {
      toast.error('Aucune métadonnée à appliquer'); return;
    }
    setProcessing(true);
    setProgress(0);
    try {
      const total = selectedFileIds.length;
      for (let i = 0; i < total; i++) {
        const id = selectedFileIds[i];
        const file = files.find(f => f.id === id);
        const meta: any = {};

        if (batchTags.length) {
          meta.tags = metaMode === 'add'
            ? [...new Set([...(file?.tags || []), ...batchTags])]
            : batchTags;
        }
        if (batchPeople.length) {
          meta.people = metaMode === 'add'
            ? [...new Set([...(file?.people || []), ...batchPeople])]
            : batchPeople;
        }
        if (batchLocation.trim()) meta.location = batchLocation.trim();
        if (batchRating) meta.rating = batchRating;

        await api.updateMetadata(id, meta);
        setProgress(Math.round(((i + 1) / total) * 100));
      }
      toast.success(`Métadonnées appliquées à ${total} photo(s)`);
      loadData();
    } finally {
      setProcessing(false);
      setProgress(0);
    }
  };

  // ── Export ────────────────────────────────────────────────────────────────
  const handlePickDest = async () => {
    const res = await api.exportPickFolder();
    if (res.success && res.destDir) setDestDir(res.destDir);
  };

  const handleExport = async () => {
    if (!selectedIds.size) { toast.error('Aucune photo sélectionnée'); return; }
    if (!destDir) { toast.error('Choisissez un dossier de destination'); return; }
    setProcessing(true);
    try {
      const res = await api.copyFiles(selectedFileIds, destDir);
      if (res.success) {
        toast.success(`${res.copied} photo(s) exportée(s) vers ${destDir}`);
        if (res.errors.length) toast.warning(`${res.errors.length} erreur(s) : ${res.errors.slice(0, 3).join(', ')}`);
      }
    } finally { setProcessing(false); }
  };

  // ── Rename ────────────────────────────────────────────────────────────────
  const handleRename = async () => {
    if (!selectedIds.size) { toast.error('Aucune photo sélectionnée'); return; }
    setProcessing(true);
    try {
      const res = await api.renameFiles(selectedFileIds, renamePattern);
      if (res.success) {
        toast.success(`${res.renamed} fichier(s) renommé(s)`);
        if (res.errors.length) toast.warning(`${res.errors.length} erreur(s)`);
        loadData();
      }
    } finally { setProcessing(false); }
  };

  const allSelected = filtered.length > 0 && selectedIds.size === filtered.length;

  return (
    <main className="min-h-screen px-4 py-8 md:px-8 bg-gradient-subtle">
      <header className="mb-8">
        <h1 className="text-4xl font-bold text-foreground">Batch Tools</h1>
        <p className="text-muted-foreground mt-2">Opérations en lot sur plusieurs photos à la fois.</p>
      </header>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Operations */}
        <div className="lg:col-span-2">
          <Tabs defaultValue="metadata">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="metadata"><Tag className="w-4 h-4 mr-1" />Métadonnées</TabsTrigger>
              <TabsTrigger value="export"><FolderOpen className="w-4 h-4 mr-1" />Exporter</TabsTrigger>
              <TabsTrigger value="rename"><FileText className="w-4 h-4 mr-1" />Renommer</TabsTrigger>
            </TabsList>

            {/* ── Metadata tab ── */}
            <TabsContent value="metadata" className="mt-4">
              <Card className="bg-glass backdrop-blur-xl border-glass-border">
                <CardHeader>
                  <CardTitle>Métadonnées en lot</CardTitle>
                  <CardDescription>Applique tags, personnes, lieu et note à toutes les photos sélectionnées.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex items-center gap-3">
                    <Label>Mode :</Label>
                    <Button size="sm" variant={metaMode === 'add' ? 'default' : 'outline'} onClick={() => setMetaMode('add')}>Ajouter</Button>
                    <Button size="sm" variant={metaMode === 'replace' ? 'default' : 'outline'} onClick={() => setMetaMode('replace')}>Remplacer</Button>
                    <span className="text-xs text-muted-foreground">
                      {metaMode === 'add' ? 'Fusionne avec les valeurs existantes' : 'Écrase les valeurs existantes'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <Label className="flex items-center gap-1"><Tag className="w-4 h-4 text-brand" />Mots-clés</Label>
                    <TagsInput value={batchTags} onChange={setBatchTags} placeholder="Tag + Entrée" />
                  </div>

                  <div className="space-y-1">
                    <Label className="flex items-center gap-1"><Users className="w-4 h-4 text-brand-boost" />Personnes</Label>
                    <input list="sug-b-people" placeholder="Personne + Entrée"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          const v = (e.target as HTMLInputElement).value.trim();
                          if (v && !batchPeople.includes(v)) setBatchPeople(p => [...p, v]);
                          (e.target as HTMLInputElement).value = '';
                        }
                      }} />
                    <datalist id="sug-b-people">{allPeopleNames.map(p => <option key={p} value={p} />)}</datalist>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {batchPeople.map(p => (
                        <Badge key={p} variant="secondary" className="cursor-pointer" onClick={() => setBatchPeople(prev => prev.filter(x => x !== p))}>
                          {p} ×
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="flex items-center gap-1"><MapPin className="w-4 h-4 text-brand-accent" />Lieu</Label>
                    <Input placeholder="Ex: Paris, France" value={batchLocation} onChange={e => setBatchLocation(e.target.value)} />
                  </div>

                  <div className="space-y-1">
                    <Label className="flex items-center gap-1"><Star className="w-4 h-4 text-brand" />Note</Label>
                    <div className="flex gap-1">
                      {[0,1,2,3,4,5].map(r => (
                        <button key={r} onClick={() => setBatchRating(r)}>
                          {r === 0 ? (
                            <span className={`text-xs px-2 py-1 rounded border ${batchRating === 0 ? 'bg-muted' : ''}`}>Aucune</span>
                          ) : (
                            <Star className={`w-6 h-6 ${batchRating >= r ? 'fill-brand text-brand' : 'text-muted-foreground'}`} />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {processing && <Progress value={progress} className="h-2" />}

                  <Button className="w-full bg-gradient-primary hover:shadow-glow" onClick={handleBulkMetadata} disabled={processing || !selectedIds.size}>
                    {processing ? `Traitement… ${progress}%` : `Appliquer à ${selectedIds.size} photo(s)`}
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Export tab ── */}
            <TabsContent value="export" className="mt-4">
              <Card className="bg-glass backdrop-blur-xl border-glass-border">
                <CardHeader>
                  <CardTitle>Exporter vers un dossier</CardTitle>
                  <CardDescription>Copie les photos sélectionnées dans un dossier de votre choix.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex gap-2">
                    <Input value={destDir} readOnly placeholder="Dossier de destination…" className="flex-1" />
                    <Button variant="outline" onClick={handlePickDest}>Choisir…</Button>
                  </div>
                  <Button className="w-full bg-gradient-primary hover:shadow-glow" onClick={handleExport}
                    disabled={processing || !selectedIds.size || !destDir}>
                    {processing ? 'Copie en cours…' : `Exporter ${selectedIds.size} photo(s)`}
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Rename tab ── */}
            <TabsContent value="rename" className="mt-4">
              <Card className="bg-glass backdrop-blur-xl border-glass-border">
                <CardHeader>
                  <CardTitle>Renommer les fichiers</CardTitle>
                  <CardDescription>Renomme les fichiers sur disque selon un motif.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Motif de nommage</Label>
                    <Select value={renamePattern} onValueChange={setRenamePattern}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="{date}_{name}">2024-01-15_IMG_001.jpg</SelectItem>
                        <SelectItem value="{date}_{counter}">2024-01-15_0001.jpg</SelectItem>
                        <SelectItem value="Photo_{date}_{counter}">Photo_2024-01-15_0001.jpg</SelectItem>
                        <SelectItem value="{name}_{counter}">IMG_001_0001.jpg</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Variables : <code>{'{date}'}</code> = date de prise, <code>{'{name}'}</code> = nom original, <code>{'{counter}'}</code> = numéro séquentiel
                    </p>
                  </div>
                  <div className="p-3 bg-muted/50 rounded-lg text-sm text-muted-foreground">
                    ⚠️ Cette opération renomme les fichiers sur disque. Elle est difficilement réversible.
                  </div>
                  <Button variant="destructive" className="w-full" onClick={handleRename}
                    disabled={processing || !selectedIds.size}>
                    {processing ? 'Renommage…' : `Renommer ${selectedIds.size} fichier(s)`}
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* File picker */}
        <div>
          <Card className="bg-glass backdrop-blur-xl border-glass-border">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5" />
                Sélection
              </CardTitle>
              <CardDescription>{filtered.length} photo(s) affichée(s)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                  <Input className="pl-7 h-8 text-sm" placeholder="Filtrer…" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <Button variant="outline" size="sm" className="h-8 px-2" onClick={toggleAll} title={allSelected ? 'Désélectionner' : 'Tout'}>
                  {allSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                </Button>
              </div>

              {selectedIds.size > 0 && (
                <Badge variant="secondary" className="w-full justify-center">{selectedIds.size} sélectionnée(s)</Badge>
              )}

              {loading ? (
                <p className="text-sm text-muted-foreground text-center py-8">Chargement…</p>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto space-y-1">
                  {filtered.map(f => (
                    <div
                      key={f.id}
                      className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-[color,background-color,border-color,box-shadow,opacity,transform] ${selectedIds.has(f.id) ? 'border-brand bg-brand/10' : 'border-border hover:border-brand/50'}`}
                      onClick={() => toggle(f.id)}
                    >
                      <Checkbox checked={selectedIds.has(f.id)} onCheckedChange={() => toggle(f.id)} onClick={e => e.stopPropagation()} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{f.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {f.file_type.toUpperCase()}
                          {f.width && f.height && ` · ${f.width}×${f.height}`}
                        </div>
                      </div>
                    </div>
                  ))}
                  {filtered.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-8">Aucune photo</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
