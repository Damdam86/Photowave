// Client d'IA « apportez votre clé » : un seul point d'appel pour toutes les fonctions. Il impose les garde-fous :
// désactivé tant que l'utilisateur n'a pas choisi un fournisseur et saisi sa clé, adresse du fournisseur vérifiée (la clé ne part
// jamais ailleurs), plafond d'appels par session, délai maximal, taille bornée, aucune clé dans les erreurs ni les journaux.
const { tr } = require('../i18n.cjs');
const { PROVIDERS, buildRequest, parseResponse, providerError } = require('./providers.cjs');

const TIMEOUT_MS = 120_000;
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const DEFAULT_CAP = 20;

class AiError extends Error {
  constructor(message, code = 'ai') { super(message); this.code = code; }
}

/**
 * @param deps { fetchImpl, getConfig(): { provider, model, cap }, getKey(provider): string|null }
 */
function createAiClient({ fetchImpl = (...a) => globalThis.fetch(...a), getConfig, getKey }) {
  const usage = { calls: 0, input: 0, output: 0 };

  /** @returns { text, usage, truncated } */
  async function complete({ system, user, images = [], json = true, maxTokens = 4096 }) {
    const cfg = getConfig();
    const provider = cfg && cfg.provider;
    if (!provider || !PROVIDERS[provider]) throw new AiError(tr("Aucun fournisseur d'IA n'est choisi (Préférences › Intelligence artificielle)."), 'not_configured');
    const apiKey = getKey(provider);
    if (!apiKey) throw new AiError(tr("Aucune clé enregistrée pour ce fournisseur."), 'no_key');
    const cap = Number.isInteger(cfg.cap) ? cfg.cap : DEFAULT_CAP;
    if (usage.calls >= cap) throw new AiError(tr("Plafond de {0} appels atteint pour cette session (réglable dans les Préférences).", cap), 'cap');

    const model = cfg.model || PROVIDERS[provider].defaultModel;
    const req = buildRequest(provider, { apiKey, model, system, user, images, json, maxTokens });
    const url = new URL(req.url);
    if (url.protocol !== 'https:' || url.hostname !== PROVIDERS[provider].host) throw new AiError(tr("Adresse du fournisseur non autorisée"), 'bad_url');
    const body = JSON.stringify(req.body);
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new AiError(tr("La demande est trop volumineuse (image trop grande)."), 'too_large');

    usage.calls++;                                            // compté dès l'envoi : un appel qui échoue peut tout de même être facturé
    let res;
    try {
      res = await fetchImpl(req.url, { method: 'POST', headers: req.headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new AiError(err && err.name === 'TimeoutError' ? tr("Le fournisseur n’a pas répondu à temps.") : tr("Connexion impossible au fournisseur (vérifiez Internet)."), 'network');
    }
    let data = null;
    try { data = await res.json(); } catch (_) { /* réponse non JSON */ }
    if (!res.ok) { const e = providerError(res.status, data); throw new AiError(e.message, e.code); }
    let parsed;
    try { parsed = parseResponse(provider, data); } catch (err) { throw new AiError(err.message, 'bad_response'); }
    usage.input += parsed.usage.input; usage.output += parsed.usage.output;
    return parsed;
  }

  return { complete, usage: () => ({ ...usage }), resetUsage: () => { usage.calls = 0; usage.input = 0; usage.output = 0; } };
}

module.exports = { createAiClient, AiError, DEFAULT_CAP };
