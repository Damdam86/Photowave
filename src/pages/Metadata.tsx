import React, { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { api, LibraryFile, Person } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Star, Tag, MapPin, Users, Calendar, Search, CheckSquare, Square } from "lucide-react";
import TagsInput from "@/components/TagsInput";

export default function Metadata() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);

  // Batch edit values
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [batchPeople, setBatchPeople] = useState<string[]>([]);
  const [batchLocation, setBatchLocation] = useState('');
  const [batchRating, setBatchRating] = useState(0);

  // Which fields to apply
  const [applyTags, setApplyTags] = useState(false);
  const [applyPeople, setApplyPeople] = useState(false);
  const [applyLocation, setApplyLocation] = useState(false);
  const [applyRating, setApplyRating] = useState(false);

  useEffect(() => {
    document.title = "PhotoWave — Métadonnées";
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    const [allFiles, allPersons] = await Promise.all([
      api.listAllFiles({ limit: 1000000, sort: 'taken_date' }),
      api.listPersons(),
    ]);
    setFiles(allFiles);
    setPersons(allPersons);
    setLoading(false);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter(f =>
      f.name.toLowerCase().includes(q) ||
      (f.location || '').toLowerCase().includes(q) ||
      f.people.some(p => p.toLowerCase().includes(q)) ||
      f.tags.some(t => t.toLowerCase().includes(q))
    );
  }, [files, search]);

  const toggle = (id: number) => {
    setSelected(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const toggleAll = () => {
    if (selected.size === filtered.length && filtered.length > 0) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(f => f.id)));
    }
  };

  const handleApply = async () => {
    if (selected.size === 0) {
      toast.error('Aucune photo sélectionnée');
      return;
    }
    const nothingChecked = !applyTags && !applyPeople && !applyLocation && !applyRating;
    if (nothingChecked) {
      toast.error('Aucun champ sélectionné à appliquer');
      return;
    }

    setApplying(true);
    try {
      const fileIds = Array.from(selected);
      const metadata: any = {};

      if (applyTags) {
        // Merge tags with existing
        for (const id of fileIds) {
          const file = files.find(f => f.id === id);
          const existing = file?.tags || [];
          const merged = [...new Set([...existing, ...batchTags])];
          await api.updateMetadata(id, { tags: merged });
        }
      }
      if (applyPeople) {
        for (const id of fileIds) {
          const file = files.find(f => f.id === id);
          const existing = file?.people || [];
          const merged = [...new Set([...existing, ...batchPeople])];
          await api.updateMetadata(id, { people: merged });
        }
      }
      if (applyLocation && batchLocation.trim()) {
        await api.bulkUpdateMetadata(fileIds, { location: batchLocation.trim() });
      }
      if (applyRating) {
        await api.bulkUpdateMetadata(fileIds, { rating: batchRating });
      }

      toast.success(`Métadonnées appliquées à ${selected.size} photo(s)`);
      loadData();
      setSelected(new Set());
    } finally {
      setApplying(false);
    }
  };

  const allPeopleNames = persons.map(p => p.name);
  const allSelected = filtered.length > 0 && selected.size === filtered.length;

  return (
    <main className="min-h-screen px-4 py-8 md:px-8 bg-gradient-subtle">
      <header className="mb-8">
        <h1 className="text-4xl font-bold text-foreground">Métadonnées</h1>
        <p className="text-muted-foreground mt-2">Sélectionnez des photos et appliquez des métadonnées en lot.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* File list */}
        <div className="lg:col-span-2 bg-glass backdrop-blur-xl border border-glass-border rounded-xl p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Rechercher par nom, lieu, tag, personne…"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" size="sm" onClick={toggleAll}>
              {allSelected ? <CheckSquare className="w-4 h-4 mr-1" /> : <Square className="w-4 h-4 mr-1" />}
              {allSelected ? 'Désélectionner' : 'Tout'}
            </Button>
            {selected.size > 0 && (
              <Badge variant="secondary">{selected.size} sélectionnée(s)</Badge>
            )}
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-12">Chargement…</p>
          ) : filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-12">Aucune photo trouvée.</p>
          ) : (
            <div className="max-h-[65vh] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-background/95 backdrop-blur">
                  <tr className="text-muted-foreground text-xs border-b">
                    <th className="w-8 pb-2"></th>
                    <th className="text-left pb-2">Nom</th>
                    <th className="text-left pb-2 w-24">Date</th>
                    <th className="text-left pb-2 w-20">Note</th>
                    <th className="text-left pb-2">Personnes / Tags</th>
                    <th className="text-left pb-2">Lieu</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(f => {
                    const checked = selected.has(f.id);
                    return (
                      <tr
                        key={f.id}
                        className={`border-b last:border-b-0 cursor-pointer hover:bg-muted/30 transition-colors ${checked ? 'bg-brand/5' : ''}`}
                        onClick={() => toggle(f.id)}
                      >
                        <td className="py-2 pr-2">
                          <Checkbox checked={checked} onCheckedChange={() => toggle(f.id)} onClick={e => e.stopPropagation()} />
                        </td>
                        <td className="py-2 truncate max-w-[180px] font-medium" title={f.name}>{f.name}</td>
                        <td className="py-2 text-xs text-muted-foreground whitespace-nowrap">
                          {f.taken_date ? format(new Date(f.taken_date), 'dd/MM/yy') : '—'}
                        </td>
                        <td className="py-2">
                          {f.rating > 0 && (
                            <div className="flex">
                              {Array.from({ length: f.rating }).map((_, i) => (
                                <Star key={i} className="w-3 h-3 fill-brand text-brand" />
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-0.5">
                            {f.people.map(p => <Badge key={p} variant="secondary" className="text-xs px-1 py-0">{p}</Badge>)}
                            {f.tags.map(t => <Badge key={t} variant="outline" className="text-xs px-1 py-0">{t}</Badge>)}
                          </div>
                        </td>
                        <td className="py-2 text-xs text-muted-foreground truncate max-w-[120px]">{f.location || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Batch edit panel */}
        <div className="bg-glass backdrop-blur-xl border border-glass-border rounded-xl p-5 space-y-5">
          <h2 className="text-lg font-semibold text-brand">Édition en lot</h2>
          <p className="text-xs text-muted-foreground">Cochez les champs à appliquer aux photos sélectionnées.</p>

          {/* Rating */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox checked={applyRating} onCheckedChange={v => setApplyRating(!!v)} id="chk-rating" />
              <Label htmlFor="chk-rating" className="flex items-center gap-1 cursor-pointer">
                <Star className="w-4 h-4 text-brand" />Note
              </Label>
            </div>
            {applyRating && (
              <div className="pl-6">
                <div className="flex gap-1">
                  {[1,2,3,4,5].map(r => (
                    <button key={r} onClick={() => setBatchRating(prev => prev === r ? 0 : r)}>
                      <Star className={`w-6 h-6 ${batchRating >= r ? 'fill-brand text-brand' : 'text-muted-foreground'}`} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox checked={applyTags} onCheckedChange={v => setApplyTags(!!v)} id="chk-tags" />
              <Label htmlFor="chk-tags" className="flex items-center gap-1 cursor-pointer">
                <Tag className="w-4 h-4 text-brand" />Mots-clés
              </Label>
            </div>
            {applyTags && (
              <div className="pl-6">
                <TagsInput value={batchTags} onChange={setBatchTags} placeholder="Tag + Entrée" />
                <p className="text-xs text-muted-foreground mt-1">Ajoutés aux tags existants</p>
              </div>
            )}
          </div>

          {/* People */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox checked={applyPeople} onCheckedChange={v => setApplyPeople(!!v)} id="chk-people" />
              <Label htmlFor="chk-people" className="flex items-center gap-1 cursor-pointer">
                <Users className="w-4 h-4 text-brand-boost" />Personnes
              </Label>
            </div>
            {applyPeople && (
              <div className="pl-6 space-y-2">
                <input list="sug-people" placeholder="Ajouter une personne…"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const v = (e.target as HTMLInputElement).value.trim();
                      if (v && !batchPeople.includes(v)) setBatchPeople(prev => [...prev, v]);
                      (e.target as HTMLInputElement).value = '';
                    }
                  }}
                />
                <datalist id="sug-people">{allPeopleNames.map(p => <option key={p} value={p} />)}</datalist>
                <div className="flex flex-wrap gap-1">
                  {batchPeople.map(p => (
                    <Badge key={p} variant="secondary" className="cursor-pointer"
                      onClick={() => setBatchPeople(prev => prev.filter(x => x !== p))}>
                      {p} ×
                    </Badge>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Ajoutées aux personnes existantes</p>
              </div>
            )}
          </div>

          {/* Location */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox checked={applyLocation} onCheckedChange={v => setApplyLocation(!!v)} id="chk-loc" />
              <Label htmlFor="chk-loc" className="flex items-center gap-1 cursor-pointer">
                <MapPin className="w-4 h-4 text-brand-accent" />Lieu
              </Label>
            </div>
            {applyLocation && (
              <div className="pl-6">
                <Input placeholder="Ex: Valence, France" value={batchLocation} onChange={e => setBatchLocation(e.target.value)} />
                <p className="text-xs text-muted-foreground mt-1">Remplace le lieu existant</p>
              </div>
            )}
          </div>

          <Button
            className="w-full bg-gradient-primary hover:shadow-glow"
            onClick={handleApply}
            disabled={applying || selected.size === 0}
          >
            {applying ? 'Application…' : `Appliquer à ${selected.size} photo(s)`}
          </Button>
        </div>
      </div>
    </main>
  );
}
