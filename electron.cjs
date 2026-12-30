const { tr, setLang, getLang, pickLang } = require('./i18n.cjs');
const { app, BrowserWindow, Menu, ipcMain, dialog, nativeImage, protocol, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
// Langue : choix de l'utilisateur (langue.json), sinon celle de l'ordinateur. À fixer AVANT de charger les autres modules.
const LANG_FILE = path.join(app.getPath('userData'), 'langue.json');
const savedLang = () => { try { return JSON.parse(fs.readFileSync(LANG_FILE, 'utf8')).lang; } catch (_) { return null; } };
const systemLang = () => { try { return app.getPreferredSystemLanguages()[0]; } catch (_) { return Intl.DateTimeFormat().resolvedOptions().locale; } };
setLang(pickLang(savedLang(), systemLang()));
const xmp = require('./xmp.cjs');
const gedcomMedia = require('./gedcomMedia.cjs');
const { decodeGedcom, parseGedcom } = require('./gedcomImport.cjs');
const { rotateOrientation } = require('./orientation.cjs');
const photoEdit = require('./photoEdit.cjs');
const { copyPhotoInfo, reframePhoto, bringBack } = require('./photoCopy.cjs');
const { NOT_REPLACED } = require('./acts.cjs');
const { selectFrames } = require('./faces/evolution.cjs');
const fuzzyDate = require('./fuzzyDate.cjs');
const { createReports, renderHtml: renderReportHtml } = require('./reports.cjs');
const { createBook } = require('./book.cjs');
const { createGenerationsBook } = require('./generationsBook.cjs');
const { createAlbumBook } = require('./albumBook.cjs');
const { createLifeBook } = require('./lifeBook.cjs');
const { createFamilyReports } = require('./familyReports.cjs');
const { createGroupPhoto } = require('./groupPhoto.cjs');
const { embeddedSource } = require('./photoDates.cjs');
const { createImageFiles, exifBlock } = require('./imageFiles.cjs');
const { createTreeChart, PAPER } = require('./treeChart.cjs');
const { searchLinks, isAllowedSearchUrl } = require('./searchLinks.cjs');
const fm = require('./faces/faceMath.cjs');
const faceModels = require('./faces/faceModels.cjs');
const createFaceScanner = require('./faces/faceScanner.cjs');
const { createUpdater } = require('./updater.cjs');
const geneartClient = require('./geneart/geneartClient.cjs');
const createGeneArtService = require('./geneart/service.cjs');
const { sanitizeBaseName, applyRenamePattern, uniquePathInDir, toIdList } = require('./fsSafe.cjs');
const isDev = process.env.NODE_ENV === 'development';
const SMOKE = process.argv.includes('--smoke-test');   // vérification automatique d'un installeur (CI)
// Page « Soutenir » du site : c'est elle qui mène au service de dons, pour pouvoir en changer sans republier l'application.
const SUPPORT_URL = { fr: 'https://photowave.dev/soutenir', en: 'https://photowave.dev/en/support' };
const openSupport = () => shell.openExternal(SUPPORT_URL[getLang()] || SUPPORT_URL.fr);
const ISSUES_URL = 'https://github.com/Damdam86/Photowave/issues/new';

process.env.PHOTOBRIDGE_USER_DATA = app.getPath('userData');

const IMAGE_EXTS = new Set(['jpg','jpeg','png','gif','webp','tif','tiff','bmp','avif','heic','heif']);
const LIBRARY_EXTS = new Set([...IMAGE_EXTS, 'pdf']);   // les PDF vont avec les actes, jamais avec les photos (voir acts.cjs)

let db;
function initDatabase() {
  try {
    db = require('./db.cjs');
    console.log('✅ Database loaded');
  } catch (err) {
    console.error('❌ Database load failed:', err);
    if (!SMOKE) {
      dialog.showErrorBox(tr("PhotoWave Nexus ne peut pas ouvrir sa bibliothèque"),
        tr("{0}\n\nVos photos ne sont pas touchées. Vos données se trouvent dans :\n{1}\n(une copie « .bak » est faite avant chaque mise à niveau de la base).\n\nSi le problème persiste, signalez-le : {2}", err.message, app.getPath('userData'), ISSUES_URL));
      app.quit();
    }
  }
}

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'), additionalArguments: [`--pw-lang=${getLang()}`],
    },
    show: false,
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:8080');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist/index.html'));
  }

  // The app never needs to open or navigate to remote pages inside its window.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith('http://localhost:8080') : url.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; closePageDecoder(); });
}

// ─── Folder scanning ──────────────────────────────────────────────────────────

/**
 * Liste les images d'un dossier et de ses sous-dossiers. `complete` vaut false si un dossier n'a pas pu être lu (droits, disque réseau,
 * synchronisation en cours…) : dans ce cas on ne retire RIEN de la base d'après cette liste.
 */
function walkDir(dir, exts, state = { complete: true, rootError: null }, isRoot = true) {
  const results = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkDir(full, exts, state, false));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).slice(1).toLowerCase();
        if (exts.has(ext)) results.push(full);
      }
    }
  } catch (err) {
    state.complete = false;
    if (isRoot) state.rootError = err.message;
  }
  results.state = state;
  return results;
}

/** WebP, GIF, BMP, AVIF : lus par Chromium dans une fenêtre cachée, sans réseau ni page. Fermée dès qu'elle ne sert plus. */
let pageDecoder = null, pageIdle = null;
const closePageDecoder = () => { clearTimeout(pageIdle); if (pageDecoder && !pageDecoder.isDestroyed()) pageDecoder.destroy(); pageDecoder = null; };
const decodeInPage = (buffer) => runInPage(`(async () => {
      const raw = atob('${buffer.toString('base64')}'), bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      return toJpeg(await createImageBitmap(new Blob([bytes])), 0.93);
    })()`);
/** Dessin SVG (avec ses photos incluses) → JPEG de `w` × `h` pixels. */
const svgToJpeg = (svg, w, h) => runInPage(`(async () => {
      const img = new Image(); img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}'; await img.decode();
      return toJpeg(img, 0.9, ${Math.round(w)}, ${Math.round(h)});
    })()`);
const TO_JPEG = `const toJpeg = async (img, quality, w = img.width, h = img.height) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
      const out = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
      let s = ''; for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode.apply(null, out.subarray(i, i + 32768));
      return btoa(s);
    };`;
async function runInPage(code) {
  clearTimeout(pageIdle);
  if (!pageDecoder || pageDecoder.isDestroyed()) {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pageDecoder = w;
    await w.loadURL('about:blank');
  }
  const w = pageDecoder;
  let timer;
  try {
    const b64 = await Promise.race([w.webContents.executeJavaScript(`{ ${TO_JPEG} ${code} }`), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), 60000); })]);
    return Buffer.from(b64, 'base64');
  } catch (err) { closePageDecoder(); throw err; }
  finally { clearTimeout(timer); pageIdle = setTimeout(closePageDecoder, 5000); }
}
/** Toute photo passe par ici : JPEG et PNG tels quels, les autres formats par leur copie convertie (voir imageFiles.cjs). */
const images = createImageFiles({ dir: path.join(app.getPath('userData'), 'photos-converties'), nativeImage, decodePage: decodeInPage });

/** Orientation EXIF (1 à 8) ; 1 si absente, ou si la photo a été convertie (elle est alors déjà à l'endroit). */
async function readOrientation(filePath) {
  if (images.isConverted(filePath)) return 1;
  try { const { default: exifr } = await import('exifr'); return (await exifr.orientation(filePath)) || 1; }
  catch (_) { return 1; }
}

/**
 * Image redimensionnée À L'ENDROIT (faire « await images.prepare(filePath) » avant, pour les formats à convertir) : nativeImage ignore l'orientation EXIF, donc une photo de téléphone en mode portrait
 * s'afficherait couchée. On redimensionne puis on redresse.
 * @returns { jpeg, width, height } (dimensions telles qu'on voit la photo) ou null
 */
function orientedJpeg(filePath, orientation, maxDim, quality) {
  try {
    const img = images.open(filePath);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const swap = orientation >= 5;
    const seenW = swap ? height : width, seenH = swap ? width : height;
    const scale = Math.min(maxDim / seenW, maxDim / seenH, 1);
    const rw = Math.max(1, Math.round(width * scale)), rh = Math.max(1, Math.round(height * scale));
    const resized = scale < 1 ? img.resize({ width: rw, height: rh, quality: 'good' }) : img;
    if (!orientation || orientation === 1) return { jpeg: resized.toJPEG(quality), width: seenW, height: seenH };
    const size = resized.getSize();
    const turned = fm.applyOrientation({ data: resized.toBitmap(), width: size.width, height: size.height, order: 'BGRA' }, orientation);
    return { jpeg: nativeImage.createFromBitmap(turned.data, { width: turned.width, height: turned.height }).toJPEG(quality), width: seenW, height: seenH };
  } catch (_) {
    return null;
  }
}

const generateThumbnail = (filePath, orientation = 1) => orientedJpeg(filePath, orientation, 400, 75)?.jpeg ?? null;

// Photos déjà dans la bibliothèque avant la prise en charge de l'orientation : miniatures et dimensions refaites en arrière-plan.
let fixingOrientation = false;
async function fixOrientations() {
  if (!db || fixingOrientation) return;
  fixingOrientation = true;
  try {
    for (;;) {
      const rows = db.pendingOrientation(25);
      if (!rows.length) break;
      for (const f of rows) {
        const o = await readOrientation(f.path);
        if (o > 1) {
          const t = orientedJpeg(f.path, o, 400, 75);
          if (t) { db.storeThumbnail(f.id, t.jpeg); db.setOrientation(f.id, o, t.width, t.height); continue; }
        }
        db.setOrientation(f.id, o, null, null);
      }
      await new Promise((r) => setImmediate(r));
    }
  } catch (err) { console.error('Orientation:', err.message); }
  finally { fixingOrientation = false; }
}

/** Photos entrées avant que ce format soit lisible (HEIC, TIFF, WebP…) : miniature, dimensions et recherche de visages refaites en arrière-plan. */
async function repairMissingThumbs() {
  if (!db) return;
  try {
    for (const f of db.withoutThumbnail()) {
      if (!db || !images.isConverted(f.path) || !(await images.prepare(f.path))) continue;
      const t = orientedJpeg(f.path, 1, 400, 75);
      if (t) db.photoReadable(f.id, t);
      await new Promise((r) => setImmediate(r));
    }
  } catch (err) { console.error('Miniatures :', err.message); }
}

async function extractExif(filePath) {
  try {
    const { default: exifr } = await import('exifr');
    const wanted = { gps: true, pick: ['DateTimeOriginal','CreateDate','Make','Model','LensModel','GPSLatitude','GPSLongitude','GPSLatitudeRef','GPSLongitudeRef'] };
    let data = await exifr.parse(filePath, wanted).catch(() => null);
    if (!data?.DateTimeOriginal && images.isConverted(filePath)) { const block = exifBlock(filePath); data = (block && await exifr.parse(block, wanted).catch(() => null)) || data; }
    if (!data) return {};

    let takenDate;
    const dt = data.DateTimeOriginal || data.CreateDate;
    if (dt instanceof Date) takenDate = dt.getTime();
    else if (typeof dt === 'string') takenDate = Date.parse(dt);

    let gpsLat, gpsLon;
    if (data.GPSLatitude && data.GPSLongitude) {
      gpsLat = data.GPSLatitude * (data.GPSLatitudeRef === 'S' ? -1 : 1);
      gpsLon = data.GPSLongitude * (data.GPSLongitudeRef === 'W' ? -1 : 1);
    }

    return {
      taken_date: takenDate,
      e_make: data.Make,
      e_model: data.Model,
      e_lens: data.LensModel,
      gps_lat: gpsLat,
      gps_lon: gpsLon,
    };
  } catch (_) {
    return {};
  }
}

/** Ajoute (ou met à jour) un fichier dans la bibliothèque et renvoie son identifiant ; rien à faire s'il n'a pas changé. */
async function indexFile(albumId, filePath) {
  const stat = fs.statSync(filePath);
  const existing = db.getFileByPath(filePath);

  // Skip if unchanged
  if (existing && existing.modified_at === Math.floor(stat.mtimeMs)) {
    return existing.id;
  }

  const name = path.basename(filePath);
  const ext = path.extname(name).slice(1).toLowerCase();

  const pdf = ext === 'pdf';           // l'image d'un PDF est fabriquée à l'affichage (src/lib/pdf.ts)
  let width, height;
  if (!pdf) await images.prepare(filePath);
  const img = pdf ? null : images.open(filePath);
  const orientation = pdf ? 1 : await readOrientation(filePath);
  if (img && !img.isEmpty()) {
    const size = img.getSize();
    const swap = orientation >= 5;   // photo prise « debout » : largeur et hauteur sont échangées à l'affichage
    width = swap ? size.height : size.width;
    height = swap ? size.width : size.height;
  }

  const exif = pdf ? {} : await extractExif(filePath);

  const fileId = db.upsertFile({
    album_id: albumId,
    name,
    path: filePath,
    size: stat.size,
    file_type: ext,
    width,
    height,
    modified_at: Math.floor(stat.mtimeMs),
    taken_date: exif.taken_date || Math.floor(stat.mtimeMs),
    date_source: exif.taken_date ? embeddedSource({ takenMs: exif.taken_date, make: exif.e_make, model: exif.e_model }) : 'file',
    e_make: exif.e_make || null,
    e_model: exif.e_model || null,
    e_lens: exif.e_lens || null,
    location: null,
    gps_lat: exif.gps_lat || null,
    gps_lon: exif.gps_lon || null,
  });

  db.setOrientation(fileId, orientation, width ?? null, height ?? null);

  // Miniature (à l'endroit), refaite si la photo a changé
  if (pdf) { if (existing) db.dropThumbnail(fileId); }
  else if (!db.hasThumbnail(fileId) || existing) {
    const thumb = generateThumbnail(filePath, orientation);
    if (thumb) db.storeThumbnail(fileId, thumb);
  }
  return fileId;
}

async function scanAlbum(albumId, folderPath, sender) {
  const found = walkDir(folderPath, LIBRARY_EXTS);
  const walkState = found.state;
  if (walkState.rootError) {                                  // dossier introuvable ou illisible : on n'y touche pas
    sender.send('scan:progress', { albumId, processed: 0, total: 0, status: 'done', error: tr("Dossier illisible : {0}", walkState.rootError) });
    return;
  }
  // Une photo n'est scannée que par le dossier le plus précis qui la contient (les sous-dossiers de la bibliothèque s'occupent des leurs).
  const files = found.filter((f) => db.albumOfPath(f) === albumId);
  const total = files.length;
  let processed = 0;

  sender.send('scan:progress', { albumId, processed: 0, total, status: 'scanning' });

  for (const filePath of files) {
    try {
      await indexFile(albumId, filePath);
    } catch (err) {
      console.error('Scan error for', filePath, err.message);
    }

    processed++;
    if (processed % 10 === 0 || processed === total) {
      sender.send('scan:progress', { albumId, processed, total, status: 'scanning' });
    }
  }

  // Remove DB entries for files that no longer exist on disk
  if (walkState.complete) {
    const removed = db.removeDeletedFiles(albumId, files);
    if (removed > 0) console.log(`🗑️ ${removed} fichier(s) supprimé(s) de la base`);
  } else console.warn('Un sous-dossier n\'a pas pu être lu : aucune photo retirée de la base pour ce scan.');

  db.updateAlbumStats(albumId);
  sender.send('scan:progress', { albumId, processed: total, total, status: 'done' });
  startHashing(sender);
}

// Empreintes des photos (doublons, identité stable) : en arrière-plan, après le scan.
function startHashing(sender) {
  if (!db) return;
  db.hasher.hashPending({
    onProgress: (p) => { if (sender && !sender.isDestroyed()) sender.send('hash:progress', p); },
  }).catch((err) => console.error('Hash error:', err.message));
}

// Sidecars XMP : si l'écriture automatique est activée, on les met à jour après chaque modification.
function autoWriteSidecars(fileIds) {
  try {
    if (!db || !db.sidecars.getSettings().autoWrite) return;
    db.sidecars.writeAll({ fileIds }).then((r) => {
      if (r.conflicts || r.errors) console.warn('XMP:', r.conflicts, 'conflit(s),', r.errors, 'erreur(s)');
    }).catch((err) => console.error('XMP error:', err.message));
  } catch (err) { console.error('XMP error:', err.message); }
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// Libraries
// Chaque appel de l'interface ouvre un « lot » dans l'historique des modifications (annulable d'un bloc, voir history.cjs).
{
  const rawHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => rawHandle(channel, (e, ...args) => {
    try { if (db && db.history && !channel.startsWith('history:')) db.history.beginBatch(channel); } catch (err) { console.warn('Historique :', err.message); }
    return fn(e, ...args);
  });
}
ipcMain.handle('library:list', () => {
  if (!db) return [];
  return db.listAlbums();
});

ipcMain.handle('library:add', async (event) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: tr("Sélectionner un dossier de photos"),
    defaultPath: app.getPath('pictures'),
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return null;

  const folderPath = result.filePaths[0];
  const albumId = db.addAlbum(folderPath);
  db.rehomeNestedAlbums();            // un dossier déjà couvert par un dossier plus large reçoit ses photos au lieu de rester vide

  // Start scan in background
  scanAlbum(albumId, folderPath, event.sender).catch(console.error);

  return { id: albumId, path: folderPath, name: path.basename(folderPath) };
});

ipcMain.handle('library:remove', (event, albumId) => {
  try { db.removeAlbum(albumId); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('library:rescan', async (event, albumId) => {
  const albums = db.listAlbums();
  const album = albums.find(a => a.id === albumId);
  if (!album) return { success: false, error: tr("Album introuvable") };
  scanAlbum(albumId, album.path, event.sender).catch(console.error);
  return { success: true };
});

// Files
ipcMain.handle('files:list', (event, { albumId, offset, limit, sort, filter }) => {
  if (!db) return [];
  return db.listFiles(albumId, { offset, limit, sort, filter });
});

ipcMain.handle('files:count', (event, { albumId, filter }) => (db ? db.countFilesMatching(albumId ?? null, filter || {}) : 0));
ipcMain.handle('files:facets', (event, albumId) => (db ? db.filterFacets(albumId ?? null) : { cameras: [], locations: [], years: [], people: [] }));

// Dater des photos (scans, photos sans date fiable) : la date saisie n'est plus écrasée par un nouveau scan.
ipcMain.handle('files:set-date', (event, { fileIds, date }) => {
  try {
    if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 20000 || !fileIds.every(Number.isInteger)) throw new Error(tr("Liste de photos invalide"));
    // « 1941 », « vers 1950 », « été 1962 » : le texte est gardé, l'instant ne sert qu'à trier.
    let ms = date, text = null;
    if (typeof date !== 'number') {
      const p = require('./fuzzyDate.cjs').parseDate(String(date).slice(0, 80));
      const n = p.from ?? p.to;
      if (!n) throw new Error(tr("Date non comprise. Exemples : 1941, vers 1950, juin 1962, 12/06/1987"));
      ms = new Date(Math.floor(n / 10000), (Math.floor(n / 100) % 100) - 1, n % 100, 12).getTime();
      if (p.kind !== 'exact') text = p.text;
    }
    if (!Number.isFinite(ms) || ms < Date.UTC(1800, 0, 1) || ms > Date.now() + 86400000) throw new Error(tr("Date invalide"));
    return { success: true, count: db.setTakenDate(fileIds, ms, text), taken_date: ms, date_text: text };
  } catch (err) { return { success: false, error: err.message }; }
});

// Rotation manuelle (quarts de tour, + = sens horaire) : miniature, dimensions et orientation mises à jour.
ipcMain.handle('files:rotate', async (event, { fileIds, turns }) => {
  try {
    const n = Math.trunc(Number(turns));
    if (![1, 2, 3, -1, -2, -3].includes(n)) throw new Error(tr("Rotation invalide"));
    if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 2000 || !fileIds.every(Number.isInteger)) throw new Error(tr("Liste de photos invalide"));
    let done = 0;
    for (const id of fileIds) {
      const f = db.getFileById(Number(id));
      if (!f) continue;
      await images.prepare(f.path);
      const o = rotateOrientation(f.orientation || await readOrientation(f.path), n);
      const t = orientedJpeg(f.path, o, 400, 75);
      if (!t) continue;
      db.storeThumbnail(f.id, t.jpeg);
      db.setOrientation(f.id, o, t.width, t.height);
      done++;
    }
    return { success: true, count: done };
  } catch (err) { return { success: false, error: err.message }; }
});

// ─── Retouches : toujours sur une copie, l'original n'est que lu (voir photoEdit.cjs) ───────────
let retouchBase = null;                                               // dernière photo ouverte, réduite pour l'aperçu
async function openForRetouch(id, maxDim) {
  const f = db.sqlite.prepare('SELECT id, album_id, path, orientation, file_type FROM afiles WHERE id = ?').get(Number(id));
  if (!f || f.file_type === 'pdf') throw new Error(tr("Photo introuvable"));
  const o = f.orientation || await readOrientation(f.path);
  await images.prepare(f.path);
  let img = images.open(f.path);
  if (img.isEmpty()) throw new Error(tr("Ce format de photo ne peut pas être retouché ici."));
  const { width, height } = img.getSize(), k = maxDim / Math.max(width, height);
  if (k < 1) img = img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' });
  const size = img.getSize(), px = fm.applyOrientation({ data: img.toBitmap(), width: size.width, height: size.height, order: 'BGRA' }, o);
  for (let p = 0, d = px.data; p < d.length; p += 4) if (d[p + 3] < 255) { const w = 255 - d[p + 3]; d[p] += w; d[p + 1] += w; d[p + 2] += w; d[p + 3] = 255; }   // transparence → fond blanc
  return { file: f, px };
}
const toJpeg = (img, q) => nativeImage.createFromBitmap(img.data, { width: img.width, height: img.height }).toJPEG(q);
// Une photo déjà retouchée se reprend depuis l'original avec ses réglages : une seule version, sans perte de qualité d'une retouche à l'autre.
// Si l'original ou la copie ont bougé depuis (fichier absent, modifié ailleurs, tourné), on repart de la copie telle qu'elle est.
function retouchBasis(id) {
  const f = db.sqlite.prepare('SELECT id, path, orientation, edited_from, edit_settings FROM afiles WHERE id = ?').get(Number(id));
  if (!f) throw new Error(tr("Photo introuvable"));
  const fresh = { file: f, base: f.id, edits: null };
  if (!f.edited_from || !f.edit_settings) return fresh;
  try {
    const s = JSON.parse(f.edit_settings), o = db.sqlite.prepare('SELECT id, path, orientation FROM afiles WHERE id = ?').get(f.edited_from);
    if (!o || !fs.existsSync(o.path) || (f.orientation || 1) !== 1 || fs.statSync(f.path).size !== s.size || (o.orientation || 0) !== s.orientation) return fresh;
    return { file: f, base: o.id, edits: photoEdit.cleanEdits(s.edits), width: s.width, height: s.height };
  } catch { return fresh; }
}
ipcMain.handle('retouch:open', (event, id) => {
  if (!db) return NO_DB;
  try { const b = retouchBasis(id); return { success: true, edits: b.edits, copy: !!b.file.edited_from }; } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('retouch:preview', async (event, input) => {
  if (!db) return NO_DB;
  try {
    const o = obj(input), id = retouchBasis(o.fileId).base, edits = photoEdit.cleanEdits(o.edits);
    if (retouchBase?.id !== id || o.fresh === true) retouchBase = { id, ...(await openForRetouch(id, 1300)) };
    const { px } = retouchBase, out = await photoEdit.applyEdits(px, edits, { whole: true });
    return { success: true, src: `data:image/jpeg;base64,${toJpeg(out, 88).toString('base64')}`, width: out.width, height: out.height };
  } catch (err) { return { success: false, error: err.message }; }
});
const retouchError = (err) => (['EACCES', 'EPERM', 'EROFS', 'EBUSY'].includes(err.code) ? tr("Impossible d'écrire dans le dossier de cette photo (lecture seule).") : err.code === 'ENOSPC' ? tr("Il n'y a plus assez de place sur le disque.") : err.message);
/** `asNew` : une photo de plus dans la bibliothèque, au lieu de remplacer celle qu'on retouche. */
ipcMain.handle('retouch:save', async (event, input) => {
  if (!db) return NO_DB;
  let target = null, aside = null;
  try {
    const o = obj(input), edits = photoEdit.cleanEdits(o.edits), asNew = o.asNew === true;
    if (photoEdit.isNeutral(edits)) throw new Error(tr("Aucune retouche à enregistrer."));
    const basis = retouchBasis(o.fileId), { file, px } = await openForRetouch(basis.base, Infinity), out = await photoEdit.applyEdits(px, edits);
    const jpeg = photoEdit.copyExif(/^jpe?g$/i.test(file.file_type || '') ? fs.readFileSync(file.path) : Buffer.alloc(0), toJpeg(out, 95));
    const again = !asNew && !!basis.file.edited_from;                    // on remplace la version retouchée précédente
    let id;
    const settings = (size, from) => JSON.stringify({ edits, size, orientation: from.orientation || 0, width: px.width, height: px.height });
    if (again) {
      id = basis.file.id; aside = `${basis.file.path}.avant`;
      fs.writeFileSync(`${basis.file.path}.nouveau`, jpeg); fs.renameSync(basis.file.path, aside); target = basis.file.path;
      fs.renameSync(`${target}.nouveau`, target);
      const st = fs.statSync(target), thumb = orientedJpeg(target, 1, 400, 75);
      if (!thumb) throw new Error(tr("Ce format de photo ne peut pas être retouché ici."));
      const move = basis.edits ? (b) => photoEdit.moveBox(photoEdit.unmoveBox(b, px.width, px.height, basis.edits), px.width, px.height, edits) : (b) => photoEdit.moveBox(b, px.width, px.height, edits);
      const back = basis.edits ? { from: basis.base, wasOut: (b) => !photoEdit.moveBox(b, px.width, px.height, basis.edits), move: (b) => photoEdit.moveBox(b, px.width, px.height, edits) } : null;
      db.sqlite.transaction(() => {
        db.sqlite.prepare('UPDATE afiles SET size = ?, modified_at = ?, taken_date = CASE WHEN date_source IS NULL AND taken_date = modified_at THEN ? ELSE taken_date END, sha256 = NULL, edit_settings = ? WHERE id = ?')
          .run(st.size, Math.floor(st.mtimeMs), Math.floor(st.mtimeMs), basis.edits ? settings(st.size, file) : null, id);
        db.setOrientation(id, 1, out.width, out.height); db.storeThumbnail(id, thumb.jpeg);
        reframePhoto(db.sqlite, id, { move, back });
      })();
      const old = aside; aside = null;
      try { fs.rmSync(old, { force: true }); } catch { /* fichier de secours laissé sur place */ }
    } else {
      const stem = path.parse(basis.file.path).name.replace(/( \((retouchée|retouched)\)( \(\d+\))?)+$/i, '').slice(0, 180);
      const free = uniquePathInDir(path.dirname(basis.file.path), `${stem} ${tr("(retouchée)")}`, '.jpg');
      fs.writeFileSync(free, jpeg, { flag: 'wx' }); target = free;
      id = await indexFile(file.album_id, target);
      copyPhotoInfo(db.sqlite, file.id, id, { move: (b) => photoEdit.moveBox(b, px.width, px.height, edits) });
      if (asNew) db.sqlite.prepare('UPDATE afiles SET edited_from = NULL WHERE id = ?').run(id);
      else db.sqlite.prepare('UPDATE afiles SET edit_settings = ? WHERE id = ?').run(settings(fs.statSync(target).size, file), id);
    }
    db.updateAlbumStats(file.album_id);
    autoWriteSidecars([id]); startHashing(event.sender);
    retouchBase = null;
    const both = !asNew && !!db.sqlite.prepare(`SELECT 1 FROM afiles f WHERE f.id = (SELECT edited_from FROM afiles WHERE id = ?) AND ${NOT_REPLACED}`).get(id);
    return { success: true, fileId: id, name: path.basename(target), width: out.width, height: out.height, again, both };
  } catch (err) {
    if (aside && fs.existsSync(aside)) { fs.rmSync(target ?? '', { force: true }); fs.renameSync(aside, aside.slice(0, -6)); }       // la version précédente revient
    else if (target && !db.getFileByPath(target)) fs.rmSync(target, { force: true });          // copie que la bibliothèque n'a pas pu lire
    if (target || aside) try { fs.rmSync(`${target ?? aside.slice(0, -6)}.nouveau`, { force: true }); } catch { /* rien à nettoyer */ }
    return { success: false, error: retouchError(err) };
  }
});
/** Revenir à l'original : la ou les versions retouchées vont à la corbeille, l'original reprend sa place avec ce qui a été noté depuis. */
ipcMain.handle('retouch:revert', async (event, fileId) => {
  if (!db) return NO_DB;
  try {
    const get = db.sqlite.prepare('SELECT id, path, album_id, edited_from FROM afiles WHERE id = ?'), chain = [];
    let f = get.get(Number(fileId));
    for (; f?.edited_from && chain.length < 50; f = get.get(f.edited_from)) chain.push(f);
    if (!chain.length || !f) throw new Error(tr("L'original de cette photo n'est plus dans la bibliothèque."));
    if (!fs.existsSync(f.path)) throw new Error(tr("L'original n'est plus sur le disque : {0}", f.path));
    for (const c of chain) if (fs.existsSync(c.path)) await shell.trashItem(c.path);
    bringBack(db.sqlite, chain[0].id, f.id);
    for (const c of chain) db.sqlite.prepare('DELETE FROM afiles WHERE id = ?').run(c.id);
    db.updateAlbumStats(f.album_id); autoWriteSidecars([f.id]); retouchBase = null;
    return { success: true, fileId: f.id };
  } catch (err) { return { success: false, error: retouchError(err) }; }
});

// Grande image pour la visionneuse (2400 px au plus, à l'endroit) : la miniature de 400 px est trop floue pour regarder une photo.
ipcMain.handle('files:get-preview', async (event, fileId) => {
  if (!db) return null;
  const f = db.getFileById(Number(fileId));
  if (!f) return null;
  await images.prepare(f.path);
  const t = orientedJpeg(f.path, f.orientation || await readOrientation(f.path), 2400, 85);
  return t ? t.jpeg.toString('base64') : null;
});

ipcMain.handle('files:get-thumbnail', (event, fileId) => {
  if (!db) return null;
  const buf = db.getThumbnail(fileId);
  if (!buf) return null;
  return buf.toString('base64');
});

ipcMain.handle('files:update-metadata', (event, { fileId, metadata }) => {
  try {
    db.updateMetadata(fileId, metadata);
    autoWriteSidecars([fileId]);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Persons
ipcMain.handle('persons:list', () => {
  if (!db) return [];
  return db.listPersons();
});

ipcMain.handle('persons:create', (event, name) => {
  return db.addPerson(name);
});

ipcMain.handle('persons:rename', (event, { oldName, newName }) => {
  try { db.renamePerson(oldName, newName); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('persons:delete', (event, name) => {
  try { db.deletePerson(name); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('persons:update-gender', (event, { name, gender }) => {
  try { db.updatePersonGender(name, gender); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

// Bulk operations
ipcMain.handle('files:bulk-update', (event, { fileIds, metadata }) => {
  try { db.bulkUpdateMetadata(fileIds, metadata); autoWriteSidecars(fileIds); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('files:export', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: tr("Choisir un dossier de destination"),
    properties: ['openDirectory'],
  });
  if (result.canceled) return { success: false, error: 'Annulé' };
  return { success: true, destDir: result.filePaths[0] };
});

ipcMain.handle('files:copy-to', (event, { fileIds, destDir } = {}) => {
  if (!db) return { success: false };
  try {
    const ids = toIdList(fileIds);
    if (typeof destDir !== 'string' || !path.isAbsolute(destDir)) throw new Error(tr("Dossier de destination invalide"));
    const files = db.getFilesByIds(ids);
    let copied = 0;
    const errors = [];
    for (const f of files) {
      try {
        const ext = path.extname(f.name);
        const dest = uniquePathInDir(destDir, sanitizeBaseName(path.basename(f.name, ext)), ext);
        fs.copyFileSync(f.path, dest, fs.constants.COPYFILE_EXCL);
        try { xmp.copySidecar(f.path, dest, db.sidecars.getSettings().style); } catch (_) { /* le sidecar est facultatif */ }
        copied++;
      } catch (err) { errors.push(f.name); }
    }
    return { success: true, copied, errors };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Renommage simple par motif : passe par le même journal que le renommage intelligent, donc annulable.
ipcMain.handle('files:rename-batch', async (event, { fileIds, pattern } = {}) => {
  if (!db) return { success: false };
  try {
    const ids = toIdList(fileIds);
    if (typeof pattern !== 'string' || !pattern.trim()) throw new Error(tr("Motif de renommage invalide"));
    const planned = new Set(), moves = [];
    db.getFilesByIds(ids).forEach((f, i) => {
      const ext = path.extname(f.name);
      const newBase = applyRenamePattern(pattern, {
        date: f.taken_date ? new Date(f.taken_date).toISOString().split('T')[0] : 'unknown', name: path.basename(f.name, ext), counter: String(i + 1).padStart(4, '0'),
      });
      const to = uniquePathInDir(path.dirname(f.path), newBase, ext, (p) => fs.existsSync(p) || planned.has(p.toLowerCase()), f.path);
      if (to !== f.path) { planned.add(to.toLowerCase()); moves.push({ id: f.id, from: f.path, to }); }
    });
    const r = await db.renamer.runMoves(moves);
    return { success: true, renamed: r.renamed, errors: r.errors.map((x) => x.name) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Renommage d'après la date, l'événement, le lieu et les personnes : aperçu, puis exécution de ce qui a été montré.
const RENAME_LIST_MAX = 300;   // photos à compléter détaillées dans l'aperçu (les nombres, eux, portent sur tout)
ipcMain.handle('files:rename-plan', (event, input) => {
  if (!db) return { success: false };
  try {
    const { fileIds, options } = obj(input);
    const p = db.renamer.plan({ fileIds: fileIds == null ? null : toIdList(fileIds), options });
    const seen = {};
    const items = p.items.filter((i) => i.status === 'ready' || (i.status !== 'same' && (seen[i.status] = (seen[i.status] || 0) + 1) <= RENAME_LIST_MAX));
    return { success: true, ...p, items: items.map(({ base, ...i }) => i) };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('files:rename-apply', async (event, input) => {
  if (!db) return { success: false };
  try {
    const { items, options } = obj(input);
    if (!Array.isArray(items) || !items.length) throw new Error(tr("Liste de photos invalide"));
    toIdList(items.map((i) => i && i.id));
    return { success: true, ...(await db.renamer.apply({ items, options })) };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('files:rename-undo', async (event, batch) => {
  if (!db) return { success: false };
  try { return { success: true, ...(await db.renamer.undo(batch)) }; } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('files:rename-history', () => (db ? db.renamer.history() : []));

ipcMain.handle('valbums:list', () => { if (!db) return []; return db.listValbums(); });
ipcMain.handle('valbums:create', (e, input) => { try { const i = typeof input === 'string' ? { name: input } : obj(input); return db.createValb(String(i.name || ''), i.rule || null); } catch (err) { return { error: err.message }; } });
ipcMain.handle('valbums:rename', (e, { id, name }) => { try { db.renameValb(id, name); return { success: true }; } catch (err) { return { success: false, error: err.message }; } });
ipcMain.handle('valbums:delete', (e, id) => { try { db.deleteValb(id); return { success: true }; } catch (err) { return { success: false, error: err.message }; } });
ipcMain.handle('valbums:add-files', (e, { albumId, fileIds }) => { try { db.addFilesToValb(albumId, fileIds); return { success: true }; } catch (err) { return { success: false, error: err.message }; } });
ipcMain.handle('valbums:remove-files', (e, { albumId, fileIds }) => { try { db.removeFilesFromValb(albumId, fileIds); return { success: true }; } catch (err) { return { success: false, error: err.message }; } });
ipcMain.handle('valbums:get-files', (e, albumId) => { if (!db) return []; return db.listValbFiles(albumId); });

// Stats
ipcMain.handle('db:stats', () => {
  if (!db) return null;
  return db.getStats();
});

// Tags
ipcMain.handle('tags:list', () => {
  if (!db) return [];
  return db.listTags();
});

ipcMain.handle('tags:rename', (event, { oldName, newName }) => {
  try { db.renameTag(oldName, newName); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('tags:delete', (event, name) => {
  try { db.deleteTag(name); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});

// File selection (kept for compatibility)
ipcMain.handle('select-files-for-import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: tr("Sélectionner des images"),
    defaultPath: app.getPath('pictures'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: ['jpg','jpeg','png','gif','bmp','webp','tiff','tif','avif'] }],
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return { success: true, filePaths: result.filePaths };
  }
  return { success: false, error: tr("Aucun fichier sélectionné") };
});

// ─── Généalogie Photo × Personnes ─────────────────────────────────────────────

const safe = (fn, empty) => (e, ...args) => {
  if (!db) return empty;
  const fail = (err) => { console.error('IPC error:', err.message); return { success: false, error: err.message }; };
  try { const r = fn(...args); return r instanceof Promise ? r.catch(fail) : r; }
  catch (err) { return fail(err); }
};
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
const needId = (v) => { if (!isId(v)) throw new Error(tr("Identifiant invalide")); return v; };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const NO_DB = { success: false, error: tr("Base de données indisponible") };

// Albums d'après des filtres, idées d'albums, photos par année et par lieu.
ipcMain.handle('valbums:update', safe((input) => { const i = obj(input); db.updateValb(Number(i.id), { name: i.name, rule: i.rule }); return { success: true }; }, NO_DB));
ipcMain.handle('valbums:preview', safe((rule) => ({ success: true, ...db.previewRule(rule) }), NO_DB));
ipcMain.handle('valbums:ideas', safe(() => ({ success: true, ...db.albumIdeas() }), NO_DB));
ipcMain.handle('valbums:idea-dismiss', safe((ref) => { db.dismissIdea(ref); return { success: true }; }, NO_DB));
ipcMain.handle('valbums:ideas-restore', safe(() => ({ success: true, count: db.restoreIdeas() }), NO_DB));
ipcMain.handle('files:index', safe(() => ({ success: true, ...db.photoIndex() }), NO_DB));

ipcMain.handle('history:list', safe(() => ({ success: true, items: db.history.list({ limit: 100 }), canUndo: db.history.canUndo() }), NO_DB));
ipcMain.handle('history:undo', safe(() => ({ success: true, ...db.history.undoLast(), canUndo: db.history.canUndo() }), NO_DB));
ipcMain.handle('history:undo-from', safe((b) => { if (!Number.isInteger(b) || b < 1) throw new Error(tr("Lot invalide")); return { success: true, ...db.history.undoFrom(b), canUndo: db.history.canUndo() }; }, NO_DB));


// Ecrans « Photos · Bibliothèque » et « Généalogie · Personnes » (identifiants = UUID)
ipcMain.handle('pg:persons:list', safe(() => db.gen.listPeople().map((p) => ({
  id: p.id, first_name: p.first_name || p.name, last_name: p.last_name || '', birth_date: p.birth_date,
  death_date: p.death_date, notes: p.notes, photo_count: p.photo_count,
})), []));
ipcMain.handle('pg:persons:create', safe((input) => db.gen.createPerson(obj(input)), NO_DB));
ipcMain.handle('pg:life-events:list', safe((personId) => db.gen.listEvents(needId(personId)), []));
ipcMain.handle('pg:life-events:create', safe((input) => db.gen.createEvent(obj(input)), NO_DB));
ipcMain.handle('pg:media:list-with-links', safe((opts) => db.gen.listFilesWithLinks(obj(opts)), []));
ipcMain.handle('pg:media:link-person', safe((input) => {
  const i = obj(input);
  db.gen.linkFile({ file_id: Number(i.file_id), person_id: needId(i.person_id), status: i.link_type === 'suggested' ? 'suggested' : 'confirmed', confidence: i.confidence ?? 100 });
  return { success: true };
}, NO_DB));
ipcMain.handle('pg:suggestions:list-pending', safe(() => db.gen.listSuggestions(), []));
ipcMain.handle('pg:suggestions:create', safe((input) => {
  const i = obj(input);
  db.gen.suggest({ file_id: Number(i.file_id), person_id: needId(i.person_id), reason: i.reason, score: i.score });
  return { success: true };
}, NO_DB));
ipcMain.handle('pg:suggestions:accept', safe((id) => { db.gen.reviewSuggestion(id, 'accepted'); return { success: true }; }, NO_DB));
ipcMain.handle('pg:suggestions:reject', safe((id) => { db.gen.reviewSuggestion(id, 'rejected'); return { success: true }; }, NO_DB));

// ─── Arbre généalogique (source de vérité : SQLite) ─────────────────────────
const treeModel = () => ({ success: true, model: db.gen.loadTreeModel() });
ipcMain.handle('genealogy:status', safe(() => db.gen.legacyStatus(), { imported: true }));
ipcMain.handle('genealogy:import-legacy', safe((settings) => ({ success: true, report: db.gen.importLegacyTree(obj(settings)) }), NO_DB));
ipcMain.handle('genealogy:load', safe(treeModel, NO_DB));
ipcMain.handle('genealogy:add-relationship', safe((input) => {
  const i = obj(input);
  db.gen.addRelationship({ a: obj(i.a), b: obj(i.b), type: i.type });
  return treeModel();
}, NO_DB));
ipcMain.handle('genealogy:remove-relationship', safe((input) => {
  const i = obj(input);
  db.gen.removeRelationship({ a: { id: needId(obj(i.a).id) }, b: { id: needId(obj(i.b).id) }, type: String(i.type) });
  return treeModel();
}, NO_DB));
ipcMain.handle('genealogy:reverse-relationship', safe((input) => {
  const i = obj(input);
  db.gen.reverseRelationship({ a: { id: needId(obj(i.a).id) }, b: { id: needId(obj(i.b).id) }, type: String(i.type) });
  return treeModel();
}, NO_DB));
ipcMain.handle('genealogy:sibling-candidates', safe((input) => { const i = obj(input); return { success: true, candidates: db.gen.siblingCandidates(needId(i.childId), needId(i.parentId)) }; }, NO_DB));
ipcMain.handle('genealogy:apply-parent', safe((input) => {
  const i = obj(input);
  const ids = Array.isArray(i.childIds) ? i.childIds.slice(0, 200).map(needId) : [];
  db.gen.applyParent(needId(i.parentId), ids);
  return treeModel();
}, NO_DB));
ipcMain.handle('genealogy:rename-person', safe((input) => {
  const i = obj(input);
  db.renamePersonById(needId(i.id), i.name);
  return treeModel();
}, NO_DB));
ipcMain.handle('genealogy:update-person', safe((input) => {
  const i = obj(input);
  db.gen.updatePerson(needId(i.id), obj(i.patch));
  return { success: true };
}, NO_DB));
ipcMain.handle('genealogy:delete-person', safe((id) => { db.deletePersonById(needId(id)); return treeModel(); }, NO_DB));
ipcMain.handle('genealogy:detach-person', safe((id) => { db.gen.detachFromTree(needId(id)); return treeModel(); }, NO_DB));
ipcMain.handle('genealogy:set-root', safe((id) => { db.gen.setRoot(id ? needId(id) : null); return { success: true }; }, NO_DB));

/** Copie les photos des personnes exportées dans un dossier neuf, à côté du GEDCOM. Les originaux ne sont que lus. */
async function copyGedcomPhotos(sql, gedPath, { shown, livingIds }, living) {
  const dir = path.dirname(gedPath), stem = path.parse(gedPath).name;
  let folder = `${stem}_photos`;
  for (let i = 2; fs.existsSync(path.join(dir, folder)); i++) folder = `${stem}_photos_${i}`;     // on n'écrit jamais dans un dossier existant
  const list = gedcomMedia.exportList(sql, { visible: shown, refused: (id) => living !== 'keep' && livingIds.has(id), folder });
  const files = [];
  if (list.files.length) await fs.promises.mkdir(path.join(dir, folder));
  for (const f of list.files) {
    try { await fs.promises.copyFile(f.source, path.join(dir, folder, f.name), fs.constants.COPYFILE_EXCL); files.push(f); }
    catch (err) {
      if (err.code === 'ENOSPC') throw new Error(tr("Il n'y a plus assez de place sur le disque pour copier les photos."));
      console.warn('Photo non copiée :', err.message);
    }
  }
  return { files, withheld: list.withheld, lost: list.files.length - files.length, folder: files.length ? folder : null };
}

ipcMain.handle('genealogy:export', async (e, input) => {
  if (!db) return NO_DB;
  try {
    // `input` : « gedcom » / « json » (ancien appel) ou { format, version, branch:{rootId, mode, generations}, living }
    const o = typeof input === 'string' ? { format: input } : obj(input);
    const isGed = o.format === 'gedcom';
    const version = o.version === 7 ? 7 : 5;
    const living = ['keep', 'mask', 'hide'].includes(o.living) ? o.living : 'keep';
    let branch = null;
    if (o.branch) {
      const b = obj(o.branch);
      if (!['ancestors', 'descendants', 'both'].includes(b.mode)) throw new Error(tr("Portée de la branche inconnue"));
      const generations = b.generations == null ? null : Math.trunc(Number(b.generations));
      if (generations !== null && !(generations >= 1 && generations <= 30)) throw new Error(tr("Nombre de générations invalide"));
      branch = { rootId: needId(b.rootId), mode: b.mode, generations };
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: isGed ? tr("Exporter au format GEDCOM") : tr("Exporter la généalogie (JSON)"),
      defaultPath: isGed ? (branch ? tr("branche.ged") : tr("famille.ged")) : tr("famille.json"),
      filters: isGed ? [{ name: 'GEDCOM', extensions: ['ged'] }] : [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { success: false, error: 'Annulé' };
    let stats = null, content;
    if (isGed) {
      const opts = { version, branch, living };
      const source = outputs(o);                                     // sans ce qui est privé, sauf demande expresse
      let r = source.gen.exportGedcomReport(opts), photos = null;
      if (o.photos === true) {
        photos = await copyGedcomPhotos(source.sqlite, result.filePath, r, living);
        r = source.gen.exportGedcomReport({ ...opts, media: photos.files });
      }
      content = r.text;
      stats = { ...r.stats, ...(photos ? { photos: photos.files.length, withheld: photos.withheld, lost: photos.lost, photoFolder: photos.folder } : {}) };
    }
    else content = JSON.stringify(db.gen.exportJson(), null, 2);
    fs.writeFileSync(result.filePath, content, 'utf8');
    return { success: true, filePath: result.filePath, stats };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ─── Informations privées ───────────────────────────────────────────────────
/** Base à lire pour tout document destiné à d'autres : { sqlite, gen } sans ce qui est privé (publicDb.cjs), sauf demande expresse. */
const outputs = (o) => {
  const v = db.publicDb.open({ includePrivate: obj(o).includePrivate === true });
  return { ...v, reports: createReports(v.gen, v.sqlite) };
};
ipcMain.handle('privacy:status', safe(() => ({ success: true, ...db.publicDb.counts() }), NO_DB));
/** Un document entier sur une personne privée n'a pas de sens sans elle. */
const refusePrivate = (v, id) => { if (v.gen.getPerson(id)?.private === 2) throw new Error(tr("Cette fiche est marquée privée : cochez « Inclure ce qui est privé » pour continuer.")); };

// ─── Rapports imprimables (PDF) ───────────────────────────────────────────────
// Le rapport est construit en HTML sans aucun script (reports.cjs), chargé dans une fenêtre cachée sans accès au réseau,
// puis imprimé en PDF par Electron : accents, tableaux et coupures de page sont gérés par le moteur du navigateur.
async function htmlToPdf(html, { outline = false, landscape = false, fullPage = false } = {}) {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'pw-report-'));
  const file = path.join(dir, 'rapport.html');
  fs.writeFileSync(file, html, 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try {
    win.webContents.on('will-navigate', (ev) => ev.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadFile(file);
    return await win.webContents.printToPDF({
      pageSize: 'A4', landscape, printBackground: true, margins: { top: 0.7, bottom: 0.8, left: 0.7, right: 0.7 },
      ...(outline ? { generateDocumentOutline: true, generateTaggedPDF: true } : {}),   // signets (un par titre) et PDF balisé pour les livres
      // Livres illustrés : la page occupe toute la feuille et porte déjà son numéro.
      ...(fullPage ? { margins: { top: 0, bottom: 0, left: 0, right: 0 }, preferCSSPageSize: true } : {}),
      displayHeaderFooter: !fullPage, headerTemplate: '<span></span>',
      footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#888;font-family:sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally { win.destroy(); fs.rmSync(dir, { recursive: true, force: true }); }
}

// ─── Photo de groupe avec les noms ─────────────────────────────────────────
// Aperçu, PDF ou image. Les noms privés sont masqués par groupPhoto.cjs (la photo, elle, est choisie par l'utilisateur).
async function groupPhoto(o, px) {
  const id = Number(o.fileId), f = db.getFileById(id);
  if (!f || f.file_type === 'pdf') throw new Error(tr("Photo introuvable"));
  await images.prepare(f.path);
  const t = orientedJpeg(f.path, f.orientation || await readOrientation(f.path), px, 90);
  if (!t) throw new Error(tr("Photo illisible"));
  const group = createGroupPhoto(db.gen, db.sqlite), choices = { paper: o.paper === 'a3' ? 'a3' : 'a4', after: ['age', 'years', 'none'].includes(o.after) ? o.after : 'age', blanks: o.blanks !== false, hideLiving: o.hideLiving === true, includePrivate: o.includePrivate === true };
  const title = typeof o.title === 'string' ? o.title.slice(0, 120) : group.read(id, choices).defaults.title;
  return { file: f, ...group.build(id, { src: `data:image/jpeg;base64,${t.jpeg.toString('base64')}`, ratio: t.width / t.height }, { ...choices, title }) };
}
ipcMain.handle('group:preview', safe(async (input) => { const { svg, count, defaults, width, height } = await groupPhoto(obj(input), 1400); return { success: true, svg, count, defaults, width, height }; }, NO_DB));
ipcMain.handle('group:save', safe(async (input) => {
  const o = obj(input), jpg = o.as === 'jpg', ext = jpg ? 'jpg' : 'pdf', a3 = o.paper === 'a3';
  const g = await groupPhoto(o, jpg ? 2400 : a3 ? 4600 : 3300), name = `${path.parse(g.file.name).name} - ${tr("avec les noms")}`;
  const r = await dialog.showSaveDialog(mainWindow, { title: tr("Enregistrer la photo avec les noms"), defaultPath: path.join(app.getPath('documents'), `${name}.${ext}`), filters: [jpg ? { name: 'JPEG', extensions: ['jpg', 'jpeg'] } : { name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { success: false, error: 'Annulé' };
  const target = (jpg ? /\.jpe?g$/i : /\.pdf$/i).test(r.filePath) ? r.filePath : `${r.filePath}.${ext}`;
  if (path.resolve(target) === path.resolve(g.file.path)) throw new Error(tr("Choisissez un autre nom : ce fichier est votre photo d'origine."));
  const k = 2600 / Math.max(g.width, g.height);
  fs.writeFileSync(target, jpg ? await svgToJpeg(g.svg, g.width * k, g.height * k) : await htmlToPdf(g.html, { fullPage: true }));
  return { success: true, filePath: target };
}, NO_DB));

ipcMain.handle('reports:generate', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const o = obj(input);
    const v = outputs(o), reports = v.reports;
    const family = createFamilyReports(v.gen, v.sqlite, reports);
    const personId = o.type === 'birthdays' ? null : needId(o.personId);
    if (personId) refusePrivate(v, personId);
    const hideLiving = o.hideLiving === true;
    const generations = Math.min(12, Math.max(1, Math.trunc(Number(o.generations)) || 5));
    let doc, base;
    switch (o.type) {
      case 'person': doc = reports.personSheet(personId, { hideLiving }); base = tr("fiche"); break;
      case 'biography': doc = reports.biography(personId, { hideLiving }); base = tr("biographie"); break;
      case 'pedigree': doc = reports.pedigree(personId, { generations, hideLiving }); base = tr("arbre-ascendance"); break;
      case 'family': doc = reports.familySheet(personId, typeof o.partnerId === 'string' ? needId(o.partnerId) : null, { hideLiving }); base = tr("fiche-famille"); break;
      case 'ascendants': doc = reports.ascendants(personId, { generations, hideLiving }); base = tr("ascendance"); break;
      case 'descendants': doc = reports.descendants(personId, { generations, hideLiving, numbering: o.numbering === 'henry' ? 'henry' : 'aboville' }); base = tr("descendance"); break;
      case 'timeline': doc = family.timeline(personId, { scope: String(o.scope ?? 'both'), hideLiving }); base = tr("frise"); break;
      case 'relationships': doc = family.relationships(personId, { hideLiving }); base = tr("parente"); break;
      case 'birthdays': { const y = Math.trunc(Number(o.year)); doc = family.birthdays({ ...(y >= 1900 && y <= 2200 ? { year: y } : {}), deceased: o.deceased === true }); base = tr("anniversaires"); break; }
      default: throw new Error(tr("Type de rapport inconnu"));
    }
    const safeName = doc.title.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 60) || base;
    const result = await dialog.showSaveDialog(mainWindow, { title: tr("Enregistrer le rapport"), defaultPath: path.join(app.getPath('documents'), `${base} - ${safeName}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (result.canceled || !result.filePath) return { success: false, error: 'Annulé' };
    const pdf = await htmlToPdf(renderReportHtml(doc), { landscape: doc.landscape === true });
    const target = result.filePath.toLowerCase().endsWith('.pdf') ? result.filePath : `${result.filePath}.pdf`;
    fs.writeFileSync(target, pdf);
    return { success: true, filePath: target, title: doc.title, bytes: pdf.length };
  } catch (err) { return { success: false, error: err.message }; }
});

// ─── Livre de famille (PDF) ─────────────────────────────────────────────────
// Portrait = le meilleur visage confirmé de la personne ; galerie = ses photos confirmées (réduites à 800 px, à l'endroit).
const bookPortrait = (sql, personId) => {
  const r = sql.prepare("SELECT thumb FROM faces WHERE person_id = ? AND status = 'confirmed' AND thumb IS NOT NULL ORDER BY quality DESC, score DESC LIMIT 1").get(personId);
  return r && r.thumb ? `data:image/jpeg;base64,${Buffer.from(r.thumb).toString('base64')}` : null;
};
const bookPhotos = (sql, toPrepare) => (personId, n) => {
  const rows = sql.prepare(`SELECT f.path, COALESCE(f.orientation, 1) AS o FROM media_people mp JOIN afiles f ON f.id = mp.file_id
                                  WHERE mp.person_id = ? AND mp.status = 'confirmed' AND f.id NOT IN (SELECT file_id FROM acts) ORDER BY (f.date_source IN ('exif', 'user')) DESC, f.taken_date LIMIT 12`).all(personId);
  const out = [];
  for (const r of rows) {
    if (out.length >= n) break;
    if (!fs.existsSync(r.path)) continue;
    if (toPrepare && images.isConverted(r.path) && !images.resolve(r.path)) toPrepare.add(r.path);
    const j = orientedJpeg(r.path, r.o, 800, 78);
    if (j) out.push(`data:image/jpeg;base64,${j.jpeg.toString('base64')}`);
  }
  return out;
};
ipcMain.handle('book:generate', async (e, input) => {                // version Word, à compléter soi-même
  if (!db) return NO_DB;
  try {
    const o = obj(input);
    const v = outputs(o);
    bookSubject(v, o.personId);
    const toPrepare = new Set(), make = () => createBook(v.gen, v.sqlite, v.reports, { portraitOf: (id) => bookPortrait(v.sqlite, id), photosOf: bookPhotos(v.sqlite, toPrepare) }).buildBook(needId(o.personId), {
      ...generationsInput(o), title: String(o.title ?? '').slice(0, 120), author: String(o.author ?? '').slice(0, 120), photos: o.photos !== false,
    });
    let book = make();
    if (toPrepare.size) { for (const p of toPrepare) await images.prepare(p); book = make(); }        // photos d'iPhone, scans… : converties, puis le livre est refait avec elles
    const target = await askBookPath(book.title, 'docx');
    if (!target) return { success: false, error: 'Annulé' };
    const data = require('./docx.cjs').renderBookDocx(book);
    fs.writeFileSync(target, data);
    return { success: true, filePath: target, title: book.title, bytes: data.length, stats: book.stats };
  } catch (err) { return { success: false, error: err.message }; }
});
const generationsInput = (o) => ({ mode: o.mode === 'descendants' ? 'descendants' : 'ascendants', generations: Math.min(12, Math.max(1, Math.trunc(Number(o.generations)) || 4)), hideLiving: o.hideLiving === true });
async function askBookPath(title, ext) {
  const safeName = title.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 60) || tr("livre");
  const r = await dialog.showSaveDialog(mainWindow, { title: tr("Enregistrer le livre"), defaultPath: path.join(app.getPath('documents'), `${safeName}.${ext}`), filters: [ext === 'docx' ? { name: 'Document Word', extensions: ['docx'] } : { name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  return r.filePath.toLowerCase().endsWith(`.${ext}`) ? r.filePath : `${r.filePath}.${ext}`;
}

// ─── Livres illustrés (PDF) : « Une vie », « Les générations » et « L'album » ──────────────
const lifeBook = (v) => createLifeBook(v.gen, v.sqlite, v.reports);
/** Image à l'endroit pour l'impression ; un acte en PDF est représenté par la vignette de sa première page. */
const bookImage = async (fileId, px) => {
  await new Promise((r) => setImmediate(r));                         // l'application reste utilisable pendant la création
  const f = db.sqlite.prepare("SELECT f.path, f.file_type, COALESCE(f.orientation, 1) AS o, t.thumb_data FROM afiles f LEFT JOIN athumbs t ON t.file_id = f.id WHERE f.id = ?").get(fileId);
  if (!f) return null;
  if (f.file_type !== 'pdf') await images.prepare(f.path);
  const jpeg = f.file_type === 'pdf' ? f.thumb_data : fs.existsSync(f.path) ? orientedJpeg(f.path, f.o, px, 86)?.jpeg : null;
  if (!jpeg) return null;
  const { width: w, height: h } = nativeImage.createFromBuffer(Buffer.from(jpeg)).getSize();
  return w && h ? { src: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`, w, h } : null;
};
/** Portrait net, recadré autour du visage dans la photo d'origine ; à défaut, la petite vignette du visage. */
const bookFace = async (sql, personId, sharp = true) => {
  await new Promise((r) => setImmediate(r));
  if (sharp) {
    const rows = sql.prepare(`SELECT f.id, f.path, COALESCE(f.orientation, 1) AS o, x.x, x.y, x.w, x.h FROM faces x JOIN afiles f ON f.id = x.file_id
      WHERE x.person_id = ? AND x.status = 'confirmed' ORDER BY (x.quality >= 0.4) DESC, x.h * COALESCE(f.height, 1000) DESC LIMIT 3`).all(personId);
    for (const r of rows) {
      await images.prepare(r.path);
      const j = fs.existsSync(r.path) ? orientedJpeg(r.path, r.o, 3600, 92) : null;
      if (!j) continue;
      const img = nativeImage.createFromBuffer(j.jpeg), { width: W, height: H } = img.getSize();
      const h = Math.min(H, W / 0.8, r.h * H * 2.3), w = h * 0.8;
      if (h < 180) continue;                                         // trop petit pour être imprimé : la vignette fera aussi bien
      const at = (v, size, max) => Math.round(Math.min(max - size, Math.max(0, v - size / 2)));
      const cut = img.crop({ x: at((r.x + r.w / 2) * W, w, W), y: at((r.y + r.h * 0.6) * H, h, H), width: Math.floor(w), height: Math.floor(h) });
      const out = h > 1100 ? cut.resize({ height: 1100, quality: 'best' }) : cut, s = out.getSize();
      return { src: `data:image/jpeg;base64,${out.toJPEG(88).toString('base64')}`, w: s.width, h: s.height, closeUp: r.h >= 0.28 ? r.id : null };
    }
  }
  const src = bookPortrait(sql, personId);
  return src ? { src } : null;
};
/** Choix communs aux livres, vérifiés ici avant usage. */
const bookChoices = (o) => ({
  photoIds: Array.isArray(o.photoIds) ? o.photoIds.filter(Number.isInteger).slice(0, 2000) : null, coverId: Number.isInteger(o.coverId) ? o.coverId : null,
  titles: Object.fromEntries(Object.entries(obj(o.titles)).slice(0, 40).map(([k, v]) => [k, String(v ?? '').slice(0, 80)])),
  title: String(o.title ?? '').slice(0, 120), author: String(o.author ?? '').slice(0, 120), hideLiving: o.hideLiving === true, imageOf: bookImage,
});
async function saveIllustratedBook(name, build) {
  const target = await askBookPath(name, 'pdf');
  if (!target) return { success: false, error: 'Annulé' };
  const book = await build();
  const pdf = await htmlToPdf(book.html, { outline: true, fullPage: true });
  fs.writeFileSync(target, pdf);
  return { success: true, filePath: target, title: book.title, bytes: pdf.length, stats: book.stats };
}
const bookSubject = (v, id) => { const p = v.gen.getPerson(needId(id)); if (!p) throw new Error(tr("Personne introuvable")); refusePrivate(v, p.id); return p; };
const generationsBook = (v) => createGenerationsBook(v.gen, v.sqlite, v.reports);
ipcMain.handle('book:generations-prepare', safe((input) => { const v = outputs(input); return { success: true, ...generationsBook(v).prepare(bookSubject(v, obj(input).personId).id, generationsInput(obj(input))) }; }, NO_DB));
ipcMain.handle('book:generations-generate', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const o = obj(input), v = outputs(o), p = bookSubject(v, o.personId), choices = bookChoices(o);
    return await saveIllustratedBook(choices.title.trim() || tr("Livre de famille de {0}", p.name), () => generationsBook(v).build(p.id, { ...choices, ...generationsInput(o), portraitOf: (id, sharp) => bookFace(v.sqlite, id, sharp) }));
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('book:life-prepare', safe((input) => { const v = outputs(input); return { success: true, ...lifeBook(v).prepare(bookSubject(v, obj(input).personId).id, { hideLiving: obj(input).hideLiving === true }) }; }, NO_DB));
ipcMain.handle('book:life-generate', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const o = obj(input), v = outputs(o), p = bookSubject(v, o.personId), choices = bookChoices(o);
    const friezeKeys = Array.isArray(o.friezeKeys) ? o.friezeKeys.filter((k) => typeof k === 'string').slice(0, 40) : null;
    return await saveIllustratedBook(choices.title.trim() || p.name, async () => lifeBook(v).build(p.id, { ...choices, friezeKeys, portrait: (await bookFace(v.sqlite, p.id))?.src }));
  } catch (err) { return { success: false, error: err.message }; }
});

// ─── Grands arbres à imprimer (PDF) ─────────────────────────────────────────
const chartInput = (v, input) => {
  const o = obj(input), type = ['ancestors', 'descendants', 'hourglass', 'fan', 'whole'].includes(o.type) ? o.type : 'ancestors';
  return { personId: bookSubject(v, o.personId).id, type, generations: Math.min(type === 'fan' ? 8 : 12, Math.max(2, Math.trunc(Number(o.generations)) || 5)), hideLiving: o.hideLiving === true, photos: o.photos !== false,
    horizontal: o.horizontal === true, paper: o.paper === 'tiles' || Object.prototype.hasOwnProperty.call(PAPER, String(o.paper)) ? o.paper : 'free', title: String(o.title ?? '').slice(0, 120) };
};
const treeChart = (v) => createTreeChart(v.gen, v.sqlite, v.reports);
// Sans visage reconnu, on prend une photo où la personne est seule (portrait venu d'un GEDCOM, par exemple).
const soloPhotos = (sql) => new Map(sql.prepare(`SELECT mp.person_id AS id, f.id AS file FROM media_people mp JOIN afiles f ON f.id = mp.file_id
  WHERE mp.status = 'confirmed' AND f.id NOT IN (SELECT file_id FROM acts) AND COALESCE(f.file_type, '') <> 'pdf'
    AND (SELECT COUNT(*) FROM media_people x WHERE x.file_id = f.id AND x.status = 'confirmed') = 1
    AND (SELECT COUNT(*) FROM faces x WHERE x.file_id = f.id) <= 1 ORDER BY f.is_favorite, f.rating, f.id DESC`).all().map((r) => [r.id, r.file]));
const withFace = (sql) => new Set(sql.prepare("SELECT DISTINCT person_id AS id FROM faces WHERE status = 'confirmed' AND person_id IS NOT NULL").all().map((r) => r.id));
async function chartFaces(sql, ids) {
  const solo = soloPhotos(sql), seen = withFace(sql), wanted = ids.filter((id) => seen.has(id) || solo.has(id)), faces = new Map();
  const sharp = wanted.length <= 200, px = wanted.length > 60 ? 420 : 640;        // un arbre immense garde un PDF raisonnable
  for (const id of wanted) {
    let src = seen.has(id) ? (await bookFace(sql, id, sharp))?.src : null;
    if (!src && solo.has(id)) src = (await bookImage(solo.get(id), px))?.src;
    if (!src) continue;
    const img = nativeImage.createFromDataURL(src);
    faces.set(id, img.getSize().height > px ? `data:image/jpeg;base64,${img.resize({ height: px, quality: 'best' }).toJPEG(86).toString('base64')}` : src);
  }
  return faces;
}
ipcMain.handle('chart:preview', safe((input) => {
  const v = outputs(input), { personId, ...o } = chartInput(v, input), chart = treeChart(v), { svg, title, stats } = chart.build(personId, o);
  const solo = soloPhotos(v.sqlite), seen = withFace(v.sqlite);
  return { success: true, svg, title, stats, portraits: o.photos ? chart.peopleIn(personId, o).filter((id) => seen.has(id) || solo.has(id)).length : 0 };
}, NO_DB));
ipcMain.handle('chart:generate', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const v = outputs(input), { personId, ...o } = chartInput(v, input), chart = treeChart(v), name = chart.build(personId, o).title;
    const r = await dialog.showSaveDialog(mainWindow, { title: tr("Enregistrer l'arbre"), defaultPath: path.join(app.getPath('documents'), `${name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 60) || tr("arbre")}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { success: false, error: 'Annulé' };
    const faces = o.photos ? await chartFaces(v.sqlite, chart.peopleIn(personId, o)) : new Map();
    const { html, stats, title } = chart.build(personId, { ...o, faces });
    const pdf = await htmlToPdf(html, { fullPage: true }), target = r.filePath.toLowerCase().endsWith('.pdf') ? r.filePath : `${r.filePath}.pdf`;
    fs.writeFileSync(target, pdf);
    return { success: true, filePath: target, title, bytes: pdf.length, stats, portraits: faces.size };
  } catch (err) { return { success: false, error: err.message }; }
});

const albumBook = (v) => createAlbumBook(v.gen, v.sqlite, v.reports, { albums: db.listValbums, albumFiles: db.listValbFiles });
const albumSource = (v) => {
  const o = obj(v), year = (n) => (Number.isInteger(n) && n > 0 && n < 10000 ? n : null);
  return { kind: ['album', 'event', 'branch'].includes(o.kind) ? o.kind : 'period', from: year(o.from), to: year(o.to), albumId: Number.isInteger(o.albumId) ? o.albumId : null,
    eventId: typeof o.eventId === 'string' ? o.eventId : null, personId: typeof o.personId === 'string' ? o.personId : null, mode: String(o.mode ?? '') };
};
ipcMain.handle('book:album-sources', safe((input) => ({ success: true, ...albumBook(outputs(input)).sources() }), NO_DB));
ipcMain.handle('book:album-prepare', safe((input) => ({ success: true, ...albumBook(outputs(input)).prepare(albumSource(obj(input).source), { hideLiving: obj(input).hideLiving === true }) }), NO_DB));
ipcMain.handle('book:album-chapters', safe((input) => ({ success: true, chapters: albumBook(outputs(input)).chapters(albumSource(obj(input).source), { hideLiving: obj(input).hideLiving === true, photoIds: bookChoices(obj(input)).photoIds || [] }) }), NO_DB));
ipcMain.handle('book:album-generate', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const o = obj(input), v = outputs(o), choices = bookChoices(o), source = albumSource(o.source);
    return await saveIllustratedBook(choices.title.trim() || String(o.proposed ?? '').slice(0, 120) || tr("Album de famille"), () => albumBook(v).build(source, { ...choices, spreads: o.spreads !== false }));
  } catch (err) { return { success: false, error: err.message }; }
});

// ─── Liens de recherche vers les grandes bases généalogiques ──────────────────
ipcMain.handle('search:links', safe((id) => {
  const p = db.gen.getPerson(needId(id));
  if (!p) throw new Error(tr("Personne introuvable"));
  const birthYear = p.birth_from != null || p.birth_to != null ? Math.floor((p.birth_from ?? p.birth_to) / 10000) : null;
  return { success: true, living: db.gen.livingStatus(p, new Date().getFullYear()) !== 'dead', private: !!p.private, links: searchLinks({ given: p.given || p.name.split(/\s+/)[0], surname: p.surname || '', birthYear }) };
}, NO_DB));
ipcMain.handle('search:open', async (e, url) => {
  if (typeof url !== 'string' || !isAllowedSearchUrl(url)) return { success: false, error: tr("Adresse non autorisée") };
  await shell.openExternal(url);
  return { success: true };
});

// ─── Reconnaissance faciale locale ──────────────────────────────────────────
// Tout se passe sur cet ordinateur. Aucun réseau : les modèles sont fournis (npm run models:fetch / installeur).
function modelDirs() {
  return [
    db && db.faces.getSettings().modelsDir,
    process.env.PHOTOWAVE_MODELS_DIR,
    process.resourcesPath && path.join(process.resourcesPath, 'models'),
    path.join(__dirname, 'models'),
    path.join(app.getPath('userData'), 'models'),
  ];
}

let enginePromise = null;
function getFaceEngine() {
  if (!enginePromise) {
    const info = faceModels.findModels(modelDirs());
    if (!info.ready) {
      return Promise.reject(new Error(tr("Modèles de reconnaissance introuvables. Lancez « npm run models:fetch » ou indiquez leur dossier dans la page Visages.")));
    }
    const { createEngine } = require('./faces/faceEngine.cjs');
    enginePromise = createEngine({
      detectorPath: info.files.find((f) => f.id === 'detector').path,
      embedderPath: info.files.find((f) => f.id === 'embedder').path,
    }).catch((err) => { enginePromise = null; throw err; });
  }
  return enginePromise;
}

const FACE_MAX_SIDE = 2560;
/** Charge une photo à la taille d'analyse, dans le bon sens (orientation EXIF appliquée). */
async function loadImageForFaces(file) {
  await images.prepare(file.path);
  const img = images.open(file.path);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const k = Math.min(1, FACE_MAX_SIDE / Math.max(width, height));
  const small = k < 1 ? img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'good' }) : img;
  const size = small.getSize();
  const orientation = await readOrientation(file.path);
  return fm.applyOrientation({ data: small.toBitmap(), width: size.width, height: size.height, order: 'BGRA' }, orientation);
}

function encodeFaceThumb(img, box) {
  const bgra = fm.cropSquareBgra(img, box, 96, 1.5);
  return nativeImage.createFromBitmap(bgra, { width: 96, height: 96 }).toJPEG(80);
}

let faceScanner = null;
function scanner(sender) {
  if (!faceScanner) {
    faceScanner = createFaceScanner({
      store: db.faces, getEngine: getFaceEngine, loadImage: loadImageForFaces, encodeThumb: encodeFaceThumb,
      onProgress: (p) => { const s = faceScanner && faceScanner.sender; if (s && !s.isDestroyed()) s.send('faces:progress', p); },
    });
  }
  faceScanner.sender = sender;
  return faceScanner;
}

const faceState = () => {
  const settings = db.faces.getSettings();
  const info = faceModels.findModels(modelDirs());
  return {
    success: true, settings, stats: db.faces.stats(),
    models: { ready: info.ready, dir: info.dir, files: info.files.map(({ id, file, label, present }) => ({ id, file, label, present })) },
    scanning: faceScanner ? faceScanner.status() : { running: false },
  };
};
/** Après une modification : propositions et groupes à jour, sidecars XMP mis à jour. */
async function refreshFaces(fileIds = []) {
  await db.faces.recomputeSuggestions();
  db.faces.rebuildClusters();
  if (fileIds.length) autoWriteSidecars(fileIds);
}
const facePaging = (v) => {
  const o = obj(v);
  return { offset: Math.max(0, Number(o.offset) || 0), limit: Math.min(200, Math.max(1, Number(o.limit) || 30)) };
};
const idList = (v) => { if (!Array.isArray(v) || v.length > 5000 || !v.every(isId)) throw new Error(tr("Liste de visages invalide")); return v; };

ipcMain.handle('faces:state', safe(faceState, NO_DB));
ipcMain.handle('faces:set-settings', safe((input) => { db.faces.setSettings(obj(input)); return faceState(); }, NO_DB));
ipcMain.handle('faces:choose-models-dir', async () => {
  if (!db) return NO_DB;
  try {
    const pick = await dialog.showOpenDialog(mainWindow, { title: tr("Dossier contenant les modèles de reconnaissance (.onnx)"), properties: ['openDirectory'] });
    if (pick.canceled || !pick.filePaths.length) return { success: false, error: 'Annulé' };
    if (!faceModels.inspect(pick.filePaths[0]).ready) return { success: false, error: tr("Ce dossier ne contient pas les deux modèles attendus : {0}", faceModels.REQUIRED.map((m) => m.file).join(', ')) };
    db.faces.setSettings({ modelsDir: pick.filePaths[0] });
    enginePromise = null;
    return faceState();
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:scan-start', async (event) => {
  if (!db) return NO_DB;
  if (!db.faces.getSettings().enabled) return { success: false, error: tr("La reconnaissance faciale n'est pas activée") };
  scanner(event.sender).run().catch((err) => console.error('Faces error:', err.message));
  return { success: true };
});
ipcMain.handle('faces:scan-stop', () => { if (faceScanner) faceScanner.stop(); return { success: true }; });
ipcMain.handle('faces:retry-errors', safe(() => ({ success: true, count: db.faces.resetErrors() }), NO_DB));
ipcMain.handle('faces:clusters', safe((input) => ({ success: true, clusters: db.faces.listClusters({ ...facePaging(input), minSize: Number(obj(input).minSize) || 1 }) }), NO_DB));
ipcMain.handle('faces:cluster-faces', safe((input) => ({ success: true, faces: db.faces.clusterFaces(Number(obj(input).clusterId), facePaging(input)) }), NO_DB));
ipcMain.handle('faces:name-cluster', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input);
    const r = db.faces.assignCluster(Number(i.clusterId), i.personId ? { personId: needId(i.personId) } : { newName: String(i.newName || '') });
    await refreshFaces(r.fileIds);
    return { success: true, ...r };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:assign', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input), ids = idList(i.faceIds);
    const count = db.faces.assign(ids, needId(i.personId));
    await refreshFaces(db.faces.fileIdsOf(ids));
    return { success: true, count };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:unassign', async (e, faceId) => {
  if (!db) return NO_DB;
  try { const files = db.faces.fileIdsOf([needId(faceId)]); db.faces.unassign(faceId); await refreshFaces(files); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:ignore', async (e, faceIds) => {
  if (!db) return NO_DB;
  try { const ids = idList(faceIds), files = db.faces.fileIdsOf(ids); db.faces.ignore(ids); await refreshFaces(files); return { success: true }; }
  catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:suggestions', safe((input) => ({ success: true, suggestions: db.faces.listSuggestions(facePaging(input)) }), NO_DB));
ipcMain.handle('faces:review', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input), id = needId(i.faceId), files = db.faces.fileIdsOf([id]);
    if (i.decision === 'accept') db.faces.acceptSuggestion(id); else if (i.decision === 'reject') db.faces.rejectSuggestion(id); else throw new Error(tr("Décision inconnue"));
    await refreshFaces(i.decision === 'accept' ? files : []);
    return { success: true };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:accept-above', async (e, minPercent) => {
  if (!db) return NO_DB;
  try {
    const pct = Math.min(100, Math.max(1, Number(minPercent) || 100));
    const count = db.faces.acceptAbove(pct);
    await refreshFaces([]);
    return { success: true, count };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:people', safe(() => ({ success: true, people: db.faces.peopleSummary() }), NO_DB));
ipcMain.handle('faces:person-faces', safe((input) => ({ success: true, faces: db.faces.personFaces(needId(obj(input).personId), facePaging(input)) }), NO_DB));
// Évolution d'un visage : candidats, sélection automatique, portraits alignés (tout reste sur l'ordinateur).
ipcMain.handle('faces:evolution', safe((input) => {
  const o = obj(input);
  const { person, candidates } = db.faces.evolutionCandidates(needId(o.personId));
  const sel = selectFrames(candidates, { includeUncertain: o.includeUncertain === true });
  return { success: true, person, candidates, selected: sel.frames, gaps: sel.gaps };
}, NO_DB));
ipcMain.handle('faces:evolution-frame', safe(async (input) => {
  const o = obj(input);
  const face = db.faces.faceForPortrait(needId(o.faceId));
  if (!face) throw new Error(tr("Visage introuvable"));
  const size = Math.min(1024, Math.max(128, Math.trunc(Number(o.size)) || 480));
  const img = await loadImageForFaces({ path: face.path });
  if (!img) throw new Error(tr("Photo illisible"));
  const pts = face.landmarks.map(([x, y]) => [x * img.width, y * img.height]);
  const bgra = fm.alignPortrait(img, pts, size);
  const jpeg = nativeImage.createFromBitmap(bgra, { width: size, height: size }).toJPEG(90);
  return { success: true, jpeg: jpeg.toString('base64') };
}, NO_DB));
ipcMain.handle('files:save-blob', async (event, input) => {
  try {
    const o = obj(input);
    const ext = String(o.ext || '').toLowerCase();
    if (!['webm', 'gif', 'mp4'].includes(ext)) throw new Error(tr("Format non pris en charge"));
    const bytes = o.data instanceof Uint8Array ? o.data : Buffer.from(o.data || []);
    if (!bytes.length || bytes.length > 300 * 1024 * 1024) throw new Error(tr("Fichier vide ou trop gros"));
    const base = String(o.name || 'evolution').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 80) || 'evolution';
    const res = await dialog.showSaveDialog(mainWindow, { title: tr("Enregistrer"), defaultPath: path.join(app.getPath('videos'), `${base}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (res.canceled || !res.filePath) return { success: false, canceled: true };
    const target = res.filePath.toLowerCase().endsWith(`.${ext}`) ? res.filePath : `${res.filePath}.${ext}`;
    fs.writeFileSync(target, Buffer.from(bytes));
    return { success: true, path: target };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('faces:for-file', safe((fileId) => ({ success: true, faces: db.faces.facesForFile(Number(fileId)) }), NO_DB));
ipcMain.handle('faces:delete-all', async () => {
  if (!db) return NO_DB;
  try { if (faceScanner) faceScanner.stop(); const r = db.faces.deleteAll(); return { success: true, ...r }; }
  catch (err) { return { success: false, error: err.message }; }
});

// ─── GeneArt : envoyer une affiche (le jeton ne quitte jamais ce processus) ──
const GENEART_TOKEN_FILE = () => path.join(app.getPath('userData'), 'geneart-token.bin');
let geneartStore = null, geneart = null, pairing = null;

function geneartBaseUrl() {
  return (db && db.gen.meta.get('geneart_base_url')) || process.env.GENEART_BASE_URL || geneartClient.DEFAULT_BASE_URL;
}
function geneartApi() {
  if (!geneartStore) geneartStore = geneartClient.createTokenStore({ file: GENEART_TOKEN_FILE(), safeStorage });
  const base = geneartClient.normalizeBaseUrl(geneartBaseUrl());
  if (!geneart || geneart.client.origin !== base) {
    const client = geneartClient.createClient({ baseUrl: base, tokenStore: geneartStore, appVersion: app.getVersion() });
    const service = createGeneArtService({ source: () => outputs({}), client, makePortrait: makePortraitJpeg, appVersion: app.getVersion() });
    geneart = { client, service };
  }
  return geneart;
}

/** Portrait carré 512 px d'un visage confirmé, découpé dans la photo d'origine (orientation EXIF appliquée). */
async function makePortraitJpeg(face) {
  await images.prepare(face.path);
  const img = images.open(face.path);
  if (img.isEmpty()) throw new Error(tr("Photo illisible"));
  const { width, height } = img.getSize();
  const k = Math.min(1, 6000 / Math.max(width, height));
  const base = k < 1 ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }) : img;
  const size = base.getSize();
  const orientation = await readOrientation(face.path);
  const oriented = fm.applyOrientation({ data: base.toBitmap(), width: size.width, height: size.height, order: 'BGRA' }, orientation);
  const box = { x: face.x * oriented.width, y: face.y * oriented.height, w: face.w * oriented.width, h: face.h * oriented.height };
  const bytes = nativeImage.createFromBitmap(fm.cropSquareBgra(oriented, box, 512, 1.7), { width: 512, height: 512 }).toJPEG(88);
  return { bytes, mime: 'image/jpeg', width: 512, height: 512 };
}

const geneartStatus = () => {
  const { client } = geneartApi();
  return {
    success: true, baseUrl: client.origin, host: new URL(client.origin).host, connected: client.isConnected(),
    persistent: geneartStore.persistent(), pairing: pairing ? { userCode: pairing.userCode, expiresAt: pairing.expiresAt } : null,
  };
};
const geneartSafe = (fn) => async (e, ...args) => {
  if (!db) return NO_DB;
  try { return await fn(e, ...args); }
  catch (err) { return { success: false, error: err.message, code: err.code, status: err.status }; }
};
const geneartOptions = (v) => {
  const o = obj(v);
  return {
    rootId: needId(o.rootId), generations: Math.min(7, Math.max(2, Math.trunc(Number(o.generations)) || 4)),
    livingNames: o.livingNames === 'initials' ? 'initials' : 'full', livingDates: o.livingDates !== false,
    includePlaces: o.includePlaces === true, withPortraits: o.withPortraits === true,
  };
};

ipcMain.handle('geneart:status', geneartSafe(() => geneartStatus()));
ipcMain.handle('geneart:set-base-url', geneartSafe((e, url) => {
  const next = geneartClient.normalizeBaseUrl(url);
  if (next !== geneartApi().client.origin) {
    geneartStore.clear(); pairing = null;   // un jeton n'est jamais envoyé à une autre adresse
    db.gen.meta.set('geneart_base_url', next);
  }
  return geneartStatus();
}));
ipcMain.handle('geneart:pair-start', geneartSafe(async () => {
  const { client } = geneartApi();
  const p = await client.startPairing();
  pairing = { deviceCode: p.deviceCode, userCode: p.userCode, expiresAt: Date.now() + p.expiresIn * 1000 };
  shell.openExternal(p.verificationUrl).catch(() => {});
  return { success: true, userCode: p.userCode, verificationUrl: p.verificationUrl, expiresIn: p.expiresIn, interval: Math.max(3, p.interval || 3) };
}));
ipcMain.handle('geneart:pair-poll', geneartSafe(async () => {
  if (!pairing) return { success: true, status: 'idle' };
  if (Date.now() > pairing.expiresAt) { pairing = null; return { success: true, status: 'expired' }; }
  const r = await geneartApi().client.pollPairing(pairing.deviceCode);
  if (['approved', 'denied', 'expired'].includes(r.status)) pairing = null;
  return { success: true, status: r.status };
}));
ipcMain.handle('geneart:disconnect', geneartSafe(async () => { pairing = null; await geneartApi().client.disconnect(); return geneartStatus(); }));
ipcMain.handle('geneart:preview', geneartSafe((e, opts) => ({ success: true, ...geneartApi().service.preview(geneartOptions(opts)) })));
ipcMain.handle('geneart:send', geneartSafe(async (e, opts) => {
  const result = await geneartApi().service.send(geneartOptions(opts), { onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('geneart:progress', p); } });
  return { success: true, ...result };
}));
ipcMain.handle('geneart:open', geneartSafe(async (e, url) => {
  if (!geneartClient.isTrustedUrl(url, geneartApi().client.origin)) throw new Error(tr("Adresse non autorisée"));
  await shell.openExternal(url);
  return { success: true };
}));
ipcMain.handle('geneart:models', geneartSafe(async () => ({ success: true, ...(await geneartApi().client.listModels()) })));
// Aperçu protégé : GeneArt renvoie une image basse résolution filigranée ; on la transmet à l'interface en base64.
ipcMain.handle('geneart:shop-preview', geneartSafe(async (e, input) => {
  const o = obj(input);
  const bytes = await geneartApi().client.fetchPreview(o.projectId, { model: o.model, ...(o.paper ? { paper: o.paper } : {}) });
  return { success: true, png: Buffer.from(bytes).toString('base64') };
}));
ipcMain.handle('geneart:shop-url', geneartSafe((e, input) => {
  const o = obj(input);
  return { success: true, url: geneartClient.editUrlForModel(typeof o.editUrl === 'string' ? o.editUrl : '', o.model, geneartApi().client.origin) };
}));
ipcMain.handle('geneart:projects', geneartSafe(async () => ({ success: true, ...(await geneartApi().client.listProjects()) })));
ipcMain.handle('geneart:delete-project', geneartSafe(async (e, id) => { await geneartApi().client.deleteProject(needId(id)); return { success: true }; }));
ipcMain.handle('geneart:orders', geneartSafe(async () => ({ success: true, ...(await geneartApi().client.listOrders()) })));

// ─── Import GEDCOM, noms, événements, unions ────────────────────────────────
const MAX_GEDCOM_BYTES = 100 * 1024 * 1024;
let pendingGedcom = null;   // { file, folder, located } : choisi à l'étape « aperçu », importé seulement si l'utilisateur confirme
function locateGedcomMedia(file, folder = null) {
  const parsed = parseGedcom(decodeGedcom(fs.readFileSync(file)));
  if (!parsed.media.length) return [];
  const known = db.sqlite.prepare('SELECT path FROM afiles').all().map((r) => r.path);
  return gedcomMedia.locate(parsed.media, { gedcomPath: file, folder, known, exts: LIBRARY_EXTS, version: parsed.version });
}
/** Ajoute à la bibliothèque les fichiers retrouvés. Renvoie chemin -> identifiant, et les fichiers qui n'y étaient pas. */
async function indexGedcomMedia(located, sender) {
  const ids = new Map(), added = [];
  const paths = [...new Set(located.filter((m) => m.state === 'found').map((m) => m.path))];
  for (let i = 0; i < paths.length; i++) {
    const known = db.getFileByPath(paths[i]);
    try {
      const id = known ? known.id : await indexFile(db.albumOfPath(paths[i]) ?? db.looseAlbum(), paths[i]);
      ids.set(paths[i], id);
      if (!known) added.push(id);
    } catch (err) { console.warn('Photo du GEDCOM ignorée :', err.message); }
    if (!sender.isDestroyed() && (i % 5 === 4 || i === paths.length - 1)) sender.send('gedcom:progress', { done: i + 1, total: paths.length });
  }
  return { ids, added };
}
ipcMain.handle('genealogy:gedcom-media-folder', async () => {
  if (!db) return NO_DB;
  try {
    if (!pendingGedcom) throw new Error(tr("Choisissez d'abord le fichier GEDCOM."));
    const pick = await dialog.showOpenDialog(mainWindow, { title: tr("Dossier où se trouvent les photos"), properties: ['openDirectory'] });
    if (pick.canceled || !pick.filePaths.length) return { success: false, error: 'Annulé' };
    pendingGedcom.folder = pick.filePaths[0];
    pendingGedcom.located = locateGedcomMedia(pendingGedcom.file, pendingGedcom.folder);
    return { success: true, media: gedcomMedia.summary(pendingGedcom.located) };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('genealogy:gedcom-preview', async () => {
  if (!db) return NO_DB;
  try {
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: tr("Importer un fichier GEDCOM"),
      properties: ['openFile'],
      filters: [{ name: 'GEDCOM', extensions: ['ged', 'gedcom'] }, { name: tr("Tous les fichiers"), extensions: ['*'] }],
    });
    if (pick.canceled || !pick.filePaths.length) return { success: false, error: 'Annulé' };
    const file = pick.filePaths[0];
    if (fs.statSync(file).size > MAX_GEDCOM_BYTES) throw new Error(tr("Fichier trop volumineux (100 Mo maximum)"));
    const preview = db.gen.previewGedcom(fs.readFileSync(file));
    if (!preview.individuals) throw new Error(tr("Aucune personne trouvée : ce fichier ne ressemble pas à un GEDCOM."));
    pendingGedcom = { file, folder: null, located: locateGedcomMedia(file) };
    return { success: true, preview: { ...preview, fileName: path.basename(file), media: gedcomMedia.summary(pendingGedcom.located) } };
  } catch (err) { pendingGedcom = null; return { success: false, error: err.message }; }
});
ipcMain.handle('genealogy:import-gedcom', async (e, input) => {
  if (!db) return NO_DB;
  try {
    let file, located = null;
    if (obj(input).confirmPreview === true && pendingGedcom) { file = pendingGedcom.file; if (obj(input).photos === true) located = pendingGedcom.located; }
    else {
      const pick = await dialog.showOpenDialog(mainWindow, {
        title: tr("Importer un fichier GEDCOM"),
        properties: ['openFile'],
        filters: [{ name: 'GEDCOM', extensions: ['ged', 'gedcom'] }, { name: tr("Tous les fichiers"), extensions: ['*'] }],
      });
      if (pick.canceled || !pick.filePaths.length) return { success: false, error: 'Annulé' };
      file = pick.filePaths[0];
    }
    pendingGedcom = null;
    if (fs.statSync(file).size > MAX_GEDCOM_BYTES) throw new Error(tr("Fichier trop volumineux (100 Mo maximum)"));
    const buffer = fs.readFileSync(file);
    const { ids, added } = located ? await indexGedcomMedia(located, e.sender) : { ids: new Map(), added: [] };
    // À partir d'ici tout est synchrone : fiches et photos forment un seul lot de l'historique, même si l'interface a fait d'autres appels entre-temps.
    db.history.beginBatch('genealogy:import-gedcom');
    const attachWith = (refs) => gedcomMedia.attach({ db: db.sqlite, gen: db.gen, acts: db.acts }, located, ids, refs);
    let report;
    try {
      report = db.gen.importGedcom(buffer, located ? { onMedia: attachWith } : {});
      if (report.skipped === 'already-imported' && located) {              // personnes importées une autre fois : on ajoute seulement les photos
        const people = db.gen.importedPeople(buffer);
        report.media = attachWith({ personOf: (x) => people.get(x) || null });
      }
    } catch (err) {
      const drop = db.sqlite.prepare('DELETE FROM afiles WHERE id = ?');
      added.forEach((id) => drop.run(id));                                 // import annulé : la bibliothèque redevient ce qu'elle était
      throw err;
    }
    if (report.media) {
      const { photoIds, ...media } = report.media;
      if (photoIds.length) {
        const name = tr("Photos de « {0} »", path.parse(file).name).slice(0, 80);
        const album = db.listValbums().find((v) => v.name === name && !v.rule) || db.createValb(name);
        db.addFilesToValb(album.id, photoIds);
        media.album = album.name;
      }
      report.media = media;
      startHashing(e.sender);
    }
    return { success: true, report, ...(report.skipped === 'already-imported' && !report.media ? {} : treeModel()) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('genealogy:facts', safe((id) => ({ success: true, ...db.gen.personFacts(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:context', safe((id) => ({ success: true, ...db.gen.personContext(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:fact-save', safe((input) => { const i = obj(input); return { success: true, key: db.gen.saveFact(needId(i.personId), i.key ? String(i.key) : null, obj(i.patch)) }; }, NO_DB));
ipcMain.handle('genealogy:fact-event', safe((input) => { const i = obj(input); return { success: true, eventId: db.gen.factEvent(needId(i.personId), String(i.key)) }; }, NO_DB));
ipcMain.handle('genealogy:proofs', safe(() => ({ success: true, ...db.gen.proofMap() }), NO_DB));
ipcMain.handle('genealogy:portraits', safe((ids) => ({ success: true, portraits: db.gen.portraits((Array.isArray(ids) ? ids : []).slice(0, 400).map(needId)) }), NO_DB));
ipcMain.handle('genealogy:life-timeline', safe((id) => ({ success: true, ...db.gen.lifeTimeline(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:folder-counts', safe(() => ({ success: true, counts: db.gen.folderCounts() }), NO_DB));
ipcMain.handle('genealogy:kinship', safe((input) => { const i = obj(input); return { success: true, ...db.gen.kinship(needId(i.a), needId(i.b)) }; }, NO_DB));
ipcMain.handle('genealogy:hidden-links', safe(() => ({ success: true, links: db.gen.hiddenLinks() }), NO_DB));
ipcMain.handle('genealogy:implexe', safe((id) => ({ success: true, ...db.gen.implexe(needId(id), 12) }), NO_DB));
ipcMain.handle('genealogy:life-map', safe(() => ({ success: true, ...db.gen.lifeMap() }), NO_DB));
// Coordonnées des lieux : recherche en ligne (OpenStreetMap) sur demande, puis enregistrement des seules propositions validées.
ipcMain.handle('places:geocode', async (e, ids) => {
  if (!db) return NO_DB;
  try {
    const wanted = new Set((Array.isArray(ids) ? ids : []).filter(isId).slice(0, 60));
    const missing = db.gen.lifeMap().missingPlaces.filter((p) => wanted.has(p.id));
    const g = require('./geocode.cjs').createGeocoder({ userAgent: `PhotoWave-Nexus/${app.getVersion()} (https://github.com/Damdam86/Photowave)` });
    const results = await g.lookup(missing, { onProgress: (done, total) => { try { e.sender.send('places:geocode-progress', { done, total }); } catch (_) { /* fenêtre fermée */ } } });
    return { success: true, results };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('places:set-coords', safe((input) => {
  const list = (Array.isArray(obj(input).items) ? obj(input).items : []).slice(0, 60);
  let n = 0;
  for (const it of list) { db.gen.setPlaceCoords(needId(obj(it).id), Number(obj(it).lat), Number(obj(it).lon)); n++; }
  return { success: true, saved: n };
}, NO_DB));
ipcMain.handle('genealogy:relatives', safe((id) => ({ success: true, ...db.gen.relatives(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:import-matches', safe(() => ({ success: true, ...db.gen.importMatches() }), NO_DB));
ipcMain.handle('genealogy:merge-many', safe((input) => {
  const pairs = (Array.isArray(obj(input).pairs) ? obj(input).pairs : []).slice(0, 2000).map((p) => ({ keepId: needId(obj(p).keepId), dropId: needId(obj(p).dropId) }));
  if (!pairs.length) return { success: true, merged: 0, errors: [] };
  // Filet de sécurité : une fusion est définitive, on garde une copie de la bibliothèque juste avant (les trois dernières sont conservées).
  const dir = app.getPath('userData');
  const backup = path.join(dir, `photobridge.db.avant-fusion-${Date.now()}.bak`);
  db.backupTo(backup);
  const old = fs.readdirSync(dir).filter((f) => /^photobridge\.db\.avant-fusion-\d+\.bak$/.test(f)).sort().slice(0, -3);
  for (const f of old) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) { /* déjà supprimée */ } }
  const r = db.gen.mergeMany(pairs);
  return { success: true, ...r, backup: path.basename(backup), ...treeModel() };
}, NO_DB));
ipcMain.handle('genealogy:names-list', safe((id) => db.gen.listNames(needId(id)), []));
ipcMain.handle('genealogy:name-add', safe((input) => { const i = obj(input); db.gen.addName(needId(i.personId), obj(i.name)); return { success: true }; }, NO_DB));
ipcMain.handle('genealogy:name-remove', safe((id) => { db.gen.removeName(needId(id)); return { success: true }; }, NO_DB));
ipcMain.handle('genealogy:events-list', safe((id) => db.gen.listEvents(needId(id)), []));
ipcMain.handle('genealogy:event-save', safe((input) => {
  const i = obj(input);
  const event = i.id ? db.gen.updateEvent(needId(i.id), obj(i.patch)) : db.gen.createEvent({ ...obj(i.patch), person_id: needId(i.personId) });
  return { success: true, event };
}, NO_DB));
ipcMain.handle('genealogy:event-delete', safe((id) => { db.gen.deleteEvent(needId(id)); return { success: true }; }, NO_DB));
ipcMain.handle('genealogy:unions-list', safe((id) => db.gen.listUnionsFor(needId(id)), []));
// Dates : équivalent grégorien d'une date saisie dans un autre calendrier, et convertisseur entre calendriers.
ipcMain.handle('dates:describe', (event, text) => { try { return { success: true, info: fuzzyDate.describeDate(String(text ?? '').slice(0, 200)) }; } catch (err) { return { success: false, error: err.message }; } });
ipcMain.handle('dates:convert', (event, input) => {
  const o = obj(input);
  if (!['gregorien', 'julien', 'republicain', 'hebreu'].includes(o.cal) || ![o.y, o.m, o.d].every(Number.isInteger)) return { success: false, error: tr("Date invalide") };
  return { success: true, ...fuzzyDate.convertDate({ cal: o.cal, y: o.y, m: o.m, d: o.d }) };
});
// Événements partagés, rubriques personnelles, journal des recherches, branches mortes, rechercher / remplacer.
ipcMain.handle('genealogy:event-people', safe((id) => ({ success: true, people: db.gen.listEventPeople(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:event-person-add', safe((input) => { const i = obj(input); return { success: true, people: db.gen.addEventPerson(needId(i.eventId), needId(i.personId), i.role) }; }, NO_DB));
ipcMain.handle('genealogy:event-person-remove', safe((input) => { const i = obj(input); return { success: db.gen.removeEventPerson(needId(i.eventId), needId(i.personId)) }; }, NO_DB));
ipcMain.handle('genealogy:custom-list', safe((id) => ({ success: true, fields: db.gen.listCustomFields(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:custom-save', safe((input) => { const i = obj(input), f = obj(i.field); return { success: true, id: db.gen.saveCustomField(needId(i.personId), { id: typeof f.id === 'string' ? f.id : undefined, label: f.label, value: f.value, private: typeof f.private === 'boolean' ? f.private : undefined }) }; }, NO_DB));
ipcMain.handle('genealogy:custom-delete', safe((id) => ({ success: db.gen.deleteCustomField(needId(id)) }), NO_DB));
ipcMain.handle('research:list', safe((input) => { const i = obj(input); return { success: true, items: db.gen.listResearch({ personId: i.personId ? needId(i.personId) : null, status: i.status === 'todo' || i.status === 'done' ? i.status : null }) }; }, NO_DB));
ipcMain.handle('research:add', safe((input) => { const i = obj(input); return { success: true, item: db.gen.addResearch({ person_id: i.personId ? needId(i.personId) : null, text: i.text }) }; }, NO_DB));
ipcMain.handle('research:update', safe((input) => { const i = obj(input); return { success: true, item: db.gen.updateResearch(needId(i.id), obj(i.patch)) }; }, NO_DB));
ipcMain.handle('research:delete', safe((id) => ({ success: db.gen.deleteResearch(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:research-targets', safe(() => ({ success: true, targets: db.gen.researchTargets() }), NO_DB));
ipcMain.handle('genealogy:find-replace', safe((input) => {
  const i = obj(input);
  return { success: true, ...db.gen.findReplace({ field: String(i.field), find: i.find, replace: i.replace ?? '', matchCase: i.matchCase === true, wholeWord: i.wholeWord === true, dryRun: i.dryRun !== false }) };
}, NO_DB));
// Saisie à partir d'un acte, saisie de groupe, recherche avancée.
ipcMain.handle('genealogy:record-census', safe((input) => ({ success: true, ...db.gen.recordCensus(obj(input)) }), NO_DB));
ipcMain.handle('genealogy:record-act', safe((input) => ({ success: true, ...db.gen.recordAct(obj(input)) }), NO_DB));
ipcMain.handle('genealogy:bulk-add', safe((input) => { const i = obj(input); return { success: true, people: db.gen.bulkAddRelatives(needId(i.personId), String(i.kind), String(i.text ?? '').slice(0, 20000)) }; }, NO_DB));
ipcMain.handle('genealogy:search-people', safe((input) => ({ success: true, ...db.gen.searchPeople(obj(input)) }), NO_DB));
// ─── Intelligence artificielle « apportez votre clé » (facultative, désactivée par défaut) ──────────────────
// L'application appelle directement le fournisseur choisi avec la clé de l'utilisateur, conservée chiffrée sur cet ordinateur.
// La clé ne revient jamais à l'interface. Rien n'est envoyé sans une action explicite de l'utilisateur sur un document précis.
const aiProviders = require('./ai/providers.cjs');
const { createAiClient, DEFAULT_CAP } = require('./ai/client.cjs');
const aiActReader = require('./ai/actReader.cjs');
const aiKeyStores = {};
const aiKeys = (provider) => {
  if (!aiProviders.PROVIDERS[provider]) throw new Error(tr("Fournisseur inconnu"));
  if (!aiKeyStores[provider]) aiKeyStores[provider] = geneartClient.createTokenStore({ file: path.join(app.getPath('userData'), `ai-key-${provider}.bin`), safeStorage });
  return aiKeyStores[provider];
};
const aiConfig = () => {
  const m = db.gen.meta;
  const provider = m.get('ai_provider');
  const cap = Number(m.get('ai_cap'));
  return { provider: aiProviders.PROVIDERS[provider] ? provider : null, model: m.get('ai_model') || null, cap: Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_CAP };
};
const aiClient = createAiClient({ getConfig: () => aiConfig(), getKey: (p) => aiKeys(p).get() });
const aiStatus = () => {
  const cfg = aiConfig();
  return {
    success: true, provider: cfg.provider, model: cfg.model, cap: cfg.cap, usage: aiClient.usage(),
    encrypted: aiKeys('openai').persistent(),
    providers: Object.entries(aiProviders.PROVIDERS).map(([id, p]) => ({ id, label: p.label, defaultModel: p.defaultModel, keyPage: p.keyPage, privacyPage: p.privacyPage, hasKey: !!aiKeys(id).get(), consent: db.gen.meta.get(`ai_consent_${id}`) === '1' })),
  };
};
ipcMain.handle('ai:status', safe(aiStatus, NO_DB));
ipcMain.handle('ai:configure', safe((input) => {
  const i = obj(input);
  const m = db.gen.meta;
  if (i.provider === null || i.provider === '') m.del('ai_provider');
  else if (aiProviders.PROVIDERS[i.provider]) m.set('ai_provider', i.provider);
  else throw new Error(tr("Fournisseur inconnu"));
  const model = typeof i.model === 'string' ? i.model.trim() : '';
  if (!model) m.del('ai_model'); else if (aiProviders.MODEL_RE.test(model)) m.set('ai_model', model); else throw new Error(tr("Nom de modèle invalide"));
  const cap = Math.trunc(Number(i.cap));
  if (Number.isFinite(cap) && cap >= 1 && cap <= 500) m.set('ai_cap', String(cap));
  return aiStatus();
}, NO_DB));
ipcMain.handle('ai:set-key', safe((input) => {
  const i = obj(input);
  const key = typeof i.key === 'string' ? i.key.trim() : '';
  if (key.length < 12 || key.length > 400 || /\s/.test(key)) throw new Error(tr("Cette clé semble invalide (12 à 400 caractères, sans espace)."));
  aiKeys(i.provider).set(key);
  return aiStatus();
}, NO_DB));
ipcMain.handle('ai:clear-key', safe((input) => { aiKeys(obj(input).provider).clear(); db.gen.meta.del(`ai_consent_${obj(input).provider}`); return aiStatus(); }, NO_DB));
ipcMain.handle('ai:consent', safe((input) => {
  const i = obj(input);
  if (!aiProviders.PROVIDERS[i.provider]) throw new Error(tr("Fournisseur inconnu"));
  if (i.remember) db.gen.meta.set(`ai_consent_${i.provider}`, '1'); else db.gen.meta.del(`ai_consent_${i.provider}`);
  return aiStatus();
}, NO_DB));
ipcMain.handle('app:open-support', async () => { await openSupport(); return { success: true }; });
ipcMain.handle('ai:open-page', async (ev, input) => {
  // Seules les pages d'aide des quatre fournisseurs (création de clé, confidentialité) peuvent être ouvertes.
  const i = obj(input);
  const p = aiProviders.PROVIDERS[i.provider];
  const url = p && (i.page === 'privacy' ? p.privacyPage : p.keyPage);
  if (!url) return { success: false, error: tr("Adresse non autorisée") };
  await shell.openExternal(url);
  return { success: true };
});
ipcMain.handle('ai:reset-usage', safe(() => { aiClient.resetUsage(); return aiStatus(); }, NO_DB));
ipcMain.handle('ai:test', async () => {
  if (!db) return NO_DB;
  try {
    const r = await aiClient.complete({ system: 'Tu réponds en un seul mot.', user: 'Réponds uniquement par le mot OK.', json: false, maxTokens: 20 });
    return { success: true, usage: r.usage };
  } catch (err) { return { success: false, error: err.message, code: err.code }; }
});
/** Image d'un document joint, en JPEG à l'endroit et ≤ 2000 px : c'est CETTE image qui est envoyée, et affichée à côté du résultat. */
async function aiImageOf(filePath) {
  if (path.extname(filePath).toLowerCase() === '.pdf') throw new Error(tr("Seules les images peuvent être lues (pas les PDF pour le moment)."));
  await images.prepare(filePath);
  const img = images.open(filePath);
  if (img.isEmpty()) throw new Error(tr("Image illisible"));
  const { width, height } = img.getSize();
  const k = Math.min(1, 2000 / Math.max(width, height));
  const out = (k < 1 ? img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' }) : img).toJPEG(85);
  return { mime: 'image/jpeg', data: out.toString('base64') };
}
ipcMain.handle('ai:read-act', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input);
    const cfg = aiConfig();
    if (!cfg.provider) throw new Error(tr("Choisissez d'abord un fournisseur d'IA dans les Préférences."));
    // Rien ne part sans accord : soit l'utilisateur vient de confirmer cet envoi, soit il a choisi de ne plus être interrogé pour ce fournisseur.
    if (i.confirmed !== true && db.gen.meta.get(`ai_consent_${cfg.provider}`) !== '1') return { success: false, code: 'consent_required', error: tr("Confirmation requise avant tout envoi.") };
    const image = await aiImageOf(db.gen.openablePath(needId(i.documentId)));
    const r = await aiActReader.readAct(aiClient, image);
    return { success: true, result: r.result, draft: aiActReader.toActDraft(r.result), usage: r.usage, truncated: r.truncated, image: `data:${image.mime};base64,${image.data}`, provider: cfg.provider, model: cfg.model || aiProviders.PROVIDERS[cfg.provider].defaultModel };
  } catch (err) { return { success: false, error: err.message, code: err.code }; }
});

ipcMain.handle('ai:tree-chat', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input);
    const v = outputs({});                                            // ce qui est privé ne part jamais vers une IA, sans exception
    const chat = require('./ai/treeChat.cjs').createTreeChat(v.sqlite, v.gen);
    const opts = { focusId: typeof i.focusId === 'string' && isId(i.focusId) ? i.focusId : null, includeLiving: i.includeLiving === true };
    if (i.dryRun === true) { const c = chat.buildContext(String(i.question ?? ''), opts); return { success: true, preview: c.text, people: c.people, total: c.total, chars: c.chars }; }
    const cfg = aiConfig();
    if (!cfg.provider) throw new Error(tr("Choisissez d'abord un fournisseur d'IA dans les Préférences."));
    if (i.confirmed !== true && db.gen.meta.get(`ai_consent_${cfg.provider}`) !== '1') return { success: false, code: 'consent_required', error: tr("Confirmation requise avant tout envoi.") };
    const r = await chat.ask(aiClient, String(i.question ?? ''), { ...opts, history: Array.isArray(i.history) ? i.history.slice(-6) : [] });
    return { success: true, ...r, provider: cfg.provider, model: cfg.model || aiProviders.PROVIDERS[cfg.provider].defaultModel };
  } catch (err) { return { success: false, error: err.message, code: err.code }; }
});

// Suggestions de lieux : liste officielle des communes embarquée + lieux déjà saisis. Tout est local, rien n'est envoyé.
const gazetteer = require('./gazetteer.cjs').createGazetteer();
ipcMain.handle('places:suggest', safe((q) => ({ success: true, suggestions: gazetteer.suggest(String(q ?? '').slice(0, 120), { known: db.gen.placeNames() }) }), NO_DB));

// ─── Où chercher l'acte ? ───────────────────────────────────────────────────
const { createArchiveGuide, createActSearch } = require('./archiveGuide.cjs');
const archiveGuide = createArchiveGuide(gazetteer);
const actSearch = () => createActSearch(db.sqlite, db.gen, archiveGuide);
ipcMain.handle('archives:person', safe((id) => ({ success: true, ...actSearch().forPerson(needId(id)) }), NO_DB));
ipcMain.handle('archives:tree', safe(() => ({ success: true, ...actSearch().byDepartment() }), NO_DB));
ipcMain.handle('archives:open', safe(async (id) => {      // l'écran donne un identifiant, jamais une adresse
  const url = archiveGuide.urlOf(id);
  if (!url) throw new Error(tr("Adresse non autorisée"));
  await shell.openExternal(url);
  return { success: true };
}));
// Actes numérisés parmi les photos (voir acts.cjs).
const actIds = (v) => { const ids = toIdList(v, 5000); if (!ids.length) throw new Error(tr("Liste de photos invalide")); return ids; };
ipcMain.handle('acts:counts', safe(() => ({ success: true, ...db.acts.counts() }), NO_DB));
ipcMain.handle('acts:get', safe((id) => ({ success: true, act: db.acts.get(toIdList([id])[0]) }), NO_DB));
ipcMain.handle('acts:known', safe((input) => { const i = obj(input); return { success: true, ...db.acts.known(i.type, (Array.isArray(i.people) ? i.people : []).slice(0, 2).map(needId)) }; }, NO_DB));
ipcMain.handle('acts:set-aside', safe((ids) => ({ success: true, count: db.acts.setAside(actIds(ids)) }), NO_DB));
ipcMain.handle('acts:remove', safe((ids) => ({ success: true, count: db.acts.remove(actIds(ids)) }), NO_DB));
ipcMain.handle('acts:save', safe((input) => {
  const i = obj(input), list = (v) => (Array.isArray(v) ? v.slice(0, 50) : []);
  return { success: true, ...db.acts.save({ ...i, fileIds: actIds(i.fileIds), complete: i.complete !== false, people: list(i.people).map(needId),
    others: list(i.others).map((o) => ({ id: needId(obj(o).id), role: obj(o).role })) }) };
}, NO_DB));
// Actes rangés hors des dossiers de la bibliothèque : on choisit les fichiers, eux seuls sont ajoutés (le reste de leur dossier est ignoré).
ipcMain.handle('acts:add-files', async () => {
  if (!db) return NO_DB;
  try {
    const res = await dialog.showOpenDialog(mainWindow, { title: tr("Ajouter des actes ou des documents"), properties: ['openFile', 'multiSelections'], filters: [{ name: tr("PDF et images"), extensions: [...LIBRARY_EXTS] }] });
    if (res.canceled || !res.filePaths.length) return { success: true, ids: [], errors: [] };
    const ids = [], errors = [];
    for (const p of res.filePaths.slice(0, 500)) {
      try {
        if (!LIBRARY_EXTS.has(path.extname(p).slice(1).toLowerCase())) throw new Error('type');
        ids.push(await indexFile(db.albumOfPath(p) ?? db.looseAlbum(), p));
      } catch (err) { console.error('Ajout de document :', err.message); errors.push(path.basename(p)); }
    }
    if (ids.length) db.acts.setAside(ids);
    return { success: true, ids, errors };
  } catch (err) { return { success: false, error: err.message }; }
});
// Contenu d'un PDF déjà connu de PhotoWave, pour en dessiner les pages. Jamais un chemin libre.
const PDF_MAX = 300 * 1024 * 1024;
async function readPdf(p) {
  if (path.extname(p).toLowerCase() !== '.pdf') return { success: false };
  try {
    if ((await fs.promises.stat(p)).size > PDF_MAX) return { success: false };
    return { success: true, data: await fs.promises.readFile(p) };
  } catch (err) { console.error('PDF :', err.message); return { success: false }; }
}
ipcMain.handle('files:pdf-data', safe(async (id) => { const f = db.getFileById(toIdList([id])[0]); return f ? readPdf(f.path) : { success: false }; }, NO_DB));
ipcMain.handle('documents:preview', async (e, id) => {
  if (!db) return NO_DB;
  try {
    const p = db.gen.openablePath(needId(id));
    const t = path.extname(p).toLowerCase() === '.pdf' || !(await images.prepare(p)) ? null : orientedJpeg(p, await readOrientation(p), 2400, 85);
    return { success: !!t, jpeg: t ? t.jpeg.toString('base64') : null };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('documents:pdf-data', safe(async (id) => readPdf(db.gen.openablePath(needId(id))), NO_DB));
ipcMain.handle('files:store-pdf-thumb', safe((input) => {
  const i = obj(input), f = db.getFileById(toIdList([i.id])[0]);
  const jpeg = typeof i.jpeg === 'string' && i.jpeg.length < 700000 ? Buffer.from(i.jpeg, 'base64') : null;
  if (!f || f.file_type !== 'pdf' || !jpeg || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return { success: false };
  db.storeThumbnail(f.id, jpeg);
  return { success: true };
}, NO_DB));
// Index des lieux et documents joints.
ipcMain.handle('places:index', safe(() => ({ success: true, places: db.gen.placeIndex() }), NO_DB));
ipcMain.handle('places:people', safe((id) => ({ success: true, ...db.gen.placePeople(needId(id)) }), NO_DB));
const DOC_TARGETS = ['person', 'event', 'union', 'source'];
ipcMain.handle('documents:list', safe((input) => { const i = obj(input); if (!DOC_TARGETS.includes(i.type)) throw new Error(tr("Type de cible inconnu")); return { success: true, documents: db.gen.listDocuments(i.type, needId(i.id)) }; }, NO_DB));
ipcMain.handle('documents:counts', safe((id) => ({ success: true, counts: db.gen.documentCounts(needId(id)) }), NO_DB));
ipcMain.handle('documents:add', async (e, input) => {
  if (!db) return NO_DB;
  try {
    const i = obj(input);
    if (!DOC_TARGETS.includes(i.type)) throw new Error(tr("Type de cible inconnu"));
    const targetId = needId(i.id);
    const exts = [...db.gen.ALLOWED_EXT];
    const res = await dialog.showOpenDialog(mainWindow, { title: tr("Joindre des documents"), properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents, images, sons', extensions: exts }] });
    if (res.canceled || !res.filePaths.length) return { success: false, error: 'Annulé' };
    return { success: true, ...db.gen.addDocuments(i.type, targetId, res.filePaths) };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('documents:open', async (e, id) => {
  if (!db) return NO_DB;
  try {
    const p = db.gen.openablePath(needId(id));
    const err = await shell.openPath(p);
    return err ? { success: false, error: err } : { success: true };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('documents:thumb', safe(async (id) => {
  const p = db.gen.openablePath(needId(id));
  if (path.extname(p).toLowerCase() !== '.pdf') await images.prepare(p);
  const img = images.open(p);
  if (img.isEmpty()) return { success: false };
  const { width, height } = img.getSize();
  const k = Math.min(1, 160 / Math.max(width, height));
  return { success: true, png: img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }).toPNG().toString('base64') };
}, NO_DB));
ipcMain.handle('documents:remove', safe((id) => ({ success: db.gen.removeDocument(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:check', safe(() => ({ success: true, issues: db.gen.checkConsistency() }), NO_DB));
ipcMain.handle('genealogy:duplicates', safe(() => ({ success: true, duplicates: db.gen.findDuplicates() }), NO_DB));
ipcMain.handle('genealogy:merge', safe((input) => { const i = obj(input); db.gen.mergePeople(needId(i.keepId), needId(i.dropId), i.take); return { success: true }; }, NO_DB));
ipcMain.handle('genealogy:compare', safe((input) => { const i = obj(input); return { success: true, ...db.gen.comparePeople(needId(i.a), needId(i.b)) }; }, NO_DB));
ipcMain.handle('genealogy:issue-help', safe((input) => { const i = obj(input); return { success: true, ...db.gen.issueHelp(needId(i.personId), i.otherId ? needId(i.otherId) : null) }; }, NO_DB));
ipcMain.handle('genealogy:replace-parent', safe((input) => { const i = obj(input); db.gen.replaceParent({ childId: needId(i.childId), oldId: needId(i.oldId), newId: needId(i.newId) }); return { success: true }; }, NO_DB));
/** « Deux personnes différentes » (ref : les deux identifiants) ou « c'est normal » (ref donnée par le contrôle). `on: false` annule. */
ipcMain.handle('genealogy:review', safe((input) => {
  const i = obj(input);
  db.gen.setReviewed(String(i.kind), i.kind === 'duplicate' ? db.gen.pairKey(needId(i.a), needId(i.b)) : i.ref, i.on !== false);
  return { success: true };
}, NO_DB));
ipcMain.handle('genealogy:review-counts', safe(() => ({ success: true, duplicate: db.gen.reviewed('duplicate').size, issue: db.gen.reviewed('issue').size }), NO_DB));
ipcMain.handle('genealogy:review-clear', safe((kind) => ({ success: true, count: db.gen.clearReviewed(String(kind)) }), NO_DB));
ipcMain.handle('genealogy:birthdays', safe((days) => ({ success: true, birthdays: db.gen.upcomingBirthdays({ days: Math.min(366, Math.max(1, Number(days) || 30)) }) }), NO_DB));
ipcMain.handle('genealogy:lookalikes', safe((input) => { const i = obj(input); return { success: true, candidates: db.gen.lookalikes(needId(i.personId), String(i.kind), { name: String(i.name || ''), birth_date: typeof i.birth_date === 'string' ? i.birth_date : '' }) }; }, NO_DB));
ipcMain.handle('genealogy:add-relative', safe((input) => {
  const i = obj(input), r = obj(i.person);
  const p = db.gen.addRelative(needId(i.personId), String(i.kind), {
    name: r.name, given: r.given, surname: r.surname, gender: r.gender, birth_date: r.birth_date, death_date: r.death_date,
    otherParentId: typeof r.otherParentId === 'string' ? r.otherParentId : undefined,
    existingId: typeof r.existingId === 'string' ? r.existingId : undefined,
  });
  return { success: true, personId: p.id, name: p.name };
}, NO_DB));
ipcMain.handle('files:people-info', safe((fileId) => ({ success: true, people: db.gen.peopleOnFile(Number(fileId)) }), NO_DB));
ipcMain.handle('genealogy:person-timeline', safe((id) => ({ success: true, ...db.gen.personPhotoTimeline(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:event-info', safe((id) => ({ success: true, event: db.gen.eventInfo(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:event-counts', safe((id) => ({ success: true, counts: db.gen.eventPhotoCounts(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:event-link-files', safe((input) => {
  const i = obj(input);
  if (!Array.isArray(i.fileIds) || !i.fileIds.length || i.fileIds.length > 5000 || !i.fileIds.every(Number.isInteger)) throw new Error(tr("Liste de photos invalide"));
  return { success: true, linked: db.gen.linkEventFiles(needId(i.eventId), i.fileIds) };
}, NO_DB));
ipcMain.handle('genealogy:event-unlink-file', safe((input) => { const i = obj(input); return { success: db.gen.unlinkEventFile(needId(i.eventId), Number(i.fileId)) }; }, NO_DB));
ipcMain.handle('home:todo', safe(() => ({ success: true, todo: db.homeTodo() }), NO_DB));
ipcMain.handle('genealogy:family-sheets', safe((id) => ({ success: true, ...db.gen.familySheets(needId(id)) }), NO_DB));
ipcMain.handle('sources:list', safe(() => ({ success: true, sources: db.gen.listSources() }), NO_DB));
ipcMain.handle('sources:save', safe((input) => {
  const i = obj(input), p = obj(i.patch);
  const source = i.id ? db.gen.updateSource(needId(i.id), p) : db.gen.createSource(p);
  return { success: true, source };
}, NO_DB));
ipcMain.handle('sources:delete', safe((id) => ({ success: db.gen.deleteSource(needId(id)) }), NO_DB));
ipcMain.handle('citations:list', safe((input) => { const i = obj(input); return { success: true, citations: db.gen.listCitations(String(i.type), needId(i.id)) }; }, NO_DB));
ipcMain.handle('citations:counts', safe((id) => ({ success: true, counts: db.gen.citationCounts(needId(id)) }), NO_DB));
ipcMain.handle('citations:add', safe((input) => {
  const i = obj(input);
  return { success: true, citation: db.gen.addCitation({ source_id: needId(i.sourceId), target_type: String(i.type), target_id: needId(i.targetId), page: i.page, quality: i.quality, note: i.note }) };
}, NO_DB));
ipcMain.handle('citations:update', safe((input) => { const i = obj(input); return { success: true, citation: db.gen.updateCitation(needId(i.id), obj(i.patch)) }; }, NO_DB));
ipcMain.handle('citations:delete', safe((id) => ({ success: db.gen.deleteCitation(needId(id)) }), NO_DB));
ipcMain.handle('genealogy:union-update', safe((input) => { const i = obj(input); db.gen.updateUnion(needId(i.id), obj(i.patch)); return { success: true }; }, NO_DB));

// ─── Sidecars XMP et doublons ───────────────────────────────────────────────
ipcMain.handle('xmp:get-settings', safe(() => db.sidecars.getSettings(), { autoWrite: false, style: 'adobe' }));
ipcMain.handle('xmp:set-settings', safe((input) => ({ success: true, settings: db.sidecars.setSettings(obj(input)) }), NO_DB));
const scopeOf = (v) => {
  const s = obj(v);
  return { albumId: Number.isSafeInteger(s.albumId) ? s.albumId : undefined };
};
ipcMain.handle('xmp:write-all', async (event, scope) => {
  if (!db) return NO_DB;
  try {
    const summary = await db.sidecars.writeAll(scopeOf(scope), { onProgress: (p) => event.sender.send('xmp:progress', { op: 'write', ...p }) });
    return { success: true, summary };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('xmp:read-all', async (event, scope) => {
  if (!db) return NO_DB;
  try {
    const summary = await db.sidecars.readAll(scopeOf(scope), { onProgress: (p) => event.sender.send('xmp:progress', { op: 'read', ...p }) });
    return { success: true, summary };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('files:hash-status', safe(() => ({ ...db.hasher.progress(), running: db.hasher.isRunning() }), { total: 0, hashed: 0, running: false }));
ipcMain.handle('files:hash-start', (event) => { startHashing(event.sender); return { success: true }; });
ipcMain.handle('files:duplicates', safe(() => ({ success: true, groups: db.hasher.duplicateGroups() }), NO_DB));

// ─── App lifecycle ────────────────────────────────────────────────────────────

// Une seule fenêtre à la fois : relancer l'application ramène la fenêtre existante au premier plan.
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
}

app.whenReady().then(() => {
  initDatabase();
  if (SMOKE) { runSmokeTest(); return; }
  // Fond de carte OpenStreetMap : sa politique d'usage demande de s'identifier (User-Agent et Referer). Seules les tuiles de cette adresse sont concernées.
  require('electron').session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*'] }, (details, cb) => {
    cb({ requestHeaders: { ...details.requestHeaders, 'User-Agent': `PhotoWave-Nexus/${app.getVersion()} (https://github.com/Damdam86/Photowave)`, Referer: 'https://github.com/Damdam86/Photowave' } });
  });
  createWindow();
  updater().startAutomatic();
  try { autoBackupService().start(); } catch (err) { console.warn('Sauvegarde automatique non démarrée :', err.message); }
  // Empreintes manquantes (bibliothèque existante) : un peu après le démarrage, sans gêner l'affichage.
  setTimeout(() => startHashing(mainWindow && mainWindow.webContents), 5000);
  setTimeout(() => fixOrientations().then(repairMissingThumbs), 3000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('web-contents-created', (event, contents) => {
  contents.on('new-window', (event) => event.preventDefault());
});

// ─── Mises à jour ───────────────────────────────────────────────────────────
let updaterInstance = null;
const updatesEnabled = () => !db || db.gen.meta.get('auto_update') !== '0';   // activées par défaut
function updater() {
  if (!updaterInstance) {
    updaterInstance = createUpdater({
      autoUpdater: { // électron-updater n'est chargé que lorsqu'on en a besoin
        on: (...a) => require('electron-updater').autoUpdater.on(...a),
        checkForUpdates: () => require('electron-updater').autoUpdater.checkForUpdates(),
        quitAndInstall: () => require('electron-updater').autoUpdater.quitAndInstall(),
        set autoDownload(v) { require('electron-updater').autoUpdater.autoDownload = v; },
        set autoInstallOnAppQuit(v) { require('electron-updater').autoUpdater.autoInstallOnAppQuit = v; },
        set allowPrerelease(v) { require('electron-updater').autoUpdater.allowPrerelease = v; },
      },
      dialog, getWindow: () => mainWindow, isPackaged: app.isPackaged, isEnabled: updatesEnabled,
    });
  }
  return updaterInstance;
}
ipcMain.handle('app:get-language', () => ({ success: true, choice: savedLang() || 'auto', lang: getLang() }));
// Changer de langue relance l'application : menus, rapports et interface changent ensemble.
ipcMain.handle('app:set-language', (event, choice) => {
  try {
    if (!['auto', 'fr', 'en'].includes(choice)) throw new Error(tr("Langue inconnue"));
    fs.writeFileSync(LANG_FILE, JSON.stringify({ lang: choice === 'auto' ? null : choice }));
    if (pickLang(savedLang(), systemLang()) === getLang()) return { success: true, restart: false };
    setTimeout(() => { app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE, args: process.argv.slice(1) } : undefined); app.quit(); }, 300);
    return { success: true, restart: true };
  } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('app:get-update-settings', () => ({ success: true, enabled: updatesEnabled(), supported: updater().supported(), version: app.getVersion() }));
ipcMain.handle('app:set-update-settings', (e, input) => {
  if (!db) return NO_DB;
  db.gen.meta.set('auto_update', obj(input).enabled === false ? '0' : '1');
  return { success: true, enabled: updatesEnabled() };
});
ipcMain.handle('app:check-update', async () => ({ success: true, ...(await updater().check({ manual: true })) }));

// ─── Sauvegarde automatique (quotidienne + dossier secondaire, ex. clé USB) ─────────────────────────────
let autoBackupInstance = null;
function autoBackupService() {
  if (!autoBackupInstance) autoBackupInstance = require('./autoBackup.cjs').createAutoBackup({ db, dataDir: app.getPath('userData') });
  return autoBackupInstance;
}
ipcMain.handle('backup:status', safe(() => ({ success: true, ...autoBackupService().status() }), NO_DB));
ipcMain.handle('backup:set-enabled', safe((on) => { autoBackupService().setEnabled(on !== false); return { success: true, ...autoBackupService().status() }; }, NO_DB));
ipcMain.handle('backup:run', safe(() => { const r = autoBackupService().run({ force: true }); return { success: !r.error, error: r.error || undefined, ...r, status: autoBackupService().status() }; }, NO_DB));
ipcMain.handle('backup:choose-folder', async () => {
  if (!db) return NO_DB;
  const pick = await dialog.showOpenDialog(mainWindow, { title: tr("Dossier de sauvegarde secondaire (clé USB, disque externe…)"), properties: ['openDirectory', 'createDirectory'] });
  if (pick.canceled || !pick.filePaths[0]) return { success: true, canceled: true, ...autoBackupService().status() };
  try { autoBackupService().setExternalDir(pick.filePaths[0]); autoBackupService().run(); return { success: true, ...autoBackupService().status() }; }
  catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('backup:clear-folder', safe(() => { autoBackupService().setExternalDir(null); return { success: true, ...autoBackupService().status() }; }, NO_DB));

// ─── Sauvegarde de la bibliothèque ──────────────────────────────────────────
async function backupLibrary() {
  if (!db) return;
  const stamp = new Date().toISOString().slice(0, 10);
  const pick = await dialog.showSaveDialog(mainWindow, {
    title: tr("Sauvegarder la bibliothèque"), defaultPath: tr("PhotoWave-sauvegarde-{0}.db", stamp), filters: [{ name: tr("Base PhotoWave"), extensions: ['db'] }],
  });
  if (pick.canceled || !pick.filePath) return;
  try {
    db.backupTo(pick.filePath);
    dialog.showMessageBox(mainWindow, { type: 'info', message: tr("Sauvegarde terminée."), detail: tr("{0}\n\nElle contient vos personnes, relations, tags et liens (pas vos photos, qui restent dans leurs dossiers). Pour restaurer : fermez PhotoWave puis remplacez photobridge.db (menu Aide › Ouvrir le dossier de données) par cette copie.", pick.filePath) });
  } catch (err) {
    dialog.showErrorBox(tr("Sauvegarde impossible"), err.message);
  }
}

// ─── Vérification d'un installeur (CI) : `--smoke-test` ─────────────────────
// Démarre l'application empaquetée, charge ses modules natifs et l'interface, affiche un rapport et quitte.
async function runSmokeTest() {
  const report = { ok: true, version: app.getVersion(), platform: process.platform, arch: process.arch, packaged: app.isPackaged, checks: {} };
  const step = async (name, fn) => {
    try { report.checks[name] = (await fn()) ?? true; }
    catch (err) { report.ok = false; report.checks[name] = `ÉCHEC : ${err.message}`; }
  };
  await step(tr("base de données (migrations)"), () => { if (!db) throw new Error(tr("db.cjs non chargé")); return `${db.getStats().photos} photo(s), schéma v${require('./migrations.cjs').LATEST}`; });
  await step('SQLite natif', () => new (require('better-sqlite3'))(':memory:').prepare('select sqlite_version() as v').get().v);
  await step('ONNX Runtime natif', () => { const ort = require('onnxruntime-node'); if (typeof ort.InferenceSession?.create !== 'function') throw new Error(tr("InferenceSession absent")); return 'chargé'; });
  await step(tr("modèles de visages"), async () => {
    const info = faceModels.findModels(modelDirs());
    if (!info.ready) { if (process.env.PHOTOWAVE_SMOKE_REQUIRE_MODELS === '1') throw new Error(tr("absents ({0})", info.dir)); return 'absents (facultatif)'; }
    const engine = await getFaceEngine();
    await engine.dispose();
    return `chargés depuis ${info.dir}`;
  });
  await step('interface', async () => {
    const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs'), additionalArguments: [`--pw-lang=${getLang()}`] } });
    await win.loadFile(path.join(__dirname, 'dist/index.html'));
    for (let i = 0; i < 50; i++) {
      const state = await win.webContents.executeJavaScript("({ api: typeof window.electronAPI?.invoke, mounted: (document.getElementById('root')?.children.length ?? 0) > 0 })");
      if (state.api === 'function' && state.mounted) { win.destroy(); return 'affichée'; }
      await new Promise((r) => setTimeout(r, 100));
    }
    win.destroy();
    throw new Error(tr("l'interface ne s'est pas affichée"));
  });
  console.log('SMOKE_TEST ' + JSON.stringify(report));
  // Sous Windows, une application graphique n'écrit pas dans la console : le rapport peut aussi être déposé dans un fichier.
  if (process.env.PHOTOWAVE_SMOKE_REPORT) { try { fs.writeFileSync(process.env.PHOTOWAVE_SMOKE_REPORT, JSON.stringify(report, null, 2)); } catch (_) { /* facultatif */ } }
  app.exit(report.ok ? 0 : 1);
}

// ─── Menu ─────────────────────────────────────────────────────────────────────

const menuTemplate = [
  {
    label: tr("Fichier"),
    submenu: [
      {
        label: tr("Ajouter une bibliothèque…"),
        accelerator: 'CmdOrCtrl+O',
        click: () => mainWindow?.webContents.send('menu:add-library'),
      },
      {
        label: tr("Sauvegarder la bibliothèque…"),
        click: () => backupLibrary(),
      },
      { type: 'separator' },
      {
        label: tr("Quitter"),
        accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Ctrl+Q',
        click: () => app.quit(),
      },
    ],
  },
  {
    label: tr("Affichage"),
    submenu: [
      { role: 'reload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  },
  {
    label: tr("Aide"),
    submenu: [
      { label: tr("PhotoWave Nexus {0}", app.getVersion()), enabled: false },
      { label: tr("Rechercher une mise à jour…"), click: () => updater().check({ manual: true }) },
      { label: tr("Ouvrir le dossier de données"), click: () => shell.openPath(app.getPath('userData')) },
      { type: 'separator' },
      { label: tr("Signaler un problème…"), click: () => shell.openExternal(ISSUES_URL) },
      { label: tr("Soutenir le projet…"), click: () => openSupport() },
    ],
  },
];

Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
