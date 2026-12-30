import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Person } from "@/lib/api";
import { tr } from "@/lib/i18n";

const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const years = (p: Person) => (p.birth_year || p.death_year ? `${p.birth_year ?? "?"}-${p.death_year ?? ""}` : "");

/** Choisir des fiches de l'arbre par leur nom ; les années départagent les homonymes. */
export function PeoplePicker({ persons, value, onChange }: { persons: Person[]; value: { id: string; name: string }[]; onChange: (v: { id: string; name: string }[]) => void }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0), [open, setOpen] = useState(false);
  const found = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/).filter(Boolean);
    return persons.filter((p) => !value.some((v) => v.id === p.id) && words.every((w) => norm(p.name).includes(w)) && (words.length > 0 || p.photo_count > 0))
      .sort((a, b) => b.photo_count - a.photo_count || a.name.localeCompare(b.name)).slice(0, 8);
  }, [persons, q, value]);
  const add = (p: Person) => { onChange([...value, { id: p.id, name: p.name }]); setQ(""); setAt(0); setOpen(false); };
  return (
    <div className="space-y-2">
      {value.length > 0 && <div className="flex flex-wrap gap-1.5">{value.map((v) => (
        <span key={v.id} className="inline-flex items-center gap-1 rounded-full border border-brand bg-brand/15 py-1 pl-3 pr-1 text-sm">
          {v.name}
          <button type="button" className="rounded-full p-1 hover:bg-brand/20" aria-label={tr("Retirer {0}", v.name)} onClick={() => onChange(value.filter((x) => x.id !== v.id))}><X className="h-3.5 w-3.5" /></button>
        </span>
      ))}</div>}
      <div className="relative">
        <Input id="album-people" value={q} autoComplete="off" role="combobox" aria-expanded={open && found.length > 0} aria-controls="album-people-list"
          placeholder={value.length ? tr("Ajouter une autre personne…") : tr("Nom d'une personne de l'arbre…")}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); setAt((n) => Math.max(0, Math.min(found.length - 1, n + (e.key === "ArrowDown" ? 1 : -1)))); }
            if (e.key === "Enter" && open && found[at]) { e.preventDefault(); add(found[at]); }
            if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
          }} />
        {open && found.length > 0 && <ul id="album-people-list" role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-lg">
          {found.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); add(p); }} onMouseEnter={() => setAt(i)}
              className={`flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm ${i === at ? "bg-muted" : ""}`}>
              <span className="truncate">{p.name}</span><span className="shrink-0 text-xs text-muted-foreground">{years(p)}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{tr("{0} {0|photo|photos}", p.photo_count)}</span>
            </li>
          ))}
        </ul>}
        {open && q.trim() && !found.length && <p className="mt-1 text-xs text-muted-foreground">{tr("Personne de ce nom dans l'arbre.")}</p>}
      </div>
    </div>
  );
}
