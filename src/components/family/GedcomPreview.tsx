// Avant d'importer un GEDCOM : ce que le fichier contient et comment il sera lu (vrais exemples), puis confirmation.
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
const n = (v: number) => v.toLocaleString('fr-FR');

export function GedcomPreview({ preview, busy, onConfirm, onCancel }: { preview: GedcomPreviewData | null; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const p = preview;
  return (
    <Dialog open={!!p} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-2xl">
        {p && (<>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><FileUp size={16} />Voici ce que contient « {p.fileName} »</DialogTitle>
            <DialogDescription>Rien n'est encore importé. Vérifiez que les dates et les lieux sont lus comme vous l'attendez.{p.generator ? ` Fichier créé par : ${p.generator}.` : ''}{p.version ? ` GEDCOM ${p.version}.` : ''}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center" role="group" aria-label="Contenu du fichier">
            {([['personnes', p.individuals], ['familles', p.families], ['sources', p.sources], ['événements', p.events]] as const).map(([l, v]) => (
              <div key={l} className="rounded-lg border border-border py-2"><div className="text-lg font-semibold tabular-nums">{n(v)}</div><div className="text-xs text-muted-foreground">{l}</div></div>
            ))}
          </div>
          <ul className="text-sm space-y-1 list-disc pl-5">
            <li>{n(p.men)} homme{p.men > 1 ? 's' : ''}, {n(p.women)} femme{p.women > 1 ? 's' : ''}{p.noSex ? `, ${n(p.noSex)} sans sexe indiqué` : ''}.</li>
            <li>{n(p.withBirth)} naissance{p.withBirth > 1 ? 's' : ''} renseignée{p.withBirth > 1 ? 's' : ''}, {n(p.withDeath)} décès.</li>
            {p.noName > 0 && <li>{n(p.noName)} personne{p.noName > 1 ? 's' : ''} sans nom (elles seront nommées « Sans nom »).</li>}
          </ul>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium mb-1">Dates : comment elles seront lues</p>
              {p.dateSamples.length === 0 ? <p className="text-xs text-muted-foreground">Aucune date dans le fichier.</p> : (
                <ul className="text-xs space-y-0.5">{p.dateSamples.map((d) => <li key={d.raw}><code>{d.raw}</code> → <strong>{d.read ?? d.raw}</strong></li>)}</ul>
              )}
              {p.unreadableDates > 0 && <p className="text-xs mt-1 text-amber-600 dark:text-amber-400">{n(p.unreadableDates)} date{p.unreadableDates > 1 ? 's' : ''} sur {n(p.dates)} garderont leur texte d'origine (non interprétable pour le tri).</p>}
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium mb-1">Lieux : exemples du fichier{p.placeLevels ? ` (environ ${p.placeLevels} niveau${p.placeLevels > 1 ? 'x' : ''})` : ''}</p>
              {p.placeSamples.length === 0 ? <p className="text-xs text-muted-foreground">Aucun lieu.</p> : <ul className="text-xs space-y-0.5">{p.placeSamples.map((l) => <li key={l} className="truncate">{l}</li>)}</ul>}
            </div>
          </div>
          {(p.mediaRefs > 0 || p.charset === 'ANSEL' || p.warnings.length > 0 || p.alreadyImported) && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-1 text-xs" role="note">
              <p className="flex items-center gap-1.5 font-medium"><AlertTriangle size={13} />À savoir</p>
              {p.alreadyImported && <p>Ce fichier a déjà été importé : il sera refusé pour éviter les doublons.</p>}
              {p.mediaRefs > 0 && <p>{n(p.mediaRefs)} lien{p.mediaRefs > 1 ? 's' : ''} vers des photos ou documents : les médias du GEDCOM ne sont pas importés (vos photos se rattachent aux fiches depuis la bibliothèque).</p>}
              {p.warnings.slice(0, 4).map((w) => <p key={w}>{w}</p>)}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Les personnes sont ajoutées à celles que vous avez déjà ; après l'import, l'assistant vous propose de fusionner les doublons.</p>
          <DialogFooter><Button variant="ghost" onClick={onCancel}>Annuler</Button><Button onClick={onConfirm} disabled={busy || p.alreadyImported}>{busy ? 'Import en cours…' : `Importer ${n(p.individuals)} personnes`}</Button></DialogFooter>
        </>)}
      </DialogContent>
    </Dialog>
  );
}
