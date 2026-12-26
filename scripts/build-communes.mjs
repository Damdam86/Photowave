// Fabrique data/communes.json.gz : la liste des communes de France (actuelles ET anciennes communes fusionnées), avec leur département.
// Source : « Découpage administratif » d'Etalab (paquet npm @etalab/decoupage-administratif), issu du Code officiel géographique de l'INSEE.
// Licence des données : Licence Ouverte 2.0 (Etalab). Le fichier produit est versionné dans le dépôt : l'application n'a besoin
// d'aucun accès réseau pour suggérer des lieux. À relancer (npm run communes:build) quand l'INSEE publie un nouveau millésime.

import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const base = dirname(require.resolve('@etalab/decoupage-administratif/package.json'));
const version = require('@etalab/decoupage-administratif/package.json').version;
const communes = require(join(base, 'data/communes.json'));
const departements = require(join(base, 'data/departements.json'));

const KIND = { 'commune-actuelle': 0, 'commune-deleguee': 1, 'commune-associee': 2, 'arrondissement-municipal': 3 };
const byCode = new Map(communes.filter((c) => c.type === 'commune-actuelle').map((c) => [c.code, c]));
const deps = departements.map((d) => [d.code, d.nom]);
const depIndex = new Map(deps.map((d, i) => [d[0], i]));

const rows = [];
for (const c of communes) {
  const kind = KIND[c.type];
  if (kind === undefined || !c.nom || !depIndex.has(c.departement)) continue;
  // [nom, indice du département, code postal principal, population, nature, nom de la commune actuelle (anciennes communes seulement)]
  const parent = kind === 1 || kind === 2 ? (byCode.get(c.chefLieu)?.nom ?? '') : kind === 3 ? (byCode.get(c.commune)?.nom ?? '') : '';
  rows.push([c.nom, depIndex.get(c.departement), (c.codesPostaux && c.codesPostaux[0]) || '', c.population || 0, kind, parent === c.nom ? '' : parent]);
}
rows.sort((a, b) => a[0].localeCompare(b[0], 'fr') || a[1] - b[1]);

const out = { version: 1, source: `@etalab/decoupage-administratif ${version} (INSEE, COG) — Licence Ouverte 2.0`, deps, rows };
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(dir, { recursive: true });
const gz = gzipSync(Buffer.from(JSON.stringify(out)), { level: 9 });
writeFileSync(join(dir, 'communes.json.gz'), gz);
console.log(`${rows.length} lieux, ${deps.length} départements → data/communes.json.gz (${Math.round(gz.length / 1024)} Ko)`);
