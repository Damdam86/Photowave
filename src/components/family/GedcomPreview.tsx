// Avant d'importer un GEDCOM : ce que le fichier contient et comment il sera lu (vrais exemples), puis confirmation.
import { LOCALE, tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { FileUp, AlertTriangle, FolderSearch, Images } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface GedcomPreviewData {
  fileName: string; version: string | null; generator: string | null; charset: string | null;
  individuals: number; families: number; sources: number; men: number; women: number; noSex: number;
  withBirth: number; withDeath: number; noName: number; events: number; dates: number; unreadableDates: number;
  dateSamples: { raw: string; read: string | null }[]; placeSamples: string[]; placeLevels: number; mediaRefs: number; privates?: number; warnings: string[]; alreadyImported: boolean;
  media?: { total: number; found: number; online: number; missing: number; ambiguous: number; unsupported: number; samples: string[] };
}
const n = (v: number) => v.toLocaleString(LOCALE);

export function GedcomPreview({ preview, busy, onConfirm, onFindPhotos, onCancel }: { preview: GedcomPreviewData | null; busy: boolean; onConfirm: (photos: boolean) => void; onFindPhotos: () => void; onCancel: () => void }) {
  const p = preview;
  const [photos, setPhotos] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => { setPhotos(true); setProgress(null); }, [preview?.fileName]);
  useEffect(() => window.electronAPI?.on?.('gedcom:progress', (_e: unknown, v: { done: number; total: number }) => setProgress(v)), []);
  const m = p?.media;
  const withPhotos = !!m && m.found > 0 && photos;
  const lost = m ? m.missing + m.ambiguous : 0;
  return (
    <Dialog open={!!p} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto">
        {p && (<>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><FileUp size={16} />{tr("Voici ce que contient « {0} »", p.fileName)}</DialogTitle>
            <DialogDescription>{tr("Rien n'est encore importé. Vérifiez que les dates et les lieux sont lus comme vous l'attendez.{0}{1}", p.generator ? tr(" Fichier créé par : {0}.", p.generator) : '', p.version ? tr(" GEDCOM {0}.", p.version) : '')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center" role="group" aria-label={tr("Contenu du fichier")}>
            {([[tr("personnes"), p.individuals], [tr("familles"), p.families], [tr("sources"), p.sources], [tr("événements"), p.events]] as const).map(([l, v]) => (
              <div key={l} className="rounded-lg border border-border py-2"><div className="text-lg font-semibold tabular-nums">{n(v)}</div><div className="text-xs text-muted-foreground">{l}</div></div>
            ))}
          </div>
          <ul className="text-sm space-y-1 list-disc pl-5">
            <li>{tr("{0} homme{1}, {2} femme{3}{4}.", n(p.men), p.men > 1 ? 's' : '', n(p.women), p.women > 1 ? 's' : '', p.noSex ? tr(", {0} sans sexe indiqué", n(p.noSex)) : '')}</li>
            <li>{tr("{0} naissance{1} renseignée{2}, {3} décès.", n(p.withBirth), p.withBirth > 1 ? 's' : '', p.withBirth > 1 ? 's' : '', n(p.withDeath))}</li>
            {p.noName > 0 && <li>{tr("{0} personne{1} sans nom (elles seront nommées « Sans nom »).", n(p.noName), p.noName > 1 ? 's' : '')}</li>}
            {!!p.privates && <li>{tr("{0} {0|information marquée|informations marquées} « privé » : {0|elle le restera|elles le resteront}, et n'{0|apparaîtra|apparaîtront} ni dans les livres, ni dans les rapports, ni dans les exports.", p.privates)}</li>}
          </ul>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium mb-1">{tr("Dates : comment elles seront lues")}</p>
              {p.dateSamples.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Aucune date dans le fichier.")}</p> : (
                <ul className="text-xs space-y-0.5">{p.dateSamples.map((d) => <li key={d.raw}><code>{d.raw}</code> → <strong>{d.read ?? d.raw}</strong></li>)}</ul>
              )}
              {p.unreadableDates > 0 && <p className="text-xs mt-1 text-amber-600 dark:text-amber-400">{tr("{0} date{1} sur {2} garderont leur texte d'origine (non interprétable pour le tri).", n(p.unreadableDates), p.unreadableDates > 1 ? 's' : '', n(p.dates))}</p>}
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium mb-1">{tr("Lieux : exemples du fichier{0}", p.placeLevels ? tr(" (environ {0} niveau{1})", p.placeLevels, p.placeLevels > 1 ? 'x' : '') : '')}</p>
              {p.placeSamples.length === 0 ? <p className="text-xs text-muted-foreground">{tr("Aucun lieu.")}</p> : <ul className="text-xs space-y-0.5">{p.placeSamples.map((l) => <li key={l} className="truncate">{l}</li>)}</ul>}
            </div>
          </div>
          {m && m.total > 0 && (
            <div className="rounded-lg border border-border p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-medium"><Images size={13} />{tr("Photos et documents cités : {0}", n(m.total))}</p>
              <ul className="text-xs space-y-0.5">
                <li>{m.found > 0 ? tr("Retrouvés sur cet ordinateur : {0}.", n(m.found)) : tr("Aucun n'a été retrouvé sur cet ordinateur pour l'instant.")}</li>
                {lost > 0 && <li className="text-amber-600 dark:text-amber-400">{tr("Introuvables : {0}, par exemple « {1} ».", n(lost), m.samples[0])}{m.ambiguous > 0 ? ' ' + tr("Dont {0} avec plusieurs fichiers du même nom : PhotoWave ne choisit pas à votre place.", n(m.ambiguous)) : ''}</li>}
                {m.online > 0 && <li>{tr("En ligne : {0}. PhotoWave ne télécharge rien ; ces photos ne seront pas rattachées.", n(m.online))}</li>}
                {m.unsupported > 0 && <li>{tr("Ni image ni PDF : {0}, à ignorer.", n(m.unsupported))}</li>}
              </ul>
              <div className="flex flex-wrap items-center gap-3">
                {m.found > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={photos} disabled={busy} onChange={(e) => setPhotos(e.target.checked)} />{tr("Rattacher les photos retrouvées aux personnes")}</label>}
                {lost > 0 && <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={onFindPhotos}><FolderSearch size={14} />{tr("Indiquer le dossier des photos…")}</Button>}
              </div>
              <p className="text-[11px] text-muted-foreground">{tr("Vos fichiers restent où ils sont : PhotoWave ne les déplace pas et ne les modifie pas.")}</p>
            </div>
          )}
          {(p.charset === 'ANSEL' || p.warnings.length > 0 || p.alreadyImported) && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-1 text-xs" role="note">
              <p className="flex items-center gap-1.5 font-medium"><AlertTriangle size={13} />{tr("À savoir")}</p>
              {p.alreadyImported && <p>{m && m.found > 0 ? tr("Ce fichier a déjà été importé : les personnes ne seront pas ajoutées une seconde fois, mais vous pouvez leur rattacher leurs photos.") : tr("Ce fichier a déjà été importé : il sera refusé pour éviter les doublons.")}</p>}
              {p.warnings.slice(0, 4).map((w) => <p key={w}>{w}</p>)}
            </div>
          )}
          <p className="text-xs text-muted-foreground">{tr("Les personnes sont ajoutées à celles que vous avez déjà ; après l'import, l'assistant vous propose de fusionner les doublons.")}</p>
          <DialogFooter><Button variant="ghost" disabled={busy} onClick={onCancel}>{tr("Annuler")}</Button><Button onClick={() => onConfirm(withPhotos)} disabled={busy || (p.alreadyImported && !withPhotos)}>{busy ? (progress && progress.done < progress.total ? tr("Photos : {0} sur {1}…", n(progress.done), n(progress.total)) : tr("Import en cours…")) : p.alreadyImported && withPhotos ? tr("Rattacher les photos") : tr("Importer {0} personnes", n(p.individuals))}</Button></DialogFooter>
        </>)}
      </DialogContent>
    </Dialog>
  );
}
