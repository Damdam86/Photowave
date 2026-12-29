// Dates généalogiques "floues" : exactes, partielles, approximatives, intervalles, saisons.
// On conserve toujours le texte saisi (aucune perte) et on calcule un intervalle
// [from, to] au format entier AAAAMMJJ pour trier et filtrer.
//
//   parseDate("12 juin 1987")        -> { kind:'exact',   from:19870612, to:19870612 }
//   parseDate("vers 1950")           -> { kind:'about',   from:19500101, to:19501231 }
//   parseDate("entre 1940 et 1945")  -> { kind:'between', from:19400101, to:19451231 }
//   parseDate("avant 1900")          -> { kind:'before',  from:null,     to:18991231 }
//   parseDate("été 1987")            -> { kind:'season',  from:19870601, to:19870831 }
//   parseDate("1850 ?"), ("± 1850")  -> comme « vers 1850 »
//   parseDate("1850 ou 1851")        -> comme « entre 1850 et 1851 »
//   parseDate("n'importe quoi")      -> { kind:'text',    from:null,     to:null }

const { tr, getLang } = require('./i18n.cjs');
const CAL = require('./calendars.cjs');

const MONTHS = {
  janvier: 1, jan: 1, janv: 1, january: 1,
  fevrier: 2, fev: 2, febr: 2, feb: 2, february: 2,
  mars: 3, mar: 3, march: 3,
  avril: 4, avr: 4, apr: 4, april: 4,
  mai: 5, may: 5,
  juin: 6, jun: 6, june: 6,
  juillet: 7, juil: 7, jul: 7, july: 7,
  aout: 8, aug: 8, august: 8,
  septembre: 9, sept: 9, sep: 9, september: 9,
  octobre: 10, oct: 10, october: 10,
  novembre: 11, nov: 11, november: 11,
  decembre: 12, dec: 12, december: 12,
};
const SEASONS = {
  printemps: [3, 5], ete: [6, 8], automne: [9, 11], hiver: [12, 2], spring: [3, 5], summer: [6, 8], autumn: [9, 11], fall: [9, 11], winter: [12, 2],
};

const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const pad = (n, w = 2) => String(n).padStart(w, '0');
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const num = (y, m, d) => Number(`${pad(y, 4)}${pad(m)}${pad(d)}`);
const validYear = (y) => Number.isInteger(y) && y >= 1 && y <= 2999;

/** Parse un jour/mois/année précis ou partiel. Renvoie {from,to,kind} ou null. */
function parseSingle(raw) {
  const cal = parseCalendarSingle(strip(raw).replace(/\s+/g, ' '));
  if (cal) return cal;
  if (calendarHint === 'julien') return null;
  return parseGregorianSingle(raw);
}

function parseGregorianSingle(raw) {
  const s = strip(raw).replace(/\s+/g, ' ').replace(/^le /, '').replace(/1er\b/, '1');
  let m;
  // AAAA
  if ((m = s.match(/^(\d{1,4})$/))) {
    const y = +m[1];
    return validYear(y) ? { kind: 'year', from: num(y, 1, 1), to: num(y, 12, 31) } : null;
  }
  // JJMMAAAA tapé d'une traite (12061930 → 12 juin 1930)
  if ((m = s.match(/^(\d{2})(\d{2})(\d{4})$/))) return build(+m[3], +m[2], +m[1]);
  // AAAA-MM  /  AAAA-MM-JJ
  if ((m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) return build(+m[1], +m[2], m[3] ? +m[3] : null);
  // JJ/MM/AAAA, JJ-MM-AAAA, JJ.MM.AAAA  /  MM/AAAA
  if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/))) return build(+m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[/.\-](\d{4})$/))) return build(+m[2], +m[1], null);
  // 12 juin 1987  /  juin 1987
  if ((m = s.match(/^(?:(\d{1,2}) )?([a-z]+)\.? (\d{4})$/)) && MONTHS[m[2]]) return build(+m[3], MONTHS[m[2]], m[1] ? +m[1] : null);
  // été 1987
  if ((m = s.match(/^([a-z]+) (\d{4})$/)) && SEASONS[m[1]]) {
    const [a, b] = SEASONS[m[1]], y = +m[2];
    if (!validYear(y)) return null;
    const endYear = b < a ? y + 1 : y; // hiver : déc. → fév. suivant
    return { kind: 'season', from: num(y, a, 1), to: num(endYear, b, daysIn(endYear, b)) };
  }
  return null;
}


// ─── Calendriers républicain, julien et hébreu ───────────────────────────────
// Les dates sont saisies telles qu'elles figurent sur l'acte (« 18 brumaire an VIII », « 4 mars 1500 julien »,
// « 15 nissan 5784 »), conservées telles quelles, et converties en grégorien pour le tri, les filtres et les âges.
const REP_NAMES = {
  vendemiaire: 1, vend: 1, brumaire: 2, brum: 2, frimaire: 3, frim: 3, nivose: 4, niv: 4, nivo: 4, pluviose: 5, pluv: 5,
  ventose: 6, vent: 6, germinal: 7, germ: 7, floreal: 8, flor: 8, prairial: 9, prai: 9, prair: 9, messidor: 10, mess: 10,
  thermidor: 11, therm: 11, ther: 11, fructidor: 12, fruct: 12, fruc: 12,
};
const REP_COMPLEMENTARY = '(?:jours? complementaires?|complementaires?|comp|sans-?culottides?)';
const HEB_NAMES = {
  nissan: 1, nisan: 1, nsn: 1, iyar: 2, iyyar: 2, iyr: 2, sivan: 3, svn: 3, tamouz: 4, tammouz: 4, tamuz: 4, tmz: 4, av: 5, ab: 5, aav: 5,
  elloul: 6, elul: 6, ell: 6, tishri: 7, tichri: 7, tishrei: 7, tishre: 7, tsh: 7, hechvan: 8, heshvan: 8, cheshvan: 8, marheshvan: 8, csh: 8,
  kislev: 9, kislew: 9, ksl: 9, tevet: 10, tebet: 10, tvt: 10, chevat: 11, shevat: 11, shvat: 11, shv: 11, adar: 12, adr: 12, ads: 13,
};
const ROMAN = { i: 1, v: 5, x: 10, l: 50 };
function romanToInt(t) {
  if (/^\d{1,2}$/.test(t)) return Number(t);
  if (!/^[ivxl]+$/.test(t)) return null;
  let n = 0;
  for (let i = 0; i < t.length; i++) { const a = ROMAN[t[i]], b = ROMAN[t[i + 1]] || 0; n += a < b ? -a : a; }
  return n >= 1 && n <= 99 ? n : null;
}
const intToRoman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV'][n] || String(n);
const fromJdn = (j) => { const g = CAL.jdnToGregorian(j); return num(g.y, g.m, g.d); };
const dayNum = (day) => (day === '1er' ? 1 : Number(day));

// Calendrier annoncé pour toute la date (« julien », « hébreu », séquence d'échappement GEDCOM) ; positionné par parseDate.
let calendarHint = null;

function calPart(name, kind, y, m, d, first, last) {
  const label = name === 'republicain' ? ((m === 13 ? `${d} jour complémentaire` : `${d ? d + ' ' : ''}${m ? CAL.REP_MONTHS[m - 1] + ' ' : ''}`) + `an ${intToRoman(y)}`).trim()
    : name === 'hebreu' ? `${d ? d + ' ' : ''}${m ? CAL.hebrewMonthName(y, m) + ' ' : ''}${y}`.trim()
    : null;
  return { kind, from: fromJdn(first), to: fromJdn(last), cal: { name, y, m: m || null, d: d || null }, label };
}

function parseRepublican(s) {
  let m;
  const year = (t) => { const y = romanToInt(t); return y && y >= 1 && y <= CAL.REP_MAX_YEAR ? y : null; };
  if ((m = s.match(new RegExp(`^(\\d{1,2}|1er) ${REP_COMPLEMENTARY}\\.? (?:de l ?)?(?:l ?)?(?:an )?([ivxl]+|\\d{1,2})$`)))) {
    const y = year(m[2]), d = dayNum(m[1]), j = y && CAL.republicanToJdn(y, 13, d);
    return j ? calPart('republicain', 'exact', y, 13, d, j, j) : null;
  }
  if ((m = s.match(/^(?:(\d{1,2}|1er) )?([a-z]+)\.? (?:l ?)?(?:an )?([ivxl]+|\d{1,2})$/)) && REP_NAMES[m[2]]) {
    const y = year(m[3]), mo = REP_NAMES[m[2]];
    if (!y) return null;
    if (m[1]) { const d = dayNum(m[1]), j = CAL.republicanToJdn(y, mo, d); return j ? calPart('republicain', 'exact', y, mo, d, j, j) : null; }
    return calPart('republicain', 'month', y, mo, null, CAL.republicanToJdn(y, mo, 1), CAL.republicanToJdn(y, mo, 30));
  }
  if ((m = s.match(/^(?:l ?)?an ([ivxl]+|\d{1,2})$/))) {
    const y = year(m[1]);
    if (!y) return null;
    const last = CAL.republicanToJdn(y, 13, y === 14 ? 1 : (y % 4 === 3 ? 6 : 5)) ?? CAL.republicanToJdn(y, 13, 5);
    return calPart('republicain', 'year', y, null, null, CAL.republicanToJdn(y, 1, 1), last ?? CAL.republicanToJdn(y, 12, 30));
  }
  return null;
}

function parseHebrew(s) {
  const m = s.match(/^(?:(\d{1,2}) )?([a-z]+)(?: ?(ii|2|b|i|1|a))?(?: ?) (\d{4})$/) || s.match(/^(?:(\d{1,2}) )?([a-z]+)()\s*(\d{4})$/);
  if (m && HEB_NAMES[m[2]]) {
    const y = Number(m[4]);
    let mo = HEB_NAMES[m[2]];
    if (m[2] === 'adar' && /^(ii|2|b)$/.test(m[3] || '')) mo = 13;
    const first = CAL.hebrewToJdn(y, mo, 1);
    if (!first) return null;
    if (m[1]) { const d = Number(m[1]), j = CAL.hebrewToJdn(y, mo, d); return j ? calPart('hebreu', 'exact', y, mo, d, j, j) : null; }
    return calPart('hebreu', 'month', y, mo, null, first, CAL.hebrewToJdn(y, mo, CAL.hebrewMonthDays(y, mo)));
  }
  if (calendarHint === 'hebreu' && (m = s.match(/^(\d{4})$/))) {
    const y = Number(m[1]), a = CAL.hebrewToJdn(y, 7, 1), b = CAL.hebrewToJdn(y + 1, 7, 1);
    return a && b ? calPart('hebreu', 'year', y, null, null, a, b - 1) : null;
  }
  return null;
}

function parseJulian(s) {
  // Même écritures que le grégorien (« 4 mars 1500 », « 04/03/1500 », « mars 1500 », « 1500 »), mais lues dans le calendrier julien.
  let m, y, mo = 0, d = 0;
  if ((m = s.match(/^(\d{1,4})$/))) y = Number(m[1]);
  else if ((m = s.match(/^(?:(\d{1,2}|1er) )?([a-z]+)\.? (\d{1,4})$/)) && MONTHS[m[2]]) { y = Number(m[3]); mo = MONTHS[m[2]]; d = m[1] ? dayNum(m[1]) : 0; }
  else if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{1,4})$/))) { d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]); }
  else if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,4})$/))) { mo = Number(m[1]); y = Number(m[2]); }
  else return null;
  if (!validYear(y) || mo < 0 || mo > 12 || (mo === 0 && d) || (d && (d < 1 || d > CAL.julianDaysIn(y, mo)))) return null;
  const kind = d ? 'exact' : mo ? 'month' : 'year';
  const firstJ = CAL.julianToJdn(y, mo || 1, d || 1);
  const lastJ = CAL.julianToJdn(y, mo || 12, d || (mo ? CAL.julianDaysIn(y, mo) : 31));
  const label = `${d ? d + ' ' : ''}${mo ? MOIS_LABEL[mo - 1] + ' ' : ''}${y} (julien)`;
  return { kind, from: fromJdn(firstJ), to: fromJdn(lastJ), cal: { name: 'julien', y, m: mo || null, d: d || null }, label };
}
const MOIS_LABEL = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function parseCalendarSingle(s) {
  if (calendarHint === 'julien') return parseJulian(s);
  return parseRepublican(s) || parseHebrew(s);
}

function build(y, mo, d) {
  if (!validYear(y) || mo < 1 || mo > 12) return null;
  if (d === null) return { kind: 'month', from: num(y, mo, 1), to: num(y, mo, daysIn(y, mo)) };
  if (d < 1 || d > daysIn(y, mo)) return null;
  return { kind: 'exact', from: num(y, mo, d), to: num(y, mo, d) };
}

function parseDate(input) {
  const text = input == null ? '' : String(input).trim();
  const empty = { text, kind: text ? 'text' : 'none', from: null, to: null };
  if (!text) return empty;
  let s = strip(text).replace(/\s+/g, ' ');
  // Calendrier annoncé : mot « julien » / « hébreu », ou séquence d'échappement GEDCOM (@#DJULIAN@, @#DHEBREW@, @#DFRENCH R@).
  let hint = null;
  s = s.replace(/@#d(julian|hebrew|french r|gregorian)@ ?/g, (_, c) => { hint = c === 'julian' ? 'julien' : c === 'hebrew' ? 'hebreu' : null; return ''; });
  s = s.replace(/\(?\b(julien|julian|hebreu|hebrew|gregorien|gregorian)\b\)?/g, (_, c) => { hint = /^jul/.test(c) ? 'julien' : /^heb/.test(c) ? 'hebreu' : null; return ' '; }).replace(/\s+/g, ' ').trim();
  s = s.replace(/\bfrench[_ ]r\b ?/g, '');   // GEDCOM 7 : « FRENCH_R 18 BRUM 8 »
  calendarHint = hint;
  try { return parseDateInner(text, s, empty); } finally { calendarHint = null; }
}

/** « 12 ou 13 mai 1850 », « mai ou juin 1850 », « 1850 ou 51 » : ce qui manque d'un côté est repris de l'autre. */
function completePair(a, b) {
  let m;
  if (/^(\d{1,2}|1er)$/.test(a) && (m = b.match(/^\d{1,2} (\D.+)$/))) return [`${a} ${m[1]}`, b];
  if (/^\d{4}$/.test(a) && /^\d{2}$/.test(b)) return [a, a.slice(0, 2) + b];
  if ((m = b.match(/ (\d{4})$/)) && !/\d{3,4}$/.test(a)) return [`${a} ${m[1]}`, b];
  return [a, b];
}

function parseDateInner(text, s, empty) {
  let m;

  // Doute écrit à la main : « 1850 ? », « 1850 (?) », « ? 1850 ». Une date précise devient approximative, le reste garde son sens.
  if (s.includes('?')) {
    const bare = s.replace(/\(\s*\?+\s*\)|\?+/g, ' ').replace(/\s+/g, ' ').trim();
    const p = bare && /^\(?\?|\?\)?$/.test(s) ? parseDateInner(text, bare, empty) : empty;
    return p.parts && ['exact', 'month', 'year', 'season'].includes(p.kind) ? { ...p, kind: 'about' } : p;
  }
  // Hésitation entre deux dates : « 1850 ou 1851 »
  if ((m = s.match(/^(.+?) (?:ou|or) (.+)$/))) {
    const [x, y] = completePair(m[1].replace(/^le /, ''), m[2].replace(/^le /, '')), a = parseSingle(x), b = parseSingle(y);
    return a && b ? withCalendar({ text, kind: 'between', from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), parts: a.from <= b.from ? [a, b] : [b, a] }) : empty;
  }

  // Intervalle : "entre X et Y" / "BET X AND Y" / "de X à Y"
  if ((m = s.match(/^(?:entre|between|bet|de|from) (.+?) (?:et|and|a|to) (.+)$/))) {
    const a = parseSingle(m[1]), b = parseSingle(m[2]);
    if (a && b) return withCalendar({ text, kind: 'between', from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), parts: [a, b] });
    return empty;
  }
  // Avant / après
  if ((m = s.match(/^(?:avant|before|bef|<) ?(.+)$/))) {
    const a = parseSingle(m[1]);
    return a ? withCalendar({ text, kind: 'before', from: null, to: dayBefore(a.from), parts: [a] }) : empty;
  }
  if ((m = s.match(/^(?:apres|after|aft|>) ?(.+)$/))) {
    const a = parseSingle(m[1]);
    return a ? withCalendar({ text, kind: 'after', from: dayAfter(a.to), to: null, parts: [a] }) : empty;
  }
  // Approximatif
  if ((m = s.match(/^(?:vers|environ|env\.?|circa|ca\.?|c\.|abt\.?|about|~|±|\+ ?\/? ?-) ?(.+)$/))) {
    const a = parseSingle(m[1]);
    return a ? withCalendar({ text, kind: 'about', from: a.from, to: a.to, parts: [a] }) : empty;
  }
  const one = parseSingle(s);
  return one ? withCalendar({ text, kind: one.kind, from: one.from, to: one.to, parts: [one] }) : empty;
}

function withCalendar(result) {
  const part = (result.parts || []).find((p) => p.cal);
  if (part) result.calendar = part.cal.name;
  return result;
}

function dayBefore(n) {
  const y = Math.floor(n / 10000), mo = Math.floor(n / 100) % 100, d = n % 100;
  const t = new Date(Date.UTC(y, mo - 1, d - 1));
  return num(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
function dayAfter(n) {
  const y = Math.floor(n / 10000), mo = Math.floor(n / 100) % 100, d = n % 100;
  const t = new Date(Date.UTC(y, mo - 1, d + 1));
  return num(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Année "représentative" (début de l'intervalle, sinon fin) ou null. */
function yearOf(parsedOrText) {
  const p = typeof parsedOrText === 'string' ? parseDate(parsedOrText) : parsedOrText;
  const n = p && (p.from ?? p.to);
  return n ? Math.floor(n / 10000) : null;
}

const GED_REP = ['VEND', 'BRUM', 'FRIM', 'NIVO', 'PLUV', 'VENT', 'GERM', 'FLOR', 'PRAI', 'MESS', 'THER', 'FRUC', 'COMP'];
const GED_HEB = ['NSN', 'IYR', 'SVN', 'TMZ', 'AAV', 'ELL', 'TSH', 'CSH', 'KSL', 'TVT', 'SHV', 'ADR', 'ADS'];

/**
 * Date au format GEDCOM (12 JUN 1987, ABT 1950, BET 1940 AND 1945…) ou null si non interprétable.
 * Les dates républicaines, juliennes et hébraïques gardent leur calendrier : « @#DFRENCH R@ 18 BRUM 8 » (GEDCOM 5.5.1)
 * ou « FRENCH_R 18 BRUM 8 » (GEDCOM 7, option { version: 7 }).
 */
function toGedcom(input, { version = 5 } = {}) {
  const p = typeof input === 'string' ? parseDate(input) : input;
  if (!p || !p.parts) return null;
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const day = (n) => ({ y: Math.floor(n / 10000), m: Math.floor(n / 100) % 100, d: n % 100 });
  const calendarPart = (part) => {
    const { name, y, m, d } = part.cal;
    const esc = version >= 7 ? { republicain: 'FRENCH_R ', julien: 'JULIAN ', hebreu: 'HEBREW ' }[name] : { republicain: '@#DFRENCH R@ ', julien: '@#DJULIAN@ ', hebreu: '@#DHEBREW@ ' }[name];
    const mon = name === 'republicain' ? GED_REP[(m || 1) - 1] : name === 'hebreu' ? GED_HEB[(m || 1) - 1] : MON[(m || 1) - 1];
    return esc + [d, m ? mon : null, y].filter((v) => v != null).join(' ');
  };
  const one = (part) => {
    if (part.cal) return calendarPart(part);
    const f = day(part.from);
    if (part.kind === 'exact') return `${f.d} ${MON[f.m - 1]} ${f.y}`;
    if (part.kind === 'month') return `${MON[f.m - 1]} ${f.y}`;
    if (part.kind === 'year') return String(f.y);
    const t = day(part.to); // saison
    return `BET ${f.d} ${MON[f.m - 1]} ${f.y} AND ${t.d} ${MON[t.m - 1]} ${t.y}`;
  };
  const [a, b] = p.parts;
  switch (p.kind) {
    case 'about': return a.kind === 'season' ? one(a) : `ABT ${one(a)}`;
    case 'before': return `BEF ${one(a)}`;
    case 'after': return `AFT ${one(a)}`;
    case 'between': return `BET ${one(a)} AND ${one(b)}`;
    default: return one(a);
  }
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mois = (m) => (getLang() === 'en' ? MOIS_EN : MOIS)[m - 1];
const jour = (d) => (d === 1 && getLang() !== 'en' ? '1er' : String(d));
const enToutesLettres = (y, m, d) => `${jour(d)} ${mois(m)} ${y}`;
/**
 * Date lisible dans la langue de l'application ("12 juin 1987", "vers 1950" / "12 June 1987", "about 1950"), ou null si non interprétable.
 * Les deux écritures sont relues par parseDate : changer de langue ne casse jamais une date enregistrée.
 */
function toText(input) {
  const p = typeof input === 'string' ? parseDate(input) : input;
  if (!p || !p.parts) return null;
  const day = (n) => ({ y: Math.floor(n / 10000), m: Math.floor(n / 100) % 100, d: n % 100 });
  const one = (part) => {
    if (part.cal) return part.label;
    const f = day(part.from);
    if (part.kind === 'exact') return enToutesLettres(f.y, f.m, f.d);
    if (part.kind === 'month') return `${mois(f.m)} ${f.y}`;
    if (part.kind === 'year') return String(f.y);
    const t = day(part.to); // saison
    return tr("entre le {0} et le {1}", `${f.d} ${mois(f.m)} ${f.y}`, `${t.d} ${mois(t.m)} ${t.y}`);
  };
  const [a, b] = p.parts;
  switch (p.kind) {
    case 'about': return a.kind === 'season' ? one(a) : tr("vers {0}", one(a));
    case 'before': return tr("avant {0}", one(a));
    case 'after': return tr("après {0}", one(a));
    case 'between': return tr("entre {0} et {1}", one(a), one(b));
    default: return one(a);
  }
}

const dayText = (n) => enToutesLettres(Math.floor(n / 10000), Math.floor(n / 100) % 100, n % 100);

/** Pour l'interface : calendrier d'une date saisie et son équivalent grégorien (« = 9 novembre 1799 »), ou null. */
function describeDate(input) {
  const p = typeof input === 'string' ? parseDate(input) : input;
  if (!p || !p.calendar || p.from == null || p.to == null) return null;
  const gregorian = p.from === p.to ? dayText(p.from) : tr("du {0} au {1}", dayText(p.from), dayText(p.to));
  return { calendar: p.calendar, gregorian };
}

const HEB_LABEL = ['nissan', 'iyar', 'sivan', 'tamouz', 'av', 'elloul', 'tishri', 'hechvan', 'kislev', 'tevet', 'chevat', 'adar', 'adar II'];
/**
 * Convertisseur : une date dans un calendrier → la même dans les quatre.
 * @param {{cal:'gregorien'|'julien'|'republicain'|'hebreu', y:number, m:number, d:number}} input
 */
function convertDate({ cal, y, m, d }) {
  let jdn = null;
  if (cal === 'gregorien') jdn = m >= 1 && m <= 12 && d >= 1 && d <= CAL.gregorianDaysIn(y, m) && validYear(y) ? CAL.gregorianToJdn(y, m, d) : null;
  else if (cal === 'julien') jdn = m >= 1 && m <= 12 && d >= 1 && d <= CAL.julianDaysIn(y, m) && validYear(y) ? CAL.julianToJdn(y, m, d) : null;
  else if (cal === 'republicain') jdn = CAL.republicanToJdn(y, m, d);
  else if (cal === 'hebreu') jdn = CAL.hebrewToJdn(y, m, d);
  if (jdn == null) return { ok: false, error: tr("Cette date n'existe pas dans ce calendrier.") };
  const g = CAL.jdnToGregorian(jdn), j = CAL.jdnToJulian(jdn), r = CAL.jdnToRepublican(jdn), h = CAL.jdnToHebrew(jdn);
  return {
    ok: true,
    gregorien: { y: g.y, m: g.m, d: g.d, text: enToutesLettres(g.y, g.m, g.d) },
    julien: { y: j.y, m: j.m, d: j.d, text: enToutesLettres(j.y, j.m, j.d) },
    republicain: r ? { y: r.y, m: r.m, d: r.d, text: `${r.d === 1 ? '1er' : r.d} ${CAL.REP_MONTHS[r.m - 1]} an ${intToRoman(r.y)}` } : null,
    hebreu: { y: h.y, m: h.m, d: h.d, text: `${h.d} ${CAL.hebrewMonthName(h.y, h.m)} ${h.y}` },
  };
}

module.exports = { parseDate, yearOf, toGedcom, toText, describeDate, convertDate };
