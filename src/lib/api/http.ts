/**
 * API REST du cockpit fondateur (/api/v1) : authentification, limite de débit, routage, corps JSON, erreurs en français,
 * CORS facultatif. La logique des ressources est dans resources.ts (partagée avec les outils MCP).
 *
 * Sans dépendance serveur : les dépendances (authentification, limiteur, origines permises, journal) sont injectées,
 * ce qui permet au script de vérification hors ligne d'appeler exactement ce code.
 */
import { INVALID_TOKEN, RATE_MAX, RATE_WINDOW_MS, bearerOf, rateKey, redactTokens, tokenInUrl } from "./token";
import { ApiError, apiAction, apiCreate, apiGet, apiIndex, apiList, apiResumeResult, apiUpdate, badRequest, toApiError, type ApiContext, type ApiResult } from "./resources";

export interface HttpDeps {
  /** Contexte du compte du jeton, ou null (jeton invalide ou révoqué, compte retiré). */
  authenticate: (token: string) => Promise<ApiContext | null>;
  /** Vrai si la clé a dépassé `max` appels sur la fenêtre (en mémoire, par instance). */
  rateLimited: (key: string, max: number, windowMs: number) => boolean;
  /** Origines autorisées pour le CORS (API_ALLOWED_ORIGINS). Vide : aucun en-tête CORS. */
  allowedOrigins: string[];
  /** Journal serveur des erreurs (jamais le jeton ni le corps de la requête). */
  logError?: (line: string) => void;
}

const BASE = "/api/v1";
const MAX_BODY = 256 * 1024;
const ALLOW = "GET, POST, PATCH, OPTIONS";
/** Échecs d'authentification tolérés par adresse IP et par minute, avant de répondre 429. */
const FAIL_MAX = 30;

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
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) throw new ApiError(413, "trop_volumineux", "Corps de requête trop volumineux (256 Ko au plus).");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "trop_volumineux", "Corps de requête trop volumineux (256 Ko au plus).");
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

  const token = bearerOf(req.headers);
  const unauthorized = () => fail(new ApiError(401, "non_autorise", INVALID_TOKEN), { "WWW-Authenticate": 'Bearer realm="iconflow"', ...cors });
  if (!token) {
    if (deps.rateLimited(`cockpit-echec:${ipOf(req)}`, FAIL_MAX, RATE_WINDOW_MS)) return fail(new ApiError(429, "trop_de_requetes", "Trop de requêtes refusées. Réessaie dans une minute."), { "Retry-After": "60", ...cors });
    return unauthorized();
  }
  if (deps.rateLimited(rateKey(token), RATE_MAX, RATE_WINDOW_MS)) return fail(new ApiError(429, "trop_de_requetes", `Limite atteinte : ${RATE_MAX} requêtes par minute. Réessaie dans une minute.`), { "Retry-After": "60", ...cors });
  let ctx: ApiContext | null = null;
  try { ctx = await deps.authenticate(token); }
  catch (e) { deps.logError?.(`[api cockpit] authentification impossible : ${redactTokens(e instanceof Error ? e.message : String(e)).slice(0, 300)}`); }
  if (!ctx) {
    if (deps.rateLimited(`cockpit-echec:${ipOf(req)}`, FAIL_MAX, RATE_WINDOW_MS)) return fail(new ApiError(429, "trop_de_requetes", "Trop de requêtes refusées. Réessaie dans une minute."), { "Retry-After": "60", ...cors });
    return unauthorized();
  }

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
    const status = method === "POST" && seg.length === 1 ? 201 : 200;
    return method === "HEAD" ? new Response(null, { status, headers: { "cache-control": "no-store", ...cors } }) : json(status, out, cors);
  } catch (e) {
    const err = toApiError(e);
    // Les erreurs des ressources sont déjà journalisées (contexte) ; ici, seulement l'inattendu hors ressources.
    if (err.status >= 500 && !(e instanceof ApiError)) deps.logError?.(`[api cockpit] ${method} ${redactTokens(path)} : ${redactTokens(e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 400)}`);
    return fail(err, cors);
  }
}
