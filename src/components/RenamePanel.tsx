import { tr, LOCALE } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, RenameBatch, RenameItem, RenameOptions, RenamePiece, RenamePlan } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Undo2, X } from "lucide-react";

const PIECES: { id: RenamePiece; label: string }[] = [
  { id: "date", label: tr("Date") }, { id: "event", label: tr("Occasion") }, { id: "place", label: tr("Lieu") },
  { id: "people", label: tr("Personnes") }, { id: "original", label: tr("Nom d'origine") },
];
const DEFAULTS: RenameOptions = { pieces: ["date", "event", "place", "people"], style: "spaces", firstGivenOnly: false };
const MISSING = {
  date: tr("la date"), "date-doubt": tr("une date plausible (celle du fichier ne colle pas avec la vie des personnes)"), subject: tr("une personne ou un événement"),
  "act-type": tr("le type d'acte"), "act-people": tr("la personne concernée par l'acte"),
};
const PAGE = 100;
const KEY = "pw-rename-options";

function savedOptions(): RenameOptions {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const pieces = Array.isArray(o?.pieces) ? o.pieces.filter((p: RenamePiece) => PIECES.some(x => x.id === p)) : [];
    return pieces.length ? { pieces, style: o.style === "compact" ? "compact" : "spaces", firstGivenOnly: o.firstGivenOnly === true } : DEFAULTS;
  } catch { return DEFAULTS; }
}

/** Renommer d'après ce que l'on sait des photos : réglages, aperçu avant / après, puis annulation possible. */
export function RenamePanel({ selectedIds, onSelect, onDone }: { selectedIds: number[]; onSelect: (ids: number[]) => void; onDone: () => void }) {
  const [options, setOptions] = useState<RenameOptions>(savedOptions);
  const [plan, setPlan] = useState<RenamePlan | null>(null);
  const [history, setHistory] = useState<RenameBatch[]>([]);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [view, setView] = useState<"ready" | "todo">("ready");
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const turn = useRef(0);
  const scope = selectedIds.join(",");

  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    const ids = scope ? scope.split(",").map(Number) : null;
    const [p, h] = await Promise.all([api.renamePlan(ids, options), api.renameHistory()]);
    if (mine !== turn.current) return;   // un réglage plus récent est déjà parti
    if (!p.success) toast.error(p.error ?? tr("Aperçu impossible"));
    setPlan(p.success ? p : null);
    setHistory(h);
  }, [scope, options]);

  useEffect(() => { const t = setTimeout(() => { void refresh(); }, 150); return () => clearTimeout(t); }, [refresh]);
  useEffect(() => { setExcluded(new Set()); setShown(PAGE); setConfirming(false); }, [scope]);

  const change = (next: Partial<RenameOptions>) => {
    const o = { ...options, ...next };
    setOptions(o);
    setConfirming(false);
    localStorage.setItem(KEY, JSON.stringify(o));
  };
  const togglePiece = (id: RenamePiece) => {
    const on = options.pieces.includes(id);
    if (on && options.pieces.length === 1) return;
    change({ pieces: on ? options.pieces.filter(p => p !== id) : [...options.pieces, id] });
  };
  const movePiece = (id: RenamePiece, by: number) => {
    const list = [...options.pieces], i = list.indexOf(id), j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    change({ pieces: list });
  };

  const ready = useMemo(() => plan?.items.filter(i => i.status === "ready") ?? [], [plan]);
  const todo = useMemo(() => plan?.items.filter(i => i.status !== "ready") ?? [], [plan]);
  const chosen = ready.filter(i => !excluded.has(i.id));
  const todoCount = plan ? plan.counts.incomplete + plan.counts.blocked : 0;

  const finish = (errors: { name: string; error: string }[]) => {
    if (errors.length) toast.warning(tr("{0} {0|photo laissée telle quelle|photos laissées telles quelles}. {1} : {2}", errors.length, errors[0].name, errors[0].error));
    void refresh();
    onDone();
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.renameApply(chosen.map(i => ({ id: i.id, to: i.to! })), options);
      if (!r.success) { toast.error(r.error ?? tr("Renommage impossible")); return; }
      if (r.renamed) toast.success(tr("{0} {0|photo renommée|photos renommées}", r.renamed), { action: { label: tr("Annuler##défaire"), onClick: () => { void undo(r.batch); } }, duration: 10000 });
      setExcluded(new Set());
      finish(r.errors);
    } finally { setBusy(false); setConfirming(false); }
  };
  const undo = async (batch: string) => {
    setBusy(true);
    try {
      const r = await api.renameUndo(batch);
      if (!r.success) { toast.error(r.error ?? tr("Annulation impossible")); return; }
      if (r.restored) toast.success(tr("{0} {0|photo a retrouvé son nom|photos ont retrouvé leur nom}", r.restored));
      finish(r.errors);
    } finally { setBusy(false); }
  };

  const why = (i: RenameItem) => i.reason ?? tr("Il manque {0}", i.missing.map(m => MISSING[m]).join(tr(" et ")));
  const rows = (view === "ready" ? ready : todo).slice(0, shown);
  const listed = view === "ready" ? ready.length : todo.length;
  const undoable = history.filter(h => h.active > 0);

  return (
    <div className="space-y-6 max-w-4xl">
      <section className="card-dark rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold mb-1">{tr("Renommer les photos")}</h2>
          <p className="text-sm text-muted-foreground">{tr("Le nom est composé avec ce que PhotoWave sait : la date, l'occasion, le lieu et les personnes, de gauche à droite et sous leur nom de naissance. Rien ne change avant votre accord.")}</p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{tr("Ordre du nom")}</p>
          <div className="flex flex-wrap gap-2">
            {options.pieces.map((id, i) => {
              const label = PIECES.find(p => p.id === id)!.label;
              return (
                <div key={id} className="flex items-center rounded-md border border-border bg-muted/40 text-sm">
                  <button className="h-8 w-7 grid place-items-center text-muted-foreground hover:text-foreground disabled:opacity-25" disabled={i === 0} onClick={() => movePiece(id, -1)} aria-label={tr("Avancer « {0} »", label)}><ArrowLeft className="h-3.5 w-3.5" /></button>
                  <span className="px-1">{label}</span>
                  <button className="h-8 w-7 grid place-items-center text-muted-foreground hover:text-foreground disabled:opacity-25" disabled={i === options.pieces.length - 1} onClick={() => movePiece(id, 1)} aria-label={tr("Reculer « {0} »", label)}><ArrowRight className="h-3.5 w-3.5" /></button>
                  <button className="h-8 w-7 grid place-items-center text-muted-foreground hover:text-foreground disabled:opacity-25 border-l border-border" disabled={options.pieces.length === 1} onClick={() => togglePiece(id)} aria-label={tr("Retirer « {0} »", label)}><X className="h-3.5 w-3.5" /></button>
                </div>
              );
            })}
            {PIECES.filter(p => !options.pieces.includes(p.id)).map(p => (
              <button key={p.id} className="h-[34px] rounded-md border border-dashed border-border px-3 text-sm text-muted-foreground hover:text-foreground" onClick={() => togglePiece(p.id)}>+ {p.label}</button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <label className="flex items-center gap-2 cursor-pointer">
            <Checkbox checked={options.firstGivenOnly} onCheckedChange={v => change({ firstGivenOnly: v === true })} />{tr("Premier prénom seulement")}
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <Checkbox checked={options.style === "compact"} onCheckedChange={v => change({ style: v === true ? "compact" : "spaces" })} />{tr("Sans espaces dans les noms")}
          </label>
        </div>
      </section>

      <section className="card-dark rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold mr-auto">
            {selectedIds.length ? tr("Aperçu des photos sélectionnées") : tr("Aperçu de toute la photothèque")}
          </h2>
          {selectedIds.length > 0 && <Button variant="ghost" size="sm" onClick={() => onSelect([])}>{tr("Voir toute la photothèque")}</Button>}
        </div>

        {!plan ? <div className="h-24 rounded-lg skeleton" /> : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Filtrer l'aperçu")}>
              <Button size="sm" variant={view === "ready" ? "default" : "outline"} aria-pressed={view === "ready"} onClick={() => { setView("ready"); setShown(PAGE); }}>{tr("Prêtes ({0})", plan.counts.ready)}</Button>
              <Button size="sm" variant={view === "todo" ? "default" : "outline"} aria-pressed={view === "todo"} onClick={() => { setView("todo"); setShown(PAGE); }}>{tr("À compléter ({0})", todoCount)}</Button>
              {plan.counts.same > 0 && <span className="self-center text-sm text-muted-foreground">{tr("{0} déjà bien {0|nommée|nommées}", plan.counts.same)}</span>}
            </div>

            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">
                {view === "todo" ? tr("Rien à compléter.") : todoCount ? tr("Aucune photo n'est prête. Ajoutez une date et une personne ou un événement, puis revenez ici.") : tr("Aucune photo à renommer.")}
              </p>
            ) : (
              <ul className="divide-y divide-border border-y border-border max-h-[28rem] overflow-y-auto">
                {rows.map(i => (
                  <li key={i.id}>
                    <label className={`flex items-start gap-3 py-2.5 pr-2 ${view === "ready" ? "cursor-pointer" : ""}`}>
                      {view === "ready" && (
                        <Checkbox className="mt-0.5" checked={!excluded.has(i.id)} aria-label={tr("Renommer {0}", i.from)}
                          onCheckedChange={v => { setConfirming(false); setExcluded(prev => { const n = new Set(prev); if (v === true) n.delete(i.id); else n.add(i.id); return n; }); }} />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground break-all">{i.from}</span>
                        <span className={`block text-sm break-words ${view === "ready" ? "font-medium" : "text-muted-foreground"}`}>{view === "ready" ? i.to : why(i)}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {listed > shown && <Button variant="outline" size="sm" onClick={() => setShown(s => s + PAGE)}>{tr("Afficher la suite")}</Button>}
            {view === "todo" && todoCount > todo.length && listed <= shown && (
              <p className="text-xs text-muted-foreground">{tr("Seules les premières photos à compléter sont détaillées.")}</p>
            )}

            {view === "ready" && ready.length > 0 && (
              <div className="space-y-3">
                {plan.cloud.length > 0 && (
                  <p className="text-sm rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                    {tr("Ce dossier est synchronisé ({0}) : les nouveaux noms apparaîtront aussi sur vos autres appareils et chez les personnes avec qui il est partagé.", plan.cloud.join(", "))}
                  </p>
                )}
                {confirming ? (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3" role="alertdialog" aria-label={tr("Confirmer le renommage")}>
                    <p className="text-sm mr-auto">{tr("Renommer {0} {0|fichier|fichiers} sur votre ordinateur ? Vous pourrez annuler.", chosen.length)}</p>
                    <Button variant="outline" size="sm" onClick={() => setConfirming(false)} disabled={busy}>{tr("Pas maintenant")}</Button>
                    <Button size="sm" onClick={run} disabled={busy} autoFocus>{busy ? tr("Renommage…") : tr("Oui, renommer")}</Button>
                  </div>
                ) : (
                  <Button onClick={() => setConfirming(true)} disabled={busy || !chosen.length}>{tr("Renommer {0} {0|photo|photos}", chosen.length)}</Button>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {undoable.length > 0 && (
        <section className="card-dark rounded-xl p-6 space-y-3">
          <h2 className="text-base font-semibold">{tr("Derniers renommages")}</h2>
          <ul className="divide-y divide-border">
            {undoable.map(h => (
              <li key={h.batch} className="flex items-center gap-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{tr("{0} {0|photo|photos}, le {1}", h.active, new Date(h.ts * 1000).toLocaleString(LOCALE, { dateStyle: "long", timeStyle: "short" }))}</p>
                  <p className="text-xs text-muted-foreground truncate">{h.from} → {h.to}</p>
                </div>
                <Button variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={() => { void undo(h.batch); }}><Undo2 className="h-3.5 w-3.5" />{tr("Annuler##défaire")}</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
