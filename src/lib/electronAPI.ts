// Electron API bridge for secure communication using existing interface

export class ElectronAPI {
  static isAvailable(): boolean {
    return typeof window !== 'undefined' && !!window.electronAPI;
  }

  static async selectFolder(): Promise<string | null> {
    if (!this.isAvailable()) return null;
    try {
      return await window.electronAPI.invoke('select-folder');
    } catch (error) {
      console.error('Failed to select folder:', error);
      return null;
    }
  }

  static async selectFiles(): Promise<string[] | null> {
    if (!this.isAvailable()) return null;
    try {
      return await window.electronAPI.invoke('select-files');
    } catch (error) {
      console.error('Failed to select files:', error);
      return null;
    }
  }

  static async saveFile(defaultPath: string): Promise<string | null> {
    if (!this.isAvailable()) return null;
    try {
      return await window.electronAPI.invoke('save-file', defaultPath);
    } catch (error) {
      console.error('Failed to save file:', error);
      return null;
    }
  }

  static async initDatabase(): Promise<void> {
    if (!this.isAvailable()) return;
    try {
      await window.electronAPI.invoke('init-database');
    } catch (error) {
      console.error('Failed to init database:', error);
    }
  }

  static async savePhoto(photo: any): Promise<void> {
    if (!this.isAvailable()) return;
    try {
      await window.electronAPI.invoke('save-photo', photo);
    } catch (error) {
      console.error('Failed to save photo:', error);
    }
  }

  static async getPhotos(): Promise<any[]> {
    if (!this.isAvailable()) return [];
    try {
      return await window.electronAPI.invoke('get-photos');
    } catch (error) {
      console.error('Failed to get photos:', error);
      return [];
    }
  }

  static async searchPhotos(query: string): Promise<any[]> {
    if (!this.isAvailable()) return [];
    try {
      return await window.electronAPI.invoke('search-photos', query);
    } catch (error) {
      console.error('Failed to search photos:', error);
      return [];
    }
  }

  static on(channel: string, callback: (...args: any[]) => void): void {
    if (!this.isAvailable()) return;
    window.electronAPI.on(channel, callback);
  }

  static async getAppVersion(): Promise<string> {
    if (!this.isAvailable()) return '1.0.0';
    try {
      return await window.electronAPI.invoke('get-app-version');
    } catch (error) {
      console.error('Failed to get app version:', error);
      return '1.0.0';
    }
  }
}