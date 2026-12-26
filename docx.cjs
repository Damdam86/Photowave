// Livre de famille au format Word (.docx), sans dépendance : un .docx est une archive ZIP de fichiers XML.
// Même contenu que le PDF (couverture, sommaire, introduction, tableau, chapitres, index, sources), titres structurés (volet de navigation de Word).
// Tout texte saisi est échappé ; seules les images intégrées au livre (data:image/png|jpeg) sont reprises.

const zlib = require('zlib');

// ─── Archive ZIP minimale (méthode « deflate ») ──────────────────────────────────────────
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += local.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ─── Images ───────────────────────────────────────────────────────────────────────────────
function imageInfo(dataUri) {
  const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUri || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  try {
    if (m[1] === 'png') { if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null; return { ext: 'png', mime: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), buf }; }
    let i = 2;
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const mk = buf[i + 1];
      if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { ext: 'jpg', mime: 'image/jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), buf };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  } catch (_) { /* image illisible : ignorée */ }
  return null;
}

const X = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EMU_CM = 360000;

function renderBookDocx(book, { generatedOn = new Date() } = {}) {
  const date = generatedOn.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const media = [];                                   // { name, info }
  const rels = [];                                    // { id, target }
  const addImage = (dataUri) => {
    const info = imageInfo(dataUri);
    if (!info || !info.w || !info.h) return null;
    const n = media.length + 1;
    media.push({ name: `image${n}.${info.ext}`, info });
    rels.push({ id: `rImg${n}`, target: `media/image${n}.${info.ext}` });
    return { rid: `rImg${n}`, n, info };
  };
  const run = (text, o = {}) => `<w:r><w:rPr>${o.b ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.size ? `<w:sz w:val="${o.size}"/>` : ''}</w:rPr><w:t xml:space="preserve">${X(text)}</w:t></w:r>`;
  const para = (runs, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}${o.keepNext ? '<w:keepNext/>' : ''}${o.pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${o.align ? `<w:jc w:val="${o.align}"/>` : ''}</w:pPr>${runs}</w:p>`;
  const text = (t, o) => para(run(t, o && o.run), o);
  const image = (dataUri, widthCm) => {
    const im = addImage(dataUri); if (!im) return '';
    const cx = Math.round(widthCm * EMU_CM), cy = Math.round(cx * im.info.h / im.info.w);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${im.n}" name="Image ${im.n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${im.n}" name="image${im.n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${im.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  const table = (head, rows, widths) => {
    const cell = (t, w, bold) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${para(run(t, { b: bold, size: 20 }))}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableauLivre"/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + (head ? `<w:tr><w:trPr><w:tblHeader/></w:trPr>${head.map((h, i) => cell(h, widths[i], true)).join('')}</w:tr>` : '')
      + rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, widths[i], false)).join('')}</w:tr>`).join('') + '</w:tbl>' + para('');
  };

  const s = book.stats;
  const GEN_TITLES = ['La personne de départ', 'Les parents', 'Les grands-parents', 'Les arrière-grands-parents', 'Les arrière-arrière-grands-parents'];
  const genTitle = (g) => GEN_TITLES[g] || `${g + 1}ᵉ génération`;
  const byDepth = new Map();
  for (const p of book.people) { if (!byDepth.has(p.depth)) byDepth.set(p.depth, []); byDepth.get(p.depth).push(p); }
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const desc = book.mode === 'descendants';
  const body = [];

  // Couverture
  body.push(para('', { align: 'center' }));
  if (book.cover) body.push(para(image(book.cover, 5), { align: 'center' }));
  body.push(para(run(book.subtitle.toUpperCase(), { color: '7A6A3A', size: 26 }), { align: 'center' }));
  body.push(para(run(book.title), { style: 'Title', align: 'center' }));
  if (book.author) body.push(para(run(book.author, { size: 24 }), { align: 'center' }));
  body.push(para(run(date, { color: '98A09B' }), { align: 'center' }));

  // Sommaire
  body.push(para(run('Sommaire'), { style: 'Heading1', pageBreakBefore: true }));
  const toc = ['Introduction', `Tableau des ${desc ? 'descendants' : 'ancêtres'}`, ...depths.map((d, i) => `${i + 1}. ${genTitle(d)} (${byDepth.get(d).length})`), 'Index des noms', ...(book.sources.length ? ['Sources citées'] : [])];
  for (const t of toc) body.push(text(t));

  // Introduction
  body.push(para(run('Introduction'), { style: 'Heading1', pageBreakBefore: true }));
  body.push(text(`Ce livre rassemble ${s.people} personne${s.people > 1 ? 's' : ''} sur ${s.generations} génération${s.generations > 1 ? 's' : ''}${s.from && s.to ? `, de ${s.from} à ${s.to}` : ''}, ${desc ? `descendant${s.people > 1 ? 's' : ''} de` : 'en remontant à partir de'} ${book.rootName}.`));
  body.push(text(desc ? "Les personnes sont numérotées selon la méthode d'Aboville : 1 est la personne de départ, 1.2 son deuxième enfant, 1.2.1 le premier enfant de celui-ci, et ainsi de suite."
    : 'Les ancêtres sont numérotés selon la méthode Sosa-Stradonitz : 1 est la personne de départ, son père porte le numéro 2 et sa mère le numéro 3 ; le père d’une personne de numéro n porte le numéro 2n, sa mère 2n+1.'));
  body.push(text("Chaque fiche est rédigée à partir des seules informations enregistrées dans l'arbre généalogique : une date, un lieu ou un lien de parenté qui n'y figure pas n'apparaît pas dans le texte. Les sources sont indiquées lorsqu'elles ont été saisies."));
  if (s.truncated) body.push(text('Ce livre a été limité à 800 personnes : choisissez moins de générations pour tout y retrouver.', { run: { b: true } }));

  // Tableau
  body.push(para(run(`Tableau des ${desc ? 'descendants' : 'ancêtres'}`), { style: 'Heading1', pageBreakBefore: true }));
  for (const d of depths) {
    body.push(para(run(genTitle(d)), { style: 'Heading3', keepNext: true }));
    body.push(table(['N°', 'Nom', 'Années'], byDepth.get(d).map((p) => [p.num, p.name, p.years]), [1100, 5600, 2300]));
  }

  // Chapitres
  depths.forEach((d, i) => {
    const list = byDepth.get(d);
    body.push(para(run(`${i + 1}. ${genTitle(d)}`), { style: 'Heading1', pageBreakBefore: true }));
    body.push(text(`${desc ? 'Numéros' : 'Sosa'} ${list.length > 1 ? `${list[0].num} à ${list[list.length - 1].num}` : list[0].num}`, { run: { color: '6B7570' } }));
    for (const p of list) {
      body.push(para(run(`${p.num}. ${p.name}`) + (p.years ? run(`  ${p.years}`, { color: '6B7570', size: 20 }) : ''), { style: 'Heading2', keepNext: true }));
      if (p.portrait) body.push(para(image(p.portrait, 2.4), { keepNext: true }));
      if (p.facts.length) body.push(table(null, p.facts.map(([k, v]) => [k, v]), [2000, 7000]));
      for (const t of p.paragraphs) body.push(text(t, { align: 'both' }));
      if (p.notes) body.push(text(p.notes, { run: { i: true, color: '4B5550' } }));
      if (p.sources.length) { body.push(para(run('Sources'), { style: 'Heading3', keepNext: true })); for (const x of p.sources) body.push(text(`• ${x}`, { run: { size: 18, color: '4B5550' } })); }
      if (p.gallery.length) body.push(para(p.gallery.map((g) => image(g, 4.8) + run('  ')).join('')));
    }
  });

  // Index et sources
  body.push(para(run('Index des noms'), { style: 'Heading1', pageBreakBefore: true }));
  const sorted = [...book.people].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  body.push(table(null, sorted.map((p) => [p.name, p.num]), [7000, 2000]));
  if (book.sources.length) {
    body.push(para(run('Sources citées'), { style: 'Heading1', pageBreakBefore: true }));
    for (const x of book.sources) body.push(text(`• ${x.label}${x.n > 1 ? ` — ${x.n} fois` : ''}`));
  }
  body.push(text(`Livre établi le ${date} avec PhotoWave Nexus à partir de l'arbre généalogique de son auteur. Les informations proviennent des recherches de l'auteur et peuvent contenir des erreurs ; vérifiez-les dans les sources citées avant de les reprendre.`, { run: { size: 17, color: '6B7570' } }));

  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const heading = (id, name, size, color, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${extra}</w:pPr><w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:sz w:val="21"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="64"/></w:rPr></w:style>`
    + heading('Heading1', 'heading 1', 44, '1F2422', '<w:outlineLvl w:val="0"/><w:spacing w:before="240" w:after="200"/>')
    + heading('Heading2', 'heading 2', 28, '1F2422', '<w:outlineLvl w:val="1"/><w:spacing w:before="360" w:after="80"/>')
    + heading('Heading3', 'heading 3', 18, '7A6A3A', '<w:outlineLvl w:val="2"/><w:spacing w:before="200" w:after="60"/>')
    + `<w:style w:type="table" w:styleId="TableauLivre"><w:name w:val="Tableau livre"/><w:tblPr><w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="ECE7D8"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="ECE7D8"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
  const ctypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${r.target}"/>`).join('')}</Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${X(book.title)}</dc:title><dc:creator>${X(book.author || 'PhotoWave Nexus')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${generatedOn.toISOString()}</dcterms:created></cp:coreProperties>`;

  return zip([
    { name: '[Content_Types].xml', data: ctypes }, { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: documentXml }, { name: 'word/styles.xml', data: stylesXml }, { name: 'word/_rels/document.xml.rels', data: docRels },
    { name: 'docProps/core.xml', data: core }, ...media.map((m) => ({ name: `word/media/${m.name}`, data: m.info.buf })),
  ]);
}

module.exports = { renderBookDocx, zip, crc32, imageInfo };
