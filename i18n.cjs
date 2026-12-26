// Langue de l'application. Le français écrit dans le code sert de clé ; locales/en.json contient l'anglais.
//   tr('Annuler')                          → « Cancel »
//   tr('{0} photo{1}', n, n > 1 ? 's' : '') → dans la traduction, « {0|photo|photos} » choisit le singulier ou le pluriel selon {0}
//   tr('Annuler##défaire')                 → « ##… » distingue deux sens d'un même mot français ; jamais affiché
// La langue est fixée au démarrage (electron.cjs, avant tout autre module) ; en changer relance l'application.
// Même règle côté interface : src/lib/i18n.ts.
let lang = 'fr';
let dict = {};

const LANGS = ['fr', 'en'];
const setLang = (l) => { lang = LANGS.includes(l) ? l : 'fr'; dict = lang === 'en' ? require('./locales/en.json') : {}; return lang; };
const getLang = () => lang;
const locale = () => (lang === 'en' ? 'en-GB' : 'fr-FR');

/** Choix enregistré, sinon langue de l'ordinateur : français si elle est française, anglais sinon. */
function pickLang(saved, system) {
  if (LANGS.includes(saved)) return saved;
  return !system || /^fr\b/i.test(system) ? 'fr' : 'en';
}

const isOne = (v) => v === '' || Number(String(v).replace(/[\s\u202f\u00a0,]/g, '')) === 1;
const fill = (s, args) => s.replace(/\{(\d+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (m, i, one, many) => {
  if (!(i in args)) return m;
  const v = args[i];
  if (many !== undefined) return isOne(v) ? one : many;
  return v === null || v === undefined || v === false || v === true ? '' : String(v);
});
const tr = (fr, ...args) => { const s = dict[fr] ?? fr.split('##')[0]; return args.length ? fill(s, args) : s; };

module.exports = { tr, setLang, getLang, locale, pickLang, fill };
