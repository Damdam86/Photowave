// Liens de recherche : ouvrir, dans le navigateur, la recherche d'une personne sur les grandes bases généalogiques.
// Rien n'est envoyé par PhotoWave : c'est le navigateur de la personne qui ouvre le site, après son clic.
// Les adresses de recherche dépendent de chaque site et peuvent changer ; elles sont réunies ici pour être corrigées au même endroit.

const { tr } = require('./i18n.cjs');
const enc = encodeURIComponent;

const SITES = [
  { id: 'geneanet', label: tr("Geneanet"), group: tr("Bases de généalogie"), host: 'www.geneanet.org',
    url: ({ given, surname }) => `https://www.geneanet.org/fonds/individus/?go=1&nom=${enc(surname)}&prenom=${enc(given)}&size=10` },
  { id: 'familysearch', label: tr("FamilySearch"), group: tr("Bases de généalogie"), host: 'www.familysearch.org',
    url: ({ given, surname, birthYear }) => `https://www.familysearch.org/search/record/results?q.givenName=${enc(given)}&q.surname=${enc(surname)}${birthYear ? `&q.birthLikeDate.from=${birthYear}&q.birthLikeDate.to=${birthYear}` : ''}` },
  { id: 'myheritage', label: tr("MyHeritage"), group: tr("Bases de généalogie"), host: 'www.myheritage.fr',
    url: ({ given, surname }) => `https://www.myheritage.fr/research?formId=master&formMode=1&action=query&s=1&qname=Name+fn.${enc(given)}+ln.${enc(surname)}` },
  { id: 'ancestry', label: tr("Ancestry"), group: tr("Bases de généalogie"), host: 'www.ancestry.fr',
    url: ({ given, surname, birthYear }) => `https://www.ancestry.fr/search/?name=${enc(given)}_${enc(surname)}${birthYear ? `&birth=${birthYear}` : ''}` },
  { id: 'francearchives', label: tr("FranceArchives"), group: tr("Archives et bibliothèques"), host: 'francearchives.gouv.fr',
    url: ({ given, surname }) => `https://francearchives.gouv.fr/fr/search?q=${enc(`${given} ${surname}`.trim())}` },
  { id: 'gallica', label: tr("Gallica (BnF)"), group: tr("Archives et bibliothèques"), host: 'gallica.bnf.fr',
    url: ({ given, surname }) => `https://gallica.bnf.fr/services/engine/search/sru?operation=searchRetrieve&version=1.2&query=${enc(`(gallica all "${`${given} ${surname}`.trim().replace(/"/g, '')}")`)}` },
];
const ALLOWED_HOSTS = new Set(SITES.map((s) => s.host));

/** Liens de recherche d'une personne (prénom, nom, année de naissance) ; [] s'il n'y a ni prénom ni nom. */
function searchLinks({ given = '', surname = '', birthYear = null } = {}) {
  const g = String(given || '').trim().slice(0, 80), s = String(surname || '').trim().slice(0, 80);
  if (!g && !s) return [];
  const by = Number.isInteger(birthYear) && birthYear > 0 && birthYear < 3000 ? birthYear : null;
  return SITES.map((site) => ({ id: site.id, label: site.label, group: site.group, url: site.url({ given: g, surname: s, birthYear: by }) }));
}

/** Une adresse n'est ouverte que si elle est en HTTPS et appartient à l'un de ces sites. */
function isAllowedSearchUrl(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && ALLOWED_HOSTS.has(u.hostname); } catch (_) { return false; }
}

module.exports = { searchLinks, isAllowedSearchUrl, SITES };
