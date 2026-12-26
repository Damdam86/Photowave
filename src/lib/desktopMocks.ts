// Mock implementations for web compatibility
export const mockDatabase = {
  initialize: async () => {},
  savePhoto: async () => {},
  getPhotos: async () => [],
  saveSetting: async () => {},
  getSetting: async () => null,
  searchPhotos: async () => [],
  vacuum: async () => {}
};

export const mockFileWatcher = {
  addPath: async () => {},
  removePath: async () => {},
  start: async () => {},
  stop: () => {},
  restart: () => {},
  getWatchedPaths: () => [],
  isWatching: () => false
};

export const mockThumbnailCache = {
  getThumbnailPath: async () => null,
  generateThumbnail: async () => null,
  clearCache: async () => {}
};

// Check if we're in Electron environment
export const isElectronEnvironment = () => {
  return typeof window !== 'undefined' && 
         window.process && 
         (window.process as any).type === 'renderer' &&
         typeof process !== 'undefined' && 
         process.versions && 
         process.versions.electron;
};

// Safe database getter that returns mock in web environment
export async function getSafeDB() {
  if (isElectronEnvironment()) {
    try {
      // Only import in actual Electron environment, not during build
      if (typeof process !== 'undefined' && process.versions && process.versions.electron) {
        const { getDB } = await import('./database');
        return await getDB();
      }
    } catch (error) {
      console.warn('Failed to load desktop database, using mock:', error);
    }
  }
  return mockDatabase;
}

// Safe file watcher getter
export async function getSafeFileWatcher() {
  if (isElectronEnvironment()) {
    try {
      if (typeof process !== 'undefined' && process.versions && process.versions.electron) {
        const { getFileWatcher } = await import('./fileWatcher');
        return getFileWatcher();
      }
    } catch (error) {
      console.warn('Failed to load file watcher, using mock:', error);
    }
  }
  return mockFileWatcher;
}

// Safe thumbnail cache getter
export async function getSafeThumbnailCache() {
  if (isElectronEnvironment()) {
    try {
      if (typeof process !== 'undefined' && process.versions && process.versions.electron) {
        const { getThumbnailCache } = await import('./thumbnailCache');
        return getThumbnailCache();
      }
    } catch (error) {
      console.warn('Failed to load thumbnail cache, using mock:', error);
    }
  }
  return mockThumbnailCache;
}