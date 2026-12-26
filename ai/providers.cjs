// Les quatre fournisseurs d'IA pris en charge, avec « apportez votre propre clé » : l'application appelle directement leur API,
// avec la clé de l'utilisateur ; rien ne passe par un serveur de PhotoWave. Chaque fournisseur a son format de requête et de réponse.
// Les noms de modèles ci-dessous ne sont que des propositions : ils évoluent vite, l'utilisateur peut saisir celui de son choix.

const { tr } = require('../i18n.cjs');
const PROVIDERS = {
  openai: {
    label: tr("OpenAI (ChatGPT)"), host: 'api.openai.com', defaultModel: 'gpt-4o',
    keyPage: 'https://platform.openai.com/api-keys', privacyPage: 'https://openai.com/policies/privacy-policy/',
  },
  anthropic: {
    label: tr("Anthropic (Claude)"), host: 'api.anthropic.com', defaultModel: 'claude-sonnet-5-5',
    keyPage: 'https://console.anthropic.com/settings/keys', privacyPage: 'https://www.anthropic.com/legal/privacy',
  },
  gemini: {
    label: tr("Google (Gemini)"), host: 'generativelanguage.googleapis.com', defaultModel: 'gemini-2.5-flash',
    keyPage: 'https://aistudio.google.com/apikey', privacyPage: 'https://ai.google.dev/gemini-api/terms',
  },
  mistral: {
    label: tr("Mistral AI"), host: 'api.mistral.ai', defaultModel: 'mistral-medium-latest',
    keyPage: 'https://console.mistral.ai/api-keys', privacyPage: 'https://mistral.ai/terms/#privacy-policy',
  },
};

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\-/]{0,79}$/;
const MIME_OK = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/**
 * @param opts { apiKey, model, system, user, images: [{ mime, data(base64) }], json: boolean, maxTokens }
 * @returns { url, headers, body }  (le corps est un objet : l'appelant le sérialise)
 */
function buildRequest(provider, { apiKey, model, system, user, images = [], json = true, maxTokens = 4096 }) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(tr("Fournisseur inconnu"));
  if (!MODEL_RE.test(model || '')) throw new Error(tr("Nom de modèle invalide"));
  for (const i of images) if (!MIME_OK.has(i.mime) || typeof i.data !== 'string') throw new Error(tr("Type d'image non pris en charge"));

  if (provider === 'openai' || provider === 'mistral') {
    const dataUrl = (i) => `data:${i.mime};base64,${i.data}`;
    const content = [{ type: 'text', text: user }, ...images.map((i) => (provider === 'openai'
      ? { type: 'image_url', image_url: { url: dataUrl(i), detail: 'high' } }
      : { type: 'image_url', image_url: dataUrl(i) }))];
    return {
      url: provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://api.mistral.ai/v1/chat/completions',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: {
        model, messages: [{ role: 'system', content: system }, { role: 'user', content }],
        ...(provider === 'openai' ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      },
    };
  }
  if (provider === 'anthropic') {
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: {
        model, max_tokens: maxTokens, system,
        messages: [{ role: 'user', content: [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: user }] }],
      },
    };
  }
  // gemini
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }, ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } }))] }],
      generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
    },
  };
}

/** @returns { text, usage: { input, output }, truncated } ; lève une erreur lisible si la réponse est vide ou refusée. */
function parseResponse(provider, data) {
  if (!data || typeof data !== 'object') throw new Error(tr("Réponse illisible du fournisseur"));
  if (provider === 'openai' || provider === 'mistral') {
    const c = data.choices && data.choices[0];
    const text = c && c.message && (typeof c.message.content === 'string' ? c.message.content : Array.isArray(c.message.content) ? c.message.content.map((x) => x.text || '').join('') : '');
    if (!text) throw new Error(c && c.message && c.message.refusal ? tr("Le modèle a refusé de répondre") : tr("Réponse vide"));
    return { text, usage: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 }, truncated: c.finish_reason === 'length' };
  }
  if (provider === 'anthropic') {
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!text) throw new Error(data.stop_reason === 'refusal' ? tr("Le modèle a refusé de répondre") : tr("Réponse vide"));
    return { text, usage: { input: data.usage?.input_tokens ?? 0, output: data.usage?.output_tokens ?? 0 }, truncated: data.stop_reason === 'max_tokens' };
  }
  const cand = data.candidates && data.candidates[0];
  if (!cand) throw new Error(data.promptFeedback && data.promptFeedback.blockReason ? tr("Contenu refusé par le fournisseur") : tr("Réponse vide"));
  const text = ((cand.content && cand.content.parts) || []).map((x) => x.text || '').join('');
  if (!text) throw new Error(tr("Réponse vide"));
  return { text, usage: { input: data.usageMetadata?.promptTokenCount ?? 0, output: data.usageMetadata?.candidatesTokenCount ?? 0 }, truncated: cand.finishReason === 'MAX_TOKENS' };
}

/** Message d'erreur du fournisseur, borné, sans jamais répéter la clé. */
function providerError(status, data) {
  const raw = (data && (data.error?.message || data.error || data.message)) || '';
  const msg = (typeof raw === 'string' ? raw : JSON.stringify(raw)).replace(/(sk-|AIza|key[-_=:\s]*)[A-Za-z0-9_\-]{8,}/g, '[clé masquée]').slice(0, 300);
  if (status === 401 || status === 403) return { code: 'bad_key', message: tr("Clé refusée par le fournisseur (vérifiez-la, ses droits et son crédit).") };
  if (status === 404) return { code: 'bad_model', message: tr("Modèle introuvable ou non autorisé pour cette clé.{0}", msg ? ` (${msg})` : '') };
  if (status === 429) return { code: 'rate_limit', message: tr("Limite d’usage ou de crédit atteinte chez le fournisseur. Réessayez plus tard.") };
  if (status === 413 || (status === 400 && /too large|too long|context|size/i.test(msg))) return { code: 'too_large', message: tr("La demande est trop volumineuse pour ce modèle (image trop grande ?).") };
  if (status >= 500) return { code: 'provider_down', message: tr("Le service du fournisseur est indisponible. Réessayez plus tard.") };
  return { code: 'request', message: tr("Demande refusée{0}", msg ? ` : ${msg}` : '.') };
}

module.exports = { PROVIDERS, buildRequest, parseResponse, providerError, MODEL_RE };
