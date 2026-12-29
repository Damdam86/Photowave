// Fabrique data/archives.json : le site des archives de chaque département (état civil, et s'il propose les registres matricules et les recensements).
// Source : « Principaux corpus d'archives numérisés et mis en ligne par les archives départementales », data.gouv.fr, Licence Ouverte 2.0.
// Usage : node scripts/build-archives.mjs fichier.csv      Le fichier produit est versionné : l'application n'interroge aucun site.
import { readFileSync, writeFileSync } from 'node:fs';

// Adresses qui ont changé depuis le fichier d'origine (npm run archives:check les contrôle).
const FIXES = {
  '08': 'https://archives.cd08.fr/', 66: 'https://www.ledepartement66.fr/lesarchivesenligne/', 67: 'https://archives.alsace.eu/', 68: 'https://archives68.alsace.eu/',
  // Redirections constatées le 29 décembre 2026.
  16: 'https://lasource.archives.lacharente.fr/', 41: 'https://www.archives41.fr/', 52: 'https://archives.haute-marne.fr/', 63: 'https://www.archivesdepartementales.puy-de-dome.fr/',
  72: 'https://archives.sarthe.fr/', 84: 'https://memento.vaucluse.fr/',
  // L'ancienne adresse ne répond plus.
  24: 'https://archives.dordogne.fr/', 50: 'https://www.archives-manche.fr/', 88: 'https://recherche-archives.vosges.fr/', 973: 'https://www.ctguyane.fr/', 974: 'https://www.departement974.fr/',
};
const [, , input] = process.argv;
if (!input) { console.error('Usage : node scripts/build-archives.mjs fichier.csv'); process.exit(1); }

function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map((h) => h.replace(/^\ufeff/, ''));
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const sites = {};
for (const r of parseCsv(readFileSync(input, 'utf8'))) {
  for (const id of r.id_institution.split('-')) {
    const code = id.replace(/^FRAD/, '').replace(/^0(?=\d{2}$|2[AB]$|97\d$)/, '');
    const s = (sites[code] ??= {});
    if (r.type_document === 'état civil') s.url = FIXES[code] || r.url_site.trim();
    if (r.type_document === 'matricules militaires') s.military = 1;
    if (r.type_document === 'recensements de population') s.census = 1;
  }
}
for (const [code, s] of Object.entries(sites)) if (!s.url) delete sites[code];
const out = { source: 'Archives départementales en ligne, data.gouv.fr, 15 octobre 2025 — Licence Ouverte 2.0', sites: Object.fromEntries(Object.entries(sites).sort(([a], [b]) => a.localeCompare(b))) };
writeFileSync(new URL('../data/archives.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${Object.keys(out.sites).length} départements`);
