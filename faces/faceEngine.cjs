// Moteur de reconnaissance faciale 100 % local : détection (YuNet) puis empreinte à 128 valeurs (SFace),
// exécutés par ONNX Runtime. Aucune image ne quitte l'ordinateur.
const { tr } = require('../i18n.cjs');
const os = require('os');
const fm = require('./faceMath.cjs');

/**
 * Prétraitement de l'encodeur SFace (comme OpenCV FaceRecognizerSF) : visage aligné 112×112,
 * canaux RGB, valeurs 0..255 sans normalisation. À contrôler si l'on change de modèle.
 */
const EMBEDDER_ORDER = 'RGB';
const DETECTOR_ORDER = 'BGR'; // YuNet : BGR, 0..255
const DEFAULTS = {
  scoreThreshold: 0.75,   // confiance minimale du détecteur
  minFacePx: 28,          // en dessous, le visage est trop petit pour être reconnu
  tileFrom: 1100,         // au-delà de ce côté (px), on cherche aussi par tuiles (petits visages des photos de groupe)
  tileSize: 960,
  tileOverlap: 0.25,
};

function loadOrt() {
  try { return require('onnxruntime-node'); }
  catch (err) { throw new Error(tr("ONNX Runtime indisponible ({0})", err.message)); }
}

function shapeOf(session, name) {
  try {
    const meta = session.inputMetadata;
    const shape = (Array.isArray(meta) ? meta.find((m) => m.name === name) : meta?.[name])?.shape;
    return Array.isArray(shape) ? shape : null;
  } catch (_) { return null; }
}

/** Zones à analyser : l'image entière, plus des tuiles qui se recouvrent si elle est grande. */
function planRegions(width, height, opts) {
  const regions = [{ x: 0, y: 0, w: width, h: height }];
  if (Math.max(width, height) <= opts.tileFrom) return regions;
  const T = opts.tileSize, step = Math.max(1, Math.round(T * (1 - opts.tileOverlap)));
  const axis = (len) => {
    if (len <= T) return [0];
    const n = Math.ceil((len - T) / step) + 1;
    return Array.from({ length: n }, (_, i) => Math.min(i * step, len - T));
  };
  for (const y of axis(height)) for (const x of axis(width)) regions.push({ x, y, w: Math.min(T, width), h: Math.min(T, height) });
  return regions;
}

async function createEngine({ detectorPath, embedderPath, ort = loadOrt(), options = {} }) {
  const opts = { ...DEFAULTS, ...options };
  const sessionOptions = {
    executionProviders: ['cpu'], graphOptimizationLevel: 'all', logSeverityLevel: 3,
    intraOpNumThreads: Math.max(1, Math.min(4, os.cpus().length - 1)),
  };
  const detector = await ort.InferenceSession.create(detectorPath, sessionOptions);
  const embedder = await ort.InferenceSession.create(embedderPath, sessionOptions);

  const detIn = detector.inputNames[0], embIn = embedder.inputNames[0], embOut = embedder.outputNames[0];
  const dShape = shapeOf(detector, detIn);
  const detH = Number.isInteger(dShape?.[2]) ? dShape[2] : 640;
  const detW = Number.isInteger(dShape?.[3]) ? dShape[3] : 640;

  async function detectRegion(img, region) {
    const { tensor, scale } = fm.regionToTensor(img, region, detW, detH, DETECTOR_ORDER);
    const result = await detector.run({ [detIn]: new ort.Tensor('float32', tensor, [1, 3, detH, detW]) });
    const outputs = {};
    for (const name of Object.keys(result)) outputs[name] = result[name].data;
    // Seule la partie du canevas qui contient l'image compte : on convertit vers l'image d'origine.
    return fm.decodeYuNet(outputs, detW, detH, { scoreThreshold: opts.scoreThreshold }).map((f) => ({
      x: region.x + f.x / scale, y: region.y + f.y / scale, w: f.w / scale, h: f.h / scale, score: f.score,
      landmarks: f.landmarks.map(([lx, ly]) => [region.x + lx / scale, region.y + ly / scale]),
    }));
  }

  async function detect(img) {
    const found = [];
    for (const region of planRegions(img.width, img.height, opts)) found.push(...await detectRegion(img, region));
    const W = img.width, H = img.height;
    return fm.mergeDetections(found)
      .map((f) => {
        const x = Math.max(0, f.x), y = Math.max(0, f.y);
        return { ...f, x, y, w: Math.min(W, f.x + f.w) - x, h: Math.min(H, f.y + f.h) - y };
      })
      .filter((f) => f.w >= opts.minFacePx && f.h >= opts.minFacePx);
  }

  async function embed(img, landmarks) {
    const { tensor, gray } = fm.alignFace(img, landmarks, { order: EMBEDDER_ORDER });
    const out = await embedder.run({ [embIn]: new ort.Tensor('float32', tensor, [1, 3, 112, 112]) });
    return { vector: fm.l2normalize(out[embOut].data), sharp: fm.sharpness(gray) };
  }

  /**
   * Analyse une image : visages avec boîte (relative 0..1), points de repère, qualité et empreinte.
   * L'empreinte est null si le visage est trop petit ou les points de repère inutilisables.
   */
  async function analyze(img) {
    const faces = await detect(img);
    const out = [];
    for (const f of faces) {
      let vector = null, sharp = 0;
      try { ({ vector, sharp } = await embed(img, f.landmarks)); } catch (_) { /* repères dégénérés */ }
      const quality = vector ? fm.qualityScore({ widthPx: f.w, sharp, yaw: fm.yawRatio(f.landmarks), detScore: f.score }) : 0;
      out.push({
        box: { x: f.x, y: f.y, w: f.w, h: f.h },                       // pixels de l'image analysée
        rel: { x: f.x / img.width, y: f.y / img.height, w: f.w / img.width, h: f.h / img.height },
        landmarks: f.landmarks.map(([lx, ly]) => [lx / img.width, ly / img.height]),
        score: f.score, quality, embedding: vector,
      });
    }
    return out;
  }

  return {
    analyze, detect, embed,
    info: { detectorInput: [detW, detH], detectorName: detIn, embedderInput: embIn, embedderOutput: embOut },
    dispose: async () => { await Promise.allSettled([detector.release?.(), embedder.release?.()]); },
  };
}

module.exports = { createEngine, planRegions, DEFAULTS, EMBEDDER_ORDER, DETECTOR_ORDER };
