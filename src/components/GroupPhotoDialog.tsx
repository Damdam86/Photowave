// Photo avec les noms : un numéro près de chaque visage et la liste des noms dessous. À imprimer (PDF) ou à envoyer (image).
import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, ImageDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const field = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
interface Preview { svg: string; count: { faces: number; named: number; unknown: number; dated: boolean; secret: boolean }; defaults: { title: string } }

export function GroupPhotoDialog({ file, onClose }: { file: { id: number; name: string } | null; onClose: () => void }) {
  const [title, setTitle] = useState<string | null>(null);        // null : pas encore touché, le commentaire de la photo sert de titre
  const [paper, setPaper] = useState('a4');
  const [after, setAfter] = useState('age');
  const [blanks, setBlanks] = useState(true);
  const [hideLiving, setHideLiving] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const id = file?.id ?? null;
  useEffect(() => { setTitle(null); setPreview(null); setError(''); setIncludePrivate(false); }, [id]);
  const choices = { fileId: id, title, paper, after, blanks, hideLiving, includePrivate }, key = JSON.stringify(choices);
  useEffect(() => {
    if (id == null) return;
    let off = false;
    const t = setTimeout(() => {
      invoke('group:preview', JSON.parse(key)).then((r) => { if (off) return; if (r?.success) { setPreview(r); setError(''); } else { setPreview(null); setError(r?.error || tr("Aperçu impossible")); } })
        .catch((e) => { if (!off) setError(String(e?.message ?? e)); });
    }, 200);
    return () => { off = true; clearTimeout(t); };
  }, [id, key]);
  const src = useMemo(() => (preview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : ''), [preview]);
  const save = async (as: 'pdf' | 'jpg') => {
    setBusy(as);
    try {
      const r = await invoke('group:save', { ...choices, as });
      if (r?.success) toast.success(tr("Photo avec les noms enregistrée : {0}", r.filePath)); else if (r?.error !== 'Annulé') toast.error(r?.error || tr("Enregistrement impossible"));
    } finally { setBusy(''); }
  };
  const c = preview?.count;
  return (
    <Dialog open={!!file} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[94vh] overflow-hidden p-0">
        <div className="grid md:grid-cols-[1fr_290px] h-[86vh]">
          <div className="flex min-h-0 min-w-0 items-center justify-center bg-muted/60 p-5">
            {src ? <img src={src} alt={tr("Aperçu de la feuille")} className="max-h-full max-w-full shadow-lg" /> : <p className="text-sm text-muted-foreground" role={error ? 'alert' : undefined}>{error || tr("Chargement…")}</p>}
          </div>
          <div className="flex min-h-0 flex-col border-l border-border">
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="space-y-1"><DialogTitle className="text-base">{tr("Photo avec les noms")}</DialogTitle>
                <DialogDescription className="text-xs">{tr("Un numéro près de chaque visage, et qui est qui dessous.")}</DialogDescription></div>
              {c && c.faces === 0 && <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs" role="note">{tr("Aucun visage n'est repéré sur cette photo. Fermez cette fenêtre et utilisez « Tagger » pour encadrer chaque personne.")}</p>}
              {c && c.unknown > 0 && <p className="text-xs text-muted-foreground">{tr("{0} {0|visage|visages} sans nom : une ligne vide est laissée pour l'écrire à la main, pratique pour interroger la famille.", c.unknown)}</p>}
              <label className="block space-y-1 text-xs">{tr("Titre")}<input className={field} maxLength={120} value={title ?? preview?.defaults.title ?? ''} placeholder={tr("Mariage de Rose et Marc, 1952")} onChange={(e) => setTitle(e.target.value)} /></label>
              <label className="block space-y-1 text-xs">{tr("Papier")}<select className={field} value={paper} onChange={(e) => setPaper(e.target.value)}><option value="a4">A4</option><option value="a3">A3</option></select></label>
              <label className="block space-y-1 text-xs">{tr("Après le nom")}<select className={field} value={after} onChange={(e) => setAfter(e.target.value)}>
                <option value="age">{tr("L'âge sur la photo")}</option><option value="years">{tr("Les années de naissance et de décès")}</option><option value="none">{tr("Rien")}</option></select>
                {after === 'age' && c && !c.dated && <span className="block text-muted-foreground">{tr("Cette photo n'a pas de date sûre : datez-la pour afficher les âges.")}</span>}</label>
              <div className="space-y-2 text-sm">
                {!!c?.faces && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={blanks} onChange={(e) => setBlanks(e.target.checked)} />{tr("Lignes à compléter pour les inconnus")}</label>}
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={hideLiving} onChange={(e) => setHideLiving(e.target.checked)} />{tr("Ne pas nommer les personnes vivantes")}</label>
                {c?.secret && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} />{tr("Inclure ce qui est privé")}</label>}
              </div>
            </div>
            <div className="space-y-2 border-t border-border p-4">
              <Button className="w-full gap-1.5" disabled={!preview || !!busy} onClick={() => save('pdf')}><FileDown size={14} />{busy === 'pdf' ? tr("Création…") : tr("PDF à imprimer")}</Button>
              <Button variant="outline" className="w-full gap-1.5" disabled={!preview || !!busy} onClick={() => save('jpg')}><ImageDown size={14} />{busy === 'jpg' ? tr("Création…") : tr("Image à envoyer")}</Button>
              <p className="text-[11px] text-muted-foreground">{tr("Votre photo n'est pas modifiée.")}</p>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
