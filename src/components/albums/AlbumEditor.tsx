// Fenêtre d'un album : soit vide, à remplir à la main, soit rempli tout seul d'après des filtres, avec le résultat sous les yeux.
import { useEffect, useRef, useState } from "react";
import { FolderPlus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhotoThumb } from "@/components/PhotoThumb";
import TagsInput from "@/components/TagsInput";
import { api, type Person, type SmartRule } from "@/lib/api";
import { tr } from "@/lib/i18n";
import { ruleName } from "@/lib/smartRule";
import { PeoplePicker } from "./PeoplePicker";

/** Album à créer (`id` absent) ou à modifier. `rule` null = album rempli à la main. */
export interface AlbumDraft { id?: number; name: string; rule: SmartRule | null }

const pill = (on: boolean) => `rounded-full border px-3 py-1 text-sm transition-colors ${on ? "border-brand bg-brand/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`;
const hasFilter = (r: SmartRule) => Object.entries(r).some(([k, v]) => !["together", "sure"].includes(k) && (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== "" && v !== false && v !== 0));

export function AlbumEditor({ draft, persons, places, tags, home, onClose, onSaved }: {
  draft: AlbumDraft | null; persons: Person[]; places: string[]; tags: string[]; home: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(""), [named, setNamed] = useState(false);      // `named` : nom choisi par l'utilisateur, on n'y touche plus
  const [auto, setAuto] = useState(true), [rule, setRule] = useState<SmartRule>({}), [period, setPeriod] = useState<"years" | "days">("years");
  const [seen, setSeen] = useState<{ count: number; ids: number[] } | null>(null), [busy, setBusy] = useState(false);
  const req = useRef(0);

  useEffect(() => {
    if (!draft) return;
    const r = { ...(draft.rule ?? {}) };
    // Ancienne règle par noms : on retrouve les fiches quand chaque nom n'en désigne qu'une.
    if (r.people?.length && !r.personIds) { const ids = r.people.map((n) => persons.filter((p) => p.name === n)); if (ids.every((l) => l.length === 1)) r.personIds = ids.map((l) => l[0].id); }
    setName(draft.name); setNamed(!!draft.name); setAuto(draft.id ? !!draft.rule : true); setSeen(null);
    setRule(draft.id || draft.rule ? r : { sure: true }); setPeriod(r.dateFrom || r.dateTo ? "days" : "years");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- la saisie ne repart de zéro qu'à l'ouverture
  }, [draft]);

  const set = (patch: Partial<SmartRule>) => setRule((r) => ({ ...r, ...patch }));
  const key = JSON.stringify(rule), filled = hasFilter(rule);
  useEffect(() => {
    if (!draft || !auto) return;
    const r: SmartRule = JSON.parse(key);
    const n = ++req.current;
    if (!hasFilter(r)) { setSeen(null); return; }
    const t = setTimeout(() => { api.previewRule(r).then((p) => { if (n === req.current && p.success) setSeen(p); }).catch(() => {}); }, 200);
    return () => clearTimeout(t);
  }, [draft, auto, key]);

  const title = named ? name : auto && filled ? ruleName(rule) : name;
  const people = (rule.personIds ?? []).map((id, i) => ({ id, name: rule.people?.[i] ?? persons.find((p) => p.id === id)?.name ?? "" }));
  const byName = !rule.personIds && !!rule.people?.length;
  const year = (v: string) => (/^\d{4}$/.test(v) ? Number(v) : undefined);
  const save = async () => {
    if (!title.trim() || (auto && !filled) || busy) return;
    setBusy(true);
    const send = auto ? rule : null;
    const res = await (draft?.id ? api.updateValb(draft.id, title.trim(), send) : api.createValb(title.trim(), send)).catch(() => ({ error: tr("Action impossible") })) as { error?: string };
    setBusy(false);
    if (res.error) { toast.error(res.error); return; }
    toast.success(draft?.id ? tr("Album modifié") : tr("Album « {0} » créé", title.trim()));
    onSaved(); onClose();
  };

  return (
    <Dialog open={!!draft} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={`max-h-[92vh] overflow-y-auto ${auto ? "max-w-4xl" : "max-w-lg"}`}>
        <DialogHeader>
          <DialogTitle>{draft?.id ? tr("Modifier l'album") : tr("Nouvel album")}</DialogTitle>
          <DialogDescription>{auto ? tr("L'album contient toujours les photos qui correspondent. Les prochaines y entreront toutes seules.") : tr("Un album vide : vous y ajouterez ensuite des photos en les sélectionnant dans la bibliothèque.")}</DialogDescription>
        </DialogHeader>
        {!draft?.id && <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Façon de remplir l'album")}>
          <button type="button" className={pill(auto)} aria-pressed={auto} onClick={() => setAuto(true)}><Sparkles className="mr-1.5 inline h-3.5 w-3.5" />{tr("D'après des filtres")}</button>
          <button type="button" className={pill(!auto)} aria-pressed={!auto} onClick={() => setAuto(false)}><FolderPlus className="mr-1.5 inline h-3.5 w-3.5" />{tr("Vide, je choisis les photos")}</button>
        </div>}

        {auto && <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
          <div className="min-w-0 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="album-people">{tr("Qui est sur la photo")}</Label>
              {byName
                ? <p className="text-sm">{rule.people!.join(", ")}{" "}<button type="button" className="text-brand underline" onClick={() => set({ people: undefined })}>{tr("Choisir d'autres personnes")}</button></p>
                : <PeoplePicker persons={persons} value={people} onChange={(v) => set({ personIds: v.length ? v.map((p) => p.id) : undefined, people: v.length ? v.map((p) => p.name) : undefined, together: v.length > 1 ? (people.length > 1 ? rule.together : true) : undefined })} />}
              {(people.length > 1 || (rule.people?.length ?? 0) > 1) && <div className="flex flex-wrap gap-2">
                <button type="button" className={pill(!!rule.together)} aria-pressed={!!rule.together} onClick={() => set({ together: true })}>{tr("Ensemble sur la photo")}</button>
                <button type="button" className={pill(!rule.together)} aria-pressed={!rule.together} onClick={() => set({ together: undefined })}>{tr("Au moins une d'entre elles")}</button>
              </div>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="album-place">{tr("Où")}</Label>
              <Input id="album-place" list="album-places" value={rule.location ?? ""} placeholder={tr("Ville, département, pays…")} onChange={(e) => set({ location: e.target.value || undefined })} />
              <datalist id="album-places">{places.map((p) => <option key={p} value={p} />)}</datalist>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={!!rule.awayFrom?.length} disabled={!home && !rule.awayFrom?.length} onCheckedChange={(c) => set({ awayFrom: c === true ? [home as string] : undefined })} />
                {tr("En voyage : seulement les photos prises ailleurs que chez nous")}
              </label>
              {rule.awayFrom && <div className="flex items-center gap-2 pl-6 text-sm"><Label htmlFor="album-home" className="shrink-0 font-normal text-muted-foreground">{tr("Chez nous :")}</Label>
                <Input id="album-home" className="h-8" defaultValue={rule.awayFrom.join(", ")} onChange={(e) => { const l = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); if (l.length) set({ awayFrom: l }); }} /></div>}
              {!home && <p className="text-xs text-muted-foreground">{tr("Pour reconnaître les voyages, vos photos doivent avoir un lieu.")}</p>}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-3"><Label>{tr("Quand")}</Label>
                <button type="button" className="text-xs text-brand underline" onClick={() => { setPeriod(period === "years" ? "days" : "years"); set({ yearFrom: undefined, yearTo: undefined, dateFrom: undefined, dateTo: undefined }); }}>{period === "years" ? tr("Choisir des jours précis") : tr("Choisir des années")}</button></div>
              <div className="flex flex-wrap items-center gap-2 text-sm">{period === "years" ? <>
                {tr("de##année")}<Input key={`f${draft?.id}`} type="number" className="w-28" aria-label={tr("Première année")} placeholder="1960" defaultValue={rule.yearFrom ?? ""} onChange={(e) => set({ yearFrom: year(e.target.value) })} />
                {tr("à##année")}<Input key={`t${draft?.id}`} type="number" className="w-28" aria-label={tr("Dernière année")} placeholder="1975" defaultValue={rule.yearTo ?? ""} onChange={(e) => set({ yearTo: year(e.target.value) })} />
              </> : <>
                {tr("du##jour")}<Input type="date" className="w-40" aria-label={tr("Premier jour")} value={rule.dateFrom ?? ""} onChange={(e) => set({ dateFrom: e.target.value || undefined })} />
                {tr("au##jour")}<Input type="date" className="w-40" aria-label={tr("Dernier jour")} value={rule.dateTo ?? ""} onChange={(e) => set({ dateTo: e.target.value || undefined })} />
              </>}</div>
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!rule.sure} onCheckedChange={(c) => set({ sure: c === true || undefined })} />{tr("Ignorer les dates devinées (scans, fichiers copiés)")}</label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>{tr("Mots-clés")}</Label><TagsInput value={rule.tags ?? []} onChange={(v) => set({ tags: v.length ? v : undefined })} placeholder={tags.length ? tr("Ex. : {0}", tags.slice(0, 2).join(", ")) : tr("vacances, Noël…")} /></div>
              <div className="space-y-2"><Label htmlFor="album-query">{tr("Texte")}</Label><Input id="album-query" value={rule.query ?? ""} placeholder={tr("Nom de fichier, commentaire…")} onChange={(e) => set({ query: e.target.value || undefined })} /></div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={pill(!!rule.favorite)} aria-pressed={!!rule.favorite} onClick={() => set({ favorite: rule.favorite ? undefined : true })}>{tr("Favoris seulement")}</button>
              {[3, 4, 5].map((n) => <button key={n} type="button" className={pill(rule.minRating === n)} aria-pressed={rule.minRating === n} onClick={() => set({ minRating: rule.minRating === n ? undefined : n })}>{tr("{0}★ et plus", n)}</button>)}
            </div>
          </div>

          <div className="min-w-0 space-y-2" data-testid="album-preview" aria-live="polite">
            <p className="text-sm font-medium">{!filled ? tr("Choisissez au moins un filtre") : seen ? tr("{0} {0|photo|photos} pour l'instant", seen.count) : tr("Recherche…")}</p>
            {filled && seen && (seen.ids.length
              ? <div className="grid grid-cols-3 gap-1">{seen.ids.map((id) => <div key={id} className="aspect-square overflow-hidden rounded bg-muted/40"><PhotoThumb fileId={id} alt="" className="h-full w-full object-cover" /></div>)}</div>
              : <p className="text-xs text-muted-foreground">{tr("Aucune photo ne réunit tout cela. Enlevez un filtre, ou identifiez d'abord les visages.")}</p>)}
          </div>
        </div>}

        <div className="space-y-2"><Label htmlFor="album-name">{tr("Nom de l'album")}</Label>
          <Input id="album-name" value={title} placeholder={tr("Nom de l'album…")} autoFocus={!auto} onChange={(e) => { setNamed(true); setName(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr("Annuler")}</Button>
          <Button onClick={save} disabled={busy || !title.trim() || (auto && !filled)}>{draft?.id ? tr("Enregistrer") : tr("Créer l'album")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
