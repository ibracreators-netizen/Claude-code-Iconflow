/**
 * API REST du cockpit fondateur (/api/v1) et porte MCP du jeton du cockpit (/api/mcp) : authentification, limites de
 * débit, routage, corps JSON, erreurs en français, CORS facultatif. La logique des ressources est dans resources.ts
 * (partagée avec les outils MCP).
 *
 * Sans dépendance serveur : les dépendances (signature, authentification, limiteurs, origines permises, journal) sont
 * injectées, ce qui permet au script de vérification hors ligne d'appeler exactement ce code.
 */
import { INVALID_TOKEN, RATE_MAX, RATE_WINDOW_MS, bearerOf, rateKey, redactTokens, tokenInUrl } from "./token";
import type { CockpitLimits } from "./rate-limit";
import { ApiError, apiAction, apiCreate, apiGet, apiIndex, apiList, apiResumeResult, apiUpdate, badRequest, resultStatus, toApiError, type ApiContext, type ApiResult } from "./resources";

export interface GateDeps {
  /** Signature du jeton juste (calcul local, sans base). Un jeton mal signé ne compte que par adresse IP. */
  signatureOk: (token: string) => boolean;
  /** Limiteurs bornés : par jeton signé, et par adresse IP pour les échecs. */
  limits: CockpitLimits;
  /** Contexte du compte du jeton, ou null (jeton invalide ou révoqué, compte retiré). */
  authenticate: (token: string) => Promise<ApiContext | null>;
  /** Journal serveur des erreurs (jamais le jeton ni le corps de la requête). */
  logError?: (line: string) => void;
}
export interface HttpDeps extends GateDeps {
  /** Origines autorisées pour le CORS (API_ALLOWED_ORIGINS). Vide : aucun en-tête CORS. */
  allowedOrigins: string[];
}

const BASE = "/api/v1";
export const MAX_BODY = 256 * 1024;
const ALLOW = "GET, POST, PATCH, OPTIONS";
/** Échecs d'authentification tolérés par adresse IP et par minute, avant de répondre 429. */
export const FAIL_MAX = 30;
/** Messages JSON-RPC au plus dans un lot MCP porté par le jeton du cockpit. */
export const MCP_BATCH_MAX = 20;
const TOO_BIG = "Corps de requête trop volumineux (256 Ko au plus).";
const TOO_MANY_FAILS = "Trop de requêtes refusées. Réessaie dans une minute.";
const TOO_MANY = `Limite atteinte : ${RATE_MAX} requêtes par minute. Réessaie dans une minute.`;

/**
 * Garde commune de /api/v1 et /api/mcp, AVANT toute lecture en base :
 *   • jeton absent ou mal signé : un échec compté pour l'adresse IP (30 par minute, puis 429), jamais par jeton ;
 *   • jeton signé par ce serveur : 120 requêtes par minute par jeton.
 */
type Gate = "ok" | "refus" | "trop_d_echecs" | "debit";
function gate(token: string | null, ip: string, deps: GateDeps): Gate {
  if (!token || !deps.signatureOk(token)) return deps.limits.failures(`echec:${ip}`, FAIL_MAX, RATE_WINDOW_MS) ? "trop_d_echecs" : "refus";
  return deps.limits.token(rateKey(token), RATE_MAX, RATE_WINDOW_MS) ? "debit" : "ok";
}
/** Jeton bien signé mais refusé (remplacé, coupé, compte retiré) : compte aussi comme un échec pour l'adresse. */
async function authOrFail(token: string, ip: string, deps: GateDeps): Promise<ApiContext | "refus" | "trop_d_echecs"> {
  let ctx: ApiContext | null = null;
  try { ctx = await deps.authenticate(token); }
  catch (e) { deps.logError?.(`[api cockpit] authentification impossible : ${redactTokens(e instanceof Error ? e.message : String(e)).slice(0, 300)}`); }
  if (ctx) return ctx;
  return deps.limits.failures(`echec:${ip}`, FAIL_MAX, RATE_WINDOW_MS) ? "trop_d_echecs" : "refus";
}

/** Corps lu au plus jusqu'à `max` octets (même sans Content-Length) ; null s'il dépasse. */
export async function readCapped(req: Request, max = MAX_BODY): Promise<string | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

/** Liste d'origines d'API_ALLOWED_ORIGINS (séparées par des virgules), nettoyée : https://exemple.fr, sans chemin. */
export function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter((s) => /^https?:\/\/[^\s/]+$/i.test(s));
}

function corsHeaders(req: Request, origins: string[]): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!origin || !origins.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin, Vary: "Origin", "Access-Control-Allow-Methods": ALLOW,
    "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Max-Age": "600",
  };
}
function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra },
  });
}
const fail = (e: ApiError, extra: Record<string, string>) => json(e.status, { error: { code: e.code, message: e.message } }, extra);
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "anon";

async function bodyOf(req: Request): Promise<unknown> {
  const text = await readCapped(req);
  if (text === null) throw new ApiError(413, "trop_volumineux", TOO_BIG);
  if (!text.trim()) return {};
  const type = req.headers.get("content-type") ?? "";
  if (!/application\/json/i.test(type)) throw new ApiError(415, "type_non_supporte", "Envoie du JSON avec l'en-tête « Content-Type: application/json ».");
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw badRequest("JSON invalide."); }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw badRequest("Le corps de la requête doit être un objet JSON.");
  return v;
}

/** Une requête de l'API : réponse JSON, jamais mise en cache. */
export async function handleApiRequest(req: Request, deps: HttpDeps): Promise<Response> {
  const cors = corsHeaders(req, deps.allowedOrigins);
  const method = req.method.toUpperCase();
  let url: URL;
  try { url = new URL(req.url); } catch { return fail(badRequest("Adresse invalide."), cors); }

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: ALLOW, "cache-control": "no-store", ...cors } });
  // Le jeton ne passe jamais par l'adresse : elle finit dans les journaux, l'historique et les en-têtes Referer.
  if (tokenInUrl(url)) return fail(new ApiError(400, "jeton_dans_adresse", "Le jeton ne doit jamais être dans l'adresse. Envoie-le dans l'en-tête « Authorization: Bearer <jeton> », puis remplace-le dans Studio › Paramètres s'il a circulé."), cors);
  if (method === "DELETE") return fail(new ApiError(405, "methode_non_permise", "La suppression n'est pas possible avec l'API du cockpit : archive l'élément, ou supprime-le dans Studio."), { Allow: ALLOW, ...cors });
  if (!["GET", "POST", "PATCH", "HEAD"].includes(method)) return fail(new ApiError(405, "methode_non_permise", "Méthode non permise : utilise GET pour lire, POST pour créer ou agir, PATCH pour modifier."), { Allow: ALLOW, ...cors });

  const token = bearerOf(req.headers), ip = ipOf(req);
  const unauthorized = () => fail(new ApiError(401, "non_autorise", INVALID_TOKEN), { "WWW-Authenticate": 'Bearer realm="iconflow"', ...cors });
  const tooMany = (message: string) => fail(new ApiError(429, "trop_de_requetes", message), { "Retry-After": "60", ...cors });
  const g = gate(token, ip, deps);
  if (g === "trop_d_echecs") return tooMany(TOO_MANY_FAILS);
  if (g === "refus" || !token) return unauthorized();
  if (g === "debit") return tooMany(TOO_MANY);
  const ctx = await authOrFail(token, ip, deps);
  if (ctx === "trop_d_echecs") return tooMany(TOO_MANY_FAILS);
  if (ctx === "refus") return unauthorized();

  const path = url.pathname.replace(/\/+$/, "");
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return fail(new ApiError(404, "introuvable", "Adresse inconnue."), cors);
  const seg = path.slice(BASE.length).split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return "\u0000"; } });
  const query = Object.fromEntries(url.searchParams);
  const read = method === "GET" || method === "HEAD";
  const notAllowed = (allow: string) => fail(new ApiError(405, "methode_non_permise", `Méthode non permise ici. Autorisé : ${allow}.`), { Allow: allow, ...cors });

  try {
    let out: ApiResult;
    if (seg.length === 0) {
      if (!read) return notAllowed("GET");
      if (Object.keys(query).length) throw badRequest("Cette adresse ne prend aucun paramètre.");
      out = apiIndex(ctx);
    } else if (seg[0] === "resume" && seg.length === 1) {
      if (!read) return notAllowed("GET");
      if (Object.keys(query).length) throw badRequest("Cette adresse ne prend aucun paramètre.");
      out = await apiResumeResult(ctx);
    } else if (seg.length === 1) {
      if (read) out = await apiList(ctx, seg[0], query);
      else if (method === "POST") out = await apiCreate(ctx, seg[0], await bodyOf(req));
      else return notAllowed("GET, POST");
    } else if (seg.length === 2) {
      if (read) { if (Object.keys(query).length) throw badRequest("Une fiche ne prend aucun paramètre."); out = await apiGet(ctx, seg[0], seg[1]); }
      else if (method === "PATCH") out = await apiUpdate(ctx, seg[0], seg[1], await bodyOf(req));
      else return notAllowed("GET, PATCH");
    } else if (seg.length === 3) {
      if (method !== "POST") return notAllowed("POST");
      out = await apiAction(ctx, seg[0], seg[1], seg[2], await bodyOf(req));
    } else {
      throw new ApiError(404, "introuvable", "Adresse inconnue. Liste des ressources : GET /api/v1.");
    }
    // 201 : créé ; 200 : fiche existante retrouvée (prospect ou contact déjà connu, voir docs/API.md).
    const status = resultStatus(out) ?? (method === "POST" && seg.length === 1 ? 201 : 200);
    return method === "HEAD" ? new Response(null, { status, headers: { "cache-control": "no-store", ...cors } }) : json(status, out, cors);
  } catch (e) {
    const err = toApiError(e);
    // Les erreurs des ressources sont déjà journalisées (contexte) ; ici, seulement l'inattendu hors ressources.
    if (err.status >= 500 && !(e instanceof ApiError)) deps.logError?.(`[api cockpit] ${method} ${redactTokens(path)} : ${redactTokens(e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 400)}`);
    return fail(err, cors);
  }
}

/* ─────────────────────────── MCP avec le jeton du cockpit ─────────────────────────── */

export interface McpDeps extends GateDeps {
  /** Un message JSON-RPC, au nom du compte du jeton (null : notification, sans réponse). */
  rpc: (message: unknown, ctx: ApiContext) => Promise<object | null>;
  /** Réponse 401 propre à MCP (avec l'indication de découverte OAuth). */
  unauthorized: () => Response;
}
const mcpRefuse = (status: number, error: string, error_description: string) =>
  new Response(JSON.stringify({ error, error_description }), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) } });
const rpcError = (code: number, message: string, status = 400) => Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });

/**
 * /api/mcp avec le jeton du cockpit : mêmes gardes que /api/v1 (signature d'abord, échecs par adresse IP, 120 requêtes
 * par minute par jeton), corps de 256 Ko au plus, et un lot de 20 messages au plus, exécuté à la suite, où chaque
 * message compte dans la limite par jeton.
 */
export async function handleCockpitMcp(req: Request, token: string, deps: McpDeps): Promise<Response> {
  const ip = ipOf(req);
  const g = gate(token, ip, deps);
  if (g === "trop_d_echecs") return mcpRefuse(429, "rate_limited", TOO_MANY_FAILS);
  if (g === "refus") return deps.unauthorized();
  if (g === "debit") return mcpRefuse(429, "rate_limited", TOO_MANY);
  const ctx = await authOrFail(token, ip, deps);
  if (ctx === "trop_d_echecs") return mcpRefuse(429, "rate_limited", TOO_MANY_FAILS);
  if (ctx === "refus") return deps.unauthorized();

  const text = await readCapped(req);
  if (text === null) return mcpRefuse(413, "payload_too_large", TOO_BIG);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return rpcError(-32700, "JSON invalide."); }
  if (!Array.isArray(body)) {
    const res = await deps.rpc(body, ctx);
    return res ? Response.json(res) : new Response(null, { status: 202 });
  }
  if (!body.length) return rpcError(-32600, "Lot vide.");
  if (body.length > MCP_BATCH_MAX) return rpcError(-32600, `Lot trop grand (${MCP_BATCH_MAX} messages au plus).`);
  // Le premier message est déjà compté par la garde ; les suivants aussi, un par un.
  for (let i = 1; i < body.length; i++) if (deps.limits.token(rateKey(token), RATE_MAX, RATE_WINDOW_MS)) return mcpRefuse(429, "rate_limited", TOO_MANY);
  const out: object[] = [];
  for (const m of body) { const r = await deps.rpc(m, ctx); if (r) out.push(r); }
  return out.length ? Response.json(out) : new Response(null, { status: 202 });
}
