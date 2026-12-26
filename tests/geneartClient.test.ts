import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import http from "http";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";

const require = createRequire(import.meta.url);
const { createClient, createTokenStore, normalizeBaseUrl, isTrustedUrl, previewQuery, editUrlForModel, GeneArtError } = require("../geneart/geneartClient.cjs");

const TOKEN = "gat_" + "ab".repeat(32);

// Faux serveur GeneArt : le sous-ensemble de l'API utilisé par le client.
function fakeServer() {
  const state: any = { polls: 0, hits: [] as string[], failures: {} as Record<string, number>, uploads: new Map<string, Buffer>(), revoked: false };
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const key = `${req.method} ${req.url}`;
    state.hits.push(key);
    state.lastHeaders = req.headers;
    const send = (status: number, obj: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(obj)); };
    if (state.failures[key] > 0) { state.failures[key]--; return send(state.failStatus || 503, { message: "temporaire" }, state.failStatus === 429 ? { "retry-after": "0" } : {}); }
    const authed = req.headers.authorization === `Bearer ${TOKEN}`;
    if (key === "POST /api/v1/device/start") return send(200, { deviceCode: "d".repeat(32), userCode: "ABCD-EFGH", verificationUrl: state.verificationUrl || `${state.origin}/connect?code=ABCD-EFGH`, expiresIn: 600, interval: 0 });
    if (key === "POST /api/v1/device/token") {
      state.polls++;
      if (state.polls === 1) return send(200, { status: "pending" });
      if (state.polls === 2) return send(200, { status: "slow_down" });
      return send(200, state.denied ? { status: "denied" } : { status: "approved", token: state.badToken ? "pas-un-jeton" : TOKEN });
    }
    if (key === "GET /redirect") { res.writeHead(302, { location: "https://evil.example/" }); return res.end(); }
    if (!authed) return send(401, { message: "Jeton refusé" });
    if (key === "GET /api/v1/me") return send(200, { connected: true });
    if (key === "POST /api/v1/token/revoke") { state.revoked = true; return send(200, { revoked: true }); }
    if (key === "POST /api/v1/projects") { state.project = JSON.parse(body.toString("utf8")); return send(201, { id: "a".repeat(32), editUrl: `${state.origin}/?creation=${"c".repeat(32)}#atelier`, people: state.project.people.length }); }
    if (req.method === "PUT" && req.url!.startsWith("/api/v1/projects/")) { state.uploads.set(req.url!, body); state.uploadType = req.headers["content-type"]; state.uploadHash = req.headers["x-content-sha256"]; return send(200, { id: "m1", bytes: body.length }); }
    if (key === "GET /api/v1/models") return send(200, { models: [{ id: "lion-inside", name: "Le Lion", price: 999, currency: "EUR", orientation: "portrait" }] });
    if (req.method === "GET" && req.url!.startsWith("/api/v1/projects/") && req.url!.includes("/preview?")) {
      state.previewUrl = req.url; state.previewAccept = req.headers.accept;
      if (state.previewBody === "html") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<svg>"); }
      if (state.previewBody === "fakepng") { res.writeHead(200, { "content-type": "image/png" }); return res.end(Buffer.from("pas un png du tout, juste du texte assez long pour passer la taille minimale ".repeat(3))); }
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
      res.writeHead(200, { "content-type": "image/png" }); return res.end(png);
    }
    if (key === "GET /api/v1/projects") return send(200, { projects: [] });
    if (key === "GET /api/v1/orders") return send(200, { orders: [{ id: "o1", status: "paid" }] });
    if (req.method === "DELETE" && req.url!.startsWith("/api/v1/projects/")) return send(200, { deleted: true });
    return send(404, { message: "inconnu" });
  });
  return new Promise<{ server: http.Server; state: any; origin: string }>((resolve) => server.listen(0, "127.0.0.1", () => {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    state.origin = origin;
    resolve({ server, state, origin });
  }));
}

let srv: Awaited<ReturnType<typeof fakeServer>>, store: any, client: any, tmp: string;
beforeEach(async () => {
  srv = await fakeServer();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pw-ga-"));
  store = createTokenStore({ file: path.join(tmp, "t.bin"), safeStorage: null });
  client = createClient({ baseUrl: srv.origin, tokenStore: store, sleep: async () => {} });
});
afterEach(() => { srv.server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe("adresse du service", () => {
  it("HTTPS obligatoire, http seulement en local, pas d'identifiants", () => {
    expect(normalizeBaseUrl("https://geneart.fr/chemin?x=1")).toBe("https://geneart.fr");
    expect(normalizeBaseUrl("http://localhost:8787")).toBe("http://localhost:8787");
    for (const bad of ["http://geneart.fr", "ftp://x", "javascript:alert(1)", "pas une adresse", "https://u:p@geneart.fr"]) expect(() => normalizeBaseUrl(bad), bad).toThrow(GeneArtError);
  });
  it("n'ouvre que des adresses du service configuré", () => {
    expect(isTrustedUrl("https://geneart.fr/?creation=1", "https://geneart.fr")).toBe(true);
    expect(isTrustedUrl("https://evil.example/", "https://geneart.fr")).toBe(false);
    expect(isTrustedUrl("https://geneart.fr.evil.example/", "https://geneart.fr")).toBe(false);
    expect(isTrustedUrl("javascript:alert(1)", "https://geneart.fr")).toBe(false);
  });
});

describe("connexion par code (sans mot de passe dans l'application)", () => {
  it("démarre, attend, reçoit et range le jeton ; l'interface ne le voit jamais", async () => {
    const start = await client.startPairing();
    expect(start.userCode).toBe("ABCD-EFGH");
    expect(client.isConnected()).toBe(false);
    expect(await client.pollPairing(start.deviceCode)).toEqual({ status: "pending" });
    expect(await client.pollPairing(start.deviceCode)).toEqual({ status: "slow_down" });
    const done = await client.pollPairing(start.deviceCode);
    expect(done).toEqual({ status: "approved" });
    expect(JSON.stringify(done)).not.toContain(TOKEN);
    expect(client.isConnected()).toBe(true);
    expect(await client.me()).toEqual({ connected: true });
    expect(srv.state.lastHeaders.authorization).toBe(`Bearer ${TOKEN}`);
    expect(srv.state.lastHeaders["user-agent"]).toMatch(/^PhotoWave Nexus\//);
  });

  it("refus de l'utilisateur", async () => {
    srv.state.polls = 2; srv.state.denied = true;
    expect(await client.pollPairing("x")).toEqual({ status: "denied" });
    expect(client.isConnected()).toBe(false);
  });

  it("refuse un jeton mal formé et une adresse de validation étrangère", async () => {
    srv.state.polls = 2; srv.state.badToken = true;
    await expect(client.pollPairing("x")).rejects.toMatchObject({ code: "bad_response" });
    expect(client.isConnected()).toBe(false);
    srv.state.verificationUrl = "https://evil.example/connect?code=ABCD-EFGH";
    await expect(client.startPairing()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("déconnexion : jeton révoqué côté serveur puis oublié", async () => {
    store.set(TOKEN);
    await client.disconnect();
    expect(srv.state.revoked).toBe(true);
    expect(client.isConnected()).toBe(false);
  });
});

describe("appels authentifiés", () => {
  beforeEach(() => store.set(TOKEN));

  it("sans connexion : erreur claire, aucun appel réseau", async () => {
    store.clear();
    await expect(client.listProjects()).rejects.toMatchObject({ code: "not_connected" });
    expect(srv.state.hits).toEqual([]);
  });

  it("jeton refusé : il est oublié et jamais cité dans l'erreur", async () => {
    store.set("gat_" + "00".repeat(32));
    const err = await client.listOrders().catch((e: any) => e);
    expect(err.code).toBe("unauthorized");
    expect(err.message).not.toContain("gat_");
    expect(client.isConnected()).toBe(false);
  });

  it("crée un projet et téléverse un portrait avec son empreinte", async () => {
    const r = await client.createProject({ format: "geneart-project", version: 1, title: "t", root: "p1", people: [{ id: "p1" }] });
    expect(r.editUrl).toContain("?creation=");
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    await client.uploadMedia(r.id, "m1", bytes, "image/jpeg");
    const sent = srv.state.uploads.get(`/api/v1/projects/${r.id}/media/m1`);
    expect(sent.equals(bytes)).toBe(true);
    expect(srv.state.uploadType).toBe("image/jpeg");
    expect(srv.state.uploadHash).toBe(crypto.createHash("sha256").update(bytes).digest("hex"));
  });

  it("réessaie les lectures et téléversements après une erreur temporaire, mais pas la création de projet", async () => {
    srv.state.failures["GET /api/v1/orders"] = 2;
    expect((await client.listOrders()).orders).toHaveLength(1);
    expect(srv.state.hits.filter((h: string) => h === "GET /api/v1/orders")).toHaveLength(3);
    srv.state.failures["PUT /api/v1/projects/p/media/m"] = 1; srv.state.failStatus = 429;
    await client.uploadMedia("p", "m", Buffer.from("x"), "image/png");
    srv.state.failStatus = 503; srv.state.failures["POST /api/v1/projects"] = 1;
    await expect(client.createProject({ format: "geneart-project", version: 1, title: "t", root: "p1", people: [{ id: "p1" }] })).rejects.toMatchObject({ status: 503 });
    expect(srv.state.hits.filter((h: string) => h === "POST /api/v1/projects")).toHaveLength(1);   // pas de doublon
  });

  it("abandonne après plusieurs échecs", async () => {
    srv.state.failures["GET /api/v1/orders"] = 99;
    await expect(client.listOrders()).rejects.toMatchObject({ status: 503 });
    expect(srv.state.hits.filter((h: string) => h === "GET /api/v1/orders")).toHaveLength(4);
  });

  it("serveur injoignable : message utile", async () => {
    srv.server.close();
    await expect(client.listProjects()).rejects.toMatchObject({ code: "network" });
  });

  it("ne suit jamais une redirection (le jeton ne sort pas du service)", async () => {
    const r = createClient({ baseUrl: srv.origin, tokenStore: store, sleep: async () => {} });
    await expect(r.listOrders.call(null)).resolves.toBeTruthy(); // contrôle : appel normal OK
    const fetchSpy: any[] = [];
    const c = createClient({ baseUrl: srv.origin, tokenStore: store, fetchImpl: async (url: string, init: any) => { fetchSpy.push(init); return new Response("{}", { status: 200 }); } });
    await c.me();
    expect(fetchSpy[0].redirect).toBe("error");
  });
});

describe("stockage du jeton", () => {
  const fakeSafe = (available: boolean) => ({
    isEncryptionAvailable: () => available,
    encryptString: (s: string) => Buffer.from("ENC:" + Buffer.from(s).toString("base64")),
    decryptString: (b: Buffer) => Buffer.from(b.toString().slice(4), "base64").toString(),
  });

  it("chiffré par le système quand c'est possible, retrouvé après redémarrage", () => {
    const file = path.join(tmp, "sub", "token.bin");
    const a = createTokenStore({ file, safeStorage: fakeSafe(true) });
    expect(a.set(TOKEN)).toBe(true);
    expect(fs.readFileSync(file).toString()).not.toContain(TOKEN);
    const b = createTokenStore({ file, safeStorage: fakeSafe(true) });
    expect(b.get()).toBe(TOKEN);
    b.clear();
    expect(fs.existsSync(file)).toBe(false);
    expect(createTokenStore({ file, safeStorage: fakeSafe(true) }).get()).toBeNull();
  });

  it("sans chiffrement disponible : mémoire seulement, jamais de fichier en clair", () => {
    const file = path.join(tmp, "token.bin");
    const s = createTokenStore({ file, safeStorage: fakeSafe(false) });
    expect(s.set(TOKEN)).toBe(false);
    expect(s.get()).toBe(TOKEN);
    expect(fs.existsSync(file)).toBe(false);
    expect(createTokenStore({ file, safeStorage: fakeSafe(false) }).get()).toBeNull();
  });
});


describe("boutique : modèles et aperçus protégés", () => {
  const ID = "a".repeat(32);
  beforeEach(() => store.set(TOKEN));

  it("liste les modèles proposés", async () => {
    const r = await client.listModels();
    expect(r.models[0]).toMatchObject({ id: "lion-inside", price: 999 });
  });

  it("récupère un aperçu PNG ; seuls des paramètres validés partent dans l'adresse", async () => {
    const bytes = await client.fetchPreview(ID, { model: "lion-inside", paper: "A4", generations: 4, side: 480 });
    expect(bytes[0]).toBe(0x89);
    expect(srv.state.previewUrl).toBe(`/api/v1/projects/${ID}/preview?model=lion-inside&paper=A4&generations=4&side=480`);
    expect(srv.state.previewAccept).toBe("image/png");
  });

  it("refuse tout paramètre douteux AVANT d'appeler le réseau", async () => {
    const calls = srv.state.hits.length;
    for (const bad of [
      [ID, { model: "../../x" }], [ID, { model: "Lion Inside" }], [ID, { model: "a".repeat(41) }], [ID, { model: "" }], [ID, {}],
      ["pas-un-id", { model: "lion-inside" }], [ID + "/../x", { model: "lion-inside" }], [ID, { model: "lion-inside", paper: "A0" }],
      [ID, { model: "lion-inside", generations: 1 }], [ID, { model: "lion-inside", generations: 4.5 }], [ID, { model: "lion-inside", side: 5000 }], [ID, { model: "lion-inside&x=1" }],
    ] as [string, any][]) await expect(client.fetchPreview(bad[0], bad[1]), JSON.stringify(bad)).rejects.toMatchObject({ code: "bad_request" });
    expect(srv.state.hits.length).toBe(calls);
  });

  it("n'accepte qu'un vrai PNG : ni page web, ni faux PNG", async () => {
    srv.state.previewBody = "html";
    await expect(client.fetchPreview(ID, { model: "lion-inside" })).rejects.toMatchObject({ code: "bad_response" });
    srv.state.previewBody = "fakepng";
    await expect(client.fetchPreview(ID, { model: "lion-inside" })).rejects.toMatchObject({ code: "bad_response" });
  });

  it("jeton refusé : il est oublié", async () => {
    store.set("gat_" + "00".repeat(32));
    await expect(client.fetchPreview(ID, { model: "lion-inside" })).rejects.toMatchObject({ status: 401 });
    expect(client.isConnected()).toBe(false);
  });

  it("adresse de commande : ajoute le modèle sans toucher au reste, refuse les adresses étrangères", () => {
    const base = "https://geneart.fr";
    expect(editUrlForModel(`${base}/?creation=${"c".repeat(32)}#atelier`, "lion-inside", base)).toBe(`${base}/?creation=${"c".repeat(32)}&model=lion-inside#atelier`);
    expect(() => editUrlForModel("https://evil.example/?creation=1#atelier", "lion-inside", base)).toThrow(GeneArtError);
    expect(() => editUrlForModel(`${base}/?creation=1#atelier`, "x&y=1", base)).toThrow(GeneArtError);
    expect(previewQuery(ID, { model: "editorial" })).toBe("model=editorial");
  });
});
