import { LANG, tr } from "@/lib/i18n";
import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { api, LibraryFile } from "@/lib/api";
import { format } from "date-fns";
import { enGB, fr } from "date-fns/locale";
import { Clock, Image as ImageIcon } from "lucide-react";

interface MonthGroup {
  key: string;
  label: string;
  year: number;
  files: LibraryFile[];
}

export default function Timeline() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const thumbQueue = useRef<number[]>([]);
  const processing = useRef(false);
  const loaded = useRef<Set<number>>(new Set());

  useEffect(() => {
    setLoading(true);
    api.listAllFiles({ sort: "taken_date", limit: 1000000 }).then(f => {
      setFiles(f);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const enqueueThumbnail = useCallback((id: number) => {
    if (loaded.current.has(id)) return;
    loaded.current.add(id);
    thumbQueue.current.push(id);
    if (!processing.current) processQueue();
  }, []);

  async function processQueue() {
    processing.current = true;
    while (thumbQueue.current.length > 0) {
      const id = thumbQueue.current.shift()!;
      const b64 = await api.getThumbnail(id).catch(() => null);
      if (b64) setThumbs(prev => ({ ...prev, [id]: b64 }));
    }
    processing.current = false;
  }

  const groups = useMemo((): MonthGroup[] => {
    const map = new Map<string, MonthGroup>();
    for (const f of files) {
      const ts = f.taken_date ?? f.modified_at ?? 0;
      const d = new Date(ts);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: format(d, "MMMM yyyy", { locale: LANG === "en" ? enGB : fr }),
          year: d.getFullYear(),
          files: [],
        });
      }
      map.get(key)!.files.push(f);
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [files]);

  const years = useMemo(() => [...new Set(groups.map(g => g.year))].sort((a, b) => b - a), [groups]);

  const scrollToYear = (year: number) => {
    const el = document.getElementById(`year-${year}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-muted-foreground">
        <Clock className="h-5 w-5 mr-2 animate-spin" />
        {tr("Chargement de la chronologie…")}
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] gap-4 text-muted-foreground">
        <ImageIcon className="h-16 w-16 opacity-20" />
        <p className="text-lg font-medium">{tr("Aucune photo trouvée")}</p>
        <p className="text-sm">{tr("Ajoutez une bibliothèque pour voir votre chronologie.")}</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Year nav — sticky left panel */}
      <div className="w-16 flex-shrink-0 flex flex-col items-center py-6 gap-2 border-r border-border overflow-y-auto">
        {years.map(y => (
          <button
            key={y}
            onClick={() => scrollToYear(y)}
            className="w-12 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-brand hover:bg-muted transition-colors"
          >
            {y}
          </button>
        ))}
      </div>

      {/* Timeline content */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        {groups.map((group, gi) => {
          const prevGroup = groups[gi - 1];
          const showYearDivider = !prevGroup || prevGroup.year !== group.year;
          return (
            <div key={group.key}>
              {showYearDivider && (
                <div id={`year-${group.year}`} className="flex items-center gap-4 mb-6 mt-2">
                  <span className="text-3xl font-bold text-foreground">{group.year}</span>
                  <div className="flex-1 h-px bg-border" />
                </div>
              )}

              <div className="mb-8">
                <div className="flex items-center gap-3 mb-3">
                  <h2 className="text-base font-semibold text-foreground capitalize">{group.label}</h2>
                  <span className="text-xs text-muted-foreground">{tr("{0} photo{1}", group.files.length, group.files.length !== 1 ? "s" : "")}</span>
                </div>

                <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))" }}>
                  {group.files.map(f => {
                    const isVisible = gi < 3;
                    if (isVisible) enqueueThumbnail(f.id);
                    return (
                      <div
                        key={f.id}
                        className="aspect-square rounded-md overflow-hidden bg-muted relative group cursor-pointer"
                        onMouseEnter={() => enqueueThumbnail(f.id)}
                      >
                        {thumbs[f.id] ? (
                          <img
                            src={`data:image/jpeg;base64,${thumbs[f.id]}`}
                            className="w-full h-full object-cover"
                            alt={f.name}
                          />
                        ) : (
                          <div className="w-full h-full skeleton" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
