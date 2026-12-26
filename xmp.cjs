// Fichiers « sidecar » XMP : les métadonnées (mots-clés, personnes, note, légende, zones de visages)
// sont écrites À CÔTÉ des photos, jamais dedans. Une base perdue peut ainsi être reconstruite,
// et les logiciels compatibles XMP (Lightroom, Bridge, digiKam…) les lisent.
//
// Sécurité : on ne touche qu'aux sidecars que NOUS avons créés (marqueur photowave:Managed).
// Un sidecar existant d'un autre logiciel n'est jamais écrasé : il est signalé.
const { tr } = require('./i18n.cjs');
const fs = require('fs');
const path = require('path');

const NS_VERSION = '1';
const esc = (s) => String(s ?? '')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => String(s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&');

/** 'adobe' : photo.xmp (convention Adobe) · 'appended' : photo.jpg.xmp (digiKam, darktable). */
function sidecarPath(imagePath, style = 'adobe') {
  if (style === 'appended') return `${imagePath}.xmp`;
  const ext = path.extname(imagePath);
  return path.join(path.dirname(imagePath), `${path.basename(imagePath, ext)}.xmp`);
}

const bag = (tag, items, kind = 'Bag') => items.length
  ? `   <${tag}><rdf:${kind}>${items.map((i) => `<rdf:li>${esc(i)}</rdf:li>`).join('')}</rdf:${kind}></${tag}>\n`
  : '';

/**
 * @param data { name, rating, favorite, comments, tags[], people:[{id,name}], regions:[{person,x,y,width,height}] (en %), width, height }
 */
function buildSidecar(data) {
  const people = data.people || [];
  const regions = (data.regions || []).filter((r) => r.person && [r.x, r.y, r.width, r.height].every(Number.isFinite));
  const attrs = [
    `photowave:Managed="true"`, `photowave:Version="${NS_VERSION}"`, `photowave:Source="${esc(data.name)}"`,
  ];
  if (data.rating > 0) attrs.push(`xmp:Rating="${Math.min(5, Math.round(data.rating))}"`);
  if (data.favorite) attrs.push('photowave:Favorite="true"');

  let regionXml = '';
  if (regions.length && data.width > 0 && data.height > 0) {
    const n = (v) => Math.max(0, Math.min(1, v / 100)).toFixed(6);
    regionXml = `   <mwg-rs:Regions rdf:parseType="Resource">
    <mwg-rs:AppliedToDimensions stDim:w="${data.width}" stDim:h="${data.height}" stDim:unit="pixel"/>
    <mwg-rs:RegionList><rdf:Bag>${regions.map((r) =>
      `<rdf:li><rdf:Description mwg-rs:Name="${esc(r.person)}" mwg-rs:Type="Face"><mwg-rs:Area stArea:x="${n(r.x + r.width / 2)}" stArea:y="${n(r.y + r.height / 2)}" stArea:w="${n(r.width)}" stArea:h="${n(r.height)}" stArea:unit="normalized"/></rdf:Description></rdf:li>`
    ).join('')}</rdf:Bag></mwg-rs:RegionList>
   </mwg-rs:Regions>\n`;
  }

  const desc = data.comments
    ? `   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(data.comments)}</rdf:li></rdf:Alt></dc:description>\n`
    : '';

  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="PhotoWave Nexus">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
    xmlns:mwg-rs="http://www.metadataworkinggroup.com/schemas/regions/"
    xmlns:stArea="http://ns.adobe.com/xmp/sType/Area#"
    xmlns:stDim="http://ns.adobe.com/xap/1.0/sType/Dimensions#"
    xmlns:photowave="https://photowave.app/ns/1.0/"
    ${attrs.join('\n    ')}>
${bag('dc:subject', data.tags || [])}${desc}${bag('Iptc4xmpExt:PersonInImage', people.map((p) => p.name))}${bag('photowave:PersonIds', people.map((p) => p.id))}${regionXml}  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`;
}

const items = (xml, tag) => {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  if (!m) return [];
  return [...m[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((x) => unesc(x[1].trim())).filter(Boolean);
};

/** Lit un sidecar (le nôtre, ou un sidecar standard Lightroom/digiKam pour les champs usuels). */
function parseSidecar(xml) {
  const text = String(xml || '');
  const managed = /photowave:Managed\s*=\s*"true"/.test(text);
  const ratingAttr = text.match(/xmp:Rating\s*=\s*"(-?\d+)"/) || text.match(/<xmp:Rating>(-?\d+)<\/xmp:Rating>/);
  const desc = text.match(/<dc:description[^>]*>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/);
  const src = text.match(/photowave:Source\s*=\s*"([^"]*)"/);
  const names = items(text, 'Iptc4xmpExt:PersonInImage');
  const ids = items(text, 'photowave:PersonIds');
  return {
    managed,
    source: src ? unesc(src[1]) : null,
    rating: ratingAttr ? Math.max(0, Number(ratingAttr[1])) : 0,
    favorite: /photowave:Favorite\s*=\s*"true"/.test(text),
    comments: desc ? unesc(desc[1].trim()) : '',
    tags: items(text, 'dc:subject'),
    people: names.map((name, i) => ({ name, id: ids.length === names.length ? ids[i] : null })),
  };
}

function writeAtomic(file, content) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Écrit le sidecar d'une photo.
 * @returns {status: 'written'|'unchanged'|'empty'|'conflict'|'error', path, reason?}
 */
function writeSidecar(imagePath, data, style = 'adobe') {
  const target = sidecarPath(imagePath, style);
  try {
    const isEmpty = !(data.tags?.length || data.people?.length || data.comments || data.rating > 0 || data.favorite);
    let existing = null;
    if (fs.existsSync(target)) {
      existing = fs.readFileSync(target, 'utf8');
      const info = parseSidecar(existing);
      if (!info.managed || (info.source && info.source !== data.name)) {
        return { status: 'conflict', path: target, reason: info.managed
          ? tr("Ce sidecar appartient à une autre photo du même nom (utilisez le format « photo.jpg.xmp »)")
          : tr("Un fichier XMP d'un autre logiciel existe déjà ; il n'a pas été modifié") };
      }
    }
    if (isEmpty && !existing) return { status: 'empty', path: target };
    const content = buildSidecar(data);
    if (existing === content) return { status: 'unchanged', path: target };
    writeAtomic(target, content);
    return { status: 'written', path: target };
  } catch (err) {
    return { status: 'error', path: target, reason: err.message };
  }
}

/** Lit le sidecar d'une photo (null s'il n'existe pas ou n'est pas lisible). */
function readSidecar(imagePath, style = 'adobe') {
  const target = sidecarPath(imagePath, style);
  try {
    if (!fs.existsSync(target)) return null;
    const info = parseSidecar(fs.readFileSync(target, 'utf8'));
    if (info.managed && info.source && info.source !== path.basename(imagePath)) return null;
    return { ...info, path: target };
  } catch (_) {
    return null;
  }
}

/** Suit une photo renommée : déplace son sidecar (seulement s'il est à nous et que la cible est libre). */
function moveSidecar(oldImage, newImage, style = 'adobe') {
  const from = sidecarPath(oldImage, style), to = sidecarPath(newImage, style);
  if (from === to || !fs.existsSync(from) || fs.existsSync(to)) return false;
  const info = parseSidecar(fs.readFileSync(from, 'utf8'));
  if (!info.managed) return false;
  if (info.source && info.source !== path.basename(oldImage)) return false;   // fiche d'une autre photo de même nom (RAW + JPEG)
  const moved = info.source ? fs.readFileSync(from, 'utf8').replace(/photowave:Source="[^"]*"/, `photowave:Source="${esc(path.basename(newImage))}"`) : null;
  if (moved) { writeAtomic(to, moved); fs.unlinkSync(from); } else fs.renameSync(from, to);
  return true;
}

/** Copie le sidecar d'une photo copiée ailleurs (sans jamais écraser). */
function copySidecar(srcImage, destImage, style = 'adobe') {
  const from = sidecarPath(srcImage, style), to = sidecarPath(destImage, style);
  if (!fs.existsSync(from) || fs.existsSync(to)) return false;
  const text = fs.readFileSync(from, 'utf8');
  const info = parseSidecar(text);
  const out = info.managed && info.source
    ? text.replace(/photowave:Source="[^"]*"/, `photowave:Source="${esc(path.basename(destImage))}"`) : text;
  fs.writeFileSync(to, out, { encoding: 'utf8', flag: 'wx' });
  return true;
}

module.exports = { sidecarPath, buildSidecar, parseSidecar, writeSidecar, readSidecar, moveSidecar, copySidecar };
