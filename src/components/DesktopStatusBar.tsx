import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Eye, EyeOff, Database, HardDrive } from 'lucide-react';
import { useElectron } from './ElectronProvider';
import { toast } from 'sonner';

export function DesktopStatusBar() {
  const { isElectron, fileWatcher } = useElectron();
  const [watcherStatus, setWatcherStatus] = useState(false);
  const [watchedPaths, setWatchedPaths] = useState<string[]>([]);
  const [dbSize, setDbSize] = useState<string>('');

  useEffect(() => {
    if (isElectron && fileWatcher) {
      setWatcherStatus(fileWatcher.isWatching());
      setWatchedPaths(fileWatcher.getWatchedPaths());
    }
  }, [isElectron, fileWatcher]);

  const toggleFileWatcher = () => {
    if (!fileWatcher) return;
    
    if (watcherStatus) {
      fileWatcher.stop();
      setWatcherStatus(false);
      toast.info('File watching stopped');
    } else {
      if (watchedPaths.length === 0) {
        toast.warning('No folders configured for watching. Add folders in Preferences.');
        return;
      }
      fileWatcher.start();
      setWatcherStatus(true);
      toast.success('File watching started');
    }
  };

  const optimizeDatabase = async () => {
    try {
      const { getSafeDB } = await import('@/lib/desktopMocks');
      const db = await getSafeDB();
      await db.vacuum();
      toast.success('Database optimized successfully');
    } catch (error) {
      console.error('Database optimization failed:', error);
      toast.error('Failed to optimize database');
    }
  };

  if (!isElectron) {
    return null;
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 bg-background/95 backdrop-blur-sm border-t border-border px-4 py-2 z-50">
      <div className="flex items-center justify-between max-w-screen-xl mx-auto">
        <div className="flex items-center gap-4">
          {/* File Watcher Status */}
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleFileWatcher}
              className="h-8"
            >
              {watcherStatus ? (
                <Eye className="h-4 w-4 text-green-500" />
              ) : (
                <EyeOff className="h-4 w-4 text-muted-foreground" />
              )}
            </Button>
            <span className="text-sm text-muted-foreground">
              {watcherStatus ? `Watching ${watchedPaths.length} folders` : 'File watching off'}
            </span>
          </div>

          <Separator orientation="vertical" className="h-6" />

          {/* Database Status */}
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">
              SQLite Ready
            </span>
            {dbSize && (
              <Badge variant="secondary" className="text-xs">
                {dbSize}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={optimizeDatabase}
            className="h-8 text-xs"
          >
            <HardDrive className="h-3 w-3 mr-1" />
            Optimize
          </Button>
          
          <Badge variant="outline" className="text-xs">
            Desktop Mode
          </Badge>
        </div>
      </div>
    </div>
  );
}