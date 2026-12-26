// Web Worker for handling large file imports in chunks

export interface ImportChunk {
  files: File[];
  chunkIndex: number;
  totalChunks: number;
}

export interface ImportProgress {
  completed: number;
  total: number;
  currentFile: string;
}

export class ImportManager {
  private chunkSize = 10; // Process 10 files at a time
  
  async processFiles(
    files: File[], 
    onProgress: (progress: ImportProgress) => void,
    onChunkComplete: (items: any[]) => void
  ): Promise<void> {
    const chunks = this.createChunks(files);
    let completed = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      
      // Process chunk
      const chunkItems = await this.processChunk(chunk, (fileName) => {
        onProgress({
          completed: completed + chunk.files.indexOf(files.find(f => f.name === fileName)!) + 1,
          total: files.length,
          currentFile: fileName
        });
      });
      
      completed += chunk.files.length;
      onChunkComplete(chunkItems);
      
      // Small delay to prevent UI blocking
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  private createChunks(files: File[]): ImportChunk[] {
    const chunks: ImportChunk[] = [];
    const totalChunks = Math.ceil(files.length / this.chunkSize);
    
    for (let i = 0; i < totalChunks; i++) {
      const startIndex = i * this.chunkSize;
      const endIndex = Math.min(startIndex + this.chunkSize, files.length);
      
      chunks.push({
        files: files.slice(startIndex, endIndex),
        chunkIndex: i,
        totalChunks
      });
    }
    
    return chunks;
  }

  private async processChunk(
    chunk: ImportChunk, 
    onFileProgress: (fileName: string) => void
  ): Promise<any[]> {
    const items = [];
    
    for (const file of chunk.files) {
      onFileProgress(file.name);
      
      const item = await this.processFile(file);
      items.push(item);
    }
    
    return items;
  }

  private async processFile(file: File): Promise<any> {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const category = this.getFileCategory(ext);
    
    let width: number | undefined;
    let height: number | undefined;
    let url: string | undefined;

    // Electron exposes the real filesystem path on File objects
    const filePath: string | undefined = (file as any).path || undefined;

    if (category === 'image') {
      try {
        const img = await this.loadImage(file);
        width = img.naturalWidth;
        height = img.naturalHeight;
        // Prefer stable file:// URL (survives navigation & restarts in Electron)
        if (filePath) {
          url = `file:///${filePath.replace(/\\/g, '/')}`;
        } else {
          url = URL.createObjectURL(file);
        }
      } catch (error) {
        console.warn('Failed to load image:', file.name, error);
      }
    } else if (category === 'raw') {
      url = this.createRawThumbnail(file);
    }

    return {
      id: filePath || crypto.randomUUID(),
      filePath,
      name: file.name,
      ext,
      kind: category,
      file,
      url,
      width,
      height,
      rating: 0,
      keywords: [],
      dateTaken: file.lastModified,
      people: [],
      location: undefined,
    };
  }

  private getFileCategory(extension: string): "image" | "raw" | "other" {
    const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff', 'tif', 'ico', 'heic', 'heif'];
    const rawExtensions = ['cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw'];
    
    if (imageExtensions.includes(extension)) return "image";
    if (rawExtensions.includes(extension)) return "raw";
    return "other";
  }

  private loadImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  private createRawThumbnail(file: File): string {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    
    if (ctx) {
      const gradient = ctx.createLinearGradient(0, 0, 200, 200);
      gradient.addColorStop(0, '#6366f1');
      gradient.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 200, 200);
      
      ctx.fillStyle = 'white';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('📷', 100, 80);
      
      ctx.font = '12px sans-serif';
      ctx.fillText(file.name.split('.').pop()?.toUpperCase() || 'RAW', 100, 120);
      ctx.fillText('RAW FILE', 100, 140);
      
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      ctx.fillText(`${sizeMB} MB`, 100, 160);
    }
    
    return canvas.toDataURL('image/png');
  }
}