// Trois petites barres : naissance, union, décès. Pleine : date et lieu connus ; à moitié : l'un des deux ; vide : rien. Absente : sans objet.
import { tr } from "@/lib/i18n";
import React from 'react';
import type { Level, Profile } from '@/lib/profile';

export function LifeBars({ profile }: { profile: Pick<Profile, 'birth' | 'union' | 'death'> }) {
  const say = (l: Level) => (l === 2 ? tr("date et lieu") : l === 1 ? tr("date ou lieu manquant") : tr("rien de noté"));
  const bars: [string, Level, string][] = [[tr("Naissance"), profile.birth, 'hsl(var(--brand))'], [tr("Union"), profile.union, 'hsl(42 85% 52%)'], [tr("Décès"), profile.death, 'hsl(var(--muted-foreground))']];
  const title = bars.filter(([, l]) => l !== null).map(([n, l]) => `${n} : ${say(l)}`).join('\n');
  return (
    <span className="flex h-3 shrink-0 items-end gap-[2px]" title={title} role="img" aria-label={title.replace(/\n/g, ', ')}>
      {bars.map(([n, l, color]) => <span key={n} className="relative h-full w-[5px] overflow-hidden rounded-[1px]" style={{ background: l === null ? 'transparent' : 'hsl(var(--muted))' }}><span className="absolute inset-x-0 bottom-0" style={{ height: `${(l ?? 0) * 50}%`, background: color }} /></span>)}
    </span>
  );
}
