// Dates dans les calendriers d'époque : équivalent grégorien d'une date saisie, et convertisseur entre calendriers.

import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { CalendarDays, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { weekdayOfText } from '@/lib/history';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const invoke = (channel: string, ...args: unknown[]) => window.electronAPI!.invoke(channel, ...args);
const CAL_LABEL: Record<string, string> = { republicain: tr("calendrier républicain"), julien: tr("calendrier julien"), hebreu: tr("calendrier hébraïque") };

/** Sous un champ de date : « = 9 novembre 1799 (grégorien) » quand la date est saisie dans un autre calendrier. */
export function DateHint({ text }: { text: string }) {
  const [info, setInfo] = useState<{ calendar: string; gregorian: string } | null>(null);
  useEffect(() => {
    if (!text || !window.electronAPI) { setInfo(null); return; }
    let cancelled = false;
    const t = window.setTimeout(() => { invoke('dates:describe', text).then((r) => { if (!cancelled) setInfo(r?.success ? r.info : null); }).catch(() => {}); }, 250);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [text]);
  const day = weekdayOfText(text);
  if (!info) return day ? <p className="text-[11px] text-muted-foreground mt-1">{day}</p> : null;
  return <p className="text-[11px] text-muted-foreground mt-1" aria-live="polite">{tr("{0} · équivaut au", CAL_LABEL[info.calendar])}{" "}<strong className="text-foreground">{info.gregorian}</strong>{" "}{tr("(grégorien)")}</p>;
}

const GREG_MONTHS = [tr("janvier"), tr("février"), tr("mars"), tr("avril"), tr("mai"), tr("juin"), tr("juillet"), tr("août"), tr("septembre"), tr("octobre"), tr("novembre"), tr("décembre")];
const MONTHS: Record<string, string[]> = {
  gregorien: GREG_MONTHS,
  julien: GREG_MONTHS,
  republicain: [tr("vendémiaire"), tr("brumaire"), tr("frimaire"), tr("nivôse"), tr("pluviôse"), tr("ventôse"), tr("germinal"), tr("floréal"), tr("prairial"), tr("messidor"), tr("thermidor"), tr("fructidor"), tr("jours complémentaires")],
  hebreu: [tr("nissan"), tr("iyar"), tr("sivan"), tr("tamouz"), tr("av"), tr("elloul"), tr("tishri"), tr("hechvan"), tr("kislev"), tr("tevet"), tr("chevat"), tr("adar (adar I)"), tr("adar II")],
};
const CALS = [['gregorien', tr("Grégorien")], ['julien', tr("Julien")], ['republicain', tr("Républicain")], ['hebreu', tr("Hébraïque")]] as const;
type Result = { ok: boolean; error?: string; gregorien?: Out; julien?: Out; republicain?: Out | null; hebreu?: Out };
type Out = { text: string };

export function DateConverter({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [cal, setCal] = useState<string>('republicain');
  const [d, setD] = useState('18');
  const [m, setM] = useState('2');
  const [y, setY] = useState('8');
  const [res, setRes] = useState<Result | null>(null);

  useEffect(() => {
    if (!open) return;
    const [dd, mm, yy] = [Number(d), Number(m), Number(y)];
    if (![dd, mm, yy].every(Number.isInteger)) { setRes(null); return; }
    let cancelled = false;
    invoke('dates:convert', { cal, d: dd, m: mm, y: yy }).then((r) => { if (!cancelled) setRes(r?.success ? r : { ok: false, error: r?.error }); }).catch(() => {});
    return () => { cancelled = true; };
  }, [open, cal, d, m, y]);

  const copy = (text: string) => { navigator.clipboard?.writeText(text).then(() => toast.success(tr("Copié : collez-le dans un champ de date"))).catch(() => toast.error(tr("Copie impossible"))); };
  const rows: [string, string, string | undefined, string | undefined][] = res?.ok ? [
    [tr("Grégorien"), 'gregorien', res.gregorien?.text, res.gregorien?.text],
    [tr("Julien"), 'julien', res.julien?.text, res.julien ? tr("{0} (julien)", res.julien.text) : undefined],
    [tr("Républicain"), 'republicain', res.republicain?.text ?? undefined, res.republicain?.text],
    [tr("Hébraïque"), 'hebreu', res.hebreu?.text, res.hebreu?.text],
  ] : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><CalendarDays size={16} />{tr("Convertisseur de dates")}</DialogTitle></DialogHeader>
        <DialogDescription>{tr("Un acte du 18 brumaire an VIII, une date hébraïque, une date julienne d'avant 1582 : saisissez-la telle qu'elle est écrite, lisez-la dans les autres calendriers.")}</DialogDescription>
        <div className="grid grid-cols-[1.5fr_60px_1.3fr_84px] gap-2 items-end">
          <label className="text-xs space-y-1">{tr("Calendrier")}
            <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={cal} onChange={(e) => { setCal(e.target.value); setM('1'); }} aria-label={tr("Calendrier de la date saisie")}>
              {CALS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="text-xs space-y-1">{tr("Jour")}<Input className="h-9" inputMode="numeric" value={d} onChange={(e) => setD(e.target.value)} aria-label={tr("Jour")} /></label>
          <label className="text-xs space-y-1">{tr("Mois")}
            <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={m} onChange={(e) => setM(e.target.value)} aria-label={tr("Mois")}>
              {MONTHS[cal].map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
            </select>
          </label>
          <label className="text-xs space-y-1">{cal === 'republicain' ? tr("An (1 à 14)") : tr("Année")}<Input className="h-9" inputMode="numeric" value={y} onChange={(e) => setY(e.target.value)} aria-label={tr("Année")} /></label>
        </div>
        {res && !res.ok && <p className="text-sm text-amber-500" role="alert">{res.error}</p>}
        {res?.ok && (
          <ul className="space-y-1.5" aria-label={tr("Résultat de la conversion")}>
            {rows.map(([label, key, text, copyText]) => (
              <li key={key} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm" style={{ background: key === cal ? 'hsl(var(--muted) / 0.5)' : undefined }}>
                <span><span className="text-xs text-muted-foreground mr-2">{label}</span>{text ?? <em className="text-muted-foreground">{tr("hors du calendrier (1792-1805)")}</em>}</span>
                {copyText && <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Copier la date {0}", label)} onClick={() => copy(copyText)}><Copy size={13} /></Button>}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
