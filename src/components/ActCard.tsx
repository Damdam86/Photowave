import { tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ActInfo, ActPerson } from "@/lib/api";
import { ACT_LABELS } from "@/lib/acts";

/** Ce que l'on sait d'un acte : date, lieu et personnes citées, chacune menant à sa fiche ou à ses autres actes. */
export function ActCard({ fileId, version = 0, heading = true, onLeave }: { fileId: number; version?: number; heading?: boolean; onLeave?: () => void }) {
  const [act, setAct] = useState<ActInfo | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    let off = false;
    setAct(null);
    api.actGet(fileId).then(r => { if (!off) setAct(r.act ?? null); }).catch(() => {});
    return () => { off = true; };
  }, [fileId, version]);
  if (!act?.type) return null;

  const go = (to: string) => { onLeave?.(); navigate(to); };
  const actsOf = (p: ActPerson) => `/acts?people=${encodeURIComponent(p.name)}`;
  const row = (p: ActPerson, role: string | null) => (
    <li key={p.id} className="flex items-baseline gap-2 py-1.5 text-sm">
      <span className="min-w-0 flex-1">
        {p.linked
          ? <button type="button" className="text-left font-medium hover:text-brand hover:underline" title={tr("Ouvrir la fiche de {0}", p.name)} onClick={() => go(`/family?person=${p.id}`)}>{p.name}</button>
          : <span className="font-medium" title={tr("Cette personne n'est pas encore dans l'arbre")}>{p.name}</span>}
        {role && <span className="text-muted-foreground"> · {role}</span>}
      </span>
      {p.acts > 1 && <button type="button" className="shrink-0 text-xs text-muted-foreground hover:text-brand hover:underline" aria-label={tr("Voir les {0} actes de {1}", p.acts, p.name)} onClick={() => go(actsOf(p))}>{tr("{0} actes", p.acts)}</button>}
    </li>
  );
  const date = act.date_text || act.tree.date, place = act.place || act.tree.place;
  return (
    <section aria-label={tr("L'acte")}>
      {heading && <h4 className="text-sm font-semibold">{act.title || ACT_LABELS[act.type]}</h4>}
      {(date || place) && <p className="mt-0.5 text-sm text-muted-foreground">{[date, place].filter(Boolean).join(" · ")}</p>}
      <ul className="mt-2 divide-y divide-border">
        {act.people.map(p => row(p, null))}
        {act.others.map(p => row(p, p.role || tr("cité")))}
      </ul>
    </section>
  );
}
