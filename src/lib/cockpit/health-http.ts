/**
 * POST /api/cockpit/sante : la porte du lien santé. Elle est publique, donc : la clé d'abord, puis le débit, puis la taille,
 * puis le format ; elle n'écrit que des mesures de santé, chez le propriétaire de la clé. Les réponses ne disent rien de ce
 * qui est déjà enregistré, et le journal ne reçoit jamais la clé, ni une mesure, ni le texte d'une erreur de la base.
 *
 * Sans dépendance serveur : la recherche de la clé et l'écriture sont données par la route (ou par la vérification hors ligne).
 */
import { MAX_BODY, readCapped } from "@/lib/api/http";
import { boundedLimiter, type Limiter } from "@/lib/api/rate-limit";
import { addDays, dayOf } from "@/lib/finance/calc";
import { KEY_PREFIX, hashKey, keyOf, readHealth, sameHash, type HealthRow } from "./health";

export interface HealthLimits {
  calls: Limiter; key: Limiter; unknown: Limiter;
  /** Empreintes déjà reconnues : un flot de fausses clés ne freine jamais les vrais envois. */
  known: Set<string>;
}
export interface HealthDeps {
  /** Le propriétaire et l'empreinte enregistrée pour cette clé ; null si elle n'existe pas ou si le compte n'a plus le Cockpit. */
  find(hash: string): Promise<{ owner: string; hash: string } | null>;
  write(owner: string, rows: readonly HealthRow[]): Promise<void>;
  /** État de la connexion, pour l'écran Connexions. `error` null : envoi reçu. */
  mark(owner: string, hash: string, error: string | null): Promise<void>;
  limits: HealthLimits;
  now: () => Date;
  logError: (line: string) => void;
}
/** Par adresse et par minute, par clé et par minute, et recherches de clés inconnues par minute pour tout le serveur. */
export const CALLS_MAX = 60, KEY_MAX = 30, UNKNOWN_MAX = 300;
const MINUTE = 60_000;
export const newHealthLimits = (clock?: () => number): HealthLimits => ({ calls: boundedLimiter(2000, clock), key: boundedLimiter(200, clock), unknown: boundedLimiter(1, clock), known: new Set() });
/** Une seule série par instance, même après un rechargement du module en développement. */
export function healthLimits(): HealthLimits { const g = globalThis as { __iconflowHealthLimits?: HealthLimits }; return (g.__iconflowHealthLimits ??= newHealthLimits()); }

const reply = (status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ ok: status === 200, message }), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "anon";
const slow = () => reply(429, "Trop d'envois. Réessaie dans une minute.", { "Retry-After": "60" });
const NO_KEY = "Clé refusée. Crée-en une nouvelle dans Cockpit › Connexions.", UNREAD = "Format non reconnu. Vérifie le réglage dans Cockpit › Connexions.", NOTHING = "Envoi reçu, mais aucune mesure lisible : vérifie les mesures choisies et la date.";
/** Code d'une erreur, jamais son texte : PostgreSQL y recopie parfois la ligne refusée. */
const code = (e: unknown) => String((e as { code?: unknown })?.code ?? (e instanceof Error ? e.name : "inconnue")).replace(/[^\w-]/g, "").slice(0, 40);

export async function handleHealth(req: Request, deps: HealthDeps): Promise<Response> {
  if (req.method.toUpperCase() !== "POST") return reply(405, "Cette adresse reçoit seulement les envois (POST) de ton iPhone.", { Allow: "POST" });
  if (deps.limits.calls(ipOf(req), CALLS_MAX, MINUTE)) return slow();
  if (req.url.includes(KEY_PREFIX)) return reply(400, "La clé ne va jamais dans l'adresse : mets-la dans l'en-tête Authorization, puis remplace-la.");
  const key = keyOf(req.headers);
  if (!key) return reply(401, NO_KEY);

  const hash = hashKey(key);
  let found: Awaited<ReturnType<HealthDeps["find"]>> = null;
  try {
    if (deps.limits.key(hash, KEY_MAX, MINUTE)) return slow();
    // Clé jamais vue : au-delà d'un certain nombre par minute, tous visiteurs confondus, on ne va même plus voir en base.
    if (!deps.limits.known.has(hash) && deps.limits.unknown("tous", UNKNOWN_MAX, MINUTE)) return slow();
    found = await deps.find(hash);
    if (!found || !sameHash(found.hash, hash)) { deps.limits.known.delete(hash); return reply(401, NO_KEY); }
    if (deps.limits.known.size >= 100) deps.limits.known.clear();
    deps.limits.known.add(hash);
  } catch (e) {
    deps.logError(`[cockpit] lien santé : clé non vérifiée (${code(e)})`);
    return reply(503, "Indisponible pour le moment. Réessaie plus tard.", { "Retry-After": "300" });
  }

  const { owner } = found;
  const mark = (error: string | null) => deps.mark(owner, hash, error).catch((e) => deps.logError(`[cockpit] lien santé : état non noté (${code(e)})`));
  const text = await readCapped(req).catch(() => null);
  if (text === null) { await mark("Envoi trop lourd : dans l'app, allume « Summarize Data » et choisis un regroupement par jour."); return reply(413, "Envoi trop lourd (256 Ko au plus). Allume « Summarize Data », par jour."); }
  let body: unknown;
  try { body = JSON.parse(text); } catch { await mark(UNREAD); return reply(400, UNREAD); }

  // La base refuse un jour de plus que demain à l'heure UTC ; le téléphone, lui, peut déjà être au lendemain de Paris.
  const now = deps.now(), payload = readHealth(body, { today: dayOf(now), last: addDays(now.toISOString().slice(0, 10), 1) });
  if (!payload) { await mark(UNREAD); return reply(400, UNREAD); }
  if (!payload.rows.length) {
    if (payload.empty) { await mark(null); return reply(200, "Reçu : rien de nouveau."); }
    await mark(NOTHING);
    return reply(400, NOTHING);
  }
  try { await deps.write(owner, payload.rows); }
  catch (e) {
    deps.logError(`[cockpit] lien santé : écriture impossible (${code(e)})`);
    await mark("Le dernier envoi n'a pas pu être enregistré.");
    return reply(503, "Pas enregistré pour le moment. Réessaie plus tard.", { "Retry-After": "300" });
  }
  await mark(null);
  // Le nombre vient de l'envoi, pas de la base : la réponse ne dit rien de ce qui y était.
  return reply(200, `Reçu : ${payload.rows.length} mesure${payload.rows.length > 1 ? "s" : ""}.`);
}
