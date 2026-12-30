// Sa vie année par année (ses événements en gras, ceux de ses proches en gris, ses photos datées) et, à droite, ce qu'il reste à chercher.
import { tr } from "@/lib/i18n";
import React, { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { historyBetween } from '@/lib/history';
import { UNION_KINDS, eventLabel } from '@/lib/eventLabels';
import { ActsToFind } from '../ActsToFind';
import { Fold } from '../Fold';
import { PersonResearch } from '../GenealogistTools';
import { SearchLinks } from '../SearchLinks';
import { Chip, Name, ProofTag, town, useContext, useFacts, useThumb, type FactRow, type Photo } from './shared';

const KEY = 'pw-life';
const saved = () => { try { return { kin: true, photos: true, history: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { kin: true, photos: true, history: false }; } };
const titleOf = (r: FactRow) => (r.kind === 'birth' ? tr("Naissance") : r.kind === 'death' ? tr("Décès") : r.kind === 'union' ? tr("{0} avec {1}", UNION_KINDS[r.type] ?? r.type, r.partner!.name) : r.owner ? tr("{0} ({1}) chez {2}", eventLabel(r.type), tr(r.role ?? ''), r.owner.name) : eventLabel(r.type));

function PhotoCell({ photo }: { photo: Photo }) {
  const src = useThumb(photo.id);
  return <span className="flex items-center gap-2.5"><span className="h-9 w-12 shrink-0 overflow-hidden border-2 border-[#ece7dc] bg-muted">{src && <img src={src} alt="" className="h-full w-full object-cover" />}</span><span className="truncate">{tr("Photo : {0}", photo.name)}</span></span>;
}

export function LifeResearch({ name, id, refresh, onOpenById, onSheet, onPhotos }: { name: string; id: string; refresh: unknown; onOpenById: (id: string) => void; onSheet: (key?: string) => void; onPhotos: (name: string, year?: number) => void }) {
  const [facts] = useFacts(id, refresh), context = useContext(id, refresh);
  const [show, setShow] = useState<{ kin: boolean; photos: boolean; history: boolean }>(saved);
  const toggle = (k: keyof typeof show) => setShow((s) => { const n = { ...s, [k]: !s[k] }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* préférence non conservée */ } return n; });
  const own = facts?.rows ?? [], undated = own.filter((r) => r.from == null), b = facts?.person.birthYear, last = facts?.person.deathYear ?? (b != null ? Math.min(b + 90, new Date().getFullYear()) : null);
  // Les photos d'une même année tiennent sur une ligne : la première, et le nombre des autres.
  const byYear = new Map<number, Photo[]>();
  for (const f of context?.photos ?? []) byYear.set(f.year, [...(byYear.get(f.year) ?? []), f]);
  type Line = { key: string; from: number; order: number; cells: [React.ReactNode, React.ReactNode, React.ReactNode, React.ReactNode, React.ReactNode]; tone: string; open?: () => void };
  const lines: Line[] = [
    ...own.filter((r) => r.from != null).map((r): Line => ({ key: r.key, from: r.from!, order: r.kind === 'birth' ? 0 : r.kind === 'death' ? 9 : 2, tone: '', open: () => onSheet(r.key), cells: [r.date, r.age, <span key="t"><b className="font-semibold">{titleOf(r)}</b>{r.kind === 'event' && r.text && <span className="text-muted-foreground"> · {r.text.split('\n')[0].slice(0, 90)}</span>}</span>, town(r.place), <ProofTag key="p" proof={r.proof} />] })),
    ...(show.kin ? context?.items ?? [] : []).map((i, n): Line => ({ key: `k${n}`, from: i.from, order: 3, tone: 'text-muted-foreground', open: () => onOpenById(i.otherId), cells: [i.date || i.year, i.age, i.label, town(i.place), null] })),
    ...(show.photos ? [...byYear.values()] : []).map((l): Line => ({ key: `p${l[0].id}`, from: l[0].from, order: 4, tone: '', open: () => onPhotos(name, l[0].year), cells: [l[0].date || l[0].year, l[0].age, <span key="t" className="flex items-center gap-2"><PhotoCell photo={l[0]} />{l.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{tr("et {0} {0|autre|autres}", l.length - 1)}</span>}</span>, town(l[0].place), null] })),
    ...(show.history && b != null && last != null ? historyBetween(b, last) : []).map((h, n): Line => ({ key: `h${n}`, from: Math.max(h.from, b!) * 10000, order: 1, tone: 'italic text-muted-foreground', cells: [h.to ? `${h.from}–${h.to}` : h.from, null, h.label, '', null] })),
  ].sort((x, y) => x.from - y.from || x.order - y.order);

  return (
    <div className="grid gap-3 xl:h-full xl:min-h-0 xl:grid-cols-[minmax(0,1fr)_minmax(300px,340px)] 2xl:grid-cols-[minmax(0,1fr)_400px] xl:grid-rows-[minmax(0,1fr)]" data-testid="view-life">
      <section className="flex min-h-[420px] flex-col rounded-xl border border-border bg-card xl:min-h-0">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3"><h2 className="mr-auto text-lg"><Name name={name} /> <span className="text-sm text-muted-foreground">{tr("sa vie, année par année")}</span></h2>
          <Chip on={show.kin} onClick={() => toggle('kin')}>{tr("Ses proches")}</Chip><Chip on={show.photos} onClick={() => toggle('photos')}>{tr("Ses photos")}</Chip><Chip on={show.history} onClick={() => toggle('history')}>{tr("Histoire de France")}</Chip></div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[560px] table-fixed text-sm">
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground shadow-[0_1px_0_hsl(var(--border))]"><tr><th className="w-36 px-4 py-2 font-medium">{tr("Date")}</th><th className="w-10 font-medium">{tr("Âge")}</th><th className="font-medium">{tr("Événement")}</th><th className="w-24 font-medium 2xl:w-36">{tr("Lieu")}</th><th className="w-24 font-medium">{tr("Preuve")}</th></tr></thead>
            <tbody>
              {lines.map((l) => <tr key={l.key} onClick={l.open} className={`border-b border-border ${l.tone} ${l.open ? 'cursor-pointer hover:bg-muted/50' : ''}`}>
                <td className="px-4 py-2 align-middle">{l.cells[0]}</td><td className="tabular-nums text-muted-foreground">{l.cells[1]}</td><td className="truncate pr-3">{l.open ? <button type="button" className="max-w-full truncate text-left">{l.cells[2]}</button> : l.cells[2]}</td><td className="truncate pr-2">{l.cells[3]}</td><td>{l.cells[4]}</td></tr>)}
            </tbody>
          </table>
          {facts && lines.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">{tr("Aucune date connue pour l'instant.")}</p>}
          {undated.length > 0 && <p className="px-4 py-3 text-sm text-muted-foreground">{tr("Sans date :")}{" "}{undated.map((r, i) => <React.Fragment key={r.key}>{i > 0 && ', '}<button type="button" className="text-foreground hover:text-brand hover:underline" onClick={() => onSheet(r.key)}>{titleOf(r)}</button></React.Fragment>)}</p>}
        </div>
      </section>
      <div className="space-y-3 xl:overflow-y-auto">
        <ActsToFind key={`a${id}`} id="vie-actes" open personId={id} refreshKey={refresh} />
        <Fold id="vie-journal" open icon={<ClipboardList size={13} />} title={tr("Journal de recherches")}><PersonResearch key={id} personId={id} /></Fold>
        <SearchLinks key={`s${id}`} id="vie-ailleurs" open personId={id} name={name} />
      </div>
    </div>
  );
}
