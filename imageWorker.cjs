// Décode à part (fil séparé, pour ne pas figer l'application) les photos que ni Electron ni Chromium ne savent lire : HEIC d'iPhone et TIFF de scanner.
// Rend des pixels BGRA à l'endroit, sur fond blanc.
const { parentPort } = require('worker_threads');
const fs = require('fs');
const { applyOrientation } = require('./faces/faceMath.cjs');

const MAX_PIXELS = 250e6;
const check = (w, h) => { if (!(w > 0 && h > 0) || w * h > MAX_PIXELS) throw new Error('dimensions'); };
function toBgra(px) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], a = px[i + 3];
    if (a === 255) { px[i] = px[i + 2]; px[i + 2] = r; continue; }
    const k = a / 255, w = 255 - a;
    px[i] = px[i + 2] * k + w; px[i + 1] = px[i + 1] * k + w; px[i + 2] = r * k + w; px[i + 3] = 255;
  }
  return px;
}

let heif = null;
async function decodeHeif(data) {
  heif ??= require('libheif-js/wasm-bundle');
  const images = new heif.HeifDecoder().decode(data);
  if (!images?.length) throw new Error('heif');
  try {
    const img = images.find((i) => i.is_primary?.()) || images[0], width = img.get_width(), height = img.get_height();
    check(width, height);
    const out = await new Promise((ok, no) => img.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (d) => (d ? ok(d) : no(new Error('heif')))));
    return { data: toBgra(out.data), width, height };                 // la rotation de l'iPhone est déjà appliquée par le décodeur
  } finally { images.forEach((i) => i.free?.()); }
}

function decodeTiff(data) {
  const UTIF = require('utif2');
  const pages = UTIF.decode(data).filter((p) => p.t256 && p.t257);
  if (!pages.length) throw new Error('tiff');
  const page = pages.find((p) => !(p.t254?.[0] & 1)) || pages[0];     // t254 = 1 : simple vignette
  check(page.t256[0], page.t257[0]);
  UTIF.decodeImage(data, page);
  if (!page.width || !page.height || !page.data?.length) throw new Error('tiff');
  const px = toBgra(UTIF.toRGBA8(page)), o = page.t274?.[0] || 1;
  return o > 1 && o <= 8 ? applyOrientation({ data: px, width: page.width, height: page.height, order: 'BGRA' }, o) : { data: px, width: page.width, height: page.height };
}

parentPort.on('message', async ({ id, file, kind }) => {
  try {
    const buf = await fs.promises.readFile(file);
    const { data, width, height } = kind === 'heif' ? await decodeHeif(buf) : decodeTiff(buf);
    const copy = new Uint8Array(data.byteLength); copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    parentPort.postMessage({ id, data: copy, width, height }, [copy.buffer]);
  } catch (err) { parentPort.postMessage({ id, error: String(err?.message ?? err) }); }
});
