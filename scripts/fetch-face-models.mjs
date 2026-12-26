// Télécharge les modèles de reconnaissance faciale, vérifie leur empreinte SHA-256 et les place dans models/.
//   node scripts/fetch-face-models.mjs            télécharge ce qui manque
//   node scripts/fetch-face-models.mjs --verify   vérifie seulement
//   node scripts/fetch-face-models.mjs --force    retélécharge tout
//   node scripts/fetch-face-models.mjs --require-pinned   refuse de continuer si une empreinte n'est pas épinglée (publication)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'models');
const manifestPath = join(dir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const args = new Set(process.argv.slice(2));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function download(urls) {
  const errors = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 10_000) throw new Error(`fichier trop petit (${buf.length} octets)`);
      if (buf.subarray(0, 40).toString('utf8').startsWith('version https://git-lfs')) throw new Error('pointeur Git LFS reçu au lieu du modèle');
      return { buf, url };
    } catch (err) { errors.push(`${url} → ${err.message}`); }
  }
  throw new Error(`Téléchargement impossible :\n  ${errors.join('\n  ')}`);
}

if (args.has('--require-pinned')) {
  const unpinned = manifest.models.filter((m) => !m.sha256).map((m) => m.file);
  if (unpinned.length) {
    console.error(`✗ Empreintes non épinglées dans models/manifest.json : ${unpinned.join(', ')}.\n  Lancez « npm run models:fetch » en local depuis une source de confiance, vérifiez, puis committez le manifeste.`);
    process.exit(1);
  }
}
let failed = false, changed = false;
for (const m of manifest.models) {
  const target = join(dir, m.file);
  try {
    if (existsSync(target) && !args.has('--force')) {
      const actual = sha256(readFileSync(target));
      if (m.sha256 && actual !== m.sha256) throw new Error(`empreinte différente de celle du manifeste (${actual})`);
      console.log(`✓ ${m.file} présent${m.sha256 ? ' et conforme' : ' (empreinte non épinglée)'}`);
      continue;
    }
    if (args.has('--verify')) throw new Error('absent');
    console.log(`↓ ${m.file} …`);
    const { buf, url } = await download(m.urls);
    const actual = sha256(buf);
    if (m.sha256 && actual !== m.sha256) throw new Error(`empreinte inattendue ${actual} (attendue ${m.sha256}) depuis ${url}`);
    const tmp = `${target}.part`;
    writeFileSync(tmp, buf); renameSync(tmp, target);
    if (!m.sha256) {
      m.sha256 = actual; changed = true;
      console.log(`⚠ ${m.file} : empreinte ${actual} ENREGISTRÉE sans référence préalable (source : ${url}).\n  Vérifiez-la auprès de la source officielle puis committez models/manifest.json.`);
    } else console.log(`✓ ${m.file} (${(buf.length / 1048576).toFixed(1)} Mo, empreinte conforme)`);
  } catch (err) {
    failed = true;
    console.error(`✗ ${m.file} : ${err.message}`);
    try { unlinkSync(`${join(dir, m.file)}.part`); } catch { /* rien */ }
  }
}
if (changed) writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
process.exit(failed ? 1 : 0);
