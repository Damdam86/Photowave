// Préférences : sauvegarde automatique quotidienne de la base, avec copie vers un dossier secondaire (clé USB, disque externe).
import { tr } from "@/lib/i18n";
import { useEffect, useState } from 'react';
import { HardDriveDownload, FolderOpen, Usb } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Status { enabled: boolean; localDir: string; last: string | null; count: number; externalDir: string | null; externalPresent: boolean; externalLast: string | null }

export function BackupCard() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { invoke('backup:status').then((r) => r?.success && setS(r)).catch(() => {}); }, []);
  if (!s) return null;
  const apply = (r: { success: boolean; error?: string } & Partial<Status>) => { if (r?.success) setS((p) => ({ ...(p as Status), ...r })); else toast.error(r?.error || tr("Réglage impossible")); };
  const now = async () => {
    setBusy(true); const r = await invoke('backup:run'); setBusy(false);
    if (r?.success) { setS(r.status); toast.success(r.external ? tr("Sauvegarde faite, copiée sur le dossier secondaire") : tr("Sauvegarde faite")); } else toast.error(r?.error || tr("Sauvegarde impossible"));
  };
  return (
    <section className="rounded-xl border border-border bg-card p-5 space-y-3" aria-labelledby="backup-title">
      <div className="flex items-center gap-2"><HardDriveDownload className="h-5 w-5 text-brand" /><h2 id="backup-title" className="text-base font-semibold">{tr("Sauvegarde automatique")}</h2></div>
      <p className="text-sm text-muted-foreground">{tr("Une copie de votre base (personnes, liens, étiquettes, sources) chaque jour, 7 jours conservés. Vos photos ne sont pas copiées : elles restent dans leurs dossiers.")}</p>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="auto-backup">{tr("Sauvegarder chaque jour")}</Label>
        <Switch id="auto-backup" checked={s.enabled} onCheckedChange={async (on) => apply(await invoke('backup:set-enabled', on))} />
      </div>
      <p className="text-xs text-muted-foreground">{s.last ? tr("Dernière sauvegarde : {0} · {1} copie{2} dans ", s.last, s.count, s.count > 1 ? 's' : '') : tr("Aucune sauvegarde pour l'instant · dossier : ")}<span className="break-all">{s.localDir}</span></p>
      <div className="rounded-lg border border-border p-3 space-y-2">
        <div className="flex items-center gap-2 text-sm font-medium"><Usb size={14} />{tr("Copie sur clé USB ou disque externe")}</div>
        {s.externalDir ? (
          <p className="text-xs text-muted-foreground break-all">{s.externalDir} · {s.externalPresent ? tr("branché{0}", s.externalLast ? tr(" · dernière copie : {0}", s.externalLast) : '') : tr("non branché : la copie partira dès qu'il sera de retour")}</p>
        ) : <p className="text-xs text-muted-foreground">{tr("Choisissez un dossier sur la clé : à chaque sauvegarde, s'il est branché, la copie y est déposée (14 conservées).")}</p>}
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" className="gap-1.5" onClick={async () => { const r = await invoke('backup:choose-folder'); if (!r?.canceled) apply(r); }}><FolderOpen size={13} />{s.externalDir ? tr("Changer de dossier") : tr("Choisir un dossier")}</Button>
          {s.externalDir && <Button size="sm" variant="ghost" onClick={async () => apply(await invoke('backup:clear-folder'))}>{tr("Ne plus copier")}</Button>}
        </div>
      </div>
      <Button size="sm" onClick={now} disabled={busy}>{tr("Sauvegarder maintenant")}</Button>
    </section>
  );
}
