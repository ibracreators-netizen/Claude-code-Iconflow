import { handleHealth } from "@/lib/cockpit/health-http";
import { healthDeps } from "@/lib/cockpit/health-server";

/* Lien santé : ce que l'iPhone envoie (Health Auto Export ou un Raccourci). Clé personnelle créée dans Cockpit › Connexions. */

// Node (crypto, clé service Supabase) ; jamais mis en cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = (req: Request) => handleHealth(req, healthDeps());
export const POST = handle;
export const GET = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
