// D'où vient la date d'une photo ? « user » (saisie), « exif » (appareil photo), « scan » (écrite par un scanner ou un logiciel) ou « file » (date du fichier).
// Seules les deux premières disent quand la photo a été PRISE : sur un scan, la date est celle du jour où on l'a numérisée.

const SCANNER = /scan|\bepson\b|\blide\b|perfection|plustek|reflecta|microtek|mustek|noritsu|\bpakon\b|\bsp-?(1500|2000|2500|3000)\b|officejet|laserjet|deskjet|\benvy\b|\bmfp\b|\bmfc-|\bdcp-|\bpixma\b|\bmg[0-9]{4}|\bts[0-9]{4}/i;
const DIGITAL_ERA = Date.UTC(1995, 0, 1);

/** Date trouvée DANS un fichier : appareil photo ou scan ? Sans appareil, une date d'avant 1995 a forcément été écrite exprès (digiKam, Lightroom…) : elle est bonne. */
function embeddedSource({ takenMs, make, model }) {
  const device = `${make ?? ''} ${model ?? ''}`.trim();
  if (Number.isFinite(takenMs) && takenMs < DIGITAL_ERA) return 'exif';
  return !device || SCANNER.test(device) ? 'scan' : 'exif';
}

module.exports = { embeddedSource };
