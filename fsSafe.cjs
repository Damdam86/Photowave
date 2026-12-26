// Helpers for operations that touch the user's original files.
// Rules: never leave the target directory, never overwrite an existing file.
const { tr } = require('./i18n.cjs');
const path = require('path');
const fs = require('fs');

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Turns arbitrary text into a single, safe file-name component (no extension handling). */
function sanitizeBaseName(input, fallback = 'photo') {
  let s = String(input ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')       // no hidden files / "..", "."
    .replace(/[. ]+$/, '');    // Windows forbids trailing dot/space
  if (s.length > 180) s = s.slice(0, 180);
  if (!s || RESERVED_WINDOWS.test(s)) return fallback;
  return s;
}

/** Applies a rename pattern ({date}, {name}, {counter}) and returns a safe base name. */
function applyRenamePattern(pattern, { date, name, counter }) {
  const out = String(pattern ?? '')
    .split('{date}').join(date)
    .split('{name}').join(name)
    .split('{counter}').join(counter);
  return sanitizeBaseName(out, name);
}

/** Returns a path inside `dir` that does not exist yet (adds _1, _2… if needed). */
function uniquePathInDir(dir, baseName, ext, exists = fs.existsSync, ignorePath = null) {
  const root = path.resolve(dir);
  const make = (suffix) => path.join(root, `${baseName}${suffix}${ext}`);
  let candidate = make('');
  for (let i = 1; (exists(candidate) && candidate !== ignorePath) && i < 10000; i++) {
    candidate = make(`_${i}`);
  }
  // Defence in depth: the result must stay inside dir.
  if (path.dirname(candidate) !== root) throw new Error(tr("Chemin de destination invalide"));
  return candidate;
}

/** Validates an array of numeric ids coming from the renderer. */
function toIdList(value, max = 100000) {
  if (!Array.isArray(value) || value.length > max) throw new Error(tr("Liste d'identifiants invalide"));
  const ids = value.map(Number);
  if (!ids.every((n) => Number.isSafeInteger(n) && n > 0)) throw new Error(tr("Identifiant invalide"));
  return ids;
}

module.exports = { sanitizeBaseName, applyRenamePattern, uniquePathInDir, toIdList };
