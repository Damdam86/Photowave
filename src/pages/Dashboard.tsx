import { LANG, tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { api, AppStats } from "@/lib/api";
import { Images, FolderOpen, Users, Tag, Camera, Star, TrendingUp, Clock } from "lucide-react";
import { HomeTodo } from "@/components/HomeTodo";
import { format } from "date-fns";
import { enGB, fr } from "date-fns/locale";

function StatCard({ icon: Icon, label, value, color }: { icon: any; label: string; value: number | string; color: string }) {
  return (
    <div className="card-dark rounded-xl p-5 flex items-center gap-4">
      <div className="rounded-lg p-3 flex-shrink-0" style={{ background: 'hsl(var(--muted))' }}>
        <Icon className="h-6 w-6" style={{ color }} />
      </div>
      <div>
        <p className="text-2xl font-bold text-foreground">{value.toLocaleString()}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

const BRAND = "hsl(var(--brand))";
const BRAND_BOOST = "hsl(var(--muted-foreground))";
const BRAND_ACCENT = "hsl(var(--brand))";
const BRAND_SUCCESS = "hsl(var(--muted-foreground))";

export default function Dashboard() {
  const [stats, setStats] = useState<AppStats | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const navigate = useNavigate();

  useEffect(() => {
    api.getStats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    if (!stats) return;
    const ids = [...(stats.recentFiles ?? []), ...(stats.topRated ?? [])].map(f => f.id);
    const unique = [...new Set(ids)];
    unique.forEach(id => {
      api.getThumbnail(id).then(b64 => {
        if (b64) setThumbs(prev => ({ ...prev, [id]: b64 }));
      }).catch(() => {});
    });
  }, [stats]);

  const today = format(new Date(), "EEEE d MMMM yyyy", { locale: LANG === "en" ? enGB : fr });

  const chartData = stats?.byMonth.map(m => ({
    name: m.month.slice(5), // MM
    count: m.count,
    fullMonth: m.month,
  })) ?? [];

  return (
    <div className="p-8 space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground">{tr("Tableau de bord")}</h1>
        <p className="text-muted-foreground mt-1 capitalize">{today}</p>
      </div>

      {/* Premier lancement : on guide en une étape */}
      {stats && stats.photos === 0 && stats.albums === 0 && (
        <div className="card-dark rounded-xl p-6 border border-brand/40 space-y-4" data-testid="welcome">
          <h2 className="text-xl font-semibold text-foreground">{tr("Bienvenue dans PhotoWave Nexus")}</h2>
          <p className="text-muted-foreground max-w-2xl">
            {tr("Tout est prêt, rien à configurer : votre bibliothèque est enregistrée sur cet ordinateur. Commencez par indiquer le dossier où se trouvent vos photos — elles ne sont ni copiées ni modifiées.")}
          </p>
          <div className="flex flex-wrap gap-3">
            <button className="px-4 py-2 rounded-lg bg-brand text-white font-medium hover:opacity-90"
                    onClick={async () => { const r = await api.addAlbum(); if (r) navigate("/library"); }}>
              {tr("Choisir mon dossier de photos")}
            </button>
            <button className="px-4 py-2 rounded-lg border border-border text-foreground hover:bg-muted/40" onClick={() => navigate("/family")}>
              {tr("Commencer par ma famille (importer un GEDCOM)")}
            </button>
          </div>
        </div>
      )}

      {stats && (stats.photos > 0 || stats.persons > 0) && <HomeTodo />}

      {/* Stats row */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard icon={Images} label={tr("Photos")} value={stats?.photos ?? 0} color={BRAND} />
        <StatCard icon={FolderOpen} label={tr("Albums")} value={stats?.albums ?? 0} color={BRAND_BOOST} />
        <StatCard icon={Users} label={tr("Personnes")} value={stats?.persons ?? 0} color={BRAND_ACCENT} />
        <StatCard icon={Tag} label={tr("Mots-clés")} value={stats?.tags ?? 0} color={BRAND_SUCCESS} />
      </div>

      {/* Main row */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Chart */}
        <div className="card-dark rounded-xl p-5 xl:col-span-3">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-foreground">{tr("Photos par mois")}</h2>
          </div>
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={chartData} barSize={20}>
                <XAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} width={35} />
                <Tooltip
                  contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
                  labelStyle={{ color: "hsl(var(--foreground))" }}
                  itemStyle={{ color: BRAND }}
                  cursor={{ fill: "hsl(var(--accent))" }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {chartData.map((_, i) => (
                    <Cell key={i} fill={i === chartData.length - 1 ? BRAND : "hsl(var(--brand) / 0.35)"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[180px] flex items-center justify-center text-muted-foreground text-sm">
              {tr("Aucune donnée disponible")}
            </div>
          )}
        </div>

        {/* Recent photos */}
        <div className="card-dark rounded-xl p-5 xl:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-foreground">{tr("Récentes")}</h2>
            </div>
            <button
              onClick={() => navigate("/library")}
              className="text-xs text-muted-foreground hover:text-brand transition-colors"
            >
              {tr("Voir tout →")}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(stats?.recentFiles ?? []).map(f => (
              <div
                key={f.id}
                className="aspect-square rounded-md overflow-hidden bg-muted cursor-pointer hover:ring-2 ring-brand/50 transition-[color,background-color,border-color,box-shadow,opacity,transform]"
                onClick={() => navigate("/library")}
              >
                {thumbs[f.id] ? (
                  <img
                    src={`data:image/jpeg;base64,${thumbs[f.id]}`}
                    className="w-full h-full object-cover"
                    alt=""
                  />
                ) : (
                  <div className="w-full h-full skeleton" />
                )}
              </div>
            ))}
            {!stats && Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-square rounded-md skeleton" />
            ))}
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Cameras */}
        <div className="card-dark rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Camera className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-foreground">{tr("Appareils photo")}</h2>
          </div>
          {(stats?.cameras ?? []).length > 0 ? (
            <ul className="space-y-2">
              {stats!.cameras.slice(0, 6).map((cam, i) => {
                const max = stats!.cameras[0].count;
                const pct = Math.round((cam.count / max) * 100);
                return (
                  <li key={i}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm text-foreground truncate">
                        {[cam.make, cam.model].filter(Boolean).join(" ") || tr("Inconnu")}
                      </span>
                      <span className="text-xs text-muted-foreground ml-2 flex-shrink-0">{cam.count}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width]"
                        style={{ width: `${pct}%`, background: "var(--gradient-primary)" }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("Scannez un dossier pour voir vos appareils.")}</p>
          )}
        </div>

        {/* Top rated */}
        <div className="card-dark rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Star className="h-4 w-4 text-brand-accent" style={{ color: BRAND_ACCENT }} />
            <h2 className="text-sm font-semibold text-foreground">{tr("Meilleures photos")}</h2>
          </div>
          {(stats?.topRated ?? []).length > 0 ? (
            <div className="flex gap-2">
              {stats!.topRated.map(f => (
                <div
                  key={f.id}
                  className="flex-1 aspect-square rounded-lg overflow-hidden bg-muted relative cursor-pointer hover:ring-2 ring-brand-accent/50 transition-[color,background-color,border-color,box-shadow,opacity,transform]"
                  style={{ minWidth: 0 }}
                  onClick={() => navigate("/library")}
                >
                  {thumbs[f.id] ? (
                    <img src={`data:image/jpeg;base64,${thumbs[f.id]}`} className="w-full h-full object-cover" alt="" />
                  ) : (
                    <div className="w-full h-full skeleton" />
                  )}
                  <div className="absolute bottom-1 right-1 flex gap-0.5">
                    {Array.from({ length: f.rating }).map((_, i) => (
                      <Star key={i} className="h-2 w-2 fill-current" style={{ color: BRAND_ACCENT }} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{tr("Notez vos photos pour les voir ici.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
