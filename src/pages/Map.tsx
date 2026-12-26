import { tr } from "@/lib/i18n";
import { useEffect, useState, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import { api, LibraryFile } from "@/lib/api";
import { loadSettings, type FamilyPerson } from "@/lib/storage";
import { MapPin, Image as ImageIcon, Users } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { yearOfPerson } from '@/lib/fuzzyDate';

// Fix default marker icons in Vite/webpack
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: new URL("leaflet/dist/images/marker-icon-2x.png", import.meta.url).href,
  iconUrl: new URL("leaflet/dist/images/marker-icon.png", import.meta.url).href,
  shadowUrl: new URL("leaflet/dist/images/marker-shadow.png", import.meta.url).href,
});

const makeDotIcon = (color: string) => L.divIcon({
  className: '',
  html: `<div style="width:12px;height:12px;border-radius:50%;background:${color};border:2px solid rgba(255,255,255,0.8);box-shadow:0 1px 4px rgba(0,0,0,0.5)"></div>`,
  iconSize: [12, 12],
  iconAnchor: [6, 6],
});

const birthIcon = makeDotIcon('hsl(142, 60%, 45%)');
const deathIcon = makeDotIcon('hsl(0, 60%, 50%)');

interface FamilyMarker {
  name: string;
  type: 'birth' | 'death';
  lat: number;
  lon: number;
  place: string;
  year?: number;
}

function FitBounds({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length === 0) return;
    if (positions.length === 1) {
      map.setView(positions[0], 10);
      return;
    }
    const bounds = L.latLngBounds(positions);
    map.fitBounds(bounds, { padding: [40, 40] });
  }, [positions, map]);
  return null;
}

export default function MapPage() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [familyMarkers, setFamilyMarkers] = useState<FamilyMarker[]>([]);
  const [showFamily, setShowFamily] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.listAllFiles({ limit: 1000000 }).then(f => {
      const geoFiles = f.filter(x => x.gps_lat != null && x.gps_lon != null);
      setFiles(geoFiles);
      setLoading(false);
      geoFiles.slice(0, 50).forEach(file => {
        api.getThumbnail(file.id).then(b64 => {
          if (b64) setThumbs(prev => ({ ...prev, [file.id]: b64 }));
        }).catch(() => {});
      });
    }).catch(() => setLoading(false));

    // Load family GPS markers
    loadSettings().then(settings => {
      if (!settings?.familyPeople) return;
      const markers: FamilyMarker[] = [];
      Object.values(settings.familyPeople).forEach((p: FamilyPerson) => {
        if ((p as any).birthLat != null && (p as any).birthLon != null) {
          markers.push({
            name: p.name, type: 'birth',
            lat: (p as any).birthLat, lon: (p as any).birthLon,
            place: (p as any).birthPlace ?? '',
            year: yearOfPerson(p as any, 'birth') ?? undefined,
          });
        }
        if ((p as any).deathLat != null && (p as any).deathLon != null) {
          markers.push({
            name: p.name, type: 'death',
            lat: (p as any).deathLat, lon: (p as any).deathLon,
            place: (p as any).deathPlace ?? '',
            year: yearOfPerson(p as any, 'death') ?? undefined,
          });
        }
      });
      setFamilyMarkers(markers);
    }).catch(() => {});
  }, []);

  const positions = useMemo(
    () => [
      ...files.map(f => [f.gps_lat!, f.gps_lon!] as [number, number]),
      ...(showFamily ? familyMarkers.map(m => [m.lat, m.lon] as [number, number]) : []),
    ],
    [files, familyMarkers, showFamily]
  );

  const withoutGps = useMemo(() => [], []); // could add counter later

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-muted-foreground">
        <MapPin className="h-5 w-5 mr-2 animate-pulse" />
        {tr("Chargement de la carte…")}
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] gap-4 text-muted-foreground">
        <MapPin className="h-16 w-16 opacity-20" />
        <p className="text-lg font-medium">{tr("Aucune photo géolocalisée")}</p>
        <p className="text-sm">{tr("Les photos avec données GPS apparaîtront sur la carte.")}</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar stats */}
      <div className="w-64 flex-shrink-0 panel-dark border-r border-border flex flex-col p-4 gap-4">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <MapPin className="h-5 w-5 text-brand" />
            {tr("Carte GPS")}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {tr("{0} photo{1} · {2} lieux famille", files.length, files.length !== 1 ? "s" : "", familyMarkers.length)}
          </p>
        </div>

        <div className="flex gap-2">
          <div className="card-dark rounded-xl p-3 text-sm flex-1">
            <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
              <ImageIcon className="h-3 w-3" /><span className="text-[10px]">{tr("Photos GPS")}</span>
            </div>
            <p className="text-xl font-bold text-foreground">{files.length}</p>
          </div>
          <button
            onClick={() => setShowFamily(v => !v)}
            className="card-dark rounded-xl p-3 text-sm flex-1 text-left transition-colors"
            style={{ border: `1px solid ${showFamily ? 'hsl(var(--brand))' : 'hsl(var(--border))'}` }}
          >
            <div className="flex items-center gap-1.5 text-muted-foreground mb-1">
              <Users className="h-3 w-3" /><span className="text-[10px]">{tr("Famille")}</span>
            </div>
            <p className="text-xl font-bold" style={{ color: showFamily ? 'hsl(var(--brand))' : 'hsl(var(--foreground))' }}>
              {familyMarkers.length}
            </p>
          </button>
        </div>

        {/* Legend */}
        {familyMarkers.length > 0 && (
          <div className="flex flex-col gap-1 text-[10px] text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-full bg-green-500 shrink-0" />{tr("Naissance")}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />{tr("Décès")}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-1.5">
          {files.slice(0, 30).map(f => (
            <div key={f.id} className="flex items-center gap-2 p-2 rounded-lg hover:bg-accent transition-colors cursor-default">
              {thumbs[f.id] ? (
                <img src={`data:image/jpeg;base64,${thumbs[f.id]}`} className="h-8 w-8 object-cover rounded flex-shrink-0" alt="" />
              ) : (
                <div className="h-8 w-8 rounded bg-muted flex-shrink-0 skeleton" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground truncate">{f.name}</p>
                <p className="text-[10px] text-muted-foreground">{f.gps_lat?.toFixed(4)}, {f.gps_lon?.toFixed(4)}</p>
              </div>
            </div>
          ))}
          {files.length > 30 && (
            <p className="text-xs text-muted-foreground text-center py-2">{tr("+ {0} autres", files.length - 30)}</p>
          )}
        </div>
      </div>

      {/* Map */}
      <div className="flex-1">
        <MapContainer
          center={[20, 0]}
          zoom={2}
          style={{ height: "100%", width: "100%", background: "hsl(var(--background))" }}
        >
          <TileLayer
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">Contributeurs OpenStreetMap</a>'
            maxZoom={19}
            className="pw-dark-tiles"
          />
          <FitBounds positions={positions} />
          {files.map(f => (
            <Marker key={f.id} position={[f.gps_lat!, f.gps_lon!]}>
              <Popup>
                <div style={{ minWidth: 140 }}>
                  {thumbs[f.id] ? (
                    <img
                      src={`data:image/jpeg;base64,${thumbs[f.id]}`}
                      style={{ width: "100%", height: 90, objectFit: "cover", borderRadius: 4, marginBottom: 6 }}
                      alt=""
                      onError={() => {}}
                    />
                  ) : null}
                  <p style={{ fontWeight: 600, fontSize: 12, wordBreak: "break-all" }}>{f.name}</p>
                  {f.location && <p style={{ fontSize: 11, color: "#888" }}>{f.location}</p>}
                  <p style={{ fontSize: 11, color: "#888" }}>{f.gps_lat?.toFixed(5)}, {f.gps_lon?.toFixed(5)}</p>
                </div>
              </Popup>
            </Marker>
          ))}
          {showFamily && familyMarkers.map((m, i) => (
            <Marker key={`fam-${i}`} position={[m.lat, m.lon]} icon={m.type === 'birth' ? birthIcon : deathIcon}>
              <Popup>
                <div style={{ minWidth: 130 }}>
                  <p style={{ fontWeight: 700, fontSize: 13 }}>{m.name}</p>
                  <p style={{ fontSize: 11, color: m.type === 'birth' ? '#4ade80' : '#f87171', marginTop: 2 }}>
                    {m.type === 'birth' ? tr("✦ Naissance") : tr("† Décès")}
                    {m.year ? ` ${m.year}` : ''}
                  </p>
                  {m.place && <p style={{ fontSize: 11, color: "#888", marginTop: 2 }}>{m.place}</p>}
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </div>
  );
}
