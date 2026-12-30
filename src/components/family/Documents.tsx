// Documents joints (acte numérisé, PDF, scan, enregistrement…) à une personne, un événement, une union ou une source.
// Le fichier reste où il est : PhotoWave retient son emplacement. Retirer la pièce jointe ne supprime jamais le fichier.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AiActReader } from './AiActReader';
import { pdfPage } from '@/lib/pdf';
import { DocumentDialog } from './DocumentDialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Doc { id: string; label: string; ext: string; size: number; isImage: boolean; missing: boolean; actFileId: number | null }
const fmtSize = (n: number) => (n > 1048576 ? tr("{0} Mo", (n / 1048576).toFixed(1)) : tr("{0} Ko", Math.max(1, Math.round(n / 1024))));

function Thumb({ id, pdf }: { id: string; pdf: boolean }) {
  const [src, setSrc] = useState('');
  useEffect(() => { if (!id) return; let off = false; if (pdf) { pdfPage({ document: id }, 1, 160).then((p) => { if (!off && p) setSrc(`data:image/jpeg;base64,${p.jpeg}`); }).catch(() => {}); return () => { off = true; }; } invoke('documents:thumb', id).then((r) => { if (!off && r?.success) setSrc(`data:image/png;base64,${r.png}`); }).catch(() => {}); return () => { off = true; }; }, [id, pdf]);
  return src ? <img src={src} alt="" className="h-10 w-10 object-cover rounded" /> : <FileText size={18} className="text-muted-foreground" />;
}

export function Documents({ targetType, targetId, count, onChanged, title = tr("Documents joints"), defaultOpen = false }: { defaultOpen?: boolean; targetType: 'person' | 'event' | 'union' | 'source'; targetId: string; count?: number; onChanged?: () => void; title?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [viewing, setViewing] = useState<Doc | null>(null);
  const [reading, setReading] = useState<Doc | null>(null);
  const load = useCallback(async () => { const r = await invoke('documents:list', { type: targetType, id: targetId }); setDocs(r?.documents ?? []); }, [targetType, targetId]);
  useEffect(() => { if (open) load().catch(() => {}); }, [open, load]);

  const attach = async () => {
    const r = await invoke('documents:add', { type: targetType, id: targetId });
    if (!r?.success) { if (r?.error && r.error !== 'Annulé') toast.error(r.error); return; }
    if (r.refused?.length) toast.warning(tr("{0} fichier{1} non joint{2} : {3}", r.refused.length, r.refused.length > 1 ? 's' : '', r.refused.length > 1 ? 's' : '', r.refused[0].reason));
    if (r.added?.length) toast.success(tr("{0} document{1} joint{2}", r.added.length, r.added.length > 1 ? 's' : '', r.added.length > 1 ? 's' : ''));
    setOpen(true); await load(); onChanged?.();
  };
  const openDoc = async (d: Doc) => { const r = await invoke('documents:open', d.id); if (!r?.success) toast.error(r?.error || tr("Ouverture impossible")); };
  const remove = async (d: Doc) => { await invoke('documents:remove', d.id); await load(); onChanged?.(); };
  const n = open ? docs.length : count ?? 0;

  return (
    <div className="mt-1">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <Paperclip size={11} />{title}{n > 0 ? ` (${n})` : ''}
        </button>
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={attach} aria-label={tr("{0} : joindre un fichier", title)}>{tr("Joindre…")}</Button>
      </div>
      {open && (
        <ul className="mt-1 space-y-1">
          {docs.length === 0 && <li className="text-xs text-muted-foreground">{tr("Aucun document.")}</li>}
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-sm">
              <Thumb id={!d.missing && (d.isImage || d.ext === 'pdf') ? d.id : ''} pdf={d.ext === 'pdf'} />
              <button type="button" disabled={d.missing} onClick={() => (d.isImage || d.ext === 'pdf' ? setViewing(d) : void openDoc(d))} className="hover:text-brand text-left truncate disabled:opacity-60" title={d.missing ? tr("Fichier déplacé ou supprimé") : d.isImage || d.ext === 'pdf' ? tr("Lire le document") : tr("Ouvrir avec le programme par défaut")}>{d.label}</button>
              <span className="text-xs text-muted-foreground">{d.missing ? tr("introuvable") : fmtSize(d.size)}</span>
              {d.isImage && !d.missing && (
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs ml-auto" title={tr("Lire l'acte avec l'IA (facultatif, avec votre propre clé)")} aria-label={tr("Lire {0} avec l'IA", d.label)} onClick={() => setReading(d)}>{tr("Lire (IA)")}</Button>
              )}
              <Button size="sm" variant="ghost" className={`h-6 w-6 p-0 ${d.isImage && !d.missing ? '' : 'ml-auto'}`} aria-label={tr("Retirer {0} (le fichier est conservé)", d.label)} onClick={() => remove(d)}><Trash2 size={12} /></Button>
            </li>
          ))}
        </ul>
      )}
      {viewing && <DocumentDialog doc={viewing} onClose={() => setViewing(null)} onExternal={() => openDoc(viewing)} onChanged={() => { load().catch(() => {}); onChanged?.(); }} />}
      {reading && <AiActReader documentId={reading.id} label={reading.label} onClose={() => setReading(null)} />}
    </div>
  );
}
