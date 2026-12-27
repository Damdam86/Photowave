// Photos et documents cités dans un GEDCOM (OBJE) : les lire, retrouver les fichiers sur l'ordinateur, puis les rattacher aux fiches.
// Le fichier GEDCOM vient d'ailleurs : ses chemins ne sont que des indices. On ne télécharge rien, on n'ouvre jamais un chemin réseau
// (sous Windows, « \\serveur\… » enverrait le mot de passe de session), et on ne lie que des images ou des PDF.
const fs = require('fs');
const path = require('path');
const { parseDate } = require('./fuzzyDate.cjs');

const kids = (n, tag) => (n ? n.children.filter((c) => c.tag === tag) : []);
const val = (n, tag) => { const c = kids(n, tag)[0]; return c ? c.value.trim() : ''; };
const isPointer = (v) => /^@[^@\s]+@$/.test(v);

/** Événement qui porte un document → type d'acte (voir acts.cjs). */
const ACT_OF = { BIRT: 'birth', CHR: 'baptism', BAPM: 'baptism', MARR: 'marriage', DEAT: 'death', BURI: 'burial', CREM: 'burial', CENS: 'census' };
const PAPER = new Set(['book', 'card', 'fiche', 'film', 'magazine', 'manuscript', 'newspaper']);   // TYPE / MEDI de la norme : un écrit, pas une photo

/** Un OBJE (intégré ou enregistrement) → fichiers. La norme 5.5 met TITL à côté de FILE, 5.5.1 et 7 le mettent dessous, avec plusieurs FILE possibles. */
function filesOf(node, convertDate) {
  const common = {
    title: val(node, 'TITL'), note: kids(node, 'NOTE').map((n) => n.value.trim()).filter((v) => v && !isPointer(v)).join('\n'),
    date: convertDate(val(node, '_DATE') || val(node, 'DATE')), place: val(node, '_PLACE') || val(node, '_PLAC') || val(node, 'PLAC'),
  };
  return kids(node, 'FILE').filter((f) => f.value.trim()).map((f) => {
    const form = kids(f, 'FORM')[0] || kids(node, 'FORM')[0];
    const kind = (val(form, 'TYPE') || val(form, 'MEDI') || val(node, '_TYPE')).toLowerCase();
    return { file: f.value.trim(), ...common, title: val(f, 'TITL') || common.title, paper: PAPER.has(kind) };
  });
}

/**
 * Tous les fichiers cités, chacun une seule fois, avec ce à quoi il est attaché.
 * @returns [{ file, title, note, date, place, act, links:[{ person, event }] }] ; `event` = rang de l'événement dans la fiche (parseGedcom), ou null
 */
function readMedia(roots, { convertDate, isEvent }) {
  const records = new Map(roots.filter((r) => r.tag === 'OBJE' && r.xref).map((r) => [r.xref, r]));
  const out = new Map();
  const add = (obje, people, { event = null, act = null } = {}) => {
    const v = obje.value.trim();
    const node = isPointer(v) ? records.get(v) : obje;
    if (!node) return;
    for (const m of filesOf(node, convertDate)) {
      const { paper, ...rest } = m;
      if (!out.has(m.file)) out.set(m.file, { ...rest, act: null, links: [] });
      const e = out.get(m.file);
      for (const k of ['title', 'note', 'date', 'place']) if (!e[k]) e[k] = rest[k];
      if ((act || paper) && (!e.act || e.act === 'other')) e.act = act || 'other';
      for (const person of people) if (person && !e.links.some((l) => l.person === person && l.event === event)) e.links.push({ person, event });
    }
  };
  // Un document placé sous une source (« SOUR ») prouve un fait : c'est un acte. Placé directement sous la personne ou l'événement, c'est une photo.
  const proofs = (node, people, act) => { for (const s of kids(node, 'SOUR')) for (const o of kids(s, 'OBJE')) add(o, people, { act }); };
  for (const r of roots) {
    if (r.tag === 'INDI' && r.xref) {
      const primary = (o) => (/^Y/i.test(val(o, '_PRIM')) ? 0 : 1);
      for (const o of kids(r, 'OBJE').sort((a, b) => primary(a) - primary(b))) add(o, [r.xref]);
      proofs(r, [r.xref], 'other');
      let rank = 0;
      for (const c of r.children) {
        const event = isEvent(c) ? rank++ : null;
        for (const o of kids(c, 'OBJE')) add(o, [r.xref], { event });
        proofs(c, [r.xref], ACT_OF[c.tag] || 'other');
      }
    } else if (r.tag === 'FAM') {
      const couple = [val(r, 'HUSB'), val(r, 'WIFE')].filter(Boolean);
      for (const o of kids(r, 'OBJE')) add(o, couple);
      proofs(r, couple, 'other');
      for (const c of r.children) if (c.tag !== 'SOUR') { for (const o of kids(c, 'OBJE')) add(o, couple); proofs(c, couple, ACT_OF[c.tag] || 'other'); }
    }
  }
  return [...out.values()].filter((m) => m.links.length);
}

// ─── Retrouver les fichiers ──────────────────────────────────────────────────
const isOnline = (f) => /^(https?|ftp):\/\//i.test(f);
const extOf = (f) => path.extname(f.split(/[\\/]/).pop() || '').slice(1).toLowerCase();
const key = (s) => s.normalize('NFC').toLowerCase();

/** Chemin écrit dans le GEDCOM → { full, parts } ; `full` seulement s'il désigne un fichier local de cet ordinateur. */
function readPath(raw, version) {
  let f = raw.replace(/^"(.*)"$/, '$1');
  const url = /^file:/i.test(f);
  if (url) f = f.replace(/^file:(\/\/(localhost)?(?=\/))?/i, '').replace(/^\/([a-z]:)/i, '$1');
  if (url || String(version || '').startsWith('7')) { try { f = decodeURIComponent(f); } catch { /* « % » ordinaire dans un nom */ } }
  if (f.includes('\0')) return { full: null, parts: [] };
  const network = /^[\\/]{2}/.test(f);
  const drive = /^[a-z]:[\\/]/i.test(f);
  const absolute = drive || /^[\\/]/.test(f);
  const parts = f.replace(/^[a-z]:/i, '').split(/[\\/]+/).filter((p) => p && p !== '.');
  const native = !network && absolute && (process.platform === 'win32' ? drive : !drive && f[0] === '/');
  return { full: native ? path.normalize(f) : null, relative: !absolute, parts };
}

/** Fichiers d'un dossier et de ses sous-dossiers, sans suivre les liens ni dépasser les limites. */
function walk(dir, exts, { depth = 12, max = 200000 } = {}) {
  const found = [];
  let seen = 0, layer = [dir];
  for (let d = 0; d <= depth && layer.length && seen < max; d++) {
    const next = [];
    for (const at of layer) {
      let entries = [];
      try { entries = fs.readdirSync(at, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (++seen > max) break;
        if (e.isDirectory()) { if (!e.name.startsWith('.') && e.name !== 'node_modules') next.push(path.join(at, e.name)); }
        else if (e.isFile() && exts.has(extOf(e.name))) found.push(path.join(at, e.name));
      }
    }
    layer = next;
  }
  return found;
}

/**
 * Où est chaque fichier ? D'abord le chemin écrit, puis le même nom dans le dossier du GEDCOM, le dossier indiqué et la bibliothèque.
 * Plusieurs fichiers du même nom : on garde celui dont les dossiers ressemblent le plus au chemin écrit ; à égalité, on ne devine pas.
 * @returns la liste reçue, avec `path` et `state` : found | online | missing | ambiguous | unsupported
 */
function locate(media, { gedcomPath, folder = null, known = [], exts, version = null }) {
  const base = path.dirname(gedcomPath);
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  let index = null;
  const buildIndex = () => {
    index = new Map();
    const all = new Set([...known, ...walk(base, exts, { depth: 3, max: 30000 }), ...(folder ? walk(folder, exts) : [])]);
    for (const p of all) { const k = key(path.basename(p)); if (!index.has(k)) index.set(k, []); index.get(k).push(p); }
  };
  return media.map((m) => {
    if (isOnline(m.file)) return { ...m, state: 'online', path: null };
    const { full, relative, parts } = readPath(m.file, version);
    if (!parts.length || !exts.has(extOf(parts[parts.length - 1]))) return { ...m, state: 'unsupported', path: null };
    const direct = full || (relative ? path.join(base, ...parts) : null);
    if (direct && isFile(direct)) return { ...m, state: 'found', path: direct };
    if (!index) buildIndex();
    const wanted = parts.map(key).reverse();
    const score = (p) => { const have = p.split(/[\\/]+/).map(key).reverse(); let n = 0; while (n < wanted.length && wanted[n] === have[n]) n++; return n; };
    const near = (index.get(wanted[0]) || []).filter(isFile).map((p) => [score(p), p]).sort((a, b) => b[0] - a[0]);
    if (!near.length) return { ...m, state: 'missing', path: null };
    if (near.length > 1 && near[0][0] === near[1][0]) return { ...m, state: 'ambiguous', path: null };
    return { ...m, state: 'found', path: near[0][1] };
  });
}

function summary(located) {
  const n = (s) => located.filter((m) => m.state === s).length;
  const lost = located.filter((m) => m.state === 'missing' || m.state === 'ambiguous');
  return { total: located.length, found: n('found'), online: n('online'), missing: n('missing'), ambiguous: n('ambiguous'), unsupported: n('unsupported'),
    samples: lost.slice(0, 3).map((m) => m.file.split(/[\\/]/).pop()) };
}

/**
 * Rattache les fichiers retrouvés (déjà présents dans la bibliothèque : `ids` = chemin → identifiant) aux fiches et aux événements.
 * Ne remplace jamais ce que l'utilisateur a déjà décidé : lien refusé, commentaire, lieu ou date saisis.
 */
function attach({ db, gen, acts }, located, ids, { personOf, eventOf = () => null }) {
  const report = { photos: 0, documents: 0, links: 0, photoIds: [] };
  const linked = db.prepare('SELECT 1 FROM media_people WHERE file_id = ? AND person_id = ?');
  const isAct = db.prepare('SELECT 1 FROM acts WHERE file_id = ?');
  const get = db.prepare('SELECT name, comments, location, date_source FROM afiles WHERE id = ?');
  const set = db.prepare('UPDATE afiles SET comments = COALESCE(NULLIF(comments, \'\'), ?), location = COALESCE(NULLIF(location, \'\'), ?) WHERE id = ?');
  const setDate = db.prepare("UPDATE afiles SET taken_date = ?, date_text = ?, date_source = 'user' WHERE id = ?");
  db.transaction(() => {
    for (const m of located) {
      const id = m.state === 'found' ? ids.get(m.path) : null;
      const file = id && get.get(id);
      if (!file) continue;
      const people = [...new Set(m.links.map((l) => personOf(l.person)).filter(Boolean))];
      if (!people.length) continue;
      if (m.act || extOf(m.path) === 'pdf') {
        if (isAct.get(id)) continue;                                    // déjà classé par l'utilisateur
        const type = m.act || 'other', two = type === 'marriage';
        const date = m.date && (parseDate(m.date).from ?? parseDate(m.date).to) != null ? m.date : null;
        acts.save({ fileIds: [id], type, title: m.title || path.parse(file.name).name, date, place: m.place, people: people.slice(0, two ? 2 : 1), others: people.slice(two ? 2 : 1).map((p) => ({ id: p })), complete: false });
        report.documents++; report.links += people.length;
        continue;
      }
      for (const p of people) if (!linked.get(id, p)) { gen.linkFile({ file_id: id, person_id: p, reason: 'gedcom' }); report.links++; }
      for (const l of m.links) { const ev = l.event == null ? null : eventOf(l.person, l.event); if (ev) gen.linkEventFiles(ev, [id]); }
      const title = m.title && m.title !== file.name && m.title !== path.parse(file.name).name ? m.title : '';
      set.run([title, m.note].filter(Boolean).join('\n').slice(0, 4000) || null, m.place || null, id);
      if (m.date && file.date_source !== 'user' && file.date_source !== 'exif') {
        const d = parseDate(m.date), n = d.from ?? d.to;
        if (n) setDate.run(new Date(Math.floor(n / 10000), Math.max(0, (Math.floor(n / 100) % 100) - 1), n % 100 || 1, 12).getTime(), d.kind === 'exact' ? null : d.text, id);
      }
      report.photos++; report.photoIds.push(id);
    }
  })();
  return report;
}

// ─── Export : copie des photos à côté du fichier ─────────────────────────────
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };

/**
 * Photos des personnes exportées, avec un nom de copie unique. Le GEDCOM ne contient que « dossier/nom » : jamais les chemins de l'ordinateur.
 * @param visible  identifiants des personnes dont on peut montrer les photos ; @param refused(personId) : une photo où figure cette personne n'est pas jointe
 */
function exportList(db, { visible, refused = () => false, folder }) {
  const rows = db.prepare(`SELECT f.id, f.name, f.path, f.comments, f.date_text, f.date_source, f.taken_date, mp.person_id,
      EXISTS (SELECT 1 FROM faces x WHERE x.file_id = f.id AND x.person_id = mp.person_id AND x.status = 'confirmed') AS face
    FROM media_people mp JOIN afiles f ON f.id = mp.file_id WHERE mp.status = 'confirmed' ORDER BY f.id`).all();
  const cited = db.prepare(`SELECT f.id, f.name, f.path, f.comments, a.date_text, ap.person_id, 0 AS face, 1 AS act, a.title
    FROM act_people ap JOIN acts a ON a.file_id = ap.file_id JOIN afiles f ON f.id = ap.file_id ORDER BY f.id`).all();
  const files = new Map();
  for (const r of [...rows, ...cited]) {
    if (!files.has(r.id)) files.set(r.id, { ...r, people: new Map() });
    files.get(r.id).people.set(r.person_id, Math.max(r.face, files.get(r.id).people.get(r.person_id) || 0));
  }
  const used = new Set(), out = [];
  let withheld = 0;
  for (const f of files.values()) {
    const people = [...f.people.keys()];
    if (!people.some((p) => visible.has(p))) continue;
    if (people.some(refused)) { withheld++; continue; }
    const { name: stem, ext } = path.parse(f.name);
    const safe = stem.replace(/[<>:"/\\|?*@#%\u0000-\u001f]/g, '_').trim().slice(0, 100) || 'photo';
    let name = safe + ext.toLowerCase();
    for (let i = 2; used.has(key(name)); i++) name = `${safe} (${i})${ext.toLowerCase()}`;
    used.add(key(name));
    const exact = f.date_source === 'user' && !f.date_text && f.taken_date != null ? new Date(f.taken_date) : null;
    out.push({ id: f.id, source: f.path, name, rel: `${folder}/${name}`, mime: MIME[extOf(f.name)] || null, ext: extOf(f.name), title: f.title || stem, note: f.comments || null,
      date: f.date_text || (exact ? `${exact.getFullYear()}-${String(exact.getMonth() + 1).padStart(2, '0')}-${String(exact.getDate()).padStart(2, '0')}` : null), people: f.people, act: !!f.act });
  }
  return { files: out, withheld };
}

module.exports = { readMedia, locate, summary, attach, exportList, readPath };
