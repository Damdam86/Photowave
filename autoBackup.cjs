// Sauvegarde automatique : une copie par jour de la base (personnes, liens, étiquettes… pas les photos) dans le dossier de données,
// et, si l'utilisateur a choisi un dossier secondaire (clé USB, disque externe, dossier synchronisé), une copie là aussi dès qu'il est présent.
// Aucune détection « magique » de clé USB : le dossier choisi est utilisé quand il existe ; sinon on réessaie à la prochaine occasion.

const { tr } = require('./i18n.cjs');
const fs = require('fs');
const path = require('path');

const KEEP_LOCAL = 7, KEEP_EXTERNAL = 14;
const PREFIX = 'PhotoWave-sauvegarde-';
const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isOurs = (f) => f.startsWith(PREFIX) && f.endsWith('.db');

function prune(dir, keep) {
  try {
    const files = fs.readdirSync(dir).filter(isOurs).sort();           // la date est dans le nom : l'ordre alphabétique est l'ordre chronologique
    for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f), { force: true });
  } catch (_) { /* dossier illisible : rien à nettoyer */ }
}

/**
 * @param deps { db (module db.cjs : backupTo, gen.meta), dataDir, now? }
 * Réglages dans `meta` : auto_backup ('0' pour l'arrêter), backup_dir (dossier secondaire), backup_last (date AAAA-MM-JJ), backup_ext_last.
 */
function createAutoBackup({ db, dataDir, now = () => new Date() }) {
  const meta = () => db.gen.meta;
  const localDir = path.join(dataDir, 'sauvegardes');
  const enabled = () => meta().get('auto_backup') !== '0';
  const externalDir = () => meta().get('backup_dir') || null;

  function status() {
    const ext = externalDir();
    let files = [];
    try { files = fs.readdirSync(localDir).filter(isOurs).sort(); } catch (_) { /* pas encore de sauvegarde */ }
    return {
      enabled: enabled(), localDir, last: meta().get('backup_last'), count: files.length,
      externalDir: ext, externalPresent: !!ext && fs.existsSync(ext), externalLast: meta().get('backup_ext_last'),
    };
  }

  /** Une sauvegarde du jour au plus (sauf force) ; copie vers le dossier secondaire s'il est présent et pas encore à jour. */
  function run({ force = false } = {}) {
    const today = stamp(now());
    const result = { local: false, external: false, error: null };
    try {
      const name = `${PREFIX}${today}.db`;
      if (force || meta().get('backup_last') !== today || !fs.existsSync(path.join(localDir, name))) {
        fs.mkdirSync(localDir, { recursive: true });
        db.backupTo(path.join(localDir, name));
        meta().set('backup_last', today);
        prune(localDir, KEEP_LOCAL);
        result.local = true;
      }
      const ext = externalDir();
      if (ext && fs.existsSync(ext) && (force || meta().get('backup_ext_last') !== today)) {
        const src = path.join(localDir, name);
        fs.copyFileSync(src, path.join(ext, name));
        meta().set('backup_ext_last', today);
        prune(ext, KEEP_EXTERNAL);
        result.external = true;
      }
    } catch (err) { result.error = err.message; }
    return result;
  }

  function setExternalDir(dir) {
    if (dir == null || dir === '') meta().del('backup_dir');
    else {
      if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(tr("Dossier introuvable"));
      fs.accessSync(dir, fs.constants.W_OK);
      meta().set('backup_dir', dir);
      meta().del('backup_ext_last');
    }
  }
  const setEnabled = (on) => meta().set('auto_backup', on ? '1' : '0');

  /** Au démarrage puis toutes les heures : la sauvegarde du jour, et la copie dès que la clé est branchée. */
  function start({ timers = { setInterval, setTimeout } } = {}) {
    const tick = () => { if (enabled()) run(); };
    timers.setTimeout(tick, 20000);
    const t = timers.setInterval(tick, 3600 * 1000);
    if (t && t.unref) t.unref();
  }
  return { status, run, setExternalDir, setEnabled, start };
}

module.exports = { createAutoBackup, stamp };
