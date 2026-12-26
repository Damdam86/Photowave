// UnlinkedStrip — people tagged in photos but not yet attached to the family tree.

import React from 'react';
import { Info, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import { initialsFor, toneFor, type Gender } from './utils';

interface Unlinked {
  name: string;
  gender?: Gender;
  photos?: number;
  completeness?: number;
}

interface Props {
  unlinked: Unlinked[];
  onLink: (name: string) => void;
}

export function UnlinkedStrip({ unlinked, onLink }: Props) {
  if (unlinked.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="eyebrow mb-2">À relier</div>
        <p className="text-sm text-muted-foreground">
          Toutes les personnes identifiées sur vos photos sont dans l'arbre. ✓
        </p>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="flex justify-between items-center mb-3">
        <div>
          <div className="eyebrow">À relier</div>
          <h3 className="text-sm font-medium mt-1">Personnes taguées non liées à l'arbre</h3>
        </div>
        <Badge variant="outline" className="gap-1 text-yellow-500 border-yellow-500/30">
          <Info size={10} />{unlinked.length} restantes
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        {unlinked.map((p) => (
          <div key={p.name} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-muted/50">
            <Avatar name={p.name} initials={initialsFor(p.name)} tone={toneFor(p.name)}
                    size={32} complete={p.completeness ?? 50} gender={p.gender} />
            <div>
              <div className="text-xs font-medium">{p.name}</div>
              <div className="text-[10px] text-muted-foreground tabular-nums">
                {p.photos ?? 0} photo{(p.photos ?? 0) > 1 ? 's' : ''} · pas encore placée dans l'arbre
              </div>
            </div>
            <Button
              variant="ghost" size="icon"
              className="h-7 w-7 ml-1 text-brand hover:text-brand hover:bg-brand/10"
              title={`Lier ${p.name} à l'arbre`}
              onClick={() => onLink(p.name)}
            >
              <Plus size={13} />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
