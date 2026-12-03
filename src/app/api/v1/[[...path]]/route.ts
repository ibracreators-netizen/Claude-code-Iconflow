import { cockpitContext, cockpitSignatureOk } from "@/lib/api/auth-server";
import { handleApiRequest, parseOrigins } from "@/lib/api/http";
import { cockpitLimits } from "@/lib/api/rate-limit";
import { redactTokens } from "@/lib/api/token";

/*
 * API REST du cockpit fondateur : /api/v1, /api/v1/<ressource>, /api/v1/<ressource>/<id>, /api/v1/<ressource>/<id>/<action>.
 * Jeton Bearer créé dans Studio › Paramètres (administrateur à accès complet). Documentation : docs/API.md.
 */

// Node (crypto, clé service Supabase) ; jamais mis en cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const handle = (req: Request) => handleApiRequest(req, {
  signatureOk: cockpitSignatureOk,
  limits: cockpitLimits(),
  authenticate: (token) => cockpitContext(token, new URL(req.url).origin),
  allowedOrigins: parseOrigins(process.env.API_ALLOWED_ORIGINS),
  logError: (line) => console.error(redactTokens(line)),
});

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
