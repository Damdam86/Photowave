// Lazy imports for Node.js modules
let path: any;
let createHash: any;
let fs: any;

const initNodeModules = async () => {
  if (typeof window === 'undefined' || (window as any).process?.type) {
    path = await import('path');
    const crypto = await import('crypto');
    createHash = crypto.createHash;
    fs = await import('fs');
  }
};

export class ThumbnailCache {
  private cacheDir: string = '';

  constructor() {
    this.initCache();
  }

  private async initCache() {
    try {
      await initNodeModules();
      if (path && fs) {
        this.cacheDir = path.join(process.cwd(), '.photobridge', 'thumbnails');
        if (!fs.existsSync(this.cacheDir)) {
          fs.mkdirSync(this.cacheDir, { recursive: true });
        }
      }
    } catch (error) {
      console.warn('Failed to initialize thumbnail cache:', error);
    }
  }

  private getHashedPath(imagePath: string): string {
    if (!createHash) return '';
    const hash = createHash('md5').update(imagePath).digest('hex');
    return hash;
  }

  async getThumbnailPath(imagePath: string, size: string = 'medium'): Promise<string | null> {
    if (!this.cacheDir || !path) return null;
    
    const hash = this.getHashedPath(imagePath);
    if (!hash) return null;
    
    const thumbnailPath = path.join(this.cacheDir, `${hash}_${size}.jpg`);
    
    try {
      // Check if thumbnail exists
      if (fs && fs.existsSync(thumbnailPath)) {
        return thumbnailPath;
      }
    } catch (error) {
      console.warn('Error checking thumbnail:', error);
    }
    
    return null;
  }

  async generateThumbnail(imagePath: string, size: string = 'medium'): Promise<string | null> {
    if (!this.cacheDir || !path || !fs) return null;
    
    try {
      const hash = this.getHashedPath(imagePath);
      if (!hash) return null;
      
      const thumbnailPath = path.join(this.cacheDir, `${hash}_${size}.jpg`);
      
      // For now, just copy the original file as a placeholder
      // In a real implementation, you would use sharp or similar for resizing
      fs.copyFileSync(imagePath, thumbnailPath);
      
      return thumbnailPath;
    } catch (error) {
      console.error('Error generating thumbnail:', error);
      return null;
    }
  }

  async clearCache(): Promise<void> {
    if (!this.cacheDir || !fs) return;
    
    try {
      if (fs.existsSync(this.cacheDir)) {
        const files = fs.readdirSync(this.cacheDir);
        for (const file of files) {
          fs.unlinkSync(path.join(this.cacheDir, file));
        }
      }
    } catch (error) {
      console.error('Error clearing thumbnail cache:', error);
    }
  }
}

// Singleton instance
let cacheInstance: ThumbnailCache | null = null;

export function getThumbnailCache(): ThumbnailCache {
  if (!cacheInstance) {
    cacheInstance = new ThumbnailCache();
  }
  return cacheInstance;
}