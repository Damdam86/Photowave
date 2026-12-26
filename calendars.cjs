// Calendriers historiques : républicain français, julien, hébreu, convertis vers le grégorien.
// Calcul pur (aucune dépendance). Pivot : le numéro de jour julien (JDN), entier, à midi.

// ─── Grégorien / julien ──────────────────────────────────────────────────────
const floor = Math.floor;

function gregorianToJdn(y, m, d) {
  const a = floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + floor((153 * mm + 2) / 5) + 365 * yy + floor(yy / 4) - floor(yy / 100) + floor(yy / 400) - 32045;
}
function jdnToGregorian(j) {
  const a = j + 32044, b = floor((4 * a + 3) / 146097), c = a - floor((146097 * b) / 4);
  const d = floor((4 * c + 3) / 1461), e = c - floor((1461 * d) / 4), m = floor((5 * e + 2) / 153);
  return { y: 100 * b + d - 4800 + floor(m / 10), m: m + 3 - 12 * floor(m / 10), d: e - floor((153 * m + 2) / 5) + 1 };
}
function julianToJdn(y, m, d) {
  const a = floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  return d + floor((153 * mm + 2) / 5) + 365 * yy + floor(yy / 4) - 32083;
}
function jdnToJulian(j) {
  const c = j + 32082, d = floor((4 * c + 3) / 1461), e = c - floor((1461 * d) / 4), m = floor((5 * e + 2) / 153);
  return { y: d - 4800 + floor(m / 10), m: m + 3 - 12 * floor(m / 10), d: e - floor((153 * m + 2) / 5) + 1 };
}
const isGregorianLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const isJulianLeap = (y) => y % 4 === 0;
const gregorianDaysIn = (y, m) => [31, isGregorianLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const julianDaysIn = (y, m) => [31, isJulianLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

// ─── Calendrier républicain (an I à an XIV : 22 septembre 1792 → 31 décembre 1805) ────
// Début de chaque année (1er vendémiaire), selon l'équinoxe d'automne d'époque.
const REP_START = {
  1: [1792, 9, 22], 2: [1793, 9, 22], 3: [1794, 9, 22], 4: [1795, 9, 23], 5: [1796, 9, 22], 6: [1797, 9, 22], 7: [1798, 9, 22],
  8: [1799, 9, 23], 9: [1800, 9, 23], 10: [1801, 9, 23], 11: [1802, 9, 23], 12: [1803, 9, 24], 13: [1804, 9, 23], 14: [1805, 9, 23],
};
const REP_MAX_YEAR = 14;
const repStart = (year) => gregorianToJdn(...REP_START[year]);
/** Nombre de jours de l'an (365 ou 366) ; l'an XIV s'arrête au 10 nivôse (31 décembre 1805). */
const repYearDays = (year) => (year === 14 ? 100 + 10 : repStart(year + 1) - repStart(year));
const REP_MONTHS = ['vendémiaire', 'brumaire', 'frimaire', 'nivôse', 'pluviôse', 'ventôse', 'germinal', 'floréal', 'prairial', 'messidor', 'thermidor', 'fructidor', 'jour complémentaire'];

/** m : 1 à 12, ou 13 pour les jours complémentaires (sans-culottides). Renvoie null si la date n'a pas existé. */
function republicanToJdn(year, month, day) {
  if (!Number.isInteger(year) || year < 1 || year > REP_MAX_YEAR) return null;
  if (!Number.isInteger(month) || month < 1 || month > 13 || !Number.isInteger(day) || day < 1) return null;
  const complementary = year === 14 ? 0 : repYearDays(year) - 360;
  if (month === 13 ? day > complementary : day > 30) return null;
  const jdn = repStart(year) + (month - 1) * 30 + (day - 1);
  if (year === 14 && jdn > gregorianToJdn(1805, 12, 31)) return null;
  return jdn;
}
function jdnToRepublican(jdn) {
  if (jdn < repStart(1) || jdn > gregorianToJdn(1805, 12, 31)) return null;
  let year = 1;
  while (year < REP_MAX_YEAR && jdn >= repStart(year + 1)) year++;
  const offset = jdn - repStart(year);
  return { y: year, m: floor(offset / 30) + 1, d: (offset % 30) + 1 };
}

// ─── Calendrier hébreu ───────────────────────────────────────────────────────
// Numérotation des mois : 1 nissan … 6 elloul, 7 tishri … 12 adar (adar I en année embolismique), 13 adar II.
const HEBREW_EPOCH = 347995.5;
const hebrewLeap = (y) => (y * 7 + 1) % 19 < 7;
const hebrewMonthsInYear = (y) => (hebrewLeap(y) ? 13 : 12);
function hebrewDelay1(y) {
  const months = floor((235 * y - 234) / 19), parts = 12084 + 13753 * months;
  let day = months * 29 + floor(parts / 25920);
  if ((3 * (day + 1)) % 7 < 3) day++;
  return day;
}
function hebrewDelay2(y) {
  const last = hebrewDelay1(y - 1), present = hebrewDelay1(y), next = hebrewDelay1(y + 1);
  if (next - present === 356) return 2;
  if (present - last === 382) return 1;
  return 0;
}
const hebrewNewYear = (y) => HEBREW_EPOCH + hebrewDelay1(y) + hebrewDelay2(y) + 1;
const hebrewYearDays = (y) => hebrewNewYear(y + 1) - hebrewNewYear(y);
function hebrewMonthDays(y, m) {
  if (m === 2 || m === 4 || m === 6 || m === 10 || m === 13) return 29;
  if (m === 12 && !hebrewLeap(y)) return 29;
  if (m === 8 && hebrewYearDays(y) % 10 !== 5) return 29;
  if (m === 9 && hebrewYearDays(y) % 10 === 3) return 29;
  return 30;
}
const HEBREW_MONTHS = ['nissan', 'iyar', 'sivan', 'tamouz', 'av', 'elloul', 'tishri', 'hechvan', 'kislev', 'tevet', 'chevat', 'adar', 'adar II'];
function hebrewMonthName(y, m) { return m === 12 && hebrewLeap(y) ? 'adar I' : HEBREW_MONTHS[m - 1]; }

function hebrewToJdn(y, m, d) {
  if (!Number.isInteger(y) || y < 3000 || y > 9999 || !Number.isInteger(m) || m < 1 || m > hebrewMonthsInYear(y) || !Number.isInteger(d) || d < 1 || d > hebrewMonthDays(y, m)) return null;
  let jd = hebrewNewYear(y) + d;           // jour julien (minuit) : début d'année, plus le quantième, avant les mois écoulés
  const last = hebrewMonthsInYear(y);
  if (m < 7) {
    for (let k = 7; k <= last; k++) jd += hebrewMonthDays(y, k);
    for (let k = 1; k < m; k++) jd += hebrewMonthDays(y, k);
  } else for (let k = 7; k < m; k++) jd += hebrewMonthDays(y, k);
  return floor(jd + 0.5);
}
function jdnToHebrew(jdn) {
  let year = floor(((jdn - 347997) * 98496) / 35975351) + 1;
  while (hebrewToJdn(year + 1, 7, 1) <= jdn) year++;
  while (hebrewToJdn(year, 7, 1) > jdn) year--;
  let m = jdn < hebrewToJdn(year, 1, 1) ? 7 : 1;
  while (jdn > hebrewToJdn(year, m, hebrewMonthDays(year, m))) m++;
  return { y: year, m, d: jdn - hebrewToJdn(year, m, 1) + 1 };
}

module.exports = {
  gregorianToJdn, jdnToGregorian, julianToJdn, jdnToJulian, gregorianDaysIn, julianDaysIn, isGregorianLeap,
  republicanToJdn, jdnToRepublican, REP_MONTHS, REP_MAX_YEAR,
  hebrewToJdn, jdnToHebrew, HEBREW_MONTHS, hebrewMonthName, hebrewMonthsInYear, hebrewMonthDays, hebrewLeap,
};
