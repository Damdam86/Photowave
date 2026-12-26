import { useState, useEffect } from 'react';
import { SavedItem, loadLibrary } from '@/lib/storage';
import { getDesktopStorage } from '@/lib/electronStorage';
import { useElectron } from '@/components/ElectronProvider';

/**
 * 🔧 HOOK CRITIQUE : Récupérer toutes les personnes taggées sur les photos
 * Pour alimenter les suggestions dans la page Famille
 */
export function usePhotoPeople() {
  const [photoPeople, setPhotoPeople] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { isElectron } = useElectron();

  const loadPhotoPeople = async () => {
    try {
      setLoading(true);
      let library: SavedItem[] = [];

      if (isElectron) {
        const storage = getDesktopStorage();
        const data = await storage.loadLibrary();
        library = data || [];
      } else {
        const data = await loadLibrary();
        library = data || [];
      }

      // Extraire tous les noms de personnes depuis les photos
      const allPeopleSet = new Set<string>();
      
      library.forEach(item => {
        if (item.people && Array.isArray(item.people)) {
          item.people.forEach(person => {
            if (person && person.trim()) {
              allPeopleSet.add(person.trim());
            }
          });
        }
      });

      const sortedPeople = Array.from(allPeopleSet).sort();
      setPhotoPeople(sortedPeople);
      
      console.log(`📸 usePhotoPeople: ${sortedPeople.length} personnes trouvées dans les photos:`, sortedPeople);
      
    } catch (error) {
      console.error('❌ Erreur lors du chargement des personnes des photos:', error);
      setPhotoPeople([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPhotoPeople();
  }, [isElectron]);

  return {
    photoPeople,
    loading,
    refresh: loadPhotoPeople
  };
}
