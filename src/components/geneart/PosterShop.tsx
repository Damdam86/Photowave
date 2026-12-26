// Boutique d'affiches : les modèles GeneArt remplis avec VOTRE arbre. Les aperçus sont des images basse résolution
// filigranées, fabriquées par GeneArt : on peut les regarder, pas les imprimer. Un clic ouvre le modèle sur GeneArt,
// qui s'occupe du réglage, du paiement et de l'impression.

import { LOCALE, tr } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Loader2, ShieldCheck, Store } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface ShopModel { id: string; name: string; description?: string; price: number; currency: string; orientation: 'portrait' | 'landscape' }
interface Props { projectId: string; editUrl: string; projectName: string }

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const euro = (cents: number) => new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'EUR' }).format(cents / 100);
const CONCURRENCY = 2;   // GeneArt dessine chaque aperçu à la demande : on ne l'inonde pas

export function PosterShop({ projectId, editUrl, projectName }: Props) {
  const [models, setModels] = useState<ShopModel[] | null>(null);
  const [error, setError] = useState('');
  const [images, setImages] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState<ShopModel | null>(null);
  const queue = useRef<string[]>([]);
  const running = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setModels(null); setImages({}); setFailed(new Set()); setError('');
    invoke('geneart:models').then((r) => {
      if (cancelled) return;
      if (!r?.success) { setError(r?.error || tr("Impossible de charger les modèles")); setModels([]); return; }
      setModels(r.models); queue.current = r.models.map((m: ShopModel) => m.id);
      pump();
    });
    return () => { cancelled = true; queue.current = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Les aperçus arrivent un par un (deux à la fois), sans bloquer l'écran.
  const pump = () => {
    while (running.current < CONCURRENCY && queue.current.length) {
      const model = queue.current.shift()!;
      running.current++;
      invoke('geneart:shop-preview', { projectId, model })
        .then((r) => {
          if (r?.success) setImages((m) => ({ ...m, [model]: `data:image/png;base64,${r.png}` }));
          else { setFailed((s) => new Set(s).add(model)); if (r?.status === 429) { queue.current = []; setError(tr("Trop d’aperçus demandés : réessayez dans quelques minutes.")); } }
        })
        .catch(() => setFailed((s) => new Set(s).add(model)))
        .finally(() => { running.current--; pump(); });
    }
  };

  const order = async (m: ShopModel) => {
    const r = await invoke('geneart:shop-url', { editUrl, model: m.id });
    if (!r?.success) { toast.error(r?.error || tr("Ouverture impossible")); return; }
    const o = await invoke('geneart:open', r.url);
    if (!o?.success) toast.error(o?.error || tr("Ouverture impossible"));
  };

  const count = models?.length ?? 0;
  const loaded = Object.keys(images).length;
  const ordered = useMemo(() => models ?? [], [models]);

  return (
    <section className="rounded-xl border border-brand/40 p-5 space-y-4" aria-label={tr("Boutique d'affiches")}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold flex items-center gap-2"><Store className="h-4 w-4 text-brand" />{tr("Choisissez votre modèle")}</h2>
          <p className="text-sm text-muted-foreground">{tr("Voici « {0} » dans chaque modèle GeneArt. Un clic ouvre le modèle choisi sur GeneArt pour le régler, payer et imprimer.", projectName)}</p>
        </div>
        {models && count > 0 && loaded < count && !error && <span className="text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />{tr("Aperçus {0}/{1}", loaded, count)}</span>}
      </div>
      <p className="text-xs text-muted-foreground flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-brand shrink-0" />{tr("Aperçus de basse résolution, marqués « APERCU » : ils servent à choisir, pas à imprimer. Le fichier imprimable est fourni par GeneArt après la commande.")}</p>
      {error && <p className="text-sm text-amber-600">{error}</p>}
      {models === null && <p className="text-sm text-muted-foreground">{tr("Chargement des modèles…")}</p>}
      {models && count === 0 && !error && <p className="text-sm text-muted-foreground">{tr("Aucun modèle n'est proposé pour le moment.")}</p>}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ordered.map((m) => (
          <li key={m.id} className="rounded-lg border border-border overflow-hidden bg-card flex flex-col">
            <button type="button" className={`relative bg-muted/40 ${m.orientation === 'landscape' ? 'aspect-[4/3]' : 'aspect-[3/4]'} grid place-items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand`}
              onClick={() => images[m.id] && setZoom(m)} aria-label={tr("Agrandir l’aperçu : {0}", m.name)} disabled={!images[m.id]}>
              {images[m.id]
                ? <img src={images[m.id]} alt={tr("Aperçu filigrané : {0}", m.name)} className="w-full h-full object-contain" draggable={false} onContextMenu={(e) => e.preventDefault()} />
                : failed.has(m.id) ? <span className="text-xs text-muted-foreground px-3 text-center">{tr("Aperçu indisponible")}</span>
                : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
            </button>
            <div className="p-3 space-y-1.5 flex-1 flex flex-col">
              <div className="font-medium text-sm">{m.name}</div>
              {m.description && <p className="text-xs text-muted-foreground line-clamp-2">{m.description}</p>}
              <div className="mt-auto flex items-center justify-between pt-1">
                <span className="text-sm font-semibold">{euro(m.price)}<span className="text-xs font-normal text-muted-foreground">{" "}{tr("· PDF")}</span></span>
                <Button size="sm" className="gap-1.5" onClick={() => order(m)}><ExternalLink className="h-3.5 w-3.5" />{tr("Commander")}</Button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={!!zoom} onOpenChange={(o) => { if (!o) setZoom(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>{zoom?.name}</DialogTitle></DialogHeader>
          <DialogDescription>{tr("Aperçu de basse résolution. Le rendu final est net et sans marque.")}</DialogDescription>
          {zoom && images[zoom.id] && <img src={images[zoom.id]} alt={tr("Aperçu filigrané agrandi : {0}", zoom.name)} className="max-h-[70vh] mx-auto object-contain" draggable={false} onContextMenu={(e) => e.preventDefault()} />}
          {zoom && <div className="flex justify-end"><Button className="gap-1.5" onClick={() => order(zoom)}><ExternalLink className="h-4 w-4" />{tr("Commander ce modèle · {0}", euro(zoom.price))}</Button></div>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
