const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let cacheDir = null;
const maxCacheSize = 500 * 1024 * 1024; // 500MB

function getCacheDir() {
  if (!cacheDir) {
    const base = process.env.PHOTOBRIDGE_USER_DATA || process.cwd();
    cacheDir = path.join(base, 'thumbnail-cache');
    if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
  }
  return cacheDir;
}

function generateCacheKey(filePath) {
  const hash = crypto.createHash('md5').update(filePath).digest('hex');
  return `${hash}.webp`;
}

function getCachePath(filePath) {
  return path.join(getCacheDir(), generateCacheKey(filePath));
}

function getThumbnailUrl(filePath) {
  const p = getCachePath(filePath);
  return fs.existsSync(p) ? `file://${p}` : null;
}

async function generateThumbnail(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const cachePath = getCachePath(filePath);
    if (fs.existsSync(cachePath)) return `file://${cachePath}`;
    // Simplifié: copie brute (à remplacer par redimensionnement via sharp/canvas)
    fs.copyFileSync(filePath, cachePath);
    return `file://${cachePath}`;
  } catch (e) {
    console.error('thumbnailCache.cjs generateThumbnail error:', e);
    return null;
  }
}

async function getOrCreateThumbnail(filePath) {
  return getThumbnailUrl(filePath) || (await generateThumbnail(filePath));
}

function clearCache() {
  try {
    const dir = getCacheDir();
    for (const f of fs.readdirSync(dir)) {
      try { fs.unlinkSync(path.join(dir, f)); } catch {}
    }
    return true;
  } catch (e) {
    console.error('thumbnailCache.cjs clearCache error:', e);
    return false;
  }
}

module.exports = {
  getOrCreateThumbnail,
  clearCache,
};


