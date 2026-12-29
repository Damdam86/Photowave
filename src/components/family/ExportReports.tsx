// « Exporter et imprimer » : rapports PDF (fiche, famille, ascendance, descendance) et export de l'arbre (GEDCOM, branche, vivants).

import { tr } from "@/lib/i18n";
import { useIncludePrivate } from "@/components/family/Private";
import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { AlbumBookForm } from '@/components/family/AlbumBookForm';
import { GenerationsBookForm } from '@/components/family/GenerationsBookForm';
import { LifeBookForm } from '@/components/family/LifeBookForm';
import { TreeChartForm } from '@/components/family/TreeChartForm';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

interface Props { open: boolean; onOpenChange: (o: boolean) => void; currentPersonId: string | null }

export function ExportReports({ open, onOpenChange, currentPersonId }: Props) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<'chart' | 'report' | 'book' | 'export'>('chart');
  const [bookKind, setBookKind] = useState<'life' | 'generations' | 'album'>('life');
  // rapport
  const [type, setType] = useState('pedigree');
  const [personId, setPersonId] = useState('');
  const [generations, setGenerations] = useState('5');
  const [numbering, setNumbering] = useState('aboville');
  const [hideLiving, setHideLiving] = useState(false);
  const [includePrivate, privateOption] = useIncludePrivate();
  const [timelineScope, setTimelineScope] = useState('both');
  const [year, setYear] = useState(() => { const d = new Date(); return d.getFullYear() + (d.getMonth() >= 10 ? 1 : 0); });   // en fin d'année, on prépare la suivante
  const [deceased, setDeceased] = useState(false);
  const [busy, setBusy] = useState(false);
  // export
  const [format, setFormat] = useState('gedcom5');
  const [scope, setScope] = useState('all');
  const [mode, setMode] = useState('ancestors');
  const [branchGens, setBranchGens] = useState('');
  const [living, setLiving] = useState('keep');
  const [withPhotos, setWithPhotos] = useState(false);
  const [result, setResult] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    api.listPersons().then((l: any[]) => setPeople((l ?? []).map((p) => ({ id: p.id, name: p.name })))).catch(() => {});
    setResult('');
  }, [open]);
  useEffect(() => { if (open && currentPersonId) setPersonId(currentPersonId); }, [open, currentPersonId]);
  const chosen = personId || currentPersonId || people[0]?.id || '';
  const options = useMemo(() => people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>), [people]);

  const makeReport = async () => {
    setBusy(true);
    try {
      const r = await invoke('reports:generate', { type, personId: chosen, generations: Number(generations), hideLiving, includePrivate, numbering, scope: timelineScope, year, deceased });
      if (r?.success) toast.success(tr("Rapport enregistré : {0}", r.filePath));
      else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Rapport impossible"));
    } finally { setBusy(false); }
  };

  const doExport = async () => {
    setBusy(true); setResult('');
    try {
      const isJson = format === 'json';
      const r = await invoke('genealogy:export', {
        format: isJson ? 'json' : 'gedcom', version: format === 'gedcom7' ? 7 : 5, living: isJson ? 'keep' : living, photos: !isJson && withPhotos, includePrivate,
        ...(scope === 'branch' && !isJson ? { branch: { rootId: chosen, mode, generations: branchGens ? Number(branchGens) : null } } : {}),
      });
      if (r?.success) {
        const s = r.stats;
        setResult(s ? tr("{0} personne{1} exportée{2}{3}{4}{5}", s.people, s.people > 1 ? 's' : '', s.people > 1 ? 's' : '', s.hiddenLiving ? ` · ${s.hiddenLiving} vivante${s.hiddenLiving > 1 ? 's' : ''} exclue${s.hiddenLiving > 1 ? 's' : ''}` : '', s.maskedLiving ? tr(" · {0} vivante{1} masquée{2}", s.maskedLiving, s.maskedLiving > 1 ? 's' : '', s.maskedLiving > 1 ? 's' : '') : '', s.unknownStatus ? tr(" · ⚠ {0} sans date : statut vivant/décédé inconnu (exportée{1} telle{2} quelle{3})", s.unknownStatus, s.unknownStatus > 1 ? 's' : '', s.unknownStatus > 1 ? 's' : '', s.unknownStatus > 1 ? 's' : '') : '') : tr("Sauvegarde enregistrée"));
        if (s?.photos != null) setResult((t) => [t, s.photos ? tr("{0} photo(s) ou acte(s) copié(s) dans « {1} »", s.photos, s.photoFolder) : tr("aucune photo à joindre"), s.withheld ? tr("{0} non joint(s) : une personne vivante y figure", s.withheld) : '', s.lost ? tr("{0} fichier(s) introuvable(s) ou illisible(s)", s.lost) : ''].filter(Boolean).join(' · '));
        if (s?.maskedPrivate) setResult((t) => `${t} · ${tr("{0} {0|personne privée masquée|personnes privées masquées}", s.maskedPrivate)}`);
        toast.success(tr("Exporté : {0}", r.filePath));
      } else if (r && r.error !== 'Annulé') toast.error(r.error || tr("Échec de l'export"));
    } finally { setBusy(false); }
  };

  const needsGenerations = type === 'ascendants' || type === 'descendants' || type === 'pedigree';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={tab === 'chart' ? 'max-w-[min(1500px,96vw)] max-h-[94vh] overflow-y-auto grid-cols-[minmax(0,1fr)] lg:h-[94vh] lg:grid-rows-[auto_auto_auto_minmax(0,1fr)] lg:overflow-hidden' : `${tab === 'book' ? 'max-w-3xl' : 'max-w-xl'} max-h-[92vh] overflow-y-auto grid-cols-[minmax(0,1fr)]`}>
        <DialogHeader><DialogTitle>{tr("Exporter et imprimer")}</DialogTitle></DialogHeader>
        <DialogDescription>{tr("Des documents à lire ou à joindre à un courrier (PDF), et des fichiers pour changer de logiciel ou partager une branche.")}</DialogDescription>
        <div role="tablist" className="grid grid-cols-2 sm:grid-cols-4 gap-1 border border-border rounded-lg p-1">
          {([['chart', tr("Grands arbres")], ['report', tr("Rapports PDF")], ['book', tr("Livres")], ['export', tr("Exporter l'arbre")]] as const).map(([k, v]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="text-sm py-1.5 rounded-md" style={{ background: tab === k ? 'hsl(var(--muted))' : 'transparent', fontWeight: tab === k ? 600 : 400 }}>{v}</button>
          ))}
        </div>

        {tab === 'chart' ? <TreeChartForm personId={chosen} options={options} onPerson={setPersonId} /> : tab === 'book' ? (
          <div className="space-y-3">
            <div role="radiogroup" aria-label={tr("Quel livre ?")} className="grid sm:grid-cols-3 gap-2">
              {([['life', tr("Une vie"), tr("Une personne : sa frise en double page, puis ses moments avec leurs photos.")], ['generations', tr("Les générations"), tr("Une famille : son arbre en double page, puis un chapitre par génération.")], ['album', tr("L'album"), tr("De grandes photos, très peu de texte : une période, un album, un événement ou une branche.")]] as const).map(([k, name, what]) => (
                <button key={k} type="button" role="radio" aria-checked={bookKind === k} onClick={() => setBookKind(k)} className={`rounded-lg border p-3 text-left ${bookKind === k ? 'border-brand bg-muted/50' : 'border-border hover:bg-muted/30'}`}>
                  <span className="block text-sm font-semibold">{name}</span><span className="block text-xs text-muted-foreground mt-0.5">{what}</span>
                </button>
              ))}
            </div>
            {bookKind === 'life' ? <LifeBookForm personId={chosen} options={options} onPerson={setPersonId} /> : bookKind === 'album' ? <AlbumBookForm personId={chosen} options={options} onPerson={setPersonId} /> : <GenerationsBookForm personId={chosen} options={options} onPerson={setPersonId} />}
          </div>
        ) : tab === 'report' ? (
          <div className="space-y-3">
            <label className="text-xs space-y-1 block">{tr("Rapport")}
              <select className={selectClass} value={type} onChange={(e) => setType(e.target.value)} aria-label={tr("Type de rapport")}>
                <option value="pedigree">{tr("Arbre d'ascendance en graphique (A4 paysage)")}</option>
                <option value="ascendants">{tr("Liste d'ascendance (numéros Sosa)")}</option>
                <option value="descendants">{tr("Liste de descendance (numérotation d'Aboville ou Henry)")}</option>
                <option value="person">{tr("Fiche individuelle")}</option>
                <option value="biography">{tr("Biographie (texte rédigé à partir des données)")}</option>
                <option value="family">{tr("Fiche famille (couple et enfants)")}</option>
                <option value="timeline">{tr("Frise de la famille (A4 paysage)")}</option>
                <option value="relationships">{tr("Liens de parenté avec une personne")}</option>
                <option value="birthdays">{tr("Calendrier des anniversaires")}</option>
              </select>
            </label>
            {type !== 'birthdays' && <label className="text-xs space-y-1 block">{tr("Personne")}
              <select className={selectClass} value={chosen} onChange={(e) => setPersonId(e.target.value)} aria-label={tr("Personne du rapport")}>{options}</select>
            </label>}
            {type === 'timeline' && (
              <label className="text-xs space-y-1 block">{tr("Qui figure sur la frise ?")}
                <select className={selectClass} value={timelineScope} onChange={(e) => setTimelineScope(e.target.value)} aria-label={tr("Qui figure sur la frise ?")}>
                  <option value="both">{tr("Ses ancêtres et ses descendants")}</option><option value="ancestors">{tr("Ses ancêtres")}</option><option value="descendants">{tr("Ses descendants")}</option><option value="all">{tr("Tout l'arbre")}</option>
                </select>
              </label>
            )}
            {type === 'birthdays' && (
              <label className="text-xs space-y-1 block">{tr("Année")}
                <select className={selectClass} value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={tr("Année du calendrier")}>{[0, 1, 2].map((n) => new Date().getFullYear() + n).map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </label>
            )}
            {needsGenerations && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs space-y-1 block">{tr("Générations")}
                  <select className={selectClass} value={generations} onChange={(e) => setGenerations(e.target.value)} aria-label={tr("Nombre de générations")}>{(type === 'pedigree' ? [2, 3, 4, 5] : [2, 3, 4, 5, 6, 8, 10, 12]).map((n) => <option key={n} value={n}>{n}</option>)}</select>
                </label>
                {type === 'descendants' && (
                  <label className="text-xs space-y-1 block">{tr("Numérotation")}
                    <select className={selectClass} value={numbering} onChange={(e) => setNumbering(e.target.value)} aria-label={tr("Numérotation")}>
                      <option value="aboville">{tr("d'Aboville (1.2.1)")}</option><option value="henry">{tr("Henry (121)")}</option>
                    </select>
                  </label>
                )}
              </div>
            )}
            {type === 'birthdays'
              ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} />{tr("Ajouter les personnes décédées")}</label>
              : <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Masquer les personnes vivantes (nom, dates, métier)")}</label>}
            {privateOption}
            <div className="flex justify-end"><Button onClick={makeReport} disabled={busy || (!chosen && type !== 'birthdays')} className="gap-1.5"><FileText size={14} />{busy ? tr("Création…") : tr("Créer le PDF")}</Button></div>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="text-xs space-y-1 block">{tr("Format")}
              <select className={selectClass} value={format} onChange={(e) => setFormat(e.target.value)} aria-label={tr("Format d'export")}>
                <option value="gedcom5">{tr("GEDCOM 5.5.1 : le plus largement lu (Geneanet, Heredis, Gramps…)")}</option>
                <option value="gedcom7">{tr("GEDCOM 7.0 : plus récent, moins de logiciels le lisent encore")}</option>
                <option value="json">{tr("Sauvegarde complète PhotoWave (JSON)")}</option>
              </select>
            </label>
            {format !== 'json' && (
              <>
                <label className="text-xs space-y-1 block">{tr("Portée")}
                  <select className={selectClass} value={scope} onChange={(e) => setScope(e.target.value)} aria-label={tr("Portée de l'export")}>
                    <option value="all">{tr("Tout l'arbre")}</option><option value="branch">{tr("Une branche seulement")}</option>
                  </select>
                </label>
                {scope === 'branch' && (
                  <div className="grid grid-cols-[1.4fr_1fr_.8fr] gap-2">
                    <label className="text-xs space-y-1 block">{tr("À partir de")}
                      <select className={selectClass} value={chosen} onChange={(e) => setPersonId(e.target.value)} aria-label={tr("Personne de départ de la branche")}>{options}</select>
                    </label>
                    <label className="text-xs space-y-1 block">{tr("Quelle branche")}
                      <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value)} aria-label={tr("Branche")}>
                        <option value="ancestors">{tr("Ses ancêtres")}</option><option value="descendants">{tr("Ses descendants")}</option><option value="both">{tr("Les deux")}</option>
                      </select>
                    </label>
                    <label className="text-xs space-y-1 block">{tr("Générations")}
                      <select className={selectClass} value={branchGens} onChange={(e) => setBranchGens(e.target.value)} aria-label={tr("Générations de la branche")}>
                        <option value="">{tr("Toutes")}</option>{[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                <label className="text-xs space-y-1 block">{tr("Personnes vivantes")}
                  <select className={selectClass} value={living} onChange={(e) => setLiving(e.target.value)} aria-label={tr("Personnes vivantes")}>
                    <option value="keep">{tr("Les garder")}</option>
                    <option value="mask">{tr("Les masquer (« Privé », rien d'autre, familles conservées)")}</option>
                    <option value="hide">{tr("Les exclure du fichier")}</option>
                  </select>
                </label>
                <p className="text-[11px] text-muted-foreground">{tr("Une personne est « vivante » si elle est déclarée telle, ou née depuis moins de 110 ans sans date de décès.")}</p>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} />
                  <span>{tr("Joindre les photos et les actes")}<span className="block text-[11px] text-muted-foreground">{tr("Des copies sont placées dans un dossier à côté du fichier : gardez les deux ensemble. Si vous masquez ou excluez les personnes vivantes, les photos où l'une d'elles est identifiée ne sont pas jointes ; une personne que vous n'avez pas nommée peut rester visible.")}</span></span></label>
                {privateOption}
              </>
            )}
            {result && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{result}</p>}
            <div className="flex justify-end"><Button onClick={doExport} disabled={busy || (scope === 'branch' && format !== 'json' && !chosen)} className="gap-1.5"><FileDown size={14} />{busy ? tr("Export…") : tr("Exporter")}</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
