// Localisation des modèles ONNX. L'application ne télécharge JAMAIS rien d'elle-même :
// les modèles sont déposés par `npm run models:fetch` (ou fournis dans l'installeur).
const { tr } = require('../i18n.cjs');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** Identifiant de la paire de modèles : les empreintes ne sont comparables qu'au sein d'un même identifiant. */
const MODEL_ID = 'yunet2023mar+sface2021dec';

const REQUIRED = [
  { id: 'detector', file: 'face_detection_yunet_2023mar.onnx', label: tr("Détecteur de visages (YuNet, licence MIT)") },
  { id: 'embedder', file: 'face_recognition_sface_2021dec.onnx', label: tr("Reconnaissance (SFace, licence Apache-2.0)") },
];

function readManifest(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch (_) { return null; }
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** Un dossier est utilisable s'il contient les deux modèles. */
function inspect(dir) {
  const files = REQUIRED.map((m) => {
    const p = path.join(dir, m.file);
    let size = 0;
    try { size = fs.statSync(p).size; } catch (_) { /* absent */ }
    return { ...m, path: p, present: size > 1024, size };
  });
  return { dir, ready: files.every((f) => f.present), files };
}

/** Premier dossier candidat qui contient les deux modèles (sinon l'état du premier, pour le message d'aide). */
function findModels(candidates) {
  const dirs = [...new Set(candidates.filter(Boolean))];
  const found = dirs.map(inspect);
  return found.find((f) => f.ready) || found[0] || { dir: null, ready: false, files: REQUIRED.map((m) => ({ ...m, path: null, present: false, size: 0 })) };
}

/** Vérifie les empreintes SHA-256 inscrites dans manifest.json (lent : ~40 Mo à lire). */
async function verifyModels(info) {
  const manifest = readManifest(info.dir) || { models: [] };
  const results = [];
  for (const f of info.files) {
    const entry = (manifest.models || []).find((m) => m.file === f.file);
    if (!f.present) { results.push({ file: f.file, ok: false, reason: 'absent' }); continue; }
    if (!entry || !entry.sha256) { results.push({ file: f.file, ok: false, reason: tr("empreinte non épinglée") }); continue; }
    const actual = await sha256File(f.path);
    results.push({ file: f.file, ok: actual === entry.sha256, reason: actual === entry.sha256 ? null : tr("empreinte différente") });
  }
  return results;
}

module.exports = { MODEL_ID, REQUIRED, findModels, inspect, verifyModels, sha256File, readManifest };
