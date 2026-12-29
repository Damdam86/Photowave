// Visages — reconnaissance faciale 100 % locale : regrouper, nommer, valider les suggestions.
import { sameName } from '@/lib/nameMatch';
import { splitName } from '@/components/family/Roster';
import { LOCALE, tr } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ScanFace, Play, Square, Trash2, Check, X, FolderOpen, ShieldCheck, RefreshCw, Users, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';

type Sensitivity = 'strict' | 'balanced' | 'permissive';
type FaceThumb = { id: string; fileId: number; fileName: string; thumb: string | null };
type Cluster = { clusterId: number; size: number; photos: number; faces: FaceThumb[] };
type Suggestion = { faceId: string; fileName: string; personId: string; personName: string; percent: number; thumb: string | null };
type PersonRow = { id: string; name: string; confirmed: number; suggested: number };
type State = {
  settings: { enabled: boolean; sensitivity: Sensitivity; modelsDir: string | null };
  stats: { photos: number; scanned: number; errors: number; faces: number; unassigned: number; suggested: number; confirmed: number; ignored: number; groups: number };
  models: { ready: boolean; dir: string | null; files: { file: string; label: string; present: boolean }[] };
  scanning: { running: boolean; processed?: number; total?: number; current?: string | null; error?: string | null };
};

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const SENS_LABEL: Record<Sensitivity, string> = { strict: tr("Prudente (moins d’erreurs)"), balanced: tr("Équilibrée"), permissive: tr("Large (plus de propositions)") };

function Thumb({ f, size = 64, onRemove }: { f: FaceThumb; size?: number; onRemove?: () => void }) {
  return (
    <div className="relative group shrink-0" style={{ width: size, height: size }}>
      {f.thumb ? <img src={f.thumb} alt="" title={f.fileName} className="w-full h-full rounded-md object-cover" /> : <div className="w-full h-full rounded-md bg-muted" />}
      {onRemove && (
        <button onClick={onRemove} title={tr("Ce n’est pas la bonne personne / pas un visage")}
                className="absolute -top-1 -right-1 hidden group-hover:flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-white">
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export default function Faces() {
  const navigate = useNavigate();
  const [state, setState] = useState<State | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [consent, setConsent] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [tab, setTab] = useState('groups');

  const refresh = useCallback(async () => {
    const s = await invoke('faces:state');
    if (s?.success) setState(s); else if (s?.error) toast.error(s.error);
    api.listPersons().then((p) => setPeople(p.map((x) => ({ id: x.id, name: x.name })))).catch(() => {});
  }, []);

  useEffect(() => {
    document.title = tr("PhotoWave — Visages");
    refresh();
    const off = window.electronAPI!.on('faces:progress', (_e: unknown, p: State['scanning'] & { done?: boolean }) => {
      setState((s) => (s ? { ...s, scanning: p } : s));
      if (p.done) refresh();
    });
    return () => off?.();
  }, [refresh]);

  if (!window.electronAPI) {
    return <div className="p-6 text-muted-foreground">{tr("La reconnaissance faciale est disponible dans l’application de bureau.")}</div>;
  }
  if (!state) return <div className="p-6 text-muted-foreground">{tr("Chargement…")}</div>;

  const { settings, stats, models, scanning } = state;
  const act = async (channel: string, payload?: unknown, ok?: string) => {
    const res = await invoke(channel, payload);
    if (res && res.success === false) { toast.error(res.error || tr("Action impossible")); return null; }
    if (ok) toast.success(ok);
    await refresh();
    return res;
  };

  // ── Activation (consentement explicite) ────────────────────────────────────
  if (!settings.enabled) {
    return (
      <div className="p-6 max-w-2xl space-y-5">
        <div className="flex items-center gap-2"><ScanFace className="h-6 w-6 text-brand" /><h1 className="text-2xl font-bold">{tr("Visages")}</h1></div>
        <p className="text-muted-foreground">
          {tr("Retrouvez automatiquement qui est sur vos photos : PhotoWave regroupe les visages qui se ressemblent, vous les nommez une fois, puis il vous propose la personne sur les photos suivantes. Vous gardez toujours le dernier mot.")}
        </p>
        <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
          <div className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4 text-brand" />{tr("Vos données restent chez vous")}</div>
          <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
            <li>{tr("Tout est calculé sur cet ordinateur : aucune photo ni aucun visage n’est envoyé sur Internet.")}</li>
            <li>{tr("Les empreintes de visages sont des")}{" "}<strong>{tr("données biométriques")}</strong>{" "}{tr("(RGPD, art. 9). Elles ne sont jamais exportées (ni GEDCOM, ni JSON, ni XMP).")}</li>
            <li>{tr("Respectez les personnes photographiées : ne partagez pas ces identifications sans leur accord.")}</li>
            <li>{tr("Vous pouvez tout effacer à tout moment depuis cette page.")}</li>
          </ul>
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id="face-consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
          <Label htmlFor="face-consent" className="leading-snug">{tr("J’ai compris et j’active la reconnaissance faciale sur mes photos.")}</Label>
        </div>
        <Button disabled={!consent} onClick={() => act('faces:set-settings', { enabled: true })}>{tr("Activer")}</Button>
      </div>
    );
  }

  const pct = stats.photos ? Math.round((stats.scanned / stats.photos) * 100) : 0;

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><ScanFace className="h-6 w-6 text-brand" /><h1 className="text-2xl font-bold">{tr("Visages")}</h1></div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={settings.sensitivity} onValueChange={(v) => act('faces:set-settings', { sensitivity: v })}>
            <SelectTrigger className="w-60 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(SENS_LABEL) as Sensitivity[]).map((k) => <SelectItem key={k} value={k}>{SENS_LABEL[k]}</SelectItem>)}</SelectContent>
          </Select>
          {scanning.running
            ? <Button variant="outline" size="sm" className="gap-1.5" onClick={() => invoke('faces:scan-stop')}><Square className="h-3.5 w-3.5" />{tr("Arrêter")}</Button>
            : <Button size="sm" className="gap-1.5" disabled={!models.ready} onClick={() => act('faces:scan-start')}><Play className="h-3.5 w-3.5" />{tr("Analyser les photos")}</Button>}
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={() => setConfirmWipe(true)}><Trash2 className="h-3.5 w-3.5" />{tr("Tout effacer")}</Button>
        </div>
      </div>

      {!models.ready && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm space-y-2">
          <p className="font-medium">{tr("Les modèles de reconnaissance ne sont pas installés.")}</p>
          <ul className="list-disc pl-5 text-muted-foreground">{models.files.map((f) => <li key={f.file}>{f.present ? '✓' : '✗'} {f.label} — <code>{f.file}</code></li>)}</ul>
          <p className="text-muted-foreground">{tr("Depuis le dossier du projet :")}{" "}<code>{tr("npm run models:fetch")}</code>{tr(". Ou indiquez le dossier qui les contient :")}</p>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => act('faces:choose-models-dir')}><FolderOpen className="h-3.5 w-3.5" />{tr("Choisir le dossier des modèles")}</Button>
        </div>
      )}

      <div className="rounded-xl border border-border p-4 space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span>{tr("{0} / {1} photos analysées · {2} visages", stats.scanned.toLocaleString(LOCALE), stats.photos.toLocaleString(LOCALE), stats.faces.toLocaleString(LOCALE))}</span>
          <span className="text-muted-foreground">{tr("{0} identifiés · {1} suggérés · {2} à identifier", stats.confirmed, stats.suggested, stats.unassigned)}</span>
        </div>
        <Progress value={scanning.running && scanning.total ? Math.round(((scanning.processed ?? 0) / scanning.total) * 100) : pct} />
        {scanning.running && <p className="text-xs text-muted-foreground">{tr("Analyse en cours… {0}", scanning.current)}</p>}
        {scanning.error && <p className="text-xs text-destructive">{scanning.error}</p>}
        {stats.errors > 0 && (
          <p className="text-xs text-muted-foreground">
            {tr("{0} photo(s) illisible(s).", stats.errors)}{" "}
            <button className="underline" onClick={() => act('faces:retry-errors', undefined, tr("Photos remises en file"))}>{tr("Réessayer")}</button>
          </p>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="groups">{tr("À identifier ({0})", stats.groups)}</TabsTrigger>
          <TabsTrigger value="suggestions">{tr("Suggestions ({0})", stats.suggested)}</TabsTrigger>
          <TabsTrigger value="people">{tr("Personnes")}</TabsTrigger>
        </TabsList>
        <TabsContent value="groups"><GroupsTab people={people} version={stats.unassigned + stats.confirmed} onChanged={refresh} act={act} /></TabsContent>
        <TabsContent value="suggestions"><SuggestionsTab version={stats.suggested + stats.confirmed} onChanged={refresh} act={act} /></TabsContent>
        <TabsContent value="people"><PeopleTab version={stats.confirmed} onChanged={refresh} act={act} navigate={navigate} /></TabsContent>
      </Tabs>

      <Dialog open={confirmWipe} onOpenChange={setConfirmWipe}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Effacer les données de reconnaissance ?")}</DialogTitle>
            <DialogDescription>
              {tr("Les visages détectés, leurs empreintes et leurs vignettes seront supprimés. Les personnes que vous avez identifiées et leurs liens avec les photos sont conservés.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmWipe(false)}>{tr("Annuler")}</Button>
            <Button variant="destructive" onClick={async () => { setConfirmWipe(false); await act('faces:delete-all', undefined, tr("Données de reconnaissance effacées")); }}>{tr("Effacer")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type ActFn = (channel: string, payload?: unknown, ok?: string) => Promise<any>;

// ─── Groupes de visages inconnus ─────────────────────────────────────────────
function GroupsTab({ people, version, onChanged, act }: { people: { id: string; name: string }[]; version: number; onChanged: () => void; act: ActFn }) {
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [minSize, setMinSize] = useState(2);
  const [names, setNames] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState<FaceThumb[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await invoke('faces:clusters', { limit: 40, minSize });
    setClusters(res?.clusters ?? []); setLoading(false);
  }, [minSize]);
  useEffect(() => { load(); }, [load, version]);

  const name = async (c: Cluster) => {
    const value = (names[c.clusterId] ?? '').trim();
    if (!value) return;
    const ids = people.filter((p) => sameName(p.name, value)).map((p) => p.id);
    if (ids.length > 1) { toast.error(tr("Plusieurs personnes portent ce nom : choisissez-en une dans la fiche Famille.")); return; }
    const res = await act('faces:name-cluster', ids.length === 1 ? { clusterId: c.clusterId, personId: ids[0] } : { clusterId: c.clusterId, newName: value },
      ids.length === 1 ? undefined : tr("« {0} » ajouté(e) aux personnes", value));
    if (res) { toast.success(tr("{0} visage(s) attribué(s) à {1}", res.count, value)); setNames((n) => ({ ...n, [c.clusterId]: '' })); onChanged(); }
  };

  const expand = async (c: Cluster) => {
    if (open === c.clusterId) { setOpen(null); return; }
    const res = await invoke('faces:cluster-faces', { clusterId: c.clusterId, limit: 120 });
    setAll(res?.faces ?? []); setOpen(c.clusterId);
  };

  const ignore = async (ids: string[]) => { if (await act('faces:ignore', ids)) { setOpen(null); onChanged(); } };

  return (
    <div className="space-y-4 pt-2">
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id="hide-single" checked={minSize > 1} onCheckedChange={(v) => setMinSize(v === true ? 2 : 1)} />
        <Label htmlFor="hide-single">{tr("Masquer les visages isolés (un seul exemplaire)")}</Label>
      </div>
      {loading && <p className="text-sm text-muted-foreground">{tr("Chargement…")}</p>}
      {!loading && clusters.length === 0 && <p className="text-sm text-muted-foreground">{tr("Aucun visage à identifier pour le moment. Lancez l’analyse des photos.")}</p>}
      <datalist id="faces-people">{people.map((p) => <option key={p.id} value={p.name} label={splitName(p.name).given ? `${splitName(p.name).surname} ${splitName(p.name).given}` : undefined} />)}</datalist>
      {clusters.map((c) => (
        <div key={c.clusterId} className="rounded-xl border border-border p-4 space-y-3">
          <div className="flex flex-wrap gap-2">{c.faces.map((f) => <Thumb key={f.id} f={f} />)}</div>
          <div className="text-xs text-muted-foreground">{tr("{0} visage(s) sur {1} photo(s)", c.size, c.photos)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <Input list="faces-people" className="h-9 w-64" placeholder={tr("Qui est-ce ?")} value={names[c.clusterId] ?? ''}
                   onChange={(e) => setNames((n) => ({ ...n, [c.clusterId]: e.target.value }))}
                   onKeyDown={(e) => { if (e.key === 'Enter') name(c); }} />
            <Button size="sm" onClick={() => name(c)} disabled={!(names[c.clusterId] ?? '').trim()}>{tr("Nommer tout le groupe")}</Button>
            <Button size="sm" variant="outline" onClick={() => expand(c)}>{open === c.clusterId ? tr("Réduire") : tr("Voir tous")}</Button>
            <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={async () => {
              const res = await invoke('faces:cluster-faces', { clusterId: c.clusterId, limit: 200 });
              ignore((res?.faces ?? []).map((f: FaceThumb) => f.id));
            }}><EyeOff className="h-3.5 w-3.5" />{tr("Ignorer ce groupe")}</Button>
          </div>
          {open === c.clusterId && (
            <div className="flex flex-wrap gap-2 pt-1">
              {all.map((f) => <Thumb key={f.id} f={f} onRemove={() => ignore([f.id])} />)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Suggestions : A accepter · R refuser · S passer ─────────────────────────
function SuggestionsTab({ version, onChanged, act }: { version: number; onChanged: () => void; act: ActFn }) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [cursor, setCursor] = useState(0);
  const [bulk, setBulk] = useState(80);
  const root = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await invoke('faces:suggestions', { limit: 100 });
    setItems(res?.suggestions ?? []); setCursor(0);
  }, []);
  useEffect(() => { load(); }, [load, version]);

  const review = useCallback(async (decision: 'accept' | 'reject', index: number = cursor) => {
    const s = items[index];
    if (!s) return;
    const res = await act('faces:review', { faceId: s.faceId, decision });
    if (res) { setItems((list) => list.filter((x) => x.faceId !== s.faceId)); setCursor(Math.max(0, Math.min(index, items.length - 2))); onChanged(); }
  }, [items, cursor, act, onChanged]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a') { e.preventDefault(); review('accept'); }
      else if (k === 'r') { e.preventDefault(); review('reject'); }
      else if (k === 's' || k === 'arrowright') setCursor((c) => Math.min(items.length - 1, c + 1));
      else if (k === 'arrowleft') setCursor((c) => Math.max(0, c - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review, items.length]);

  const acceptBulk = async () => {
    const res = await act('faces:accept-above', bulk);
    if (res) { toast.success(tr("{0} suggestion(s) acceptée(s)", res.count)); load(); onChanged(); }
  };

  return (
    <div ref={root} className="space-y-4 pt-2">
      <p className="text-sm text-muted-foreground">{tr("Raccourcis :")}{" "}<kbd>A</kbd>{" "}{tr("accepter ·")}{" "}<kbd>R</kbd>{" "}{tr("refuser ·")}{" "}<kbd>S</kbd>{" "}{tr("passer. Un refus n’est jamais reproposé.")}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Label>{tr("Tout accepter à partir de")}</Label>
        <Input type="number" min={50} max={100} value={bulk} onChange={(e) => setBulk(Number(e.target.value))} className="h-8 w-20" />
        <span>%</span>
        <Button size="sm" variant="outline" onClick={acceptBulk}>{tr("Accepter")}</Button>
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">{tr("Aucune suggestion en attente.")}</p>}
      <ul className="space-y-2">
        {items.map((s, i) => (
          <li key={s.faceId} onClick={() => setCursor(i)}
              className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer ${i === cursor ? 'border-brand bg-brand/5' : 'border-border'}`}>
            <Thumb f={{ id: s.faceId, fileId: 0, fileName: s.fileName, thumb: s.thumb }} />
            <div className="min-w-0 flex-1">
              <div className="font-medium truncate">{s.personName}</div>
              <div className="text-xs text-muted-foreground truncate">{tr("{0} · ressemblance {1} %", s.fileName, s.percent)}</div>
            </div>
            <Button size="sm" className="gap-1" onClick={(e) => { e.stopPropagation(); review('accept', i); }}><Check className="h-3.5 w-3.5" />{tr("Oui")}</Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={(e) => { e.stopPropagation(); review('reject', i); }}><X className="h-3.5 w-3.5" />{tr("Non")}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Personnes identifiées ───────────────────────────────────────────────────
function PeopleTab({ version, onChanged, act, navigate }: { version: number; onChanged: () => void; act: ActFn; navigate: (to: string) => void }) {
  const [rows, setRows] = useState<PersonRow[]>([]);
  const [open, setOpen] = useState<PersonRow | null>(null);
  const [faces, setFaces] = useState<FaceThumb[]>([]);

  const load = useCallback(async () => { const r = await invoke('faces:people'); setRows(r?.people ?? []); }, []);
  useEffect(() => { load(); }, [load, version]);

  const show = async (p: PersonRow) => {
    if (open?.id === p.id) { setOpen(null); return; }
    const r = await invoke('faces:person-faces', { personId: p.id, limit: 120 });
    setFaces(r?.faces ?? []); setOpen(p);
  };
  const remove = async (id: string) => { if (await act('faces:unassign', id)) { setFaces((f) => f.filter((x) => x.id !== id)); onChanged(); } };

  return (
    <div className="space-y-3 pt-2">
      {rows.length === 0 && <p className="text-sm text-muted-foreground">{tr("Personne n’est encore identifié par visage.")}</p>}
      {rows.map((p) => (
        <div key={p.id} className="rounded-xl border border-border p-3">
          <div className="flex items-center justify-between">
            <button className="flex items-center gap-2 font-medium" onClick={() => show(p)}><Users className="h-4 w-4 text-brand" />{p.name}</button>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>{tr("{0} visage(s) confirmé(s){1}", p.confirmed, p.suggested ? tr(" · {0} suggéré(s)", p.suggested) : '')}</span>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => navigate(`/library?people=${encodeURIComponent(p.name)}`)}>{tr("Voir les photos")}</Button>
            </div>
          </div>
          {open?.id === p.id && (
            <div className="flex flex-wrap gap-2 pt-3">
              {faces.map((f) => <Thumb key={f.id} f={f} onRemove={() => remove(f.id)} />)}
            </div>
          )}
        </div>
      ))}
      <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={load}><RefreshCw className="h-3.5 w-3.5" />{tr("Actualiser")}</Button>
    </div>
  );
}
