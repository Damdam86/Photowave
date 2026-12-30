// Fabrication des installeurs (electron-builder). Une seule source de vérité pour Windows, macOS et Linux.
// Vérifié par tests/release.test.ts ; mode d'emploi : docs/PUBLIER_UNE_VERSION.md.

// Ce qui part dans l'application : UNIQUEMENT ce qui est nommé ici (liste blanche — ni sources, ni tests, ni documents,
// ni configuration de développement). Toute nouvelle pièce du processus principal doit donc être ajoutée à cette liste :
// tests/release.test.ts le vérifie.
const APP_FILES = [
  'package.json',
  'dist/**/*',
  'electron.cjs', 'preload.cjs', 'i18n.cjs', 'locales/en.json', 'updater.cjs', 'db.cjs', 'fsSafe.cjs', 'fuzzyDate.cjs', 'migrations.cjs', 'hashing.cjs',
  'sidecarSync.cjs', 'xmp.cjs', 'photoRename.cjs', 'acts.cjs', 'gedcomImport.cjs', 'gedcomMedia.cjs', 'genealogy.cjs', 'genealogyTools.cjs', 'genealogyReview.cjs', 'genealogyFacts.cjs', 'smartAlbums.cjs', 'genealogySources.cjs', 'genealogyExtras.cjs', 'genealogyAdvanced.cjs', 'genealogyDocuments.cjs', 'history.cjs', 'autoBackup.cjs', 'docx.cjs', 'geocode.cjs', 'book.cjs', 'bookLayout.cjs', 'bookPhotos.cjs', 'lifeBook.cjs', 'treeLayout.cjs', 'treeChart.cjs', 'familyReports.cjs', 'generationsBook.cjs', 'albumBook.cjs', 'gazetteer.cjs', 'data/communes.json.gz', 'data/archives.json', 'archiveGuide.cjs', 'reports.cjs', 'searchLinks.cjs', 'orientation.cjs', 'photoEdit.cjs', 'publicDb.cjs', 'groupPhoto.cjs', 'imageFiles.cjs', 'imageWorker.cjs', 'photoCopy.cjs', 'photoDates.cjs', 'familyLoops.cjs', 'calendars.cjs', 'thumbnailCache.cjs',
  'faces/*.cjs', 'geneart/*.cjs', 'ai/*.cjs',
  'node_modules/**/*',
  // Sources de SQLite (10 Mo) : seul le binaire compilé sert à l'exécution.
  '!node_modules/better-sqlite3/deps/**', '!node_modules/better-sqlite3/src/**',
  // Décodeur HEIC : une seule des versions fournies sert.
  '!node_modules/libheif-js/libheif/**', '!node_modules/libheif-js/libheif-wasm/*.{mjs,d.ts,wasm}', '!node_modules/libheif-js/libheif-wasm/libheif.js',
];

// ONNX Runtime embarque les binaires des trois systèmes (~210 Mo) : chaque installeur ne garde que le sien.
const ORT = 'node_modules/onnxruntime-node/bin/napi-v3';
// Sous Linux, npm ajoute aussi l'accélération NVIDIA (~335 Mo), inutile : les visages sont calculés sur le processeur.
const onlyFor = (keep) => [
  ...['darwin', 'linux', 'win32'].filter((os) => os !== keep).map((os) => `!${ORT}/${os}/**`),
  `!${ORT}/**/libonnxruntime_providers_{cuda,tensorrt}.so`,
  // SQLite est livré prêt à l'emploi pour chaque système (même fichier pour Node et Electron : rien à recompiler).
  ...['darwin', 'linux', 'linuxmusl', 'win32'].filter((os) => os !== keep).map((os) => `!node_modules/better-sqlite3/prebuilds/${os}-*.node`),
];

// Où l'application cherche ses mises à jour : le dépôt PUBLIC où sont déposés les installeurs.
const [owner, repo] = (process.env.DEPOT_TELECHARGEMENTS || 'Damdam86/Photowave').split('/');

module.exports = {
  appId: 'fr.photowave.nexus',
  productName: 'PhotoWave Nexus',
  copyright: 'Copyright © Damien Cohen',
  directories: { output: 'release', buildResources: 'build' },   // build/icon.png → .ico, .icns et icônes Linux
  // Sans numéro de version : le site peut garder le même lien (…/releases/latest/download/PhotoWave-Nexus-win-x64.exe).
  artifactName: 'PhotoWave-Nexus-${os}-${arch}.${ext}',
  npmRebuild: false,
  asarUnpack: ['node_modules/onnxruntime-node/**/*', 'node_modules/better-sqlite3/**/*.node'],
  extraResources: [{ from: 'models', to: 'models', filter: ['*.onnx', 'manifest.json'] }],
  publish: [{ provider: 'github', owner, repo, releaseType: 'release' }],

  // Windows : un seul .exe d'installation. Double-clic → installé pour l'utilisateur, sans droits administrateur.
  win: { target: [{ target: 'nsis', arch: ['x64'] }], files: [...APP_FILES, ...onlyFor('win32')] },
  nsis: { oneClick: true, perMachine: false, allowToChangeInstallationDirectory: false, createDesktopShortcut: true, createStartMenuShortcut: true, deleteAppDataOnUninstall: false, shortcutName: 'PhotoWave Nexus' },

  // macOS : .dmg à glisser dans Applications (Apple Silicon et Intel) + .zip utilisé par les mises à jour.
  mac: {
    target: [{ target: 'dmg', arch: ['x64', 'arm64'] }, { target: 'zip', arch: ['x64', 'arm64'] }],
    category: 'public.app-category.photography', hardenedRuntime: true, gatekeeperAssess: false,
    files: [...APP_FILES, ...onlyFor('darwin')],
  },
  dmg: { sign: false },

  // Linux : AppImage (rien à installer : on le rend exécutable et on double-clique) + .deb.
  linux: {
    target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }],
    category: 'Graphics', maintainer: 'Damien Cohen', synopsis: 'Photos de famille et généalogie, 100 % local',
    files: [...APP_FILES, ...onlyFor('linux')],
  },
};

