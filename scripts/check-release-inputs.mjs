// Contrôle ce qu'il faut AVANT de fabriquer un installeur : icône, modèles de reconnaissance (et leurs empreintes),
// numéro de version cohérent avec l'étiquette Git. Échoue avec un message clair plutôt que de produire un installeur incomplet.
//   node scripts/check-release-inputs.mjs [--allow-missing-models] [--require-pinned]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function checkReleaseInputs({ root, env = {}, allowMissingModels = false, requirePinned = false }) {
  const problems = [], warnings = [];
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  // Icône : electron-builder fabrique .ico et .icns à partir d'un PNG d'au moins 512 px.
  const icon = path.join(root, 'build', 'icon.png');
  if (!fs.existsSync(icon)) problems.push('Icône absente : build/icon.png (PNG carré, 1024×1024 conseillé).');
  else {
    const head = fs.readFileSync(icon).subarray(0, 24);
    if (!head.subarray(0, 8).equals(PNG_SIGNATURE)) problems.push("build/icon.png n'est pas un PNG valide.");
    else if (head.readUInt32BE(16) < 512 || head.readUInt32BE(20) < 512) problems.push('build/icon.png est trop petit (512×512 au minimum).');
  }

  // Modèles de reconnaissance faciale, embarqués dans l'installeur.
  const modelsDir = path.join(root, 'models');
  let manifest = { models: [] };
  try { manifest = JSON.parse(fs.readFileSync(path.join(modelsDir, 'manifest.json'), 'utf8')); } catch { problems.push('models/manifest.json illisible.'); }
  const isReleaseTag = env.GITHUB_REF_TYPE === 'tag';
  for (const m of manifest.models) {
    const file = path.join(modelsDir, m.file);
    let size = 0; try { size = fs.statSync(file).size; } catch { /* absent */ }
    if (size < 1024) {
      (allowMissingModels ? warnings : problems).push(`Modèle absent : models/${m.file} (npm run models:fetch). Sans lui, la reconnaissance de visages sera indisponible.`);
    }
    if (!m.sha256 && (requirePinned || isReleaseTag)) problems.push(`Empreinte non épinglée pour ${m.file} : lancez « npm run models:fetch », vérifiez la source, puis committez models/manifest.json.`);
  }

  // Étiquette de publication = version du paquet.
  if (isReleaseTag && env.GITHUB_REF_NAME !== `v${pkg.version}`) {
    problems.push(`L'étiquette ${env.GITHUB_REF_NAME} ne correspond pas à la version du paquet (v${pkg.version}).`);
  }
  return { ok: problems.length === 0, problems, warnings, version: pkg.version };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const r = checkReleaseInputs({ root, env: process.env, allowMissingModels: args.has('--allow-missing-models'), requirePinned: args.has('--require-pinned') });
  for (const w of r.warnings) console.warn(`⚠ ${w}`);
  for (const p of r.problems) console.error(`✗ ${p}`);
  if (r.ok) console.log(`✓ Prêt à fabriquer PhotoWave Nexus ${r.version}`);
  process.exit(r.ok ? 0 : 1);
}
