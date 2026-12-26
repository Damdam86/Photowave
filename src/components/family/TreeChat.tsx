// « Discuter avec mon arbre » : questions en français, réponses de l'IA de l'utilisateur d'après les seules fiches envoyées.
// Rien ne part sans accord ; l'aperçu montre exactement ce qui est envoyé ; les personnes vivantes sont masquées par défaut.

import React, { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Send, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Status { provider: string | null; providers: { id: string; label: string; hasKey: boolean; consent: boolean }[] }
interface Msg { role: 'user' | 'assistant'; text: string; used?: { id: string; name: string }[] }

export function TreeChat({ open, onOpenChange, focusId, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; focusId?: string; onOpenPerson?: (id: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [remember, setRemember] = useState(false);
  const [includeLiving, setIncludeLiving] = useState(false);
  const [preview, setPreview] = useState<{ text: string; count: number; total: number; chars: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { invoke('ai:status').then((s) => s?.success && setStatus(s)).catch(() => {}); setError(''); } else { setMsgs([]); setAgreed(false); setPreview(null); } }, [open]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [msgs, busy]);
  const prov = status?.providers.find((p) => p.id === status.provider);
  const ready = !!prov && prov.hasKey;
  const consented = agreed || !!prov?.consent;

  const showPreview = async () => {
    const r = await invoke('ai:tree-chat', { question: q, focusId, includeLiving, dryRun: true });
    if (r?.success) setPreview({ text: r.preview, count: r.people.length, total: r.total, chars: r.chars }); else setError(r?.error || 'Aperçu impossible');
  };
  const send = async () => {
    const question = q.trim();
    if (!question || busy) return;
    setBusy(true); setError(''); setPreview(null);
    if (remember && prov) await invoke('ai:consent', { provider: prov.id, remember: true });
    const history = msgs.map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text: question }]); setQ('');
    const r = await invoke('ai:tree-chat', { question, focusId, includeLiving, confirmed: true, history });
    setBusy(false);
    if (!r?.success) { setError(r?.error || 'Réponse impossible'); return; }
    setMsgs((m) => [...m, { role: 'assistant', text: r.answer || '(réponse vide)', used: r.used }]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MessagesSquare size={16} />Discuter avec mon arbre</DialogTitle>
          <DialogDescription>Posez une question (« Où est né Louis ? », « Qui était vigneron ? »). L'IA répond d'après les fiches utiles à la question ; elle peut se tromper, vérifiez dans l'arbre.</DialogDescription>
        </DialogHeader>
        {!status ? <p className="text-sm text-muted-foreground">Chargement…</p> : !ready ? (
          <p className="text-sm">L'IA n'est pas configurée. Choisissez un fournisseur et enregistrez votre clé dans <strong>Préférences › Intelligence artificielle</strong>.</p>
        ) : (<>
          <div className="rounded-lg border border-border p-3 space-y-2 text-xs">
            <p className="flex items-center gap-1.5 font-medium"><ShieldCheck size={13} />Ce qui part vers {prov!.label}</p>
            <p className="text-muted-foreground">Votre question et les fiches liées (noms, dates, lieux, professions, notes) des personnes concernées, pas tout l'arbre. Avec votre propre clé : aucun intermédiaire, c'est vous que {prov!.label} facture.</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={includeLiving} onChange={(e) => setIncludeLiving(e.target.checked)} />Inclure les dates, lieux et notes des personnes vivantes (masqués par défaut)</label>
            {!prov!.consent && (<>
              <label className="flex items-center gap-2"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />J'accepte cet envoi à {prov!.label}</label>
              <label className="flex items-center gap-2 text-muted-foreground"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Ne plus me le demander pour ce fournisseur</label>
            </>)}
          </div>
          <div className="flex-1 min-h-40 max-h-80 overflow-y-auto space-y-2" role="log" aria-live="polite" aria-label="Conversation">
            {msgs.length === 0 && <p className="text-sm text-muted-foreground">Aucune question pour l'instant.</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-brand/10 ml-8' : 'bg-muted/50 mr-8'}`}>
                {m.text}
                {m.used && m.used.length > 0 && <p className="mt-1.5 text-[11px] text-muted-foreground">Fiches consultées : {m.used.slice(0, 8).map((u, k) => <span key={u.id}>{k ? ', ' : ''}{onOpenPerson ? <button type="button" className="underline hover:text-foreground" onClick={() => { onOpenPerson(u.id); onOpenChange(false); }}>{u.name}</button> : u.name}</span>)}{m.used.length > 8 ? '…' : ''}</p>}
              </div>
            ))}
            {busy && <p className="text-sm text-muted-foreground">Réflexion…</p>}
            <div ref={end} />
          </div>
          {preview && (
            <details open className="rounded-lg border border-border p-2 text-xs"><summary className="cursor-pointer">Aperçu : {preview.count} fiche{preview.count > 1 ? 's' : ''} sur {preview.total} · {preview.chars.toLocaleString('fr-FR')} caractères</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap">{preview.text || '(aucune fiche ne correspond : seule la question partira)'}</pre></details>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Votre question…" maxLength={600} aria-label="Votre question" disabled={busy} />
            <Button type="button" variant="outline" disabled={!q.trim() || busy} onClick={showPreview}>Aperçu</Button>
            <Button type="submit" disabled={!q.trim() || busy || !consented} className="gap-1.5"><Send size={13} />Envoyer</Button>
          </form>
        </>)}
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>Fermer</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
