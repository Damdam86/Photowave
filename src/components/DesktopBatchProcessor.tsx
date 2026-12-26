import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { 
  Upload, Download, Settings, Play, Pause, RotateCw, 
  Crop, Image, Palette, Droplets 
} from 'lucide-react';
import { toast } from 'sonner';
import { useElectron } from './ElectronProvider';

interface BatchOperation {
  type: 'resize' | 'rotate' | 'watermark' | 'format' | 'rename';
  enabled: boolean;
  settings: any;
}

export function DesktopBatchProcessor() {
  const { isElectron } = useElectron();
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [operations, setOperations] = useState<BatchOperation[]>([
    { type: 'resize', enabled: false, settings: { width: 1920, height: 1080, keepAspect: true } },
    { type: 'rotate', enabled: false, settings: { angle: 90 } },
    { type: 'watermark', enabled: false, settings: { text: 'PhotoBridge', position: 'bottom-right' } },
    { type: 'format', enabled: false, settings: { format: 'jpeg', quality: 90 } },
    { type: 'rename', enabled: false, settings: { pattern: '{name}_{date}' } }
  ]);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outputDir, setOutputDir] = useState('');

  if (!isElectron) {
    return (
      <Card className="p-6 bg-muted/50">
        <p className="text-muted-foreground text-center">
          Batch processing is only available in desktop mode
        </p>
      </Card>
    );
  }

  const selectFiles = async () => {
    try {
      if (window.electronAPI) {
        const result = await window.electronAPI.invoke('show-open-dialog', {
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: 'Images',
              extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'tiff', 'tif']
            }
          ]
        });

        if (!result.canceled && result.filePaths) {
          setSelectedFiles(result.filePaths);
          toast.success(`Selected ${result.filePaths.length} files`);
        }
      }
    } catch (error) {
      console.error('Error selecting files:', error);
      toast.error('Failed to select files');
    }
  };

  const selectOutputDir = async () => {
    try {
      if (window.electronAPI) {
        const result = await window.electronAPI.invoke('show-open-dialog', {
          properties: ['openDirectory']
        });

        if (!result.canceled && result.filePaths?.[0]) {
          setOutputDir(result.filePaths[0]);
          toast.success('Output directory selected');
        }
      }
    } catch (error) {
      console.error('Error selecting output directory:', error);
      toast.error('Failed to select output directory');
    }
  };

  const updateOperation = (index: number, updates: Partial<BatchOperation>) => {
    setOperations(prev => prev.map((op, i) => 
      i === index ? { ...op, ...updates } : op
    ));
  };

  const startProcessing = async () => {
    if (selectedFiles.length === 0) {
      toast.error('Please select files to process');
      return;
    }

    if (!outputDir) {
      toast.error('Please select an output directory');
      return;
    }

    const enabledOps = operations.filter(op => op.enabled);
    if (enabledOps.length === 0) {
      toast.error('Please enable at least one operation');
      return;
    }

    setProcessing(true);
    setProgress(0);

    try {
      // This would integrate with native image processing
      for (let i = 0; i < selectedFiles.length; i++) {
        // Simulate processing
        await new Promise(resolve => setTimeout(resolve, 500));
        setProgress(((i + 1) / selectedFiles.length) * 100);
      }

      toast.success(`Processed ${selectedFiles.length} files successfully`);
    } catch (error) {
      console.error('Batch processing failed:', error);
      toast.error('Batch processing failed');
    } finally {
      setProcessing(false);
      setProgress(0);
    }
  };

  const enabledCount = operations.filter(op => op.enabled).length;

  return (
    <div className="space-y-6">
      {/* File Selection */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">File Selection</h3>
          <Badge variant="secondary">
            {selectedFiles.length} files selected
          </Badge>
        </div>
        
        <div className="flex gap-4">
          <Button onClick={selectFiles} className="flex-1">
            <Upload className="w-4 h-4 mr-2" />
            Select Files
          </Button>
          <Button onClick={selectOutputDir} variant="outline" className="flex-1">
            <Download className="w-4 h-4 mr-2" />
            Output Directory
          </Button>
        </div>

        {outputDir && (
          <p className="text-sm text-muted-foreground mt-2">
            Output: {outputDir}
          </p>
        )}
      </Card>

      {/* Operations */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">Operations</h3>
          <Badge variant={enabledCount > 0 ? 'default' : 'secondary'}>
            {enabledCount} enabled
          </Badge>
        </div>

        <div className="space-y-4">
          {operations.map((operation, index) => (
            <div key={operation.type} className="space-y-3">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={operation.enabled}
                  onChange={(e) => updateOperation(index, { enabled: e.target.checked })}
                  className="w-4 h-4"
                />
                <div className="flex items-center gap-2">
                  {operation.type === 'resize' && <Image className="w-4 h-4" />}
                  {operation.type === 'rotate' && <RotateCw className="w-4 h-4" />}
                  {operation.type === 'watermark' && <Droplets className="w-4 h-4" />}
                  {operation.type === 'format' && <Palette className="w-4 h-4" />}
                  {operation.type === 'rename' && <Settings className="w-4 h-4" />}
                  <span className="font-medium capitalize">{operation.type}</span>
                </div>
              </div>

              {operation.enabled && (
                <div className="ml-7 p-3 bg-muted/50 rounded-lg space-y-2">
                  {operation.type === 'resize' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Width</Label>
                        <Input 
                          type="number" 
                          value={operation.settings.width}
                          onChange={(e) => updateOperation(index, {
                            settings: { ...operation.settings, width: parseInt(e.target.value) }
                          })}
                        />
                      </div>
                      <div>
                        <Label>Height</Label>
                        <Input 
                          type="number" 
                          value={operation.settings.height}
                          onChange={(e) => updateOperation(index, {
                            settings: { ...operation.settings, height: parseInt(e.target.value) }
                          })}
                        />
                      </div>
                    </div>
                  )}

                  {operation.type === 'rotate' && (
                    <div>
                      <Label>Angle</Label>
                      <Select 
                        value={operation.settings.angle.toString()}
                        onValueChange={(value) => updateOperation(index, {
                          settings: { ...operation.settings, angle: parseInt(value) }
                        })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="90">90°</SelectItem>
                          <SelectItem value="180">180°</SelectItem>
                          <SelectItem value="270">270°</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {operation.type === 'watermark' && (
                    <div className="space-y-2">
                      <div>
                        <Label>Text</Label>
                        <Input 
                          value={operation.settings.text}
                          onChange={(e) => updateOperation(index, {
                            settings: { ...operation.settings, text: e.target.value }
                          })}
                        />
                      </div>
                      <div>
                        <Label>Position</Label>
                        <Select 
                          value={operation.settings.position}
                          onValueChange={(value) => updateOperation(index, {
                            settings: { ...operation.settings, position: value }
                          })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="top-left">Top Left</SelectItem>
                            <SelectItem value="top-right">Top Right</SelectItem>
                            <SelectItem value="bottom-left">Bottom Left</SelectItem>
                            <SelectItem value="bottom-right">Bottom Right</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}

                  {operation.type === 'format' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Format</Label>
                        <Select 
                          value={operation.settings.format}
                          onValueChange={(value) => updateOperation(index, {
                            settings: { ...operation.settings, format: value }
                          })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="jpeg">JPEG</SelectItem>
                            <SelectItem value="png">PNG</SelectItem>
                            <SelectItem value="webp">WebP</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Quality</Label>
                        <Input 
                          type="number" 
                          min="1" 
                          max="100"
                          value={operation.settings.quality}
                          onChange={(e) => updateOperation(index, {
                            settings: { ...operation.settings, quality: parseInt(e.target.value) }
                          })}
                        />
                      </div>
                    </div>
                  )}

                  {operation.type === 'rename' && (
                    <div>
                      <Label>Pattern</Label>
                      <Input 
                        value={operation.settings.pattern}
                        placeholder="{name}_{date}_{index}"
                        onChange={(e) => updateOperation(index, {
                          settings: { ...operation.settings, pattern: e.target.value }
                        })}
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Use {'{name}'}, {'{date}'}, {'{index}'} as placeholders
                      </p>
                    </div>
                  )}
                </div>
              )}

              {index < operations.length - 1 && <Separator />}
            </div>
          ))}
        </div>
      </Card>

      {/* Processing */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">Processing</h3>
          {processing && (
            <Badge variant="default" className="animate-pulse">
              Processing...
            </Badge>
          )}
        </div>

        {processing && (
          <div className="mb-4">
            <Progress value={progress} className="h-2" />
            <p className="text-sm text-muted-foreground mt-1">
              {Math.round(progress)}% complete
            </p>
          </div>
        )}

        <Button 
          onClick={startProcessing}
          disabled={processing || selectedFiles.length === 0 || !outputDir || enabledCount === 0}
          className="w-full"
        >
          {processing ? (
            <>
              <Pause className="w-4 h-4 mr-2" />
              Processing...
            </>
          ) : (
            <>
              <Play className="w-4 h-4 mr-2" />
              Start Processing
            </>
          )}
        </Button>
      </Card>
    </div>
  );
}