// Commander une affiche : envoyer l'arbre à GeneArt, qui s'occupe de l'éditeur, du paiement et de l'impression.
import { NBSP, LOCALE, tr } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Printer, Link2, Unlink, ExternalLink, ShieldCheck, Trash2, Loader2, AlertTriangle, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { GENEART_READY } from '@/lib/geneart';
import { PosterShop } from '@/components/geneart/PosterShop';

type Status = { baseUrl: string; host: string; connected: boolean; persistent: boolean; pairing: { userCode: string; expiresAt: number } | null };
type PreviewPerson = { id: string; label: string; born: number | null; died: number | null; living: boolean };
type Preview = {
  summary: { people: number; slotsFilled: number; slotsTotal: number; generations: number; missingAncestors: number; living: number; undated: number; portraits: number; lowPortraits: number };
  warnings: string[]; people: PreviewPerson[]; portraits: { person: string; dpi: number; level: 'good' | 'ok' | 'low' }[];
};
type SendResult = { projectId: string; editUrl: string; filled: number; uploaded: number; failed: { mediaId: string; reason: string }[]; skippedPortraits: { person: string; reason: string }[] };
type Project = { id: string; name: string; people: number; mediaCount: number; created: number; editUrl: string | null };
type Order = { id: string; label: string; status: string; price: number; created: number };

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const STATUS_LABEL: Record<string, string> = { paid: tr("Payée"), pending: tr("En attente"), failed: tr("Échouée"), expired: tr("Expirée"), refunded: tr("Remboursée") };
const STEP_LABEL: Record<string, string> = { build: tr("Préparation…"), portraits: tr("Préparation des portraits…"), create: tr("Envoi du projet…"), upload: tr("Envoi des portraits…"), done: tr("Terminé") };

export default function GeneArt() {
  return GENEART_READY ? <OrderPoster /> : <ComingSoon />;
}

function ComingSoon() {
  return (
    <div className="p-6 space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <Printer className="h-6 w-6 text-brand" /><h1 className="text-2xl font-bold">{tr("Commander une affiche")}</h1>
        <span className="rounded border border-brand/50 px-2 py-0.5 text-xs font-semibold text-brand">{tr("À venir")}</span>
      </div>
      <p>{tr("Bientôt, vous pourrez transformer votre arbre en affiche à imprimer avec GeneArt, sans quitter vos photos ni votre arbre.")}</p>
      <p className="text-muted-foreground">{tr("Rien n'est envoyé pour l'instant. En attendant, vous pouvez créer un livre de famille ou un arbre en PDF.")}</p>
      <Button asChild variant="outline"><Link to="/family">{tr("Ouvrir l'arbre")}</Link></Button>
    </div>
  );
}

function OrderPoster() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [people, setPeople] = useState<{ id: string; label: string }[]>([]);
  const [rootId, setRootId] = useState(params.get('root') ?? '');
  const [generations, setGenerations] = useState(4);
  const [livingNames, setLivingNames] = useState<'full' | 'initials'>('full');
  const [livingDates, setLivingDates] = useState(true);
  const [includePlaces, setIncludePlaces] = useState(false);
  const [withPortraits, setWithPortraits] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);
  const [shop, setShop] = useState<{ projectId: string; editUrl: string; name: string } | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [pair, setPair] = useState<{ userCode: string; interval: number } | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const timer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const s = await invoke('geneart:status');
    if (s?.success) { setStatus(s); setBaseUrl((u) => u || s.baseUrl); }
    return s as Status | undefined;
  }, []);

  const loadAccountData = useCallback(async () => {
    const [p, o] = await Promise.all([invoke('geneart:projects'), invoke('geneart:orders')]);
    setProjects(p?.success ? p.projects : []); setOrders(o?.success ? o.orders : []);
  }, []);

  // Personnes de l'arbre ; la racine par défaut est celle de l'arbre.
  useEffect(() => {
    document.title = tr("PhotoWave — Commander une affiche");
    (async () => {
      const [list, tree] = await Promise.all([invoke('pg:persons:list'), invoke('genealogy:load')]);
      const all = (Array.isArray(list) ? list : []).map((p: { id: string; first_name: string; last_name: string }) => ({ id: p.id, label: `${p.first_name} ${p.last_name}`.trim() }));
      setPeople(all);
      setRootId((cur) => cur || (tree?.success ? tree.model.idByLabel[tree.model.rootPerson] : '') || all[0]?.id || '');
    })();
    refresh().then((s) => { if (s?.connected) loadAccountData(); });
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [refresh, loadAccountData]);

  // Aperçu des données qui partiraient (aucun envoi)
  const options = useMemo(() => ({ rootId, generations, livingNames, livingDates, includePlaces, withPortraits }), [rootId, generations, livingNames, livingDates, includePlaces, withPortraits]);
  useEffect(() => {
    if (!rootId) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const r = await invoke('geneart:preview', options);
      if (cancelled) return;
      if (r?.success) { setPreview(r); setPreviewError(''); } else { setPreview(null); setPreviewError(r?.error || tr("Aperçu impossible")); }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [options, rootId]);

  useEffect(() => {
    const off = window.electronAPI!.on('geneart:progress', (_e: unknown, p: { step: string; done?: number; total?: number }) => {
      setSending(`${STEP_LABEL[p.step] ?? ''}${p.total ? ` ${p.done}/${p.total}` : ''}`);
    });
    return () => off?.();
  }, []);

  // ── Connexion par code ──
  const connect = async () => {
    const r = await invoke('geneart:pair-start');
    if (!r?.success) { toast.error(r?.error || tr("Connexion impossible")); return; }
    setPair({ userCode: r.userCode, interval: r.interval });
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(async () => {
      const s = await invoke('geneart:pair-poll');
      if (!s?.success) { stopPairing(); toast.error(s?.error || tr("Connexion interrompue")); return; }
      if (s.status === 'approved') { stopPairing(); toast.success(tr("Connecté à GeneArt")); const st = await refresh(); if (st?.connected) loadAccountData(); }
      else if (s.status === 'denied') { stopPairing(); toast.error(tr("Autorisation refusée dans le navigateur.")); }
      else if (s.status === 'expired' || s.status === 'idle') { stopPairing(); toast.error(tr("Le code a expiré. Recommencez.")); }
    }, r.interval * 1000);
  };
  const stopPairing = () => { if (timer.current) window.clearInterval(timer.current); timer.current = null; setPair(null); };
  const disconnect = async () => { stopPairing(); await invoke('geneart:disconnect'); setProjects([]); setOrders([]); setResult(null); await refresh(); toast.success(tr("Déconnecté de GeneArt")); };
  const saveBaseUrl = async () => {
    const r = await invoke('geneart:set-base-url', baseUrl);
    if (r?.success) { setStatus(r); toast.success(tr("Adresse enregistrée (la connexion précédente est oubliée).")); } else toast.error(r?.error || tr("Adresse invalide"));
  };

  // ── Envoi ──
  const send = async () => {
    setResult(null); setSending(tr("Préparation…"));
    const r = await invoke('geneart:send', options);
    setSending(null);
    if (!r?.success) {
      toast.error(r?.error || tr("Envoi impossible"));
      if (r?.code === 'unauthorized' || r?.code === 'not_connected') refresh();
      return;
    }
    setResult(r); loadAccountData();
    setShop({ projectId: r.projectId, editUrl: r.editUrl, name: people.find((p) => p.id === rootId)?.label ? tr("Arbre de {0}", people.find((p) => p.id === rootId)!.label) : tr("Votre arbre") });
  };
  const open = (url: string) => invoke('geneart:open', url).then((r) => { if (!r?.success) toast.error(r?.error || tr("Ouverture impossible")); });
  const remove = async (id: string) => { const r = await invoke('geneart:delete-project', id); if (r?.success) { toast.success(tr("Projet supprimé de GeneArt")); loadAccountData(); } else toast.error(r?.error || tr("Suppression impossible")); };

  if (!window.electronAPI) return <div className="p-6 text-muted-foreground">{tr("Cette page est disponible dans l’application de bureau.")}</div>;
  if (!status) return <div className="p-6 text-muted-foreground">{tr("Chargement…")}</div>;
  const connected = status.connected;
  const sum = preview?.summary;

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div className="flex items-center gap-2"><Printer className="h-6 w-6 text-brand" /><h1 className="text-2xl font-bold">{tr("Commander une affiche")}</h1></div>
      <p className="text-muted-foreground">
        {tr("PhotoWave envoie votre arbre à")}{" "}<strong>{tr("GeneArt")}</strong>{NBSP}{tr("; vous réglez l’affiche, la voyez en aperçu et commandez sur leur site. PhotoWave ne gère ni paiement ni prix.")}
      </p>

      {/* Connexion */}
      <section className="rounded-xl border border-border p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold flex items-center gap-2">{connected ? <Link2 className="h-4 w-4 text-brand" /> : <Unlink className="h-4 w-4 text-muted-foreground" />}{tr("Compte GeneArt")}</h2>
          {connected && <Button variant="ghost" size="sm" onClick={disconnect}>{tr("Se déconnecter")}</Button>}
        </div>
        {connected && <p className="text-sm">{tr("Connecté à")}{" "}<strong>{status.host}</strong>.{!status.persistent && <span className="text-amber-600">{" "}{tr("La connexion n’est conservée que pendant cette session (le chiffrement du système n’est pas disponible).")}</span>}</p>}
        {!connected && !pair && (
          <>
            <p className="text-sm text-muted-foreground">{tr("Un code s’affiche ici ; vous l’autorisez dans votre navigateur, avec votre compte GeneArt. Votre mot de passe ne passe jamais par PhotoWave.")}</p>
            <Button onClick={connect}>{tr("Se connecter à GeneArt")}</Button>
          </>
        )}
        {pair && (
          <div className="space-y-2">
            <p className="text-sm">{tr("Votre navigateur s’est ouvert sur")}{" "}<strong>{status.host}</strong>{tr(". Vérifiez que ce code y est affiché, puis cliquez sur « Autoriser » :")}</p>
            <div className="text-3xl font-mono tracking-widest" aria-label={tr("Code de connexion")}>{pair.userCode}</div>
            <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{tr("En attente de votre autorisation…")}</p>
            <Button variant="outline" size="sm" onClick={stopPairing}>{tr("Annuler")}</Button>
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">{tr("Adresse du service")}</summary>
          <div className="flex gap-2 pt-2"><Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="h-8" /><Button size="sm" variant="outline" onClick={saveBaseUrl}>{tr("Enregistrer")}</Button></div>
          <p className="text-xs text-muted-foreground pt-1">{tr("Changer d’adresse déconnecte le compte : le jeton n’est jamais envoyé à un autre service.")}</p>
        </details>
      </section>

      {/* Réglages de l'affiche */}
      <section className="rounded-xl border border-border p-5 space-y-4">
        <h2 className="font-semibold">{tr("Votre affiche")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{tr("Personne de départ (l’affiche remonte ses ancêtres)")}</Label>
            <Select value={rootId} onValueChange={setRootId}>
              <SelectTrigger><SelectValue placeholder={tr("Choisir…")} /></SelectTrigger>
              <SelectContent>{people.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{tr("Générations")}</Label>
            <Select value={String(generations)} onValueChange={(v) => setGenerations(Number(v))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{[3, 4, 5, 6, 7].map((g) => <SelectItem key={g} value={String(g)}>{tr("{0} générations ({1} personnes au plus)", g, 2 ** g - 1)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand" />{tr("Personnes vivantes")}</legend>
          <div className="flex items-center gap-2"><Checkbox id="g-initials" checked={livingNames === 'initials'} onCheckedChange={(v) => setLivingNames(v === true ? 'initials' : 'full')} /><Label htmlFor="g-initials">{tr("Réduire leur prénom à l’initiale")}</Label></div>
          <div className="flex items-center gap-2"><Checkbox id="g-dates" checked={!livingDates} onCheckedChange={(v) => setLivingDates(v !== true)} /><Label htmlFor="g-dates">{tr("Ne pas indiquer leur date de naissance")}</Label></div>
          <div className="flex items-center gap-2"><Checkbox id="g-places" checked={includePlaces} onCheckedChange={(v) => setIncludePlaces(v === true)} /><Label htmlFor="g-places">{tr("Envoyer aussi les lieux (défunts seulement)")}</Label></div>
          <div className="flex items-center gap-2"><Checkbox id="g-portraits" checked={withPortraits} onCheckedChange={(v) => setWithPortraits(v === true)} /><Label htmlFor="g-portraits">{tr("Joindre un portrait par personne identifiée par visage")}</Label></div>
          {withPortraits && <p className="text-xs text-muted-foreground pl-6">{tr("Les modèles d’affiche actuels n’affichent pas encore de photos : les portraits sont conservés dans votre espace GeneArt pour de futurs modèles (12 mois).")}</p>}
        </fieldset>

        {/* Ce qui partira */}
        {previewError && <p className="text-sm text-destructive">{previewError}</p>}
        {preview && sum && (
          <div className="rounded-lg bg-muted/40 p-4 space-y-2 text-sm">
            <div className="font-medium">{tr("{0} case(s) remplie(s) sur {1} · {2} personne(s) · {3} générations{4}", sum.slotsFilled, sum.slotsTotal, sum.people, sum.generations, sum.portraits ? tr(" · {0} portrait(s)", sum.portraits) : '')}</div>
            <p className="text-muted-foreground">{tr("Seront envoyés : noms, années de naissance et de décès{0}{1}.", includePlaces ? tr(", lieux (défunts)") : '', withPortraits ? tr(" et portraits") : '')}{" "}<strong>{tr("Jamais")}</strong>{NBSP}{tr(": notes, métiers, événements, chemins de fichiers, autres photos.")}</p>
            {preview.warnings.map((w) => <p key={w} className="flex items-start gap-1.5 text-amber-600"><AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />{w}</p>)}
            {preview.portraits.some((p) => p.level === 'low') && <p className="text-amber-600">{tr("Certains portraits ont une faible définition : ils seront flous à l’impression.")}</p>}
            <button className="underline text-muted-foreground" onClick={() => setShowPeople((v) => !v)}>{tr("{0} la liste des personnes envoyées", showPeople ? tr("Masquer") : tr("Voir"))}</button>
            {showPeople && (
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-0.5">
                {preview.people.map((p) => <li key={p.id}>{p.label} <span className="text-muted-foreground">{p.born ?? '?'}{p.died ? `–${p.died}` : ''}{p.living ? tr(" · vivant(e)") : ''}</span></li>)}
              </ul>
            )}
          </div>
        )}
        <div className="flex items-center gap-3">
          <Button disabled={!connected || !preview || !!sending || sum?.slotsFilled === 0} onClick={send}>{sending ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />{sending}</> : tr("Envoyer à GeneArt")}</Button>
          {!connected && <span className="text-sm text-muted-foreground">{tr("Connectez d’abord votre compte GeneArt.")}</span>}
        </div>
      </section>

      {result && (
        <section className="rounded-xl border border-brand/40 bg-brand/5 p-5 space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><Check className="h-4 w-4 text-brand" />{tr("C’est envoyé !")}</h2>
          <p className="text-sm">{tr("Votre affiche vous attend dans votre espace GeneArt ({0} case(s) remplie(s)). Choisissez le modèle, les couleurs, vérifiez l’aperçu, puis commandez.", result.filled)}</p>
          {result.failed.length > 0 && <p className="text-sm text-amber-600">{tr("{0} portrait(s) n’ont pas pu être envoyés ({1}). L’affiche n’est pas concernée.", result.failed.length, result.failed[0].reason)}</p>}
          {result.skippedPortraits.length > 0 && <p className="text-sm text-amber-600">{tr("{0} portrait(s) n’ont pas pu être préparés.", result.skippedPortraits.length)}</p>}
          <Button variant="outline" onClick={() => open(result.editUrl)} className="gap-1.5"><ExternalLink className="h-4 w-4" />{tr("Ouvrir dans GeneArt (modèle par défaut)")}</Button>
        </section>
      )}

      {connected && shop && <PosterShop projectId={shop.projectId} editUrl={shop.editUrl} projectName={shop.name} />}

      {connected && (
        <>
          <section className="rounded-xl border border-border p-5 space-y-3">
            <h2 className="font-semibold">{tr("Projets envoyés")}</h2>
            {projects.length === 0 && <p className="text-sm text-muted-foreground">{tr("Aucun projet pour le moment.")}</p>}
            {projects.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0"><div className="font-medium truncate">{p.name}</div><div className="text-xs text-muted-foreground">{tr("{0} personne(s){1} · {2}", p.people, p.mediaCount ? tr(" · {0} portrait(s)", p.mediaCount) : '', new Date(p.created).toLocaleDateString(LOCALE))}</div></div>
                <div className="flex gap-2 shrink-0">
                  {p.editUrl && <Button size="sm" onClick={() => { setShop({ projectId: p.id, editUrl: p.editUrl!, name: p.name }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{tr("Choisir un modèle")}</Button>}
                  {p.editUrl && <Button size="sm" variant="outline" onClick={() => open(p.editUrl!)}>{tr("Ouvrir")}</Button>}
                  <Button size="sm" variant="ghost" title={tr("Supprimer ce projet et ses portraits de GeneArt")} onClick={() => remove(p.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">{tr("Conservés 12 mois. Supprimer un projet efface ses portraits de GeneArt ; le brouillon d’affiche reste dans votre espace.")}</p>
          </section>
          <section className="rounded-xl border border-border p-5 space-y-3">
            <h2 className="font-semibold">{tr("Mes commandes")}</h2>
            {orders.length === 0 && <p className="text-sm text-muted-foreground">{tr("Aucune commande liée à votre compte GeneArt.")}</p>}
            {orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between text-sm">
                <div><div className="font-medium">{o.label}</div><div className="text-xs text-muted-foreground">{new Date(o.created).toLocaleDateString(LOCALE)} · {STATUS_LABEL[o.status] ?? o.status}</div></div>
                <div>{new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'EUR' }).format(o.price / 100)}</div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
