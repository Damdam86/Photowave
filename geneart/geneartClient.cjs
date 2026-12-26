// Client de l'API GeneArt (processus principal d'Electron). Le jeton d'accès ne quitte jamais ce processus :
// l'interface ne le voit pas, il n'apparaît dans aucun message d'erreur ni journal.
const { tr } = require('../i18n.cjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_BASE_URL = 'https://genea-art-replique.damdam86.chatgpt.site'; // à remplacer par le domaine définitif de GeneArt
const CLIENT_NAME = 'PhotoWave Nexus';

class GeneArtError extends Error {
  constructor(message, { status = 0, code = 'error', retryAfter = null } = {}) {
    super(message);
    this.name = 'GeneArtError'; this.status = status; this.code = code; this.retryAfter = retryAfter;
  }
}

/** Adresse du service : HTTPS obligatoire (http seulement pour le développement local). Retourne l'origine. */
function normalizeBaseUrl(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch (_) { throw new GeneArtError(tr("Adresse invalide"), { code: 'bad_url' }); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new GeneArtError(tr("L'adresse doit commencer par https://"), { code: 'bad_url' });
  if (u.username || u.password) throw new GeneArtError(tr("L'adresse ne doit pas contenir d'identifiants"), { code: 'bad_url' });
  return u.origin;
}

/** Une adresse reçue du serveur n'est ouverte dans le navigateur que si elle appartient au service configuré. */
function isTrustedUrl(url, baseUrl) {
  try { return new URL(url).origin === new URL(baseUrl).origin; } catch (_) { return false; }
}

// ─── Stockage du jeton ────────────────────────────────────────────────────────
/**
 * Jeton chiffré par le système (Keychain, DPAPI, trousseau Linux) via safeStorage.
 * Si le chiffrement n'est pas disponible, le jeton reste en mémoire (à refaire à chaque session) : jamais en clair sur disque.
 */
function createTokenStore({ file, safeStorage, fsImpl = fs }) {
  let memory = null;
  const canEncrypt = () => { try { return !!safeStorage && safeStorage.isEncryptionAvailable(); } catch (_) { return false; } };
  return {
    persistent: canEncrypt,
    get() {
      if (memory) return memory;
      if (!canEncrypt()) return null;
      try { memory = safeStorage.decryptString(fsImpl.readFileSync(file)); return memory; } catch (_) { return null; }
    },
    set(token) {
      memory = token;
      if (!canEncrypt()) return false;
      fsImpl.mkdirSync(path.dirname(file), { recursive: true });
      fsImpl.writeFileSync(file, safeStorage.encryptString(token), { mode: 0o600 });
      return true;
    },
    clear() {
      memory = null;
      try { fsImpl.unlinkSync(file); } catch (_) { /* déjà absent */ }
    },
  };
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PAPERS = ['A4', 'A3', 'A2'];

/** Chaîne de requête d'un aperçu, après validation stricte de chaque paramètre. */
function previewQuery(projectId, { model, paper, generations, side } = {}) {
  if (typeof projectId !== 'string' || !/^[a-f0-9]{32}$/.test(projectId)) throw new GeneArtError(tr("Projet invalide"), { code: 'bad_request' });
  if (typeof model !== 'string' || !/^[a-z0-9-]{1,40}$/.test(model)) throw new GeneArtError(tr("Modèle invalide"), { code: 'bad_request' });
  const q = new URLSearchParams({ model });
  if (paper !== undefined) { if (!PAPERS.includes(paper)) throw new GeneArtError(tr("Format invalide"), { code: 'bad_request' }); q.set('paper', paper); }
  if (generations !== undefined) { if (!Number.isInteger(generations) || generations < 2 || generations > 7) throw new GeneArtError(tr("Générations invalides"), { code: 'bad_request' }); q.set('generations', String(generations)); }
  if (side !== undefined) { if (!Number.isInteger(side) || side < 240 || side > 640) throw new GeneArtError(tr("Taille invalide"), { code: 'bad_request' }); q.set('side', String(side)); }
  return q.toString();
}

/** Adresse d'édition GeneArt rouverte dans un modèle précis : on ajoute `model` sans toucher au reste (ni au fragment). */
function editUrlForModel(editUrl, model, baseUrl) {
  if (!isTrustedUrl(editUrl, baseUrl)) throw new GeneArtError(tr("Adresse non autorisée"), { code: 'bad_url' });
  if (typeof model !== 'string' || !/^[a-z0-9-]{1,40}$/.test(model)) throw new GeneArtError(tr("Modèle invalide"), { code: 'bad_request' });
  const u = new URL(editUrl);
  u.searchParams.set('model', model);
  return u.toString();
}

// ─── Client ───────────────────────────────────────────────────────────────────
function createClient({ baseUrl, tokenStore, fetchImpl = globalThis.fetch, appVersion = '0.3.0', timeoutMs = 30000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxRetries = 3 }) {
  const origin = normalizeBaseUrl(baseUrl);

  async function request(method, pathname, { body, headers = {}, auth = true, retry = false, raw = false } = {}) {
    const token = auth ? tokenStore.get() : null;
    if (auth && !token) throw new GeneArtError(tr("Non connecté à GeneArt"), { status: 401, code: 'not_connected' });
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(origin + pathname, {
          method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'user-agent': `${CLIENT_NAME}/${appVersion}`, accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
          ...(body !== undefined ? { body } : {}),
        });
      } catch (err) {
        if (retry && attempt < maxRetries) { await sleep(500 * 2 ** attempt); continue; }
        throw new GeneArtError(tr("GeneArt est injoignable. Vérifiez votre connexion Internet."), { code: 'network' });
      }
      if (res.ok) return raw ? res : (res.status === 204 ? {} : res.json());
      const retryAfter = Number(res.headers.get('retry-after')) || null;
      if (retry && attempt < maxRetries && (res.status === 429 || res.status >= 500)) { await sleep(retryAfter ? retryAfter * 1000 : 500 * 2 ** attempt); continue; }
      let payload = {};
      try { payload = await res.json(); } catch (_) { /* corps non JSON */ }
      if (res.status === 401 && auth) tokenStore.clear(); // jeton refusé ou révoqué : il ne sert plus à rien
      throw new GeneArtError(payload.message || tr("GeneArt a répondu {0}", res.status), { status: res.status, code: res.status === 401 ? 'unauthorized' : (payload.code || 'error'), retryAfter });
    }
  }
  const json = (obj) => ({ body: JSON.stringify(obj), headers: { 'content-type': 'application/json' } });

  return {
    origin,
    isConnected: () => !!tokenStore.get(),
    async startPairing() {
      const r = await request('POST', '/api/v1/device/start', { auth: false, ...json({ client: CLIENT_NAME, version: appVersion }) });
      if (!r.deviceCode || !r.userCode || !isTrustedUrl(r.verificationUrl, origin)) throw new GeneArtError(tr("Réponse inattendue de GeneArt"), { code: 'bad_response' });
      return r;
    },
    /** @returns {status:'pending'|'slow_down'|'approved'|'denied'|'expired'} — le jeton reçu est rangé, jamais renvoyé. */
    async pollPairing(deviceCode) {
      const r = await request('POST', '/api/v1/device/token', { auth: false, ...json({ deviceCode }) });
      if (r.status === 'approved') {
        if (typeof r.token !== 'string' || !/^gat_[a-f0-9]{64}$/.test(r.token)) throw new GeneArtError(tr("Jeton invalide reçu"), { code: 'bad_response' });
        tokenStore.set(r.token);
        return { status: 'approved' };
      }
      return { status: r.status };
    },
    me: () => request('GET', '/api/v1/me', { retry: true }),
    async disconnect() {
      try { if (tokenStore.get()) await request('POST', '/api/v1/token/revoke'); } catch (_) { /* hors ligne : on oublie quand même le jeton */ }
      tokenStore.clear();
    },
    createProject: (project) => request('POST', '/api/v1/projects', json(project)),
    uploadMedia: (projectId, mediaId, bytes, mime) => request('PUT', `/api/v1/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}`, {
      body: bytes, retry: true,
      headers: { 'content-type': mime, 'x-content-sha256': crypto.createHash('sha256').update(bytes).digest('hex') },
    }),
    /** Modèles d'affiche proposés pour un arbre (nom, prix, orientation). */
    listModels: () => request('GET', '/api/v1/models', { retry: true }),
    /**
     * Aperçu d'un projet dans un modèle : image PNG basse résolution, filigranée par GeneArt. Les paramètres sont validés ici
     * (rien de ce qui vient de l'interface n'est recopié tel quel dans l'adresse) et la réponse doit être un vrai PNG.
     */
    async fetchPreview(projectId, { model, paper, generations, side } = {}) {
      const q = previewQuery(projectId, { model, paper, generations, side });
      const res = await request('GET', `/api/v1/projects/${projectId}/preview?${q}`, { raw: true, headers: { accept: 'image/png' }, retry: true });
      if (!/^image\/png\b/.test(res.headers.get('content-type') || '')) throw new GeneArtError(tr("Réponse inattendue de GeneArt"), { code: 'bad_response' });
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length < 100 || bytes.length > 3 * 1024 * 1024 || !PNG_MAGIC.every((b, i) => bytes[i] === b)) throw new GeneArtError(tr("Image invalide reçue"), { code: 'bad_response' });
      return bytes;
    },
    listProjects: () => request('GET', '/api/v1/projects', { retry: true }),
    deleteProject: (id) => request('DELETE', `/api/v1/projects/${encodeURIComponent(id)}`),
    listOrders: () => request('GET', '/api/v1/orders', { retry: true }),
  };
}

module.exports = { createClient, createTokenStore, normalizeBaseUrl, isTrustedUrl, previewQuery, editUrlForModel, GeneArtError, DEFAULT_BASE_URL };
