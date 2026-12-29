// « Où chercher l'acte ? » : les actes qui manquent sur une fiche, et la liste de tout l'arbre par département.
// Un clic ouvre la page d'accueil des archives ; aucun nom n'est envoyé.
import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardPlus, ExternalLink, Landmark } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
type Kind = 'birth' | 'marriage' | 'death';
type Status = 'online' | 'partial' | 'recent' | 'old' | 'none' | 'abroad' | 'unknown';
interface Link { id: string; label: string }
interface Item { key: string; kind: Kind; date: string | null; place: string | null; status: Status; advice: string; notes: string[]; links: Link[]; maybe: boolean; partner?: string }
interface Department { code: string; name: string; link: Link | null; items: { key: string; kind: Kind; status: Status; date: string | null; place: string | null; personId: string; name: string }[] }

const kindLabel = (k: Kind) => (k === 'birth' ? tr("Acte de naissance") : k === 'marriage' ? tr("Acte de mariage") : tr("Acte de décès"));
const statusLabel = (s: Status) => ({ online: tr("Sans doute en ligne"), partial: tr("Peut-être en ligne"), recent: tr("Récent"), old: tr("Rare"), none: tr("Trop ancien"), abroad: tr("Hors de France"), unknown: tr("À préciser") })[s];
const STATUS_STYLE: Record<Status, string> = {
  online: 'border-green-600/40 text-green-600 dark:text-green-400', partial: 'border-amber-500/40 text-amber-600 dark:text-amber-400', old: 'border-amber-500/40 text-amber-600 dark:text-amber-400',
  recent: 'border-border text-muted-foreground', none: 'border-border text-muted-foreground', abroad: 'border-border text-muted-foreground', unknown: 'border-border text-muted-foreground',
};
const Status = ({ s }: { s: Status }) => <span className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] ${STATUS_STYLE[s]}`}>{statusLabel(s)}</span>;

const openSite = async (l: Link) => { const r = await invoke('archives:open', l.id); if (!r?.success) toast.error(r?.error || tr("Ouverture impossible")); };
const SiteButton = ({ link }: { link: Link }) => (
  <button type="button" onClick={() => openSite(link)} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted">{link.label}<ExternalLink size={10} className="text-muted-foreground" /></button>
);

export function ActsToFind({ personId, refreshKey }: { personId: string; refreshKey?: unknown }) {
  const [data, setData] = useState<{ items: Item[]; extras: string[] } | null>(null);
  const [noted, setNoted] = useState<string[]>([]);
  useEffect(() => {
    let off = false;
    invoke('archives:person', personId).then((r) => { if (!off) setData(r?.success ? r : null); }).catch(() => { if (!off) setData(null); });
    return () => { off = true; };
  }, [personId, refreshKey]);
  useEffect(() => setNoted([]), [personId]);
  if (!data || (data.items.length === 0 && data.extras.length === 0)) return null;

  const note = async (i: Item) => {
    const text = [`${kindLabel(i.kind)}${i.partner ? ` (${i.partner})` : ''}`, i.date, i.place].filter(Boolean).join(', ');
    const r = await invoke('research:add', { personId, text });
    if (r?.success) { setNoted((n) => [...n, i.key]); toast.success(tr("Ajouté au journal des recherches")); } else toast.error(r?.error || tr("Enregistrement impossible"));
  };
  return (
    <section style={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, padding: 16 }} aria-label={tr("Où chercher l'acte ?")}>
      <div className="mb-2 flex items-center gap-2"><Landmark size={13} className="text-brand" /><span className="eyebrow">{tr("Où chercher l'acte ?")}</span></div>
      <ul className="divide-y divide-border">
        {data.items.map((i) => (
          <li key={i.key} className="space-y-1.5 py-2.5 first:pt-0">
            <div className="flex items-start justify-between gap-2"><span className="text-sm">{kindLabel(i.kind)}{i.partner && <span className="text-muted-foreground"> · {i.partner}</span>}</span><Status s={i.status} /></div>
            {(i.date || i.place) && <p className="text-xs text-muted-foreground">{[i.date, i.place].filter(Boolean).join(' · ')}</p>}
            <p className="text-xs">{i.advice}</p>
            {i.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
            {i.maybe && <p className="text-xs text-muted-foreground">{tr("Une source est déjà citée sur cette fiche : c'est peut-être cet acte.")}</p>}
            <div className="flex flex-wrap gap-1.5">
              {i.links.map((l) => <SiteButton key={l.id} link={l} />)}
              {i.status !== 'none' && !noted.includes(i.key) && <button type="button" onClick={() => note(i)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground hover:bg-muted"><ClipboardPlus size={11} />{tr("Noter à chercher")}</button>}
            </div>
          </li>
        ))}
        {data.extras.length > 0 && <li className="space-y-1 py-2.5 text-xs"><p>{tr("Aussi sur le site des archives du lieu de naissance :")}</p><ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">{data.extras.map((e) => <li key={e}>{e}</li>)}</ul></li>}
      </ul>
      <p className="mt-1 text-[11px] text-muted-foreground">{tr("Le site s'ouvre dans votre navigateur, sans envoyer aucun nom. Les années en ligne varient selon les communes.")}</p>
    </section>
  );
}

export function ActsToFindDialog({ open, onOpenChange, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; onOpenPerson: (id: string) => void }) {
  const [data, setData] = useState<{ departments: Department[]; total: number; skipped: number } | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const load = useCallback(async () => { const r = await invoke('archives:tree'); if (r?.success) setData(r); else { onOpenChange(false); toast.error(r?.error || tr("Liste impossible")); } }, [onOpenChange]);
  useEffect(() => { if (open) { setData(null); setCode(null); load(); } }, [open, load]);
  const dep = data?.departments.find((d) => d.code === code) ?? data?.departments[0], shown = dep?.items.slice(0, 300) ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-4xl overflow-hidden">
        <DialogHeader><DialogTitle>{tr("Actes à chercher")}</DialogTitle>
          <DialogDescription>{tr("Les naissances, mariages et décès sans acte ni source, rangés par département pour tout chercher en une fois sur le même site.")}</DialogDescription></DialogHeader>
        {!data ? <p className="text-sm text-muted-foreground">{tr("Chargement…")}</p> : !dep ? <p className="text-sm text-muted-foreground">{tr("Aucun acte à chercher : il faut des dates et des lieux situés en France sur les fiches.")}</p> : (
          <div className="grid min-h-0 gap-4 md:grid-cols-[220px_1fr]">
            <ul className="max-h-[56vh] space-y-0.5 overflow-auto pr-1" aria-label={tr("Départements")}>
              {data.departments.map((d) => <li key={d.code}><button type="button" aria-current={d.code === dep.code} onClick={() => setCode(d.code)} className={`flex w-full justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted ${d.code === dep.code ? 'bg-muted font-medium' : ''}`}><span className="truncate">{d.name}</span><span className="text-muted-foreground">{d.items.length}</span></button></li>)}
            </ul>
            <div className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-sm font-medium">{dep.name}</h3>{dep.link && <SiteButton link={dep.link} />}</div>
              <ul className="max-h-[50vh] divide-y divide-border overflow-auto pr-1">
                {shown.map((i) => <li key={i.key}><button type="button" onClick={() => { onOpenChange(false); onOpenPerson(i.personId); }} className="flex w-full items-start justify-between gap-3 px-1 py-1.5 text-left hover:bg-muted">
                  <span className="min-w-0"><span className="block truncate text-sm">{i.name}</span><span className="block truncate text-xs text-muted-foreground">{[kindLabel(i.kind), i.date, i.place].filter(Boolean).join(' · ')}</span></span><Status s={i.status} /></button></li>)}
              </ul>
              {dep.items.length > shown.length && <p className="mt-1 text-xs text-muted-foreground">{tr("… et {0} autres.", dep.items.length - shown.length)}</p>}
            </div>
          </div>
        )}
        {!!data?.skipped && <p className="text-xs text-muted-foreground">{tr("{0} {0|acte|actes} hors de cette liste : la fiche cite déjà une source, sans dire pour quel acte.", data.skipped)}</p>}
      </DialogContent>
    </Dialog>
  );
}
