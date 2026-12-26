// « Chercher ailleurs » : ouvre, dans le navigateur, la recherche de la personne sur Geneanet, FamilySearch, etc.
// Rien n'est envoyé avant votre clic ; pour une personne peut-être vivante, on demande confirmation.

import React, { useEffect, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Link { id: string; label: string; group: string; url: string }

export function SearchLinks({ personId, name }: { personId: string; name: string }) {
  const [links, setLinks] = useState<Link[]>([]);
  const [living, setLiving] = useState(false);
  const [pending, setPending] = useState<Link | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPending(null);
    invoke('search:links', personId).then((r) => { if (!cancelled && r?.success) { setLinks(r.links); setLiving(r.living); } }).catch(() => {});
    return () => { cancelled = true; };
  }, [personId]);

  const open = async (l: Link) => {
    const r = await invoke('search:open', l.url);
    if (!r?.success) toast.error(r?.error || 'Ouverture impossible');
    setPending(null);
  };
  const click = (l: Link) => { if (living) setPending(l); else open(l); };
  if (links.length === 0) return null;
  const groups = [...new Set(links.map((l) => l.group))];

  return (
    <div style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 }}>
      <div className="flex items-center gap-2 mb-2"><Search size={13} className="text-brand" /><span className="eyebrow">Chercher {name.split(' ')[0]} ailleurs</span></div>
      {groups.map((g) => (
        <div key={g} className="mb-2">
          <div className="text-[11px] text-muted-foreground mb-1">{g}</div>
          <div className="flex flex-wrap gap-1.5">
            {links.filter((l) => l.group === g).map((l) => (
              <button key={l.id} type="button" onClick={() => click(l)} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border border-border hover:bg-muted" aria-label={`Chercher ${name} sur ${l.label}`}>
                {l.label}<ExternalLink size={10} className="text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>
      ))}
      {pending ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs space-y-2" role="alertdialog" aria-label="Confirmation">
          <p><strong>{name}</strong> est peut-être vivant(e). Son nom sera envoyé à <strong>{pending.label}</strong> pour la recherche. Continuer ?</p>
          <div className="flex gap-2 justify-end"><Button size="sm" variant="ghost" onClick={() => setPending(null)}>Annuler</Button><Button size="sm" onClick={() => open(pending)}>Ouvrir {pending.label}</Button></div>
        </div>
      ) : <p className="text-[11px] text-muted-foreground">S'ouvre dans votre navigateur. Le nom est envoyé au site choisi, seulement quand vous cliquez.</p>}
    </div>
  );
}
