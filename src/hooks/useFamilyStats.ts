// Ce que l'arbre et la page « À vérifier » savent de chaque personne : photos, sexe, et à quel point sa fiche est complète.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { completenessFor, type FamilyPerson, type Gender } from '@/components/family/utils';

export interface KnownPerson { id?: string; name: string; gender?: Gender; photoCount?: number; born?: number; died?: number }
export interface PersonStats { photos?: number; gender?: Gender; completeness?: number; born?: number; died?: number }

/** `getLabelOf` relie une personne à son libellé dans l'arbre : deux homonymes ont le même nom, mais pas le même libellé (« Jean Martin (1930) »). */
export function useFamilyStats(familyPeople: Record<string, FamilyPerson>, getLabelOf: (id: string) => string | null) {
  const [dbPersons, setDbPersons] = useState<KnownPerson[]>([]);
  const loadDbPersons = useCallback(async () => {
    try {
      const persons = await api.listPersons();
      setDbPersons((persons as any[]).map((p) => ({ ...p, photoCount: p.photo_count ?? p.photoCount ?? 0 })));
    } catch (e) { console.warn('[Famille] liste des personnes :', e); }
  }, []);
  useEffect(() => { void loadDbPersons(); }, [loadDbPersons]);

  const { stats, unlinked } = useMemo(() => {
    const out: Record<string, PersonStats> = {}, alone: KnownPerson[] = [];
    const details = (label: string) => {
      const fp = familyPeople[label] as any;
      return {
        hasRelations: !!(fp && ((fp.parents?.length ?? 0) > 0 || (fp.children?.length ?? 0) > 0 || fp.spouse)),
        hasBirthDate: !!fp?.birthDate, hasNotes: !!fp?.notes, hasLifeStatus: !!fp?.deathDate || fp?.isAlive === true, researchDone: !!fp?.researchDone,
      };
    };
    for (const p of dbPersons) {
      const label = p.id ? getLabelOf(p.id) : familyPeople[p.name] ? p.name : null;
      if (!label || !familyPeople[label]) { alone.push(p); continue; }
      out[label] = { photos: p.photoCount, gender: p.gender, born: p.born, died: p.died, completeness: completenessFor(label, { isInTree: true, gender: p.gender, photos: p.photoCount, ...details(label) }) };
    }
    for (const label of Object.keys(familyPeople)) if (!out[label]) out[label] = { completeness: completenessFor(label, { isInTree: true, ...details(label) }) };
    alone.sort((a, b) => (b.photoCount ?? 0) - (a.photoCount ?? 0) || a.name.localeCompare(b.name));
    return { stats: out, unlinked: alone };
    // getLabelOf suit familyPeople : les deux changent ensemble.
  }, [dbPersons, familyPeople]);

  return { dbPersons, loadDbPersons, stats, unlinked };
}
