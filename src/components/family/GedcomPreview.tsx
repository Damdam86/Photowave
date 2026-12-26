// Avant d'importer un GEDCOM : ce que le fichier contient et comment il sera lu (vrais exemples), puis confirmation.
import { LOCALE, tr } from "@/lib/i18n";
import React from 'react';
import { FileUp, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface GedcomPreviewData {
  fileName: string; version: string | null; generator: string | null; charset: string | null;
  individuals: number; families: number; sources: number; men: number; women: number; noSex: number;
  withBirth: number; withDeath: number; noName: number; events: number; dates: number; unreadableDates: number;
  dateSamples: { raw: string; read: string | null }[]; placeSamples: string[]; placeLevels: number; mediaRefs: number; warnings: string[]; alreadyImported: boolean;
}
const n = (v: number) => v.toLocaleString(LOCALE);

export function GedcomPreview({ preview, busy, onConfirm, onCancel }: { preview: GedcomPreviewData | null; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const p = preview;
  return (
    <Dialog open={!!p} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-2xl">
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
          {(p.mediaRefs > 0 || p.charset === 'ANSEL' || p.warnings.length > 0 || p.alreadyImported) && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-1 text-xs" role="note">
              <p className="flex items-center gap-1.5 font-medium"><AlertTriangle size={13} />{tr("À savoir")}</p>
              {p.alreadyImported && <p>{tr("Ce fichier a déjà été importé : il sera refusé pour éviter les doublons.")}</p>}
              {p.mediaRefs > 0 && <p>{tr("{0} lien{1} vers des photos ou documents : les médias du GEDCOM ne sont pas importés (vos photos se rattachent aux fiches depuis la bibliothèque).", n(p.mediaRefs), p.mediaRefs > 1 ? 's' : '')}</p>}
              {p.warnings.slice(0, 4).map((w) => <p key={w}>{w}</p>)}
            </div>
          )}
          <p className="text-xs text-muted-foreground">{tr("Les personnes sont ajoutées à celles que vous avez déjà ; après l'import, l'assistant vous propose de fusionner les doublons.")}</p>
          <DialogFooter><Button variant="ghost" onClick={onCancel}>{tr("Annuler")}</Button><Button onClick={onConfirm} disabled={busy || p.alreadyImported}>{busy ? tr("Import en cours…") : tr("Importer {0} personnes", n(p.individuals))}</Button></DialogFooter>
        </>)}
      </DialogContent>
    </Dialog>
  );
}
