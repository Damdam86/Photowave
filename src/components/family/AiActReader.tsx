// « Lire l'acte (IA) » : envoie l'image d'un document joint au fournisseur choisi par l'utilisateur (avec sa clé), puis affiche la transcription
// À CÔTÉ de l'image pour relecture. Rien n'entre dans l'arbre sans validation : le résultat alimente seulement l'assistant « Saisir un acte ».

import React, { useEffect, useState } from 'react';
import { Sparkles, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);

export interface ActDraft { type: 'birth' | 'marriage' | 'death' | null; slots: Record<string, string>; date: string; place: string; witnesses: string; sourceTitle?: string }
interface Person { role: string; prenoms: string | null; nom: string | null; age: string | null; profession: string | null; domicile: string | null }
interface Result { type: string; date: string | null; lieu: string | null; transcription: string; personnes: Person[]; incertitudes: string[] }
interface Status { provider: string | null; providers: { id: string; label: string; defaultModel: string; hasKey: boolean; consent: boolean }[]; model: string | null }

/** L'interface de saisie d'acte écoute cet événement pour s'ouvrir avec le brouillon. */
export const DRAFT_ACT_EVENT = 'pw:draft-act';

export function AiActReader({ documentId, label, onClose }: { documentId: string; label: string; onClose: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [phase, setPhase] = useState<'confirm' | 'loading' | 'done' | 'error'>('confirm');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<{ result: Result; draft: ActDraft; usage: { input: number; output: number }; truncated: boolean; image: string; provider: string; model: string } | null>(null);
  const [date, setDate] = useState('');
  const [place, setPlace] = useState('');
  const [text, setText] = useState('');

  useEffect(() => { invoke('ai:status').then((s) => { if (s?.success) setStatus(s); }).catch(() => {}); }, []);
  const prov = status?.providers.find((p) => p.id === status.provider);

  const run = async (confirmed: boolean) => {
    setPhase('loading'); setError('');
    if (remember && prov) await invoke('ai:consent', { provider: prov.id, remember: true });
    const r = await invoke('ai:read-act', { documentId, confirmed });
    if (!r?.success) { setError(r?.error || 'Lecture impossible'); setPhase('error'); return; }
    setData(r); setDate(r.result.date ?? ''); setPlace(r.result.lieu ?? ''); setText(r.result.transcription ?? ''); setPhase('done');
  };

  const createAct = () => {
    if (!data || !data.draft.type) return;
    const kind = { birth: 'naissance', marriage: 'mariage', death: 'décès' }[data.draft.type];
    window.dispatchEvent(new CustomEvent<ActDraft>(DRAFT_ACT_EVENT, { detail: { ...data.draft, date, place, sourceTitle: `Acte de ${kind}${place ? `, ${place}` : ''} (transcrit par IA, à vérifier)` } }));
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles size={16} />Lire l'acte avec l'IA : {label}</DialogTitle>
          <DialogDescription>Lecture automatique d'un document : elle peut se tromper. Comparez toujours avec l'image avant d'enregistrer.</DialogDescription>
        </DialogHeader>

        {phase === 'confirm' && (!status ? <p className="text-sm text-muted-foreground">Chargement…</p> : !prov || !prov.hasKey ? (
          <div className="space-y-3 text-sm">
            <p>L'IA n'est pas configurée. Choisissez un fournisseur et enregistrez votre clé dans <strong>Préférences › Intelligence artificielle</strong>.</p>
            <DialogFooter><Button onClick={onClose}>Fermer</Button></DialogFooter>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
              <p className="font-medium flex items-center gap-1.5"><TriangleAlert size={14} />Avant l'envoi</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>L'image du document « {label} » (réduite à 2000 pixels) et une consigne seront envoyées à <strong>{prov.label}</strong>, modèle <strong>{status.model || prov.defaultModel}</strong>.</li>
                <li>Le fournisseur la traite selon sa politique de confidentialité ; l'usage est facturé sur <strong>votre</strong> compte chez lui.</li>
                <li>Rien d'autre n'est envoyé : ni l'arbre, ni vos autres photos.</li>
              </ul>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Ne plus demander cette confirmation pour {prov.label}</label>
            <DialogFooter><Button variant="ghost" onClick={onClose}>Annuler</Button><Button onClick={() => run(true)}>Envoyer et lire l'acte</Button></DialogFooter>
          </div>
        ))}

        {phase === 'loading' && <p role="status" className="text-sm text-muted-foreground py-8 text-center">Lecture en cours… (de quelques secondes à une minute)</p>}

        {phase === 'error' && (
          <div className="space-y-3"><p role="alert" className="text-sm text-destructive">{error}</p><DialogFooter><Button variant="ghost" onClick={onClose}>Fermer</Button><Button onClick={() => setPhase('confirm')}>Réessayer</Button></DialogFooter></div>
        )}

        {phase === 'done' && data && (
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-border bg-black/40 overflow-auto max-h-[62vh]"><img src={data.image} alt={`Image lue : ${label}`} className="w-full" /></div>
            <div className="space-y-3 text-sm">
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">Généré par IA ({status?.providers.find((p) => p.id === data.provider)?.label ?? data.provider}, {data.model}) — à vérifier mot à mot avec l'image. {data.truncated && <strong>La réponse a été coupée : l'acte est peut-être incomplet.</strong>}</div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="text-xs text-muted-foreground" htmlFor="ai-type">Type</label><div id="ai-type" className="h-8 flex items-center font-medium">{data.result.type}</div></div>
                <div />
                <div><label className="text-xs text-muted-foreground" htmlFor="ai-date">Date de l'acte</label><Input id="ai-date" className="h-8" value={date} onChange={(e) => setDate(e.target.value)} /></div>
                <div><label className="text-xs text-muted-foreground" htmlFor="ai-place">Lieu</label><Input id="ai-place" className="h-8" value={place} onChange={(e) => setPlace(e.target.value)} /></div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground mb-1">Personnes citées</div>
                <ul className="divide-y divide-border border border-border rounded-md max-h-40 overflow-y-auto">
                  {data.result.personnes.map((p, i) => (
                    <li key={i} className="px-2 py-1 flex gap-2 text-xs"><span className="w-28 shrink-0 text-muted-foreground">{p.role}</span><span className="font-medium">{[p.prenoms, p.nom].filter(Boolean).join(' ')}</span><span className="text-muted-foreground truncate">{[p.age, p.profession, p.domicile].filter(Boolean).join(' · ')}</span></li>
                  ))}
                  {data.result.personnes.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">Aucune personne reconnue.</li>}
                </ul>
              </div>
              {data.result.incertitudes.length > 0 && (
                <div><div className="text-xs text-muted-foreground mb-1">Points douteux signalés par le modèle</div><ul className="list-disc pl-5 text-xs space-y-0.5">{data.result.incertitudes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
              )}
              <div><label className="text-xs text-muted-foreground" htmlFor="ai-text">Transcription (modifiable)</label><Textarea id="ai-text" rows={7} value={text} onChange={(e) => setText(e.target.value)} /></div>
              <p className="text-[11px] text-muted-foreground">Consommation : {data.usage.input + data.usage.output} jetons (facturés par {status?.providers.find((p) => p.id === data.provider)?.label ?? data.provider}).</p>
              <DialogFooter className="gap-2 flex-wrap sm:justify-between">
                <Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(text); toast.success('Transcription copiée'); } catch { toast.error('Copie impossible'); } }}>Copier la transcription</Button>
                <div className="flex gap-2 flex-wrap">
                  <Button variant="ghost" onClick={onClose}>Fermer</Button>
                  <Button onClick={createAct} disabled={!data.draft.type} title={data.draft.type ? '' : 'Seuls les actes de naissance, de mariage et de décès peuvent préremplir la saisie'}>Préremplir « Saisir un acte »…</Button>
                </div>
              </DialogFooter>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
