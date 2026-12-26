import { handleRpc, type RpcMessage } from "@/lib/mcp/protocol";
import { authorizeRequest, bearer } from "@/lib/mcp/auth";
import { APP_URL } from "@/lib/supabase/env";
import { cockpitContext, cockpitSignatureOk } from "@/lib/api/auth-server";
import { handleCockpitMcp } from "@/lib/api/http";
import { cockpitLimits } from "@/lib/api/rate-limit";
import { TOKEN_PREFIX, redactTokens } from "@/lib/api/token";

// Node (crypto, client admin Supabase) ; jamais mis en cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 401 + indication de découverte OAuth (RFC 9728) pour que claude.ai lance le flux d'autorisation. */
function unauthorized() {
  const resource = `${APP_URL}/.well-known/oauth-protected-resource`;
  return new Response(JSON.stringify({ error: "unauthorized", error_description: "Jeton d'accès requis." }), {
    status: 401,
    headers: { "content-type": "application/json", "WWW-Authenticate": `Bearer resource_metadata="${resource}"` },
  });
}

const refuse = (status: number, error: string, error_description: string) =>
  new Response(JSON.stringify({ error, error_description }), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...(status === 429 ? { "Retry-After": "60" } : {}) } });

export async function POST(req: Request) {
  const url = new URL(req.url);
  if ([...url.searchParams.values()].some((v) => v.includes(TOKEN_PREFIX)) || url.pathname.includes(TOKEN_PREFIX)) return refuse(400, "invalid_request", "Le jeton ne doit jamais être dans l'adresse : utilise l'en-tête Authorization: Bearer.");
  const token = bearer(req);
  // Jeton du cockpit fondateur (Studio › Paramètres) : mêmes gardes que l'API REST (/api/v1 : signature vérifiée avant
  // toute lecture, échecs comptés par adresse IP, 120 requêtes par minute par jeton), corps de 256 Ko au plus, lots de
  // 20 messages au plus exécutés à la suite. Outils studio_* en plus.
  if (token?.startsWith(TOKEN_PREFIX)) {
    return handleCockpitMcp(req, token, {
      signatureOk: cockpitSignatureOk,
      limits: cockpitLimits(),
      authenticate: (t) => cockpitContext(t, url.origin),
      rpc: (m, ctx) => handleRpc(m as RpcMessage, ctx),
      unauthorized,
      logError: (line) => console.error(redactTokens(line)),
    });
  }
  // Tout autre jeton (OAuth, jeton statique) suit le chemin d'origine, inchangé.
  const auth = authorizeRequest(req);
  if (!auth.ok) return unauthorized();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON invalide." } }, { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m as RpcMessage)))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const res = await handleRpc(body as RpcMessage);
  return res ? Response.json(res) : new Response(null, { status: 202 });
}

export function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
