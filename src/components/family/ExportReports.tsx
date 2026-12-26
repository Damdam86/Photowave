// « Exporter et imprimer » : rapports PDF (fiche, famille, ascendance, descendance) et export de l'arbre (GEDCOM, branche, vivants).

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, FileDown, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

interface Props { open: boolean; onOpenChange: (o: boolean) => void; currentPersonId: string | null }

export function ExportReports({ open, onOpenChange, currentPersonId }: Props) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<'report' | 'book' | 'export'>('report');
  // livre de famille
  const [bookMode, setBookMode] = useState('ascendants');
  const [bookGens, setBookGens] = useState('4');
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookPhotos, setBookPhotos] = useState(true);
  const [bookHide, setBookHide] = useState(false);
  const [bookFormat, setBookFormat] = useState<'pdf' | 'docx'>('pdf');
  const [bookInfo, setBookInfo] = useState('');
  // rapport
  const [type, setType] = useState('pedigree');
  const [personId, setPersonId] = useState('');
  const [generations, setGenerations] = useState('5');
  const [numbering, setNumbering] = useState('aboville');
  const [hideLiving, setHideLiving] = useState(false);
  const [busy, setBusy] = useState(false);
  // export
  const [format, setFormat] = useState('gedcom5');
  const [scope, setScope] = useState('all');
  const [mode, setMode] = useState('ancestors');
  const [branchGens, setBranchGens] = useState('');
  const [living, setLiving] = useState('keep');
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
      const r = await invoke('reports:generate', { type, personId: chosen, generations: Number(generations), hideLiving, numbering });
      if (r?.success) toast.success(`Rapport enregistré : ${r.filePath}`);
      else if (r && r.error !== 'Annulé') toast.error(r.error || 'Rapport impossible');
    } finally { setBusy(false); }
  };

  const makeBook = async () => {
    setBusy(true); setBookInfo('');
    try {
      const r = await invoke('book:generate', { personId: chosen, mode: bookMode, generations: Number(bookGens), title: bookTitle, author: bookAuthor, photos: bookPhotos, hideLiving: bookHide, format: bookFormat });
      if (r?.success) {
        const s = r.stats;
        setBookInfo(`${s.people} personne${s.people > 1 ? 's' : ''}, ${s.generations} génération${s.generations > 1 ? 's' : ''}${s.photos ? `, ${s.photos} photo${s.photos > 1 ? 's' : ''}` : ''} · ${(r.bytes / 1048576).toFixed(1)} Mo${s.truncated ? ' · limité à 800 personnes' : ''}`);
        toast.success(`Livre enregistré : ${r.filePath}`);
      } else if (r && r.error !== 'Annulé') toast.error(r.error || 'Livre impossible');
    } finally { setBusy(false); }
  };

  const doExport = async () => {
    setBusy(true); setResult('');
    try {
      const isJson = format === 'json';
      const r = await invoke('genealogy:export', {
        format: isJson ? 'json' : 'gedcom', version: format === 'gedcom7' ? 7 : 5, living: isJson ? 'keep' : living,
        ...(scope === 'branch' && !isJson ? { branch: { rootId: chosen, mode, generations: branchGens ? Number(branchGens) : null } } : {}),
      });
      if (r?.success) {
        const s = r.stats;
        setResult(s ? `${s.people} personne${s.people > 1 ? 's' : ''} exportée${s.people > 1 ? 's' : ''}${s.hiddenLiving ? ` · ${s.hiddenLiving} vivante${s.hiddenLiving > 1 ? 's' : ''} exclue${s.hiddenLiving > 1 ? 's' : ''}` : ''}${s.maskedLiving ? ` · ${s.maskedLiving} vivante${s.maskedLiving > 1 ? 's' : ''} masquée${s.maskedLiving > 1 ? 's' : ''}` : ''}${s.unknownStatus ? ` · ⚠ ${s.unknownStatus} sans date : statut vivant/décédé inconnu (exportée${s.unknownStatus > 1 ? 's' : ''} telle${s.unknownStatus > 1 ? 's' : ''} quelle${s.unknownStatus > 1 ? 's' : ''})` : ''}` : 'Sauvegarde enregistrée');
        toast.success(`Exporté : ${r.filePath}`);
      } else if (r && r.error !== 'Annulé') toast.error(r.error || "Échec de l'export");
    } finally { setBusy(false); }
  };

  const needsGenerations = type === 'ascendants' || type === 'descendants' || type === 'pedigree';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Exporter et imprimer</DialogTitle></DialogHeader>
        <DialogDescription>Des documents à lire ou à joindre à un courrier (PDF), et des fichiers pour changer de logiciel ou partager une branche.</DialogDescription>
        <div role="tablist" className="grid grid-cols-3 gap-1 border border-border rounded-lg p-1">
          {([['report', 'Rapports PDF'], ['book', 'Livre de famille'], ['export', "Exporter l'arbre"]] as const).map(([k, v]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="text-sm py-1.5 rounded-md" style={{ background: tab === k ? 'hsl(var(--muted))' : 'transparent', fontWeight: tab === k ? 600 : 400 }}>{v}</button>
          ))}
        </div>

        {tab === 'book' ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Un vrai livre à lire, à offrir ou à faire imprimer : couverture, sommaire, un chapitre par génération avec pour chaque personne son portrait, son état civil, son récit, ses sources et ses photos, puis l'index des noms. Le texte est rédigé à partir des seules informations de votre arbre.</p>
            <label className="text-xs space-y-1 block">Type de livre
              <select className={selectClass} value={bookMode} onChange={(e) => setBookMode(e.target.value)} aria-label="Type de livre">
                <option value="ascendants">Ascendance : les ancêtres d'une personne (numéros Sosa)</option>
                <option value="descendants">Descendance : les descendants d'une personne (numéros d'Aboville)</option>
              </select>
            </label>
            <div className="grid grid-cols-[1.6fr_.8fr] gap-2">
              <label className="text-xs space-y-1 block">Personne de départ
                <select className={selectClass} value={chosen} onChange={(e) => setPersonId(e.target.value)} aria-label="Personne de départ du livre">{options}</select>
              </label>
              <label className="text-xs space-y-1 block">Générations
                <select className={selectClass} value={bookGens} onChange={(e) => setBookGens(e.target.value)} aria-label="Générations du livre">{[2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </label>
            </div>
            <label className="text-xs space-y-1 block">Titre (facultatif)
              <input className={selectClass} value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} maxLength={120} placeholder="Livre de famille de …" aria-label="Titre du livre" />
            </label>
            <label className="text-xs space-y-1 block">Auteur (facultatif)
              <input className={selectClass} value={bookAuthor} onChange={(e) => setBookAuthor(e.target.value)} maxLength={120} placeholder="Votre nom" aria-label="Auteur du livre" />
            </label>
            <label className="text-xs space-y-1 block">Format
              <select className={selectClass} value={bookFormat} onChange={(e) => setBookFormat(e.target.value === 'docx' ? 'docx' : 'pdf')} aria-label="Format du livre">
                <option value="pdf">PDF : prêt à lire ou à imprimer</option>
                <option value="docx">Word (.docx) : à modifier, compléter ou mettre en page à votre façon</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bookPhotos} onChange={(e) => setBookPhotos(e.target.checked)} />Inclure les portraits et les photos (jusqu'à 3 par personne)</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bookHide} onChange={(e) => setBookHide(e.target.checked)} />Masquer les personnes vivantes (à cocher si vous partagez le livre)</label>
            {bookInfo && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{bookInfo}</p>}
            <p className="text-[11px] text-muted-foreground">La création peut prendre une à deux minutes pour un grand arbre avec photos. Le PDF a des signets (un par titre) pour s'y déplacer ; le fichier Word garde les titres structurés (volet de navigation).</p>
            <div className="flex justify-end"><Button onClick={makeBook} disabled={busy || !chosen} className="gap-1.5"><BookOpen size={14} />{busy ? 'Création du livre…' : `Créer le livre (${bookFormat === 'docx' ? 'Word' : 'PDF'})`}</Button></div>
          </div>
        ) : tab === 'report' ? (
          <div className="space-y-3">
            <label className="text-xs space-y-1 block">Rapport
              <select className={selectClass} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type de rapport">
                <option value="pedigree">Arbre d'ascendance en graphique (A4 paysage)</option>
                <option value="ascendants">Liste d'ascendance (numéros Sosa)</option>
                <option value="descendants">Liste de descendance (numérotation d'Aboville ou Henry)</option>
                <option value="person">Fiche individuelle</option>
                <option value="biography">Biographie (texte rédigé à partir des données)</option>
                <option value="family">Fiche famille (couple et enfants)</option>
              </select>
            </label>
            <label className="text-xs space-y-1 block">Personne
              <select className={selectClass} value={chosen} onChange={(e) => setPersonId(e.target.value)} aria-label="Personne du rapport">{options}</select>
            </label>
            {needsGenerations && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs space-y-1 block">Générations
                  <select className={selectClass} value={generations} onChange={(e) => setGenerations(e.target.value)} aria-label="Nombre de générations">{(type === 'pedigree' ? [2, 3, 4, 5] : [2, 3, 4, 5, 6, 8, 10, 12]).map((n) => <option key={n} value={n}>{n}</option>)}</select>
                </label>
                {type === 'descendants' && (
                  <label className="text-xs space-y-1 block">Numérotation
                    <select className={selectClass} value={numbering} onChange={(e) => setNumbering(e.target.value)} aria-label="Numérotation">
                      <option value="aboville">d'Aboville (1.2.1)</option><option value="henry">Henry (121)</option>
                    </select>
                  </label>
                )}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />Masquer les personnes vivantes (nom, dates, métier)</label>
            <div className="flex justify-end"><Button onClick={makeReport} disabled={busy || !chosen} className="gap-1.5"><FileText size={14} />{busy ? 'Création…' : 'Créer le PDF'}</Button></div>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="text-xs space-y-1 block">Format
              <select className={selectClass} value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format d'export">
                <option value="gedcom5">GEDCOM 5.5.1 : le plus largement lu (Geneanet, Heredis, Gramps…)</option>
                <option value="gedcom7">GEDCOM 7.0 : plus récent, moins de logiciels le lisent encore</option>
                <option value="json">Sauvegarde complète PhotoWave (JSON)</option>
              </select>
            </label>
            {format !== 'json' && (
              <>
                <label className="text-xs space-y-1 block">Portée
                  <select className={selectClass} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Portée de l'export">
                    <option value="all">Tout l'arbre</option><option value="branch">Une branche seulement</option>
                  </select>
                </label>
                {scope === 'branch' && (
                  <div className="grid grid-cols-[1.4fr_1fr_.8fr] gap-2">
                    <label className="text-xs space-y-1 block">À partir de
                      <select className={selectClass} value={chosen} onChange={(e) => setPersonId(e.target.value)} aria-label="Personne de départ de la branche">{options}</select>
                    </label>
                    <label className="text-xs space-y-1 block">Quelle branche
                      <select className={selectClass} value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Branche">
                        <option value="ancestors">Ses ancêtres</option><option value="descendants">Ses descendants</option><option value="both">Les deux</option>
                      </select>
                    </label>
                    <label className="text-xs space-y-1 block">Générations
                      <select className={selectClass} value={branchGens} onChange={(e) => setBranchGens(e.target.value)} aria-label="Générations de la branche">
                        <option value="">Toutes</option>{[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                <label className="text-xs space-y-1 block">Personnes vivantes
                  <select className={selectClass} value={living} onChange={(e) => setLiving(e.target.value)} aria-label="Personnes vivantes">
                    <option value="keep">Les garder</option>
                    <option value="mask">Les masquer (« Privé », rien d'autre, familles conservées)</option>
                    <option value="hide">Les exclure du fichier</option>
                  </select>
                </label>
                <p className="text-[11px] text-muted-foreground">Une personne est « vivante » si elle est déclarée telle, ou née depuis moins de 110 ans sans date de décès. Les photos et médias ne sont pas inclus dans un GEDCOM.</p>
              </>
            )}
            {result && <p className="text-sm rounded-md bg-muted/50 px-3 py-2" role="status">{result}</p>}
            <div className="flex justify-end"><Button onClick={doExport} disabled={busy || (scope === 'branch' && format !== 'json' && !chosen)} className="gap-1.5"><FileDown size={14} />{busy ? 'Export…' : 'Exporter'}</Button></div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
