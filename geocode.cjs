// Recherche des coordonnées d'un lieu auprès d'OpenStreetMap (Nominatim). Seul le NOM du lieu est envoyé (jamais un nom de personne),
// uniquement quand l'utilisateur le demande, une requête par seconde (règle d'usage du service), et rien n'est enregistré sans validation.

const { tr } = require('./i18n.cjs');
const HOST = 'https://nominatim.openstreetmap.org/search';
const MAX_PLACES = 60;

function createGeocoder({ fetchImpl = (...a) => globalThis.fetch(...a), userAgent, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), minDelayMs = 1100 } = {}) {
  if (!userAgent) throw new Error(tr("User-Agent requis"));
  async function lookupOne(name) {
    const q = String(name || '').trim().slice(0, 200);
    if (!q) return null;
    const url = `${HOST}?format=jsonv2&limit=1&accept-language=fr&q=${encodeURIComponent(q)}`;
    const res = await fetchImpl(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' } });
    if (!res.ok) throw new Error(tr("OpenStreetMap a répondu {0}", res.status));
    const rows = await res.json();
    const r = Array.isArray(rows) ? rows[0] : null;
    const lat = r ? Number(r.lat) : NaN, lon = r ? Number(r.lon) : NaN;
    if (!r || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon, found: String(r.display_name || '').slice(0, 200) };
  }
  /** @param places [{ id, name }] — au plus 60. Retourne des PROPOSITIONS ; onProgress(done, total) à chaque lieu. */
  async function lookup(places, { onProgress, isCancelled = () => false } = {}) {
    const list = (Array.isArray(places) ? places : []).slice(0, MAX_PLACES);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      if (isCancelled()) break;
      if (i > 0) await sleep(minDelayMs);
      const p = list[i];
      try { const hit = await lookupOne(p.name); out.push({ id: p.id, name: p.name, ...(hit || {}), notFound: !hit }); }
      catch (err) { out.push({ id: p.id, name: p.name, notFound: true, error: err.message }); if (/429|403/.test(err.message)) break; }
      if (onProgress) onProgress(i + 1, list.length);
    }
    return out;
  }
  return { lookup, lookupOne };
}

module.exports = { createGeocoder, MAX_PLACES };
