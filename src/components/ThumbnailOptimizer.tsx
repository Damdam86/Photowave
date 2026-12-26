import { useEffect, useState } from 'react';
import { useElectron } from './ElectronProvider';

interface ThumbnailOptimizerProps {
  imagePath: string;
  size?: 'small' | 'medium' | 'large';
  className?: string;
  alt?: string;
}

export function ThumbnailOptimizer({ 
  imagePath, 
  size = 'medium', 
  className = '', 
  alt = '' 
}: ThumbnailOptimizerProps) {
  const { isElectron } = useElectron();
  const [thumbnailUrl, setThumbnailUrl] = useState<string>(imagePath);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isElectron) {
      loadOptimizedThumbnail();
    } else {
      setThumbnailUrl(imagePath);
      setLoading(false);
    }
  }, [imagePath, size, isElectron]);

  const loadOptimizedThumbnail = async () => {
    try {
      const { getSafeThumbnailCache } = await import('@/lib/desktopMocks');
      const cache = await getSafeThumbnailCache();
      
      if (cache) {
        const thumbnailPath = await cache.getThumbnailPath(imagePath, size);
        if (thumbnailPath) {
          setThumbnailUrl(`file://${thumbnailPath}`);
        } else {
          // Generate thumbnail if not exists
          const generated = await cache.generateThumbnail(imagePath, size);
          if (generated) {
            setThumbnailUrl(`file://${generated}`);
          } else {
            setThumbnailUrl(imagePath);
          }
        }
      } else {
        setThumbnailUrl(imagePath);
      }
    } catch (error) {
      console.error('Error loading optimized thumbnail:', error);
      setThumbnailUrl(imagePath);
    } finally {
      setLoading(false);
    }
  };

  const sizeClasses = {
    small: 'w-32 h-32',
    medium: 'w-48 h-48',
    large: 'w-64 h-64'
  };

  if (loading) {
    return (
      <div 
        className={`${sizeClasses[size]} ${className} bg-muted animate-pulse rounded-lg`}
      />
    );
  }

  return (
    <img
      src={thumbnailUrl}
      alt={alt}
      className={`${sizeClasses[size]} ${className} object-cover rounded-lg`}
      loading="lazy"
      onError={(e) => {
        // Fallback to original image if thumbnail fails
        if ((e.target as HTMLImageElement).src !== imagePath) {
          (e.target as HTMLImageElement).src = imagePath;
        }
      }}
    />
  );
}