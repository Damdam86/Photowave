// Electron-compatible storage layer using IPC for secure database access
import { SavedItem, Settings } from './storage';

// Check if we're running in Electron with electronAPI available
const isElectron = () => {
  const hasWindow = typeof window !== 'undefined';
  const hasElectronAPI = window?.electronAPI;
  const hasInvoke = typeof window?.electronAPI?.invoke === 'function';
  const hasProcess = window?.process && (window.process as any).type;
  
  console.log('🖴 electronStorage: Detection check:', {
    hasWindow,
    hasElectronAPI: !!hasElectronAPI,
    hasInvoke,
    hasProcess: !!hasProcess
  });
  
  return hasWindow && hasElectronAPI && hasInvoke;
};

// Desktop-specific database operations using IPC
class DesktopStorage {
  async saveLibrary(items: SavedItem[]): Promise<void> {
    console.log('💾 electronStorage: saveLibrary called with', items.length, 'items');
    if (isElectron()) {
      // Use IPC to communicate with main process SQLite database
      try {
        console.log('💾 electronStorage: Using IPC db:saveLibrary');
        const result = await window.electronAPI.invoke('db:saveLibrary', items);
        if (!result.success) {
          throw new Error(result.error || 'Failed to save library via IPC');
        }
        console.log('💾 electronStorage: IPC save successful');
      } catch (error) {
        console.error('💾 electronStorage: IPC save failed:', error);
        // Fallback to IndexedDB
        const { saveLibrary } = await import('./storage');
        await saveLibrary(items);
      }
    } else {
      console.log('💾 electronStorage: Using IndexedDB fallback');
      // Fallback to IndexedDB for web
      const { saveLibrary } = await import('./storage');
      await saveLibrary(items);
    }
  }

  async loadLibrary(): Promise<SavedItem[] | null> {
    console.log('💾 electronStorage: loadLibrary called');
    if (isElectron()) {
      // Use IPC to communicate with main process SQLite database
      try {
        console.log('💾 electronStorage: Using IPC db:loadLibrary');
        const result = await window.electronAPI.invoke('db:loadLibrary');
        if (!result.success) {
          throw new Error(result.error || 'Failed to load library via IPC');
        }
        console.log('💾 electronStorage: IPC load successful, loaded', result.data ? result.data.length : 0, 'items');
        return result.data || [];
      } catch (error) {
        console.error('💾 electronStorage: IPC load failed:', error);
        // Fallback to IndexedDB
        const { loadLibrary } = await import('./storage');
        return await loadLibrary();
      }
    } else {
      console.log('💾 electronStorage: Using IndexedDB fallback');
      // Fallback to IndexedDB for web
      const { loadLibrary } = await import('./storage');
      return await loadLibrary();
    }
  }

  async clearLibrary(): Promise<void> {
    console.log('💾 electronStorage: clearLibrary called');
    if (isElectron()) {
      // Could implement IPC clear method
      console.log('💾 electronStorage: Clear library not implemented for IPC yet');
    } else {
      // Fallback to IndexedDB for web
      const { clearLibrary } = await import('./storage');
      await clearLibrary();
    }
  }

  async saveSettings(settings: Settings): Promise<void> {
    console.log('💾 electronStorage: saveSettings called');
    if (isElectron()) {
      // Use IPC to communicate with main process SQLite database
      try {
        console.log('💾 electronStorage: Using IPC db:saveSettings');
        const result = await window.electronAPI.invoke('db:saveSettings', settings);
        if (!result.success) {
          throw new Error(result.error || 'Failed to save settings via IPC');
        }
        console.log('💾 electronStorage: IPC settings save successful');
      } catch (error) {
        console.error('💾 electronStorage: IPC settings save failed:', error);
        // Fallback to IndexedDB
        const { saveSettings } = await import('./storage');
        await saveSettings(settings);
      }
    } else {
      console.log('💾 electronStorage: Using IndexedDB fallback for settings');
      // Fallback to IndexedDB for web
      const { saveSettings } = await import('./storage');
      await saveSettings(settings);
    }
  }

  async loadSettings(): Promise<Settings | null> {
    console.log('💾 electronStorage: loadSettings called');
    if (isElectron()) {
      // Use IPC to communicate with main process SQLite database
      try {
        console.log('💾 electronStorage: Using IPC db:loadSettings');
        const result = await window.electronAPI.invoke('db:loadSettings');
        if (!result.success) {
          throw new Error(result.error || 'Failed to load settings via IPC');
        }
        console.log('💾 electronStorage: IPC settings load successful');
        return result.data || {};
      } catch (error) {
        console.error('💾 electronStorage: IPC settings load failed:', error);
        // Fallback to IndexedDB
        const { loadSettings } = await import('./storage');
        return await loadSettings();
      }
    } else {
      console.log('💾 electronStorage: Using IndexedDB fallback for settings');
      // Fallback to IndexedDB for web
      const { loadSettings } = await import('./storage');
      return await loadSettings();
    }
  }

  // Desktop-specific features
  async searchPhotos(query: string): Promise<SavedItem[]> {
    console.log('💾 electronStorage: searchPhotos called with query:', query);
    // Use loadLibrary and filter for now
    const items = await this.loadLibrary();
    if (!items) return [];
    
    return items.filter(item => 
      item.name.toLowerCase().includes(query.toLowerCase()) ||
      item.keywords?.some(k => k.toLowerCase().includes(query.toLowerCase())) ||
      item.people?.some(p => p.toLowerCase().includes(query.toLowerCase())) ||
      item.location?.toLowerCase().includes(query.toLowerCase())
    );
  }

  async getThumbnailCache() {
    // Thumbnail cache not implemented for IPC yet
    return null;
  }

  async getFileWatcher() {
    // File watcher not implemented for IPC yet
    return null;
  }
}

// Singleton instance
let storageInstance: DesktopStorage | null = null;

export function getDesktopStorage(): DesktopStorage {
  if (!storageInstance) {
    storageInstance = new DesktopStorage();
  }
  return storageInstance;
}

// Re-export types for convenience
export type { SavedItem, Settings };