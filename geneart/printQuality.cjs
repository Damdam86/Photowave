// Qualité d'impression d'une image : résolution effective (points par pouce) dans l'emplacement prévu.
const PAPER_MM = { A4: [210, 297], A3: [297, 420], A2: [420, 594] };

/** dpi = pixels / (taille en pouces). */
const effectiveDpi = (pixels, mm) => pixels / (mm / 25.4);

/**
 * @param pixels  côté de l'image source (pixels)
 * @param slotMm  côté de l'emplacement sur le papier (mm)
 * @returns { dpi, level: 'good' (≥ 250) | 'ok' (≥ 150) | 'low' }
 */
function portraitQuality(pixels, slotMm = 40) {
  const dpi = Math.round(effectiveDpi(pixels, slotMm));
  return { dpi, level: dpi >= 250 ? 'good' : dpi >= 150 ? 'ok' : 'low' };
}

module.exports = { PAPER_MM, effectiveDpi, portraitQuality };
