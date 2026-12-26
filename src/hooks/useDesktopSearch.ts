import { useState, useCallback } from 'react';
import { useElectron } from '@/components/ElectronProvider';
import { SavedItem } from '@/lib/storage';
import { getDesktopStorage } from '@/lib/electronStorage';

export function useDesktopSearch() {
  const { isElectron } = useElectron();
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SavedItem[]>([]);

  const searchPhotos = useCallback(async (query: string): Promise<SavedItem[]> => {
    if (!isElectron || !query.trim()) {
      return [];
    }

    setSearching(true);
    try {
      const storage = getDesktopStorage();
      const results = await storage.searchPhotos(query);
      setSearchResults(results);
      return results;
    } catch (error) {
      console.error('Search failed:', error);
      return [];
    } finally {
      setSearching(false);
    }
  }, [isElectron]);

  const clearSearch = useCallback(() => {
    setSearchResults([]);
  }, []);

  return {
    searchPhotos,
    searchResults,
    searching,
    clearSearch,
    isDesktopSearchAvailable: isElectron
  };
}