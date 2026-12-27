import { tr } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { api, ActInfo, ActType } from "@/lib/api";
import { ACT_LABELS } from "@/lib/acts";
import { DocumentViewer } from "@/components/DocumentViewer";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { X } from "lucide-react";

interface Known { id: string; name: string; birth: string }
interface Cited { id: string; name: string; role: string }

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const mainLabels = (t: ActType): string[] =>
  t === "birth" || t === "baptism" ? [tr("L'enfant")] : t === "death" || t === "burial" ? [tr("Le défunt")]
    : t === "marriage" || t === "contract" ? [tr("L'époux"), tr("L'épouse")] : t === "family-book" ? [tr("Première personne"), tr("Deuxième personne")] : [tr("Personne concernée")];

/** Choisir quelqu'un de l'arbre en tapant son nom, ou l'y ajouter. */
function PersonField({ label, known, value, onPick, onClear }: { label: string; known: Known[]; value: { id: string; name: string } | null; onPick: (p: { id: string; name: string }) => void; onClear?: () => void }) {
  const [text, setText] = useState("");
  const words = plain(text).split(/\s+/).filter(Boolean);
  const matches = useMemo(() => (words.length ? known.filter(k => { const n = plain(k.name); return words.every(w => n.includes(w)); }).slice(0, 6) : []), [text, known]);
  const create = async () => {
    try { const p = await api.createPerson(text.trim()); onPick({ id: p.id, name: p.name }); setText(""); }
    catch { toast.error(tr("Impossible d'ajouter cette personne")); }
  };
  if (value) {
    return (
      <div>
        <p className="text-xs text-muted-foreground mb-1">{label}</p>
        <div className="flex h-9 items-center justify-between rounded-md border border-border bg-muted/40 pl-3 pr-1 text-sm">
          <span className="truncate">{value.name}</span>
          <button type="button" className="h-7 w-7 grid place-items-center text-muted-foreground hover:text-foreground" onClick={onClear} aria-label={tr("Changer : {0}", label)}><X className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label className="block text-xs text-muted-foreground mb-1">{label}
        <Input className="mt-1 h-9 text-foreground" value={text} onChange={e => setText(e.target.value)} placeholder={tr("Tapez un nom")} autoComplete="off"
          onKeyDown={e => { if (e.key === "Enter" && matches.length) { e.preventDefault(); onPick(matches[0]); setText(""); } }} />
      </label>
      {words.length > 0 && (
        <ul className="rounded-md border border-border divide-y divide-border text-sm">
          {matches.map(k => (
            <li key={k.id}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-muted" onClick={() => { onPick(k); setText(""); }}>{k.name}{k.birth && <span className="text-muted-foreground"> · {k.birth}</span>}</button></li>
          ))}
          {text.trim().length > 2 && <li><button type="button" className="w-full px-3 py-1.5 text-left text-muted-foreground hover:bg-muted" onClick={create}>{tr("Ajouter « {0} » à l'arbre", text.trim())}</button></li>}
        </ul>
      )}
    </div>
  );
}

/** Décrire un acte : de quoi il s'agit, qui il concerne, qui y est cité. Le nom du fichier en découle ensuite. */
export function ActDetails({ fileIds, open, onOpenChange, onSaved }: { fileIds: number[]; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [type, setType] = useState<ActType | "">("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [place, setPlace] = useState("");
  const [mains, setMains] = useState<({ id: string; name: string } | null)[]>([null, null]);
  const [others, setOthers] = useState<Cited[]>([]);
  const [complete, setComplete] = useState(true);
  const [known, setKnown] = useState<Known[]>([]);
  const [tree, setTree] = useState<{ date: string | null; place: string | null }>({ date: null, place: null });
  const [busy, setBusy] = useState(false);

  const fill = (a: ActInfo | null) => {
    setType(a?.type ?? ""); setTitle(a?.title ?? ""); setDate(a?.date_text ?? ""); setPlace(a?.place ?? "");
    setMains([a?.people[0] ?? null, a?.people[1] ?? null]);
    setOthers((a?.others ?? []).map(o => ({ id: o.id, name: o.name, role: o.role ?? "" })));
    setComplete(true);
  };
  const first = fileIds[0];
  useEffect(() => {
    if (!open || !first) return;
    let off = false;
    fill(null);
    api.actGet(first).then(r => { if (!off && r.act) fill(r.act); }).catch(() => {});
    window.electronAPI!.invoke("pg:persons:list").then((l: { id: string; first_name: string; last_name: string; birth_date?: string }[]) => {
      if (!off) setKnown((l ?? []).map(p => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(" "), birth: p.birth_date ?? "" })));
    }).catch(() => {});
    return () => { off = true; };
  }, [open, first]);

  const labels = type ? mainLabels(type) : [];
  const chosen = mains.slice(0, labels.length).filter((m): m is { id: string; name: string } => !!m);
  const key = chosen.map(c => c.id).join(",");
  useEffect(() => {
    if (!type || !key) { setTree({ date: null, place: null }); return; }
    let off = false;
    api.actKnown(type, key.split(",")).then(r => { if (!off) setTree({ date: r.date ?? null, place: r.place ?? null }); }).catch(() => {});
    return () => { off = true; };
  }, [type, key]);

  const save = async () => {
    if (!type) return;
    setBusy(true);
    try {
      const r = await api.actSave({ fileIds, type, title, date, place, people: chosen.map(c => c.id), others: others.map(o => ({ id: o.id, role: o.role })), complete });
      if (!r.success) { toast.error(r.error ?? tr("Enregistrement impossible")); return; }
      toast.success(chosen.length ? tr("Acte enregistré et joint à la fiche de {0}", chosen.map(c => c.name).join(", ")) : tr("Acte enregistré"));
      onOpenChange(false);
      onSaved();
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[90vh] max-w-6xl flex-col gap-0 overflow-hidden p-0 md:flex-row">
        <DocumentViewer sources={fileIds.map(file => ({ file }))} className="min-h-0 flex-1" />
        <div className="flex min-h-0 w-full shrink-0 flex-col gap-4 overflow-y-auto border-l border-border p-6 md:w-[420px]">
        <DialogHeader><DialogTitle>{fileIds.length > 1 ? tr("Décrire cet acte de {0} pages", fileIds.length) : tr("Décrire cet acte")}</DialogTitle></DialogHeader>
        <DialogDescription>
          {fileIds.length > 1 ? tr("Les mêmes informations seront données à tous les fichiers choisis. Pour des actes différents, décrivez-les un par un.") : tr("L'acte sera joint à la fiche de chaque personne citée. Le fichier reste à sa place.")}
        </DialogDescription>
        <div className="space-y-4">
          <Select value={type} onValueChange={v => setType(v as ActType)}>
            <SelectTrigger aria-label={tr("Type d'acte")}><SelectValue placeholder={tr("De quoi s'agit-il ?")} /></SelectTrigger>
            <SelectContent>{(Object.keys(ACT_LABELS) as ActType[]).map(t => <SelectItem key={t} value={t}>{ACT_LABELS[t]}</SelectItem>)}</SelectContent>
          </Select>
          {type === "other" && <Input value={title} maxLength={60} onChange={e => setTitle(e.target.value)} placeholder={tr("Nom du document (carte d'identité, faire-part…)")} aria-label={tr("Nom du document")} />}
          {type && (
            <>
              <div className="grid gap-3">
                {labels.map((l, i) => (
                  <PersonField key={`${type}-${i}`} label={l} known={known} value={mains[i]}
                    onPick={p => setMains(m => m.map((x, j) => (j === i ? { id: p.id, name: p.name } : x)))} onClear={() => setMains(m => m.map((x, j) => (j === i ? null : x)))} />
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-muted-foreground">{tr("Date")}
                  <Input className="mt-1 h-9 text-foreground" value={date} onChange={e => setDate(e.target.value)} placeholder={tree.date ? tr("{0} (d'après l'arbre)", tree.date) : tr("12 juin 1941, vers 1850…")} />
                </label>
                <label className="block text-xs text-muted-foreground">{tr("Lieu")}
                  <Input className="mt-1 h-9 text-foreground" value={place} onChange={e => setPlace(e.target.value)} placeholder={tree.place ? tr("{0} (d'après l'arbre)", tree.place) : tr("Commune")} />
                </label>
              </div>
              <div className="space-y-2">
                {others.map((o, i) => (
                  <div key={o.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 truncate">{o.name}</span>
                    <Input className="h-8 w-40" value={o.role} list="act-roles" maxLength={40} placeholder={tr("Rôle : témoin…")} aria-label={tr("Rôle de {0}", o.name)}
                      onChange={e => setOthers(l => l.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} />
                    <button type="button" className="h-8 w-8 grid place-items-center text-muted-foreground hover:text-foreground" aria-label={tr("Retirer {0}", o.name)} onClick={() => setOthers(l => l.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                <datalist id="act-roles">{[tr("témoin"), tr("parrain"), tr("marraine"), tr("père"), tr("mère"), tr("déclarant")].map(r => <option key={r} value={r} />)}</datalist>
                <PersonField label={tr("Témoins et autres personnes citées (facultatif)")} known={known.filter(k => !others.some(o => o.id === k.id) && !chosen.some(c => c.id === k.id))} value={null}
                  onPick={p => setOthers(l => [...l, { id: p.id, name: p.name, role: "" }])} />
              </div>
              {(type === "birth" || type === "death" || type === "marriage") && (
                <label className="flex items-start gap-2 text-sm cursor-pointer">
                  <Checkbox className="mt-0.5" checked={complete} onCheckedChange={v => setComplete(v === true)} />
                  <span>{type === "marriage" ? tr("Compléter l'arbre : lier les époux, et ajouter la date et le lieu s'ils manquent") : tr("Compléter l'arbre avec cette date et ce lieu s'ils manquent")}</span>
                </label>
              )}
            </>
          )}
        </div>
        <DialogFooter className="mt-auto pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Annuler")}</Button>
          <Button onClick={save} disabled={!type || busy}>{tr("Enregistrer")}</Button>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
