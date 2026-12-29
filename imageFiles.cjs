// Ouvrir n'importe quelle photo de la bibliothèque.
// Electron (nativeImage) ne lit que JPEG et PNG. Les autres sont converties UNE fois en JPEG dans un dossier de travail de l'application :
//   HEIC (iPhone) et TIFF (scanner) par imageWorker.cjs ; WebP, GIF, BMP et AVIF par le moteur du navigateur (fenêtre cachée).
// L'original n'est que lu. Le format est reconnu au contenu, pas à l'extension : un « .jpg » peut être un HEIC renommé.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');

const HEIF = /^(heic|heix|heim|heis|hevc|hevx|hevm|hevs|mif1|msf1)$/;
/** 'direct' (lu par Electron), 'heif', 'tiff', 'page' (lu par Chromium) ou null, d'après les premiers octets. */
function kindOf(head) {
  if (head[0] === 0xff && head[1] === 0xd8) return 'direct';
  if (head.length >= 8 && head.readUInt32BE(0) === 0x89504e47) return 'direct';
  const s = head.toString('latin1');
  if (s.slice(4, 8) === 'ftyp') {
    const brands = [s.slice(8, 12), ...(s.slice(16).match(/.{4}/gs) || [])];
    return brands.includes('avif') || brands.includes('avis') ? 'page' : brands.some((b) => HEIF.test(b)) ? 'heif' : null;
  }
  if (/^(II\*\0|MM\0\*)/.test(s)) return 'tiff';
  return /^(GIF8|BM|RIFF.{4}WEBP)/s.test(s) ? 'page' : null;
}

/** Bloc EXIF brut (format TIFF) retrouvé dans un HEIC ou un WebP que le lecteur EXIF habituel n'a pas su ouvrir ; null s'il n'y en a pas. */
function exifBlock(file) {
  const b = fs.readFileSync(file);
  for (const [mark, skip] of [['Exif\0\0', 6], ['EXIF', 8]]) {
    for (let i = b.indexOf(mark, 0, 'latin1'), n = 0; i >= 0 && n < 20; i = b.indexOf(mark, i + 1, 'latin1'), n++) {
      const tiff = b.subarray(i + skip, i + skip + 262144);
      if (/^(II\*\0|MM\0\*)/.test(tiff.subarray(0, 4).toString('latin1'))) return tiff;
    }
  }
  return null;
}

/**
 * @param dir         dossier des copies converties (recréable à tout moment)
 * @param nativeImage celui d'Electron
 * @param decodePage  async (Buffer) → JPEG (Buffer) | null, par Chromium
 */
function createImageFiles({ dir, nativeImage, decodePage, maxBytes = 1024 ** 3, idleMs = 20000, timeoutMs = 90000 }) {
  const failed = new Set(), flight = new Map();
  let total = null, queue = Promise.resolve();

  const sniff = (file) => {
    let fd;
    try { fd = fs.openSync(file, 'r'); const b = Buffer.alloc(40); return kindOf(b.subarray(0, fs.readSync(fd, b, 0, 40, 0))); }
    catch (_) { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  const cachePath = (file) => { const s = fs.statSync(file); return path.join(dir, `${crypto.createHash('sha1').update(`${path.resolve(file)}|${Math.floor(s.mtimeMs)}|${s.size}`).digest('hex')}.jpg`); };

  // ── Fil de décodage : démarré au besoin, arrêté quand il ne sert plus ──
  let worker = null, waiting = null, idle = null, seq = 0;
  const stop = () => { clearTimeout(idle); const w = worker; worker = null; w?.terminate(); };
  const settle = (msg) => { const w = waiting; waiting = null; if (!w) return; clearTimeout(w.timer); if (msg.error) w.no(new Error(msg.error)); else w.ok(msg); };
  function decodeInWorker(file, kind) {
    clearTimeout(idle);
    if (!worker) {
      const w = worker = new Worker(path.join(__dirname, 'imageWorker.cjs'));
      w.unref();
      w.on('message', (m) => { if (w === worker && m.id === seq) settle(m); });
      w.on('error', (e) => { if (w === worker) { worker = null; settle({ error: e.message }); } });
      w.on('exit', () => { if (w === worker) { worker = null; settle({ error: 'worker' }); } });
    }
    return new Promise((ok, no) => {
      waiting = { ok, no, timer: setTimeout(() => { stop(); settle({ error: 'timeout' }); }, timeoutMs) };
      worker.postMessage({ id: ++seq, file, kind });
    }).finally(() => { idle = setTimeout(stop, idleMs); idle.unref?.(); });
  }

  /** Au-delà de la limite, les copies les moins récemment utilisées sont retirées. */
  function trim() {
    const all = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).map((f) => { const p = path.join(dir, f), s = fs.statSync(p); return { p, size: s.size, t: s.mtimeMs }; });
    total = all.reduce((n, f) => n + f.size, 0);
    if (total <= maxBytes) return;
    for (const f of all.sort((a, b) => a.t - b.t).slice(0, -1)) { if (total <= maxBytes * 0.8) break; try { fs.rmSync(f.p, { force: true }); total -= f.size; } catch (_) { /* fichier occupé */ } }
  }

  async function convert(file, kind, target) {
    let jpeg;
    if (kind === 'page') jpeg = await decodePage(await fs.promises.readFile(file));
    else {
      const r = await decodeInWorker(file, kind);
      jpeg = nativeImage.createFromBitmap(Buffer.from(r.data.buffer, r.data.byteOffset, r.data.byteLength), { width: r.width, height: r.height }).toJPEG(93);
    }
    if (!jpeg?.length) throw new Error('vide');
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, jpeg); await fs.promises.rename(tmp, target);
    if (total != null) total += jpeg.length;
    if (total == null || total > maxBytes) trim();
  }

  /** Chemin lisible tout de suite par nativeImage, ou null (à préparer d'abord, ou illisible). */
  function resolve(file) {
    const kind = sniff(file);
    if (kind === 'direct') return file;
    if (!kind) return null;
    try { const c = cachePath(file); return fs.existsSync(c) ? c : null; } catch (_) { return null; }
  }
  /** Convertit la photo si besoin (une à la fois), puis rend son chemin lisible ; null si elle est illisible. */
  async function prepare(file) {
    const kind = sniff(file);
    if (kind === 'direct') return file;
    if (!kind) return null;
    let target;
    try { target = cachePath(file); } catch (_) { return null; }
    if (fs.existsSync(target)) { const now = new Date(); fs.utimes(target, now, now, () => {}); return target; }
    if (failed.has(target)) return null;
    if (!flight.has(target)) {
      const job = queue.then(() => convert(file, kind, target)).then(() => target, (err) => { failed.add(target); console.error('Photo illisible :', path.extname(file), err.message); return null; });
      queue = job; flight.set(target, job); job.finally(() => flight.delete(target));
    }
    return flight.get(target);
  }
  const open = (file) => { const p = resolve(file); return p ? nativeImage.createFromPath(p) : nativeImage.createEmpty(); };
  /** Les photos converties sont déjà à l'endroit : leur orientation d'origine ne doit pas être appliquée une seconde fois. */
  const isConverted = (file) => { const k = sniff(file); return !!k && k !== 'direct'; };
  return { prepare, resolve, open, isConverted, stop };
}

module.exports = { createImageFiles, kindOf, exifBlock };
