// Mises à jour automatiques (electron-updater, via les versions publiées sur GitHub).
// Seule communication réseau de l'application en dehors des actions explicites de l'utilisateur (GeneArt) :
// elle demande la liste des versions publiées. Désactivable dans Préférences. Aucun envoi de données personnelles.
const { tr } = require('./i18n.cjs');
const FIRST_CHECK_DELAY_MS = 15000;

function createUpdater({ autoUpdater, dialog, getWindow, isPackaged, isEnabled, log = console, env = process.env, platform = process.platform }) {
  let configured = false, manual = false;

  /** Les installations « dossier » (développement) et les .deb ne se mettent pas à jour toutes seules. */
  const supported = () => {
    if (!isPackaged || env.PHOTOWAVE_NO_UPDATE === '1') return false;
    if (platform === 'linux' && !env.APPIMAGE) return false;
    return true;
  };

  const say = (options) => dialog.showMessageBox(getWindow(), { type: 'info', buttons: ['OK'], ...options });

  function configure() {
    if (configured) return;
    configured = true;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;   // sinon, la mise à jour s'installe à la fermeture suivante
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('update-downloaded', async (info) => {
      const r = await dialog.showMessageBox(getWindow(), {
        type: 'info', buttons: [tr("Redémarrer maintenant"), tr("Plus tard")], defaultId: 0, cancelId: 1,
        title: tr("Mise à jour prête"), message: tr("PhotoWave Nexus {0} est prête à être installée.", info.version),
        detail: tr("Vos photos et vos données ne sont pas modifiées. Si vous choisissez « Plus tard », elle s’installera à la fermeture."),
      });
      if (r.response === 0) autoUpdater.quitAndInstall();
    });
    autoUpdater.on('update-not-available', () => {
      if (manual) { manual = false; say({ message: tr("Vous avez déjà la dernière version."), detail: tr("Version installée : {0}. Les versions d’essai ne sont pas proposées ici : elles se téléchargent sur la page GitHub du projet.", String(autoUpdater.currentVersion || '')) }); }
    });
    autoUpdater.on('error', (err) => {
      log.warn('Mise à jour :', err && err.message);
      if (manual) { manual = false; say({ type: 'warning', message: tr("Impossible de vérifier les mises à jour."), detail: tr("Vérifiez votre connexion Internet, ou téléchargez la dernière version sur la page GitHub du projet.") }); }
    });
  }

  /** @returns {status:'unsupported'|'checked'|'error'} */
  async function check({ manual: isManual = false } = {}) {
    if (!supported()) {
      if (isManual) say({ message: tr("Les mises à jour automatiques ne sont pas disponibles pour cette installation."), detail: tr("Téléchargez la dernière version sur la page GitHub du projet.") });
      return { status: 'unsupported' };
    }
    configure();
    manual = isManual;
    try { await autoUpdater.checkForUpdates(); return { status: 'checked' }; }
    catch (err) { log.warn('Mise à jour :', err && err.message); return { status: 'error' }; }
  }

  /** Vérification discrète au démarrage (sauf si l'utilisateur l'a désactivée). */
  function startAutomatic(schedule = setTimeout) {
    if (!supported() || !isEnabled()) return false;
    schedule(() => { if (isEnabled()) check(); }, FIRST_CHECK_DELAY_MS);
    return true;
  }

  return { check, startAutomatic, supported };
}

module.exports = { createUpdater, FIRST_CHECK_DELAY_MS };
