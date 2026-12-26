// File handling utilities for different formats

export const RAW_EXTENSIONS = [
  'cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw', 
  '3fr', 'ari', 'bay', 'cap', 'data', 'dcr', 'dcs', 'drf', 'eip', 'erf',
  'fff', 'gpr', 'iiq', 'k25', 'kdc', 'mdc', 'mef', 'mos', 'mrw', 'nrw',
  'obm', 'ptx', 'r3d', 'rwl', 'rwz', 'sr2', 'srf', 'x3f'
];

export const IMAGE_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff', 'tif', 'ico', 'heic', 'heif'
];

export function getFileCategory(extension: string): "image" | "raw" | "other" {
  const ext = extension.toLowerCase();
  if (IMAGE_EXTENSIONS.includes(ext)) return "image";
  if (RAW_EXTENSIONS.includes(ext)) return "raw";
  return "other";
}

export function extOf(filename: string): string {
  const match = filename.match(/\.([^.]+)$/);
  return match ? match[1].toLowerCase() : "";
}

export function getFileIcon(extension: string): string {
  const ext = extension.toLowerCase();
  
  // Raw file icons
  if (RAW_EXTENSIONS.includes(ext)) {
    switch (ext) {
      case 'cr2':
      case 'cr3':
        return '🎯'; // Canon RAW
      case 'nef':
        return '🟡'; // Nikon RAW
      case 'arw':
        return '🔵'; // Sony RAW
      case 'dng':
        return '⬜'; // Adobe DNG
      case 'raf':
        return '🟢'; // Fujifilm RAW
      case 'orf':
        return '🟠'; // Olympus RAW
      default:
        return '📷'; // Generic RAW
    }
  }
  
  // Image file icons
  if (IMAGE_EXTENSIONS.includes(ext)) {
    switch (ext) {
      case 'jpg':
      case 'jpeg':
        return '🖼️';
      case 'png':
        return '🖼️';
      case 'gif':
        return '🎞️';
      case 'svg':
        return '🎨';
      default:
        return '🖼️';
    }
  }
  
  return '📄'; // Other files
}

/**
 * Create a thumbnail URL for RAW files using a placeholder
 */
export function createRawThumbnail(file: File): string {
  // For RAW files, we'll create a placeholder with file info
  const canvas = document.createElement('canvas');
  canvas.width = 200;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  
  if (ctx) {
    // Create a gradient background
    const gradient = ctx.createLinearGradient(0, 0, 200, 200);
    gradient.addColorStop(0, '#6366f1');
    gradient.addColorStop(1, '#8b5cf6');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 200, 200);
    
    // Add file info
    ctx.fillStyle = 'white';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(getFileIcon(extOf(file.name)), 100, 80);
    
    ctx.font = '12px sans-serif';
    ctx.fillText(extOf(file.name).toUpperCase(), 100, 120);
    ctx.fillText('RAW', 100, 140);
    
    // File size
    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    ctx.fillText(`${sizeMB} MB`, 100, 160);
  }
  
  return canvas.toDataURL('image/png');
}

/**
 * Check if file can be directly displayed as image
 */
export function canDisplayAsImage(extension: string): boolean {
  return IMAGE_EXTENSIONS.includes(extension.toLowerCase());
}