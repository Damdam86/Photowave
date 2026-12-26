// Réglages de l'intelligence artificielle « apportez votre clé » : facultative, désactivée par défaut.
// La clé est enregistrée chiffrée sur cet ordinateur et ne revient jamais à l'interface ; les appels partent directement vers le fournisseur.

import { tr } from "@/lib/i18n";
import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, ShieldCheck, KeyRound, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Prov { id: string; label: string; defaultModel: string; hasKey: boolean; consent: boolean }
interface Status { provider: string | null; model: string | null; cap: number; usage: { calls: number; input: number; output: number }; encrypted: boolean; providers: Prov[] }

export function AiSettings() {
  const [st, setSt] = useState<Status | null>(null);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [cap, setCap] = useState(20);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = useCallback((s: Status) => { setSt(s); setProvider(s.provider ?? ''); setModel(s.model ?? ''); setCap(s.cap); }, []);
  const load = useCallback(async () => { const r = await invoke('ai:status'); if (r?.success) apply(r); }, [apply]);
  useEffect(() => { if (window.electronAPI) load().catch(() => {}); }, [load]);
  if (!window.electronAPI || !st) return null;

  const cur = st.providers.find((p) => p.id === provider);
  const save = async (over: Record<string, unknown> = {}) => {
    const r = await invoke('ai:configure', { provider: provider || null, model, cap, ...over });
    if (!r?.success) { toast.error(r?.error || tr("Enregistrement impossible")); return false; }
    apply(r); return true;
  };
  const saveKey = async () => {
    if (!provider) return;
    setBusy(true);
    if (await save()) {
      const r = await invoke('ai:set-key', { provider, key });
      if (r?.success) { apply(r); setKey(''); toast.success(tr("Clé enregistrée")); } else toast.error(r?.error || tr("Clé refusée"));
    }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true); setTestMsg(null);
    if (await save()) {
      const r = await invoke('ai:test');
      setTestMsg(r?.success ? { ok: true, text: tr("Connexion réussie ({0} jetons utilisés).", r.usage.input + r.usage.output) } : { ok: false, text: r?.error || tr("Échec du test") });
      await load();
    }
    setBusy(false);
  };

  return (
    <section className="space-y-4" aria-labelledby="ai-title">
      <div className="flex items-center gap-2"><Sparkles className="w-5 h-5 text-brand" /><h2 id="ai-title" className="text-lg font-semibold">{tr("Intelligence artificielle (facultatif)")}</h2></div>
      <p className="text-sm text-muted-foreground">
        {tr("Désactivée par défaut. Si vous le souhaitez, PhotoWave peut s'appuyer sur")}{" "}<strong>{tr("votre propre compte")}</strong>{" "}{tr("chez OpenAI, Anthropic, Google ou Mistral pour lire des actes manuscrits. Vous créez une clé chez le fournisseur et la collez ici : les appels partent directement de cet ordinateur vers lui, rien ne passe par un serveur de PhotoWave, et c'est le fournisseur qui vous facture l'usage.")}
      </p>
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm flex gap-2">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
        <span>{tr("Ce que vous envoyez (par exemple l'image d'un acte) est traité par le fournisseur selon sa propre politique de confidentialité. Rien n'est envoyé sans que vous ayez cliqué sur une action précise, avec confirmation. Évitez les documents concernant des personnes vivantes.")}</span>
      </div>

      <div className="grid gap-3 max-w-xl">
        <label className="text-sm font-medium" htmlFor="ai-provider">{tr("Fournisseur")}</label>
        <select id="ai-provider" className="h-9 rounded-md border border-border bg-background px-2 text-sm" value={provider} onChange={(e) => { setProvider(e.target.value); setModel(''); setTestMsg(null); }}>
          <option value="">{tr("Aucun (IA désactivée)")}</option>
          {st.providers.map((p) => <option key={p.id} value={p.id}>{p.label}{p.hasKey ? tr(" — clé enregistrée") : ''}</option>)}
        </select>

        {cur && (<>
          <label className="text-sm font-medium" htmlFor="ai-model">{tr("Modèle")}</label>
          <Input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder={tr("{0} (proposition)", cur.defaultModel)} />
          <p className="text-xs text-muted-foreground -mt-1">{tr("Les noms de modèles changent souvent : laissez vide pour la proposition, ou saisissez celui de votre compte. Pour lire un acte, il doit accepter les images.")}</p>

          <label className="text-sm font-medium flex items-center gap-1.5" htmlFor="ai-key"><KeyRound className="w-3.5 h-3.5" />{tr("Clé API")}</label>
          <div className="flex gap-2">
            <Input id="ai-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={cur.hasKey ? tr("•••••••• (une clé est déjà enregistrée)") : tr("Collez votre clé ici")} />
            <Button onClick={saveKey} disabled={busy || key.trim().length < 12}>{tr("Enregistrer")}</Button>
          </div>
          <div className="text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => invoke('ai:open-page', { provider, page: 'key' })}>{tr("Où créer une clé")}{" "}<ExternalLink className="w-3 h-3" /></button>
            <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => invoke('ai:open-page', { provider, page: 'privacy' })}>{tr("Politique de confidentialité")}{" "}<ExternalLink className="w-3 h-3" /></button>
          </div>
          {!st.encrypted && <p className="text-xs text-amber-400">{tr("Le chiffrement du système n'est pas disponible ici : la clé ne sera conservée que jusqu'à la fermeture de l'application.")}</p>}
          {cur.hasKey && <p className="text-xs text-green-400">{tr("Clé enregistrée{0}. Elle n'apparaît jamais dans l'application ni dans les sauvegardes.", st.encrypted ? tr(", chiffrée sur cet ordinateur") : tr(" (en mémoire seulement)"))}</p>}

          <label className="text-sm font-medium" htmlFor="ai-cap">{tr("Plafond d'appels par session")}</label>
          <Input id="ai-cap" type="number" min={1} max={500} value={cap} onChange={(e) => setCap(Number(e.target.value))} className="w-28" />
          <p className="text-xs text-muted-foreground -mt-1">{tr("Limite le nombre d'envois depuis l'ouverture de l'application, pour éviter une facture imprévue.")}</p>

          {cur.hasKey && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cur.consent} onChange={async (e) => { const r = await invoke('ai:consent', { provider, remember: e.target.checked }); if (r?.success) apply(r); }} />{tr("Ne plus demander de confirmation avant chaque envoi")}</label>
          )}

          <div className="flex flex-wrap gap-2 items-center">
            <Button variant="outline" onClick={test} disabled={busy || !cur.hasKey}>{tr("Enregistrer et tester la connexion")}</Button>
            <Button variant="ghost" onClick={async () => { const r = await invoke('ai:clear-key', { provider }); if (r?.success) { apply(r); toast.success(tr("Clé effacée")); } }} disabled={!cur.hasKey}>{tr("Effacer la clé")}</Button>
            {testMsg && <span role="status" className={`text-sm ${testMsg.ok ? 'text-green-400' : 'text-destructive'}`}>{testMsg.text}</span>}
          </div>
        </>)}
        {!cur && st.provider === null && provider === '' && <Button variant="outline" className="w-fit" onClick={() => save({ provider: null })}>{tr("Enregistrer (IA désactivée)")}</Button>}
        {cur && <Button variant="outline" className="w-fit" onClick={async () => { if (await save()) toast.success(tr("Réglages enregistrés")); }}>{tr("Enregistrer les réglages")}</Button>}
      </div>

      <p className="text-xs text-muted-foreground">
        {tr("Cette session : {0} appel{1}, {2} jetons.", st.usage.calls, st.usage.calls > 1 ? 's' : '', st.usage.input + st.usage.output)}{" "}
        <button type="button" className="underline" onClick={async () => { const r = await invoke('ai:reset-usage'); if (r?.success) apply(r); }}>{tr("Remettre à zéro")}</button>
      </p>
    </section>
  );
}
