import { tr } from "@/lib/i18n";
import { getDB } from './database';
import { toast } from 'sonner';

// Lazy imports for Node.js modules
let chokidar: any;
let path: any;

const initNodeModules = async () => {
  if (typeof window === 'undefined' || (window as any).process?.type) {
    chokidar = await import('chokidar');
    path = await import('path');
  }
};

export class FileWatcher {
  private watcher: any = null;
  private watchedPaths: Set<string> = new Set();
  private isActive: boolean = false;

  constructor() {
    this.loadWatchedPaths();
  }

  private async loadWatchedPaths(): Promise<void> {
    try {
      const db = await getDB();
      const paths = await db.getSetting<string[]>('watchedPaths') || [];
      this.watchedPaths = new Set(paths);
    } catch (error) {
      console.warn('Failed to load watched paths:', error);
    }
  }

  private async saveWatchedPaths(): Promise<void> {
    try {
      const db = await getDB();
      await db.saveSetting('watchedPaths', Array.from(this.watchedPaths));
    } catch (error) {
      console.warn('Failed to save watched paths:', error);
    }
  }

  async addPath(folderPath: string): Promise<void> {
    this.watchedPaths.add(folderPath);
    await this.saveWatchedPaths();
    
    if (this.isActive) {
      this.restart();
    }
  }

  async removePath(folderPath: string): Promise<void> {
    this.watchedPaths.delete(folderPath);
    await this.saveWatchedPaths();
    
    if (this.isActive) {
      this.restart();
    }
  }

  async start(): Promise<void> {
    if (this.watcher || this.watchedPaths.size === 0) {
      return;
    }

    try {
      await initNodeModules();
      if (!chokidar) {
        console.warn('Chokidar not available');
        return;
      }

      const watchPaths = Array.from(this.watchedPaths);
      
      this.watcher = chokidar.watch(watchPaths, {
        ignored: /(^|[/\\])\../, // ignore dotfiles
        persistent: true,
        ignoreInitial: true,
        depth: 5, // limit recursion depth
        awaitWriteFinish: {
          stabilityThreshold: 2000,
          pollInterval: 100
        }
      });

      this.watcher
        .on('add', (filePath: string) => this.handleFileAdded(filePath))
        .on('unlink', (filePath: string) => this.handleFileRemoved(filePath))
        .on('change', (filePath: string) => this.handleFileChanged(filePath))
        .on('error', (error: Error) => {
          console.error('File watcher error:', error);
          toast.error(tr("Erreur de surveillance du dossier : ") + error.message);
        });

      this.isActive = true;
      toast.success(tr("{0} dossier(s) surveillé(s)", this.watchedPaths.size));
    } catch (error) {
      console.error('Failed to start file watcher:', error);
      toast.error(tr("La surveillance des dossiers n’a pas démarré"));
    }
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    this.isActive = false;
  }

  restart(): void {
    this.stop();
    setTimeout(() => this.start(), 100);
  }

  private async handleFileAdded(filePath: string): Promise<void> {
    if (!this.isImageFile(filePath)) {
      return;
    }

    try {
      // Import the new file
        const file = await this.createFileFromPath(filePath);
        if (file) {
          // Process the file similar to how we process dropped files
          // This would integrate with the existing import logic
          toast.success(tr("Nouvelle photo détectée : {0}", path?.basename(filePath) || filePath));
          
          // Trigger a library refresh event
          window.dispatchEvent(new CustomEvent('photobridge:newfile', { 
            detail: { filePath, file } 
          }));
        }
    } catch (error) {
      console.error('Error processing new file:', error);
      toast.error(tr("Nouveau fichier non traité : {0}", path.basename(filePath)));
    }
  }

  private async handleFileRemoved(filePath: string): Promise<void> {
    if (!this.isImageFile(filePath)) {
      return;
    }

    try {
      // Remove from database if it exists
      // This would need to be implemented in the database class
      toast.info(tr("Photo retirée : {0}", path?.basename(filePath) || filePath));
      
      // Trigger a library refresh event
      window.dispatchEvent(new CustomEvent('photobridge:removedfile', { 
        detail: { filePath } 
      }));
    } catch (error) {
      console.error('Error removing file from database:', error);
    }
  }

  private async handleFileChanged(filePath: string): Promise<void> {
    if (!this.isImageFile(filePath)) {
      return;
    }

    try {
      // Re-process the changed file
      toast.info(tr("Photo mise à jour : {0}", path?.basename(filePath) || filePath));
      
      // Trigger a library refresh event
      window.dispatchEvent(new CustomEvent('photobridge:changedfile', { 
        detail: { filePath } 
      }));
    } catch (error) {
      console.error('Error updating file:', error);
    }
  }

  private isImageFile(filePath: string): boolean {
    if (!path) return false;
    const ext = path.extname(filePath).toLowerCase();
    const imageExtensions = [
      '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tiff', '.tif',
      '.raw', '.cr2', '.nef', '.arw', '.dng', '.orf', '.rw2', '.pef', '.srw'
    ];
    return imageExtensions.includes(ext);
  }

  private async createFileFromPath(filePath: string): Promise<File | null> {
    try {
      if (typeof window === 'undefined' || !(window as any).process?.type) {
        return null;
      }
      
      const fs = await import('fs');
      const path = await import('path');
      const stats = fs.statSync(filePath);
      const buffer = fs.readFileSync(filePath);
      
      const file = new File([buffer], path.basename(filePath), {
        type: this.getMimeType(filePath),
        lastModified: stats.mtime.getTime()
      });
      
      return file;
    } catch (error) {
      console.error('Error creating file from path:', error);
      return null;
    }
  }

  private getMimeType(filePath: string): string {
    if (!path) return 'application/octet-stream';
    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes: { [key: string]: string } = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.bmp': 'image/bmp',
      '.webp': 'image/webp',
      '.tiff': 'image/tiff',
      '.tif': 'image/tiff'
    };
    
    return mimeTypes[ext] || 'application/octet-stream';
  }

  getWatchedPaths(): string[] {
    return Array.from(this.watchedPaths);
  }

  isWatching(): boolean {
    return this.isActive;
  }
}

// Singleton instance
let watcherInstance: FileWatcher | null = null;

export function getFileWatcher(): FileWatcher {
  if (!watcherInstance) {
    watcherInstance = new FileWatcher();
  }
  return watcherInstance;
}