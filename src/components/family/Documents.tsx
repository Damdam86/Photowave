// Documents joints (acte numérisé, PDF, scan, enregistrement…) à une personne, un événement, une union ou une source.
// Le fichier reste où il est : PhotoWave retient son emplacement. Retirer la pièce jointe ne supprime jamais le fichier.

import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AiActReader } from './AiActReader';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Doc { id: string; label: string; ext: string; size: number; isImage: boolean; missing: boolean }
const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);

function Thumb({ id }: { id: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { if (!id) return; let off = false; invoke('documents:thumb', id).then((r) => { if (!off && r?.success) setSrc(`data:image/png;base64,${r.png}`); }).catch(() => {}); return () => { off = true; }; }, [id]);
  return src ? <img src={src} alt="" className="h-10 w-10 object-cover rounded" /> : <FileText size={18} className="text-muted-foreground" />;
}

export function Documents({ targetType, targetId, count, onChanged, title = 'Documents joints' }: { targetType: 'person' | 'event' | 'union' | 'source'; targetId: string; count?: number; onChanged?: () => void; title?: string }) {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [reading, setReading] = useState<Doc | null>(null);
  const load = useCallback(async () => { const r = await invoke('documents:list', { type: targetType, id: targetId }); setDocs(r?.documents ?? []); }, [targetType, targetId]);
  useEffect(() => { if (open) load().catch(() => {}); }, [open, load]);

  const attach = async () => {
    const r = await invoke('documents:add', { type: targetType, id: targetId });
    if (!r?.success) { if (r?.error && r.error !== 'Annulé') toast.error(r.error); return; }
    if (r.refused?.length) toast.warning(`${r.refused.length} fichier${r.refused.length > 1 ? 's' : ''} non joint${r.refused.length > 1 ? 's' : ''} : ${r.refused[0].reason}`);
    if (r.added?.length) toast.success(`${r.added.length} document${r.added.length > 1 ? 's' : ''} joint${r.added.length > 1 ? 's' : ''}`);
    setOpen(true); await load(); onChanged?.();
  };
  const openDoc = async (d: Doc) => { const r = await invoke('documents:open', d.id); if (!r?.success) toast.error(r?.error || 'Ouverture impossible'); };
  const remove = async (d: Doc) => { await invoke('documents:remove', d.id); await load(); onChanged?.(); };
  const n = open ? docs.length : count ?? 0;

  return (
    <div className="mt-1">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <Paperclip size={11} />{title}{n > 0 ? ` (${n})` : ''}
        </button>
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={attach} aria-label={`${title} : joindre un fichier`}>Joindre…</Button>
      </div>
      {open && (
        <ul className="mt-1 space-y-1">
          {docs.length === 0 && <li className="text-xs text-muted-foreground">Aucun document.</li>}
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-2 text-sm">
              <Thumb id={d.isImage ? d.id : ''} />
              <button type="button" disabled={d.missing} onClick={() => openDoc(d)} className="hover:text-brand text-left truncate disabled:opacity-60" title={d.missing ? 'Fichier déplacé ou supprimé' : 'Ouvrir avec le programme par défaut'}>{d.label}</button>
              <span className="text-xs text-muted-foreground">{d.missing ? 'introuvable' : fmtSize(d.size)}</span>
              {d.isImage && !d.missing && (
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs ml-auto" title="Lire l'acte avec l'IA (facultatif, avec votre propre clé)" aria-label={`Lire ${d.label} avec l'IA`} onClick={() => setReading(d)}>Lire (IA)</Button>
              )}
              <Button size="sm" variant="ghost" className={`h-6 w-6 p-0 ${d.isImage && !d.missing ? '' : 'ml-auto'}`} aria-label={`Retirer ${d.label} (le fichier est conservé)`} onClick={() => remove(d)}><Trash2 size={12} /></Button>
            </li>
          ))}
        </ul>
      )}
      {reading && <AiActReader documentId={reading.id} label={reading.label} onClose={() => setReading(null)} />}
    </div>
  );
}
