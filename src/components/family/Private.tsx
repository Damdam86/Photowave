// Informations privées : le cadenas (fiche, champ, événement) et l'option « Inclure ce qui est privé » des documents.
import { tr } from "@/lib/i18n";
import React, { useEffect, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';

/** Cadenas à bascule. `what` nomme ce qui est protégé, pour les lecteurs d'écran et l'info-bulle. */
export function PrivateToggle({ on, onChange, what }: { on: boolean; onChange: (on: boolean) => void; what: string }) {
  const Icon = on ? Lock : LockOpen;
  return (
    <button type="button" aria-pressed={on} aria-label={tr("Privé : {0}", what)} onClick={() => onChange(!on)}
      title={on ? tr("Privé : n'apparaît ni dans les livres, ni dans les rapports, ni dans les exports. Cliquer pour le rendre visible.") : tr("Rendre privé : ne plus le montrer dans les livres, les rapports et les exports")}
      className={`inline-flex shrink-0 items-center gap-1 text-[10px] ${on ? 'text-brand' : 'text-muted-foreground/60 hover:text-foreground'}`}>
      <Icon size={12} />{on && tr("Privé")}
    </button>
  );
}

/** Case « Inclure ce qui est privé », montrée seulement si l'arbre contient quelque chose de privé. Rend [valeur, case]. */
export function useIncludePrivate(): [boolean, React.ReactNode] {
  const [any, setAny] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => { window.electronAPI?.invoke('privacy:status').then((r: { any?: boolean }) => setAny(!!r?.any)).catch(() => {}); }, []);
  return [any && on, any ? (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={on} onChange={(e) => setOn(e.target.checked)} />
      <span>{tr("Inclure ce qui est privé")}<span className="block text-[11px] text-muted-foreground">{tr("Votre arbre contient des informations marquées privées. Sans cette case, elles n'apparaissent pas.")}</span></span>
    </label>
  ) : null];
}
