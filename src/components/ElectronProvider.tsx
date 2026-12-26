import { tr } from "@/lib/i18n";
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

interface ElectronContextType {
  isElectron: boolean;
  fileWatcher: any;
}

const ElectronContext = createContext<ElectronContextType>({
  isElectron: false,
  fileWatcher: null
});

export const useElectron = () => useContext(ElectronContext);

interface ElectronProviderProps {
  children: ReactNode;
}

export function ElectronProvider({ children }: ElectronProviderProps) {
  const [isElectron, setIsElectron] = useState(false);
  const [fileWatcher, setFileWatcher] = useState<any>(null);
  const navigate = useNavigate();

  useEffect(() => {
    // Check if we're running in Electron
    const electronCheck = window && window.process && (window.process as any).type;
    setIsElectron(!!electronCheck);

    if (electronCheck) {
      // Initialize desktop features
      initializeDesktopFeatures();
    }
  }, []);

  const initializeDesktopFeatures = async () => {
    try {
      // Initialize file watcher
      const { getSafeFileWatcher } = await import('@/lib/desktopMocks');
      const watcher = await getSafeFileWatcher();
      setFileWatcher(watcher);

      // Listen for Electron IPC events
      if (window.electronAPI) {
        // Navigation events
        window.electronAPI.on('navigate-to', (path: string) => {
          navigate(path);
        });

        // Import events
        window.electronAPI.on('import-folder', (folderPath: string) => {
          toast.info(tr("Import du dossier : {0}", folderPath));
          // Trigger folder import
          window.dispatchEvent(new CustomEvent('photobridge:import-folder', { 
            detail: { folderPath } 
          }));
        });

        window.electronAPI.on('import-files', (filePaths: string[]) => {
          toast.info(tr("Import de {0} fichiers", filePaths.length));
          // Trigger file import
          window.dispatchEvent(new CustomEvent('photobridge:import-files', { 
            detail: { filePaths } 
          }));
        });

        // Other events
        window.electronAPI.on('export-selection', () => {
          window.dispatchEvent(new CustomEvent('photobridge:export-selection'));
        });

        window.electronAPI.on('open-preferences', () => {
          navigate('/preferences');
        });

        window.electronAPI.on('open-search', () => {
          window.dispatchEvent(new CustomEvent('photobridge:open-search'));
        });

        window.electronAPI.on('optimize-database', () => {
          window.dispatchEvent(new CustomEvent('photobridge:optimize-database'));
        });

        window.electronAPI.on('clear-thumbnail-cache', () => {
          window.dispatchEvent(new CustomEvent('photobridge:clear-thumbnail-cache'));
        });
      }

      // Listen for file watcher events
      window.addEventListener('photobridge:newfile', (event: any) => {
        const { filePath, file } = event.detail;
        toast.success(tr("Nouvelle photo détectée : {0}", filePath));
        // Trigger library refresh
        window.dispatchEvent(new CustomEvent('photobridge:refresh-library'));
      });

      window.addEventListener('photobridge:removedfile', (event: any) => {
        const { filePath } = event.detail;
        toast.info(tr("Photo retirée : {0}", filePath));
        window.dispatchEvent(new CustomEvent('photobridge:refresh-library'));
      });

      window.addEventListener('photobridge:changedfile', (event: any) => {
        const { filePath } = event.detail;
        toast.info(tr("Photo mise à jour : {0}", filePath));
        window.dispatchEvent(new CustomEvent('photobridge:refresh-library'));
      });

    } catch (error) {
      console.warn('Desktop features not available:', error);
    }
  };

  return (
    <ElectronContext.Provider value={{ isElectron, fileWatcher }}>
      {children}
    </ElectronContext.Provider>
  );
}

// Type declarations for Electron API moved to separate file
