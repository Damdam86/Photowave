// Film de la famille : la carte se remplit année après année (naissances, mariages, événements, décès) à partir des lieux de l'arbre.
// Seuls les lieux dont on connaît les coordonnées sont montrés ; les autres peuvent être cherchés en ligne, sur demande, avec validation.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, Tooltip, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Play, Pause, MapPinned, Globe } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Pt { kind: 'birth' | 'death' | 'union' | 'event'; personId: string; name: string; year: number; placeId: string; place: string; lat: number; lon: number; detail: string }
interface Missing { id: string; name: string }
interface Proposal { id: string; name: string; lat?: number; lon?: number; found?: string; notFound?: boolean; error?: string }
const COLOR: Record<Pt['kind'], string> = { birth: '#4fbf86', death: '#e5656f', union: '#ff6a4d', event: '#d9a93e' };
const LABEL: Record<Pt['kind'], string> = { birth: tr("Naissance"), death: tr("Décès"), union: tr("Mariage ou union"), event: tr("Événement") };

function Fit({ pts }: { pts: Pt[] }) {
  const map = useMap();
  useEffect(() => {
    if (!pts.length) return;
    const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
    map.fitBounds([[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]], { padding: [40, 40], maxZoom: 9 });
  }, [map, pts]);
  return null;
}

export function FamilyFilm({ onOpenPerson }: { onOpenPerson?: (id: string) => void }) {
  const [data, setData] = useState<{ points: Pt[]; missingPlaces: Missing[]; years: [number, number] | null } | null>(null);
  const [year, setYear] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [geoOpen, setGeoOpen] = useState(false);
  const load = useCallback(() => invoke('genealogy:life-map').then((r) => { if (r?.success) { setData(r); if (r.years) setYear((y) => y || r.years[1]); } }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  const years = data?.years ?? null;
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || !years) return;
    timer.current = window.setInterval(() => setYear((y) => { if (y >= years[1]) { setPlaying(false); return years[1]; } return y + 1; }), 120);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [playing, years]);

  const visible = useMemo(() => (data ? data.points.filter((p) => p.year <= year) : []), [data, year]);
  // Un trait relie, pour chaque personne, ses lieux successifs (naissance → résidences → décès).
  const trails = useMemo(() => {
    const by = new Map<string, Pt[]>();
    for (const p of visible) { if (p.kind === 'union') continue; (by.get(p.personId) || by.set(p.personId, []).get(p.personId)!).push(p); }
    return [...by.values()].map((l) => l.filter((p, i) => i === 0 || p.placeId !== l[i - 1].placeId).map((p) => [p.lat, p.lon] as [number, number])).filter((l) => l.length > 1);
  }, [visible]);
  const fitPts = data?.points ?? [];

  if (!data) return <div className="p-6 text-sm text-muted-foreground">{tr("Chargement de la carte…")}</div>;
  const missing = data.missingPlaces.length;
  return (
    <div className="space-y-3">
      {fitPts.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center space-y-2">
          <MapPinned className="mx-auto h-8 w-8 opacity-30" />
          <p className="text-sm font-medium">{tr("Rien à montrer pour l'instant")}</p>
          <p className="text-xs text-muted-foreground">{tr("Le film a besoin de faits datés (naissance, mariage, décès…) dont le lieu a des coordonnées.{0}", missing ? tr(" {0} lieu{1} de votre arbre n'en ont pas encore.", missing, missing > 1 ? 'x' : '') : tr(" Ajoutez des lieux à vos fiches."))}</p>
          {missing > 0 && <Button size="sm" onClick={() => setGeoOpen(true)} className="gap-1.5"><Globe size={13} />{tr("Chercher les coordonnées en ligne")}</Button>}
        </div>
      ) : (<>
        <div className="flex items-center gap-3 flex-wrap rounded-xl border border-border bg-card px-3 py-2">
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { if (!playing && years && year >= years[1]) setYear(years[0]); setPlaying((p) => !p); }} aria-label={playing ? tr("Pause") : tr("Lecture")}>
            {playing ? <Pause size={13} /> : <Play size={13} />}{playing ? tr("Pause") : tr("Lecture")}
          </Button>
          <input type="range" className="flex-1 min-w-40" min={years![0]} max={years![1]} value={year} onChange={(e) => { setPlaying(false); setYear(Number(e.target.value)); }} aria-label={tr("Année")} />
          <span className="text-lg font-semibold tabular-nums w-14 text-right" aria-live="off">{year}</span>
          <span className="text-xs text-muted-foreground">{tr("{0} fait{1} sur {2}", visible.length, visible.length > 1 ? 's' : '', data.points.length)}</span>
        </div>
        <div className="rounded-xl overflow-hidden border border-border" style={{ height: 460 }}>
          <MapContainer center={[46.6, 2.5]} zoom={5} style={{ height: '100%', width: '100%', background: 'hsl(var(--background))' }}>
            <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; Contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' maxZoom={19} className="pw-dark-tiles" />
            <Fit pts={fitPts} />
            {trails.map((l, i) => <Polyline key={i} positions={l} pathOptions={{ color: '#a9a49a', weight: 1.5, opacity: 0.45, dashArray: '4 4' }} />)}
            {visible.map((p, i) => {
              const fresh = year - p.year <= 5;
              return (
                <CircleMarker key={`${p.personId}-${p.kind}-${i}`} center={[p.lat, p.lon]} radius={fresh ? 8 : 5}
                  pathOptions={{ color: '#fff', weight: 1, fillColor: COLOR[p.kind], fillOpacity: fresh ? 0.95 : 0.55 }}
                  eventHandlers={onOpenPerson ? { click: () => onOpenPerson(p.personId) } : undefined}>
                  <Tooltip>{LABEL[p.kind]} {p.year} · {p.name}{p.detail ? ` · ${p.detail}` : ''} · {p.place}</Tooltip>
                </CircleMarker>
              );
            })}
          </MapContainer>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground flex-wrap">
          {(Object.keys(COLOR) as Pt['kind'][]).map((k) => <span key={k} className="flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COLOR[k] }} />{LABEL[k]}</span>)}
          {missing > 0 && <button type="button" className="ml-auto underline underline-offset-2 hover:text-foreground" onClick={() => setGeoOpen(true)}>{tr("{0} lieu{1} sans coordonnées : les chercher en ligne", missing, missing > 1 ? 'x' : '')}</button>}
        </div>
      </>)}
      <GeocodeDialog open={geoOpen} onOpenChange={setGeoOpen} missing={data.missingPlaces} onSaved={() => { setGeoOpen(false); load(); }} />
    </div>
  );
}

function GeocodeDialog({ open, onOpenChange, missing, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; missing: Missing[]; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<Proposal[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useEffect(() => { if (open) { setResults(null); setProgress(null); setBusy(false); } }, [open]);
  useEffect(() => {
    const off = window.electronAPI?.on('places:geocode-progress', (_e: unknown, p: { done: number; total: number }) => setProgress(p));
    return () => { off?.(); };
  }, []);
  const batch = missing.slice(0, 60);
  const run = async () => {
    setBusy(true); setProgress({ done: 0, total: batch.length });
    const r = await invoke('places:geocode', batch.map((p) => p.id));
    setBusy(false);
    if (!r?.success) { toast.error(r?.error || tr("Recherche impossible")); return; }
    setResults(r.results); setChecked(new Set(r.results.filter((x: Proposal) => !x.notFound).map((x: Proposal) => x.id)));
  };
  const save = async () => {
    const items = (results || []).filter((x) => checked.has(x.id) && x.lat != null && x.lon != null).map((x) => ({ id: x.id, lat: x.lat, lon: x.lon }));
    const r = await invoke('places:set-coords', { items });
    if (r?.success) { toast.success(tr("{0} lieu{1} localisé{2}", r.saved, r.saved > 1 ? 'x' : '', r.saved > 1 ? 's' : '')); onSaved(); } else toast.error(r?.error || tr("Enregistrement impossible"));
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Globe size={16} />{tr("Trouver les coordonnées des lieux")}</DialogTitle>
          <DialogDescription>{tr("Les")}{" "}<strong>{tr("noms des lieux")}</strong>{" "}{tr("(jamais ceux des personnes) sont envoyés à OpenStreetMap, une requête par seconde. {0} lieu{1} cette fois-ci{2}. Rien n'est enregistré avant votre validation : vérifiez que le lieu trouvé est le bon (il existe des communes homonymes).", batch.length, batch.length > 1 ? 'x' : '', missing.length > batch.length ? tr(" sur {0}", missing.length) : '')}</DialogDescription>
        </DialogHeader>
        {!results ? (
          <p className="text-sm text-muted-foreground">{busy && progress ? tr("Recherche… {0} / {1}", progress.done, progress.total) : tr("Cela demande une connexion à Internet.")}</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto divide-y divide-border text-sm">
            {results.map((x) => (
              <li key={x.id} className="py-1.5 flex gap-2 items-start">
                <input type="checkbox" className="mt-1" disabled={x.notFound} checked={checked.has(x.id)} aria-label={tr("Enregistrer {0}", x.name)} onChange={(e) => setChecked((s) => { const n = new Set(s); if (e.target.checked) n.add(x.id); else n.delete(x.id); return n; })} />
                <div className="min-w-0"><p className="truncate">{x.name}</p><p className="text-xs text-muted-foreground truncate">{x.notFound ? (x.error ? tr("Erreur : {0}", x.error) : tr("Introuvable")) : `→ ${x.found}`}</p></div>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{tr("Fermer")}</Button>
          {!results ? <Button onClick={run} disabled={busy || batch.length === 0}>{busy ? tr("Recherche en cours…") : tr("Lancer la recherche")}</Button>
            : <Button onClick={save} disabled={checked.size === 0}>{tr("Enregistrer {0}", checked.size)}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
