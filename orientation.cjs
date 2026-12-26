// Composition d'orientations EXIF (1 à 8) avec des quarts de tour : sert à la rotation manuelle d'une photo.
// Chaque orientation est une transformation 2×2 (coordonnées écran, y vers le bas) de l'image stockée vers l'image vue.
const M = {
  1: [1, 0, 0, 1], 2: [-1, 0, 0, 1], 3: [-1, 0, 0, -1], 4: [1, 0, 0, -1],
  5: [0, 1, 1, 0], 6: [0, -1, 1, 0], 7: [0, -1, -1, 0], 8: [0, 1, -1, 0],
};
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
const R90 = [0, -1, 1, 0]; // quart de tour dans le sens des aiguilles d'une montre

/** Orientation obtenue en tournant de `quarterTurns` (positif = sens horaire) une image d'orientation `orientation`. */
function rotateOrientation(orientation, quarterTurns) {
  let m = M[orientation] || M[1];
  const n = ((Math.trunc(quarterTurns) % 4) + 4) % 4;
  for (let i = 0; i < n; i++) m = mul(R90, m);
  return Number(Object.keys(M).find((k) => M[k].every((v, i) => v === m[i]))) || 1;
}

module.exports = { rotateOrientation };
