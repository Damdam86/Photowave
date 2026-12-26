// Index des lieux : arbre pays > département > commune, avec le nombre d'événements ; un clic montre qui est lié au lieu.

import { tr } from "@/lib/i18n";
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
interface Place { id: string; name: string; total: number; births: number; deaths: number; events: number; unions: number; parts: string[] }
interface Node { label: string; total: number; places: Place[]; children: Map<string, Node> }
const TYPES: Record<string, string> = { baptism: tr("Baptême"), marriage: tr("Mariage"), burial: tr("Inhumation"), residence: tr("Résidence"), occupation: tr("Profession"), military: tr("Service militaire"), migration: tr("Migration"), education: tr("Études"), 'birth-registration': tr("Déclaration de naissance"), 'death-registration': tr("Déclaration de décès") };
interface Who { births: { id: string; name: string; date: string | null }[]; deaths: { id: string; name: string; date: string | null }[]; events: { id: string; name: string; type: string; date: string | null }[]; unions: { id: string; a_id: string; a_name: string; b_name: string; date: string | null }[] }

function build(places: Place[]): Node {
  const root: Node = { label: '', total: 0, places: [], children: new Map() };
  for (const p of places) {
    let n = root; n.total += p.total;
    p.parts.slice(0, -1).forEach((part) => {
      if (!n.children.has(part)) n.children.set(part, { label: part, total: 0, places: [], children: new Map() });
      n = n.children.get(part)!; n.total += p.total;
    });
    n.places.push(p);
  }
  return root;
}

function Branch({ node, depth, onPick, picked }: { node: Node; depth: number; onPick: (p: Place) => void; picked?: string }) {
  const [open, setOpen] = useState(depth < 1);
  return (
    <li>
      {node.label && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-1 text-sm py-0.5 hover:text-brand" style={{ paddingLeft: depth * 14 }}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{node.label}<span className="text-xs text-muted-foreground">({node.total})</span>
        </button>
      )}
      {(open || !node.label) && (
        <ul>
          {[...node.children.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr')).map((c) => <Branch key={c.label} node={c} depth={depth + 1} onPick={onPick} picked={picked} />)}
          {node.places.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} aria-pressed={picked === p.id} className={`flex items-center gap-1 text-sm py-0.5 hover:text-brand ${picked === p.id ? 'text-brand font-medium' : ''}`} style={{ paddingLeft: (depth + 1) * 14 }}>
                <MapPin size={11} />{p.parts[p.parts.length - 1]}<span className="text-xs text-muted-foreground">({p.total})</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function PlacesDialog({ open, onOpenChange, onOpenPerson }: { open: boolean; onOpenChange: (o: boolean) => void; onOpenPerson: (id: string) => void }) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [picked, setPicked] = useState<Place | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  useEffect(() => { if (open) { setPicked(null); setWho(null); invoke('places:index').then((r) => setPlaces(r?.places ?? [])).catch(() => {}); } }, [open]);
  const tree = useMemo(() => build(places), [places]);
  const pick = async (p: Place) => { setPicked(p); const r = await invoke('places:people', p.id); setWho(r?.success ? r : null); };
  const go = (id: string) => { onOpenChange(false); onOpenPerson(id); };
  const person = (id: string, name: string, extra: string, k: string) => (
    <li key={k}><button type="button" className="text-sm hover:text-brand text-left" onClick={() => go(id)}>{name}</button> <span className="text-xs text-muted-foreground">{extra}</span></li>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MapPin size={16} />{tr("Lieux de l'arbre")}</DialogTitle>
          <DialogDescription>{tr("Écrivez un lieu du plus précis au plus large, séparé par des virgules (« Mâcon, Saône-et-Loire, France ») : il se range alors tout seul sous son département et son pays.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 min-h-[16rem]">
          <ul className="overflow-y-auto max-h-[55vh] border border-border rounded-md p-2" aria-label={tr("Arborescence des lieux")}>
            {places.length === 0 ? <li className="text-sm text-muted-foreground p-2">{tr("Aucun lieu enregistré pour l'instant.")}</li> : <Branch node={tree} depth={-1} onPick={pick} picked={picked?.id} />}
          </ul>
          <div className="overflow-y-auto max-h-[55vh] text-sm" aria-live="polite">
            {!picked ? <p className="text-muted-foreground">{tr("Choisissez un lieu pour voir qui y est lié.")}</p> : (
              <div className="space-y-3">
                <h3 className="font-medium">{picked.name}</h3>
                {who && who.births.length > 0 && <div><div className="eyebrow">{tr("Naissances")}</div><ul>{who.births.map((p) => person(p.id, p.name, p.date ?? '', `b${p.id}`))}</ul></div>}
                {who && who.deaths.length > 0 && <div><div className="eyebrow">{tr("Décès")}</div><ul>{who.deaths.map((p) => person(p.id, p.name, p.date ?? '', `d${p.id}`))}</ul></div>}
                {who && who.unions.length > 0 && <div><div className="eyebrow">{tr("Mariages et unions")}</div><ul>{who.unions.map((u) => person(u.a_id, tr("{0} et {1}", u.a_name, u.b_name), u.date ?? '', `u${u.id}`))}</ul></div>}
                {who && who.events.length > 0 && <div><div className="eyebrow">{tr("Autres événements")}</div><ul>{who.events.map((e, i) => person(e.id, e.name, `${TYPES[e.type] ?? e.type}${e.date ? ` · ${e.date}` : ''}`, `e${e.id}${i}`))}</ul></div>}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
