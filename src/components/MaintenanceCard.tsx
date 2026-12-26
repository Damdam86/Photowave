// Préférences : sidecars XMP (métadonnées écrites à côté des photos) et doublons exacts.
import { tr } from "@/lib/i18n";
import { useCallback, useEffect, useState } from 'react';
import { FileText, Copy, RefreshCw, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type XmpSettings = { autoWrite: boolean; style: 'adobe' | 'appended' };
type HashStatus = { total: number; hashed: number; running: boolean };
type DupGroup = { sha256: string; count: number; size: number; files: { id: number; name: string; path: string }[] };

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const mo = (b: number) => tr("{0} Mo", (b / 1048576).toFixed(1));

export function MaintenanceCard() {
  const [settings, setSettings] = useState<XmpSettings>({ autoWrite: false, style: 'adobe' });
  const [busy, setBusy] = useState<'write' | 'read' | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [hash, setHash] = useState<HashStatus>({ total: 0, hashed: 0, running: false });
  const [groups, setGroups] = useState<DupGroup[] | null>(null);

  const [update, setUpdate] = useState<{ enabled: boolean; supported: boolean; version: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const refreshHash = useCallback(() => invoke('files:hash-status').then((s) => s && setHash(s)).catch(() => {}), []);

  useEffect(() => {
    invoke('xmp:get-settings').then((s) => s && setSettings(s)).catch(() => {});
    invoke('app:get-update-settings').then((s) => s?.success && setUpdate(s)).catch(() => {});
    refreshHash();
    const offXmp = window.electronAPI!.on('xmp:progress', (_e: unknown, p: { done: number; total: number }) => setProgress(p));
    const offHash = window.electronAPI!.on('hash:progress', (_e: unknown, p: { total: number; hashed: number }) => setHash({ ...p, running: true }));
    return () => { offXmp?.(); offHash?.(); };
  }, [refreshHash]);

  const save = async (patch: Partial<XmpSettings>) => {
    const res = await invoke('xmp:set-settings', patch);
    if (res?.success) setSettings(res.settings); else toast.error(res?.error || tr("Réglage impossible"));
  };

  const run = async (op: 'write' | 'read') => {
    setBusy(op); setProgress(null);
    const res = await invoke(op === 'write' ? 'xmp:write-all' : 'xmp:read-all');
    setBusy(null); setProgress(null);
    if (!res?.success) { toast.error(res?.error || tr("Échec")); return; }
    const s = res.summary;
    if (op === 'write') {
      toast.success(tr("{0} sidecar(s) écrit(s), {1} inchangé(s)", s.written, s.unchanged));
      if (s.conflicts) toast.warning(tr("{0} photo(s) ignorée(s) : un fichier XMP d'un autre logiciel existe déjà (non modifié). Essayez le format « photo.jpg.xmp ».", s.conflicts));
      if (s.errors) toast.error(tr("{0} erreur(s) d'écriture", s.errors));
    } else {
      toast.success(tr("{0} sidecar(s) lu(s) : +{1} mot(s)-clé(s), +{2} personne(s), {3} note(s), {4} légende(s)", s.found, s.tags, s.people, s.rating, s.comments));
    }
  };

  const toggleUpdates = async (enabled: boolean) => {
    const r = await invoke('app:set-update-settings', { enabled });
    if (r?.success) setUpdate((u) => (u ? { ...u, enabled: r.enabled } : u)); else toast.error(r?.error || tr("Réglage impossible"));
  };
  const checkNow = async () => { setChecking(true); await invoke('app:check-update'); setChecking(false); };

  const showDuplicates = async () => {
    const res = await invoke('files:duplicates');
    if (res?.success) setGroups(res.groups); else toast.error(res?.error || tr("Échec"));
  };

  return (
    <div className="card-dark rounded-xl p-6 space-y-6">
      {update && (
        <div className="space-y-3 border-b border-border pb-6">
          <div className="flex items-center gap-2">
            <Download className="h-5 w-5 text-brand" />
            <h2 className="text-base font-semibold">{tr("Mises à jour")}</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            {tr("Version installée :")}{" "}<strong>{update.version}</strong>. {update.supported
              ? tr("PhotoWave peut vérifier lui-même si une nouvelle version est publiée sur GitHub (seule connexion Internet de l’application en dehors de GeneArt). Aucune donnée personnelle n’est envoyée.")
              : tr("Les mises à jour automatiques ne sont pas disponibles pour cette installation : téléchargez la dernière version sur la page GitHub du projet.")}
          </p>
          {update.supported && (
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="auto-update">{tr("Vérifier automatiquement au démarrage")}</Label>
              <Switch id="auto-update" checked={update.enabled} onCheckedChange={toggleUpdates} />
            </div>
          )}
          <Button variant="outline" size="sm" disabled={checking} onClick={checkNow}>{checking ? tr("Vérification…") : tr("Rechercher une mise à jour")}</Button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <FileText className="h-5 w-5 text-brand" />
        <h2 className="text-base font-semibold">{tr("Sauvegarde dans les fichiers (XMP)")}</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        {tr("Écrit mots-clés, personnes, notes, légendes et zones de visages dans un petit fichier")}{" "}<code>{tr(".xmp")}</code>{" "}{tr("à côté de chaque photo. Vos photos ne sont jamais modifiées. Si la base est perdue, vous pouvez tout reconstruire en relisant ces fichiers. Compatible Lightroom, Bridge, digiKam.")}
      </p>
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="xmp-auto">{tr("Mettre à jour automatiquement à chaque modification")}</Label>
        <Switch id="xmp-auto" checked={settings.autoWrite} onCheckedChange={(v) => save({ autoWrite: v })} />
      </div>
      <div className="space-y-2">
        <Label>{tr("Nom des fichiers")}</Label>
        <Select value={settings.style} onValueChange={(v) => save({ style: v as XmpSettings['style'] })}>
          <SelectTrigger className="max-w-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="adobe">{tr("photo.xmp (Lightroom, Bridge)")}</SelectItem>
            <SelectItem value="appended">{tr("photo.jpg.xmp (digiKam, darktable)")}</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{tr("Un fichier XMP créé par un autre logiciel n'est jamais écrasé.")}</p>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Button variant="outline" size="sm" disabled={!!busy} onClick={() => run('write')}>
          {busy === 'write' ? tr("Écriture…") : tr("Écrire pour toute la bibliothèque")}
        </Button>
        <Button variant="outline" size="sm" disabled={!!busy} onClick={() => run('read')}>
          {busy === 'read' ? tr("Lecture…") : tr("Relire les fichiers (reconstruction)")}
        </Button>
        {progress && <span className="text-xs text-muted-foreground">{progress.done} / {progress.total}</span>}
      </div>

      <div className="border-t border-border pt-5 space-y-3">
        <div className="flex items-center gap-2">
          <Copy className="h-4 w-4 text-brand" />
          <h3 className="text-sm font-semibold">{tr("Doublons exacts")}</h3>
        </div>
        <p className="text-sm text-muted-foreground">
          {tr("{0}{1}. L'analyse tourne en arrière-plan ; rien n'est supprimé automatiquement.", hash.total ? tr("{0} / {1} photos analysées", hash.hashed, hash.total) : tr("Aucune photo"), hash.running ? tr(" (en cours…)") : '')}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { invoke('files:hash-start'); setTimeout(refreshHash, 500); }}>
            <RefreshCw className="h-3.5 w-3.5" />{tr("Analyser")}
          </Button>
          <Button variant="outline" size="sm" onClick={showDuplicates}>{tr("Voir les doublons")}</Button>
        </div>
        {groups && (groups.length === 0
          ? <p className="text-sm text-muted-foreground">{tr("Aucun doublon exact trouvé dans les photos déjà analysées.")}</p>
          : (
            <ul className="space-y-3 max-h-80 overflow-auto">
              {groups.map((g) => (
                <li key={g.sha256} className="text-sm border border-border rounded-lg p-3">
                  <div className="font-medium mb-1">{tr("{0} copies · {1}", g.count, mo(g.size))}</div>
                  <ul className="space-y-0.5">
                    {g.files.map((f) => <li key={f.id} className="text-xs text-muted-foreground truncate" title={f.path}>{f.path}</li>)}
                  </ul>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  );
}
