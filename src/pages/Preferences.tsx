import { LANG, LOCALE, tr } from "@/lib/i18n";
import { Switch } from "@/components/ui/switch";
import { applyAppearance, loadAppearance, saveAppearance, PALETTES, TEXT_SIZES, type Appearance } from "@/lib/appearance";
import { useEffect, useState } from "react";
import { api, AppStats, Album } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { MaintenanceCard } from "@/components/MaintenanceCard";
import { BackupCard } from "@/components/BackupCard";
import { AiSettings } from "@/components/AiSettings";
import {
  Palette, Database, HardDrive, FolderOpen, RefreshCw, Settings,
  Images, Users, Tag, Monitor, Trash2,
} from "lucide-react";

type DefaultSort = "taken_date" | "name" | "rating" | "modified_at";

export default function Preferences() {
  const [look, setLook] = useState<Appearance>(() => loadAppearance());
  const [defaultSort, setDefaultSort] = useState<DefaultSort>(
    () => (localStorage.getItem("pw-default-sort") as DefaultSort) ?? "taken_date"
  );
  const [stats, setStats] = useState<AppStats | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [rescanning, setRescanning] = useState<number | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState<number | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);

  useEffect(() => {
    api.getStats().then(setStats).catch(() => {});
    api.listAlbums().then(setAlbums).catch(() => {});
  }, []);

  const changeLook = (patch: Partial<Appearance>) => {
    const next = { ...look, ...patch };
    setLook(next); applyAppearance(next); saveAppearance(next);
  };

  const handleSortChange = (s: DefaultSort) => {
    setDefaultSort(s);
    localStorage.setItem("pw-default-sort", s);
    toast.success(tr("Tri par défaut enregistré"));
  };

  const handleRemoveAlbum = async (albumId: number) => {
    setRemoving(albumId);
    const res = await api.removeAlbum(albumId).catch(() => ({ success: false as const }));
    if (res.success) {
      toast.success(tr("Bibliothèque retirée de l'application (fichiers conservés sur le disque)"));
      setAlbums(prev => prev.filter(a => a.id !== albumId));
    } else {
      toast.error(tr("Erreur lors de la suppression"));
    }
    setRemoving(null);
    setRemoveConfirm(null);
  };

  const handleRescan = async (albumId: number) => {
    setRescanning(albumId);
    const res = await api.rescanAlbum(albumId).catch(() => ({ success: false }));
    if (res.success) toast.success(tr("Scan en cours…"));
    else toast.error(tr("Erreur lors du scan"));
    setRescanning(null);
  };

  const [langChoice, setLangChoice] = useState("auto");
  useEffect(() => { window.electronAPI?.invoke("app:get-language").then((r) => { if (r?.success) setLangChoice(r.choice); }).catch(() => {}); }, []);
  const changeLang = async (v: string) => {
    if (v === langChoice) return;
    const r = await window.electronAPI?.invoke("app:set-language", v);
    if (!r?.success) { toast.error(r?.error || tr("Réglage impossible")); return; }
    setLangChoice(v);
    if (r.restart) toast.success(tr("L'application redémarre…"));
  };

  const formatDate = (ts: number) =>
    ts ? new Date(ts * 1000).toLocaleDateString(LOCALE) : tr("Jamais");

  return (
    <div className="p-8 space-y-8 max-w-3xl">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
          <Settings className="h-8 w-8 text-brand" />
          {tr("Préférences")}
        </h1>
        <p className="text-muted-foreground mt-1">{tr("Personnalisez votre expérience PhotoWave Nexus")}</p>
      </div>

      {/* Apparence */}
      <div className="card-dark rounded-xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <Palette className="h-5 w-5 text-brand" />
          <h2 className="text-base font-semibold">{tr("Apparence")}</h2>
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label id="lang-label">{tr("Langue")} · {LANG === "en" ? "Langue" : "Language"}</Label>
            <div className="flex gap-2 flex-wrap" role="radiogroup" aria-labelledby="lang-label">
              {([["auto", tr("Comme l'ordinateur")], ["fr", "Français"], ["en", "English"]] as const).map(([v, l]) => (
                <button key={v} role="radio" aria-checked={langChoice === v} onClick={() => changeLang(v)}
                  className={["px-3 py-2 rounded-lg border text-sm transition-[color,background-color,border-color,box-shadow,opacity,transform]", langChoice === v ? "border-brand bg-brand/10 text-brand font-medium" : "border-border text-muted-foreground hover:text-foreground"].join(" ")}>
                  {l}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{tr("Changer de langue relance l'application. Ce que vous avez saisi n'est pas traduit.")}</p>
          </div>

          <div className="space-y-2">
            <Label id="palette-label">{tr("Couleurs")}</Label>
            <div className="flex gap-2 flex-wrap" role="radiogroup" aria-labelledby="palette-label">
              {PALETTES.map((pl) => (
                <button key={pl.id} role="radio" aria-checked={look.palette === pl.id} onClick={() => { changeLook({ palette: pl.id }); }}
                  className={["flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-[color,background-color,border-color,box-shadow,opacity,transform]", look.palette === pl.id ? "border-brand bg-brand/10 text-brand font-medium" : "border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground/50"].join(" ")}>
                  <span aria-hidden className="inline-block h-4 w-4 rounded-full border border-border" style={{ background: `linear-gradient(135deg, ${pl.swatch[0]} 50%, ${pl.swatch[1]} 50%)` }} />
                  {pl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label id="size-label">{tr("Taille du texte")}</Label>
            <div className="flex gap-2 flex-wrap" role="radiogroup" aria-labelledby="size-label">
              {TEXT_SIZES.map((s) => (
                <button key={s.value} role="radio" aria-checked={look.textSize === s.value} onClick={() => changeLook({ textSize: s.value })}
                  className={["px-3 py-2 rounded-lg border text-sm transition-[color,background-color,border-color,box-shadow,opacity,transform]", look.textSize === s.value ? "border-brand bg-brand/10 text-brand font-medium" : "border-border text-muted-foreground hover:text-foreground"].join(" ")}>
                  {s.label} <span className="text-xs opacity-70">{s.value} %</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div><Label htmlFor="contrast">{tr("Contraste renforcé")}</Label><p className="text-xs text-muted-foreground">{tr("Texte plus lisible, bordures et focus bien visibles.")}</p></div>
            <Switch id="contrast" checked={look.contrast === "high"} onCheckedChange={(on) => changeLook({ contrast: on ? "high" : "normal" })} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div><Label htmlFor="targets">{tr("Grandes zones à cliquer")}</Label><p className="text-xs text-muted-foreground">{tr("Boutons et champs plus hauts, pour une souris ou un écran tactile.")}</p></div>
            <Switch id="targets" checked={look.bigTargets} onCheckedChange={(on) => changeLook({ bigTargets: on })} />
          </div>

          <Separator />

          <div className="space-y-2">
            <Label>{tr("Tri par défaut (bibliothèque)")}</Label>
            <Select value={defaultSort} onValueChange={handleSortChange}>
              <SelectTrigger className="max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="taken_date">{tr("Date de prise (plus récent)")}</SelectItem>
                <SelectItem value="modified_at">{tr("Date de modification")}</SelectItem>
                <SelectItem value="name">{tr("Nom (A → Z)")}</SelectItem>
                <SelectItem value="rating">{tr("Note (meilleur)")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="card-dark rounded-xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <Database className="h-5 w-5 text-brand" />
          <h2 className="text-base font-semibold">{tr("Statistiques")}</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { icon: Images, label: tr("Photos"), value: stats?.photos ?? "—" },
            { icon: FolderOpen, label: tr("Albums"), value: stats?.albums ?? "—" },
            { icon: Users, label: tr("Personnes"), value: stats?.persons ?? "—" },
            { icon: Tag, label: tr("Tags"), value: stats?.tags ?? "—" },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="bg-muted/40 rounded-lg p-3 text-center">
              <Icon className="h-4 w-4 text-muted-foreground mx-auto mb-1" />
              <p className="text-xl font-bold text-foreground">{value.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Libraries */}
      <div className="card-dark rounded-xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <HardDrive className="h-5 w-5 text-brand" />
          <h2 className="text-base font-semibold">{tr("Bibliothèques")}</h2>
        </div>
        {albums.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("Aucune bibliothèque configurée.")}</p>
        ) : (
          <div className="space-y-2">
            {albums.map(album => (
              <div key={album.id} className="flex items-center justify-between p-3 rounded-lg border border-border hover:border-border/80 transition-colors">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground truncate">{album.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{album.path}</p>
                  <p className="text-xs text-muted-foreground">
                    {tr("{0} photo{1} · Scan: {2}", album.total, album.total !== 1 ? "s" : "", formatDate(album.last_scan))}
                  </p>
                </div>
                <div className="flex items-center gap-2 ml-4 flex-shrink-0">
                  {removeConfirm === album.id ? (
                    <>
                      <span className="text-xs text-muted-foreground">{tr("Retirer ?")}</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 px-2 text-xs gap-1"
                        disabled={removing === album.id}
                        onClick={() => handleRemoveAlbum(album.id)}
                      >
                        {removing === album.id ? "…" : tr("Confirmer")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setRemoveConfirm(null)}
                      >
                        {tr("Annuler")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        disabled={rescanning === album.id}
                        onClick={() => handleRescan(album.id)}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${rescanning === album.id ? "animate-spin" : ""}`} />
                        {tr("Re-scanner")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                        title={tr("Retirer de l'application")}
                        onClick={() => setRemoveConfirm(album.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {typeof window !== "undefined" && window.electronAPI && <div className="mt-8"><AiSettings /></div>}

      {typeof window !== "undefined" && window.electronAPI && <BackupCard />}
      {typeof window !== "undefined" && window.electronAPI && <MaintenanceCard />}
    </div>
  );
}
