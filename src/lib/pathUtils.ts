// Utilitaires pour gérer les chemins de fichiers de manière robuste, sans dépendre de 'path' côté renderer
export class PathUtils {
  private static baseDir: string | null = null;

  // Détection Windows
  private static isWindowsPath(p: string): boolean {
    return /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(p);
  }

  private static isAbsolutePath(p: string): boolean {
    if (!p) return false;
    return p.startsWith('/') || this.isWindowsPath(p);
  }

  static normalizeSeparators(p: string): string {
    return p.replace(/\\+/g, '/');
  }

  private static stripTrailingSlash(p: string): string {
    return p.endsWith('/') ? p.slice(0, -1) : p;
  }

  private static join(base: string, rel: string): string {
    const a = this.stripTrailingSlash(this.normalizeSeparators(base));
    const b = this.normalizeSeparators(rel).replace(/^\/+/, '');
    return this.normalizeDots(`${a}/${b}`);
  }

  // Normaliser les segments . et .. de manière simple
  private static normalizeDots(p: string): string {
    const parts = this.normalizeSeparators(p).split('/');
    const out: string[] = [];
    for (const part of parts) {
      if (part === '' || part === '.') continue;
      if (part === '..') {
        if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
        continue;
      }
      out.push(part);
    }
    const prefix = p.startsWith('/') ? '/' : '';
    return prefix + out.join('/');
  }

  private static relativeFrom(base: string, target: string): string {
    const b = this.normalizeSeparators(base);
    const t = this.normalizeSeparators(target);
    const isWin = this.isWindowsPath(b) || this.isWindowsPath(t);
    const bb = isWin ? b.toLowerCase() : b;
    const tt = isWin ? t.toLowerCase() : t;
    if (tt === bb) return '';
    if (tt.startsWith(this.stripTrailingSlash(bb) + '/')) {
      return t.slice(this.stripTrailingSlash(b).length + 1);
    }
    // Fallback: retourner tel quel si pas sous le même préfixe
    return target;
  }

  // Définir le répertoire de base pour l'application
  static setBaseDir(baseDir: string) {
    this.baseDir = baseDir;
  }

  // Obtenir le répertoire de base
  static getBaseDir(): string {
    if (!this.baseDir) {
      // Utiliser le répertoire utilisateur par défaut
      this.baseDir = process.env.HOME || process.env.USERPROFILE || '/';
    }
    return this.baseDir;
  }

  // Convertir un chemin en absolu
  static toAbsolute(filePath: string): string {
    if (this.isAbsolutePath(filePath)) {
      return filePath;
    }
    return this.join(this.getBaseDir(), filePath);
  }

  // Convertir un chemin en relatif par rapport au répertoire de base
  static toRelative(absolutePath: string): string {
    if (!this.isAbsolutePath(absolutePath)) {
      return absolutePath;
    }
    return this.relativeFrom(this.getBaseDir(), absolutePath);
  }

  // Normaliser un chemin (résoudre les .. et .)
  static normalize(filePath: string): string {
    return this.normalizeDots(filePath);
  }

  // Vérifier si un fichier existe (nécessite fs dans le main process)
  static async fileExists(filePath: string): Promise<boolean> {
    try {
      const fs = await import('fs');
      return fs.existsSync(filePath);
    } catch (error) {
      console.warn('PathUtils: Cannot check file existence from renderer process');
      return false;
    }
  }

  // Générer un ID basé sur le chemin absolu du fichier
  static generateId(absolutePath: string): string {
    // Utiliser un hash simple du chemin absolu pour l'ID
    let hash = 0;
    for (let i = 0; i < absolutePath.length; i++) {
      const char = absolutePath.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convertir en 32 bits
    }
    return Math.abs(hash).toString(36);
  }

  // Créer un objet SavedItem avec les chemins correctement configurés
  static createSavedItem(
    name: string,
    absolutePath: string,
    baseDir?: string
  ): {
    id: string;
    name: string;
    ext: string;
    filePath: string;
    absolutePath: string;
    baseDir: string;
  } {
    const ext = (name.includes('.') ? name.substring(name.lastIndexOf('.') + 1) : '').toLowerCase();
    const relativePath = baseDir ? this.relativeFrom(baseDir, absolutePath) : absolutePath;
    const id = this.generateId(absolutePath);

    return {
      id,
      name,
      ext,
      filePath: relativePath,
      absolutePath,
      baseDir: baseDir || this.getBaseDir()
    };
  }

  // Résoudre le vrai chemin d'accès pour un SavedItem
  static resolveFilePath(item: { filePath?: string; absolutePath?: string; baseDir?: string }): string | null {
    // Priorité : absolutePath > filePath résolu depuis baseDir
    if (item.absolutePath) {
      return item.absolutePath;
    }

    if (item.filePath) {
      if (this.isAbsolutePath(item.filePath)) {
        return item.filePath;
      }
      const baseDir = item.baseDir || this.getBaseDir();
      return this.join(baseDir, item.filePath);
    }

    return null;
  }

  // Convertir un chemin absolu en URL file:// utilisable dans <img src>
  static toFileURL(absolutePath: string): string {
    if (!absolutePath) return '';
    const normalized = this.normalizeSeparators(absolutePath);
    const encoded = encodeURI(normalized);
    if (this.isWindowsPath(normalized)) {
      // Sur Windows, il faut 3 slash: file:///C:/...
      return 'file:///' + encoded.replace(/^\/+/, '');
    }
    return 'file://' + (encoded.startsWith('/') ? encoded : '/' + encoded);
  }
}
