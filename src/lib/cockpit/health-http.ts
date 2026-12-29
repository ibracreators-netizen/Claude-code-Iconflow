/**
 * POST /api/cockpit/sante : la porte du lien santé. Elle est publique, donc : la clé d'abord, puis le débit, puis la taille,
 * puis le format ; elle n'écrit que des mesures de santé, chez le propriétaire de la clé. Les réponses ne disent rien de ce
 * qui est déjà enregistré, et le journal ne reçoit jamais la clé, ni une mesure, ni le texte d'une erreur de la base.
 *
 * Sans dépendance serveur : la recherche de la clé et l'écriture sont données par la route (ou par la vérification hors ligne).
 */
import { readCapped } from "@/lib/api/http";
import { boundedLimiter, type Limiter } from "@/lib/api/rate-limit";
import { addDays, dayOf } from "@/lib/finance/calc";
import { HEALTH_KEYS, KEY_PREFIX, hashKey, keyOf, readHealth, sameHash, type HealthRow } from "./health";
import type { MeasureKey } from "./types";

export interface HealthLimits {
  calls: Limiter; key: Limiter; unknown: Limiter;
  /** Empreintes déjà reconnues depuis le démarrage. */
  known: Set<string>;
  /** Empreintes enregistrées, relues au plus toutes les dix secondes, et seulement pendant un flot de fausses clés. */
  saved: { at: number; hashes: Set<string> };
}
export interface HealthDeps {
  /** Le propriétaire et l'empreinte enregistrée pour cette clé ; null si elle n'existe pas ou si le compte n'a plus le Cockpit. */
  find(hash: string): Promise<{ owner: string; hash: string } | null>;
  /** Toutes les empreintes enregistrées (une par propriétaire). */
  hashes(): Promise<string[]>;
  write(owner: string, rows: readonly HealthRow[]): Promise<void>;
  /** État de la connexion, pour l'écran Connexions. `error` null : envoi reçu, et `got` dit ce qu'il contenait (« sommeil, pas »). */
  mark(owner: string, hash: string, error: string | null, got: string | null): Promise<void>;
  limits: HealthLimits;
  now: () => Date;
  logError: (line: string) => void;
}
/** Par adresse et par minute, par clé et par minute, et recherches de clés inconnues par minute pour tout le serveur. */
export const CALLS_MAX = 60, KEY_MAX = 30, UNKNOWN_MAX = 300;
const MINUTE = 60_000, FRESH = 10_000;
export const newHealthLimits = (clock?: () => number): HealthLimits => ({ calls: boundedLimiter(2000, clock), key: boundedLimiter(200, clock), unknown: boundedLimiter(1, clock), known: new Set(), saved: { at: 0, hashes: new Set() } });
/** Une seule série par instance, même après un rechargement du module en développement. */
export function healthLimits(): HealthLimits { const g = globalThis as { __iconflowHealthLimits?: HealthLimits }; return (g.__iconflowHealthLimits ??= newHealthLimits()); }

const reply = (status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ ok: status === 200, message }), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });
const ipOf = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "anon";
const slow = () => reply(429, "Trop d'envois. Réessaie dans une minute.", { "Retry-After": "60" });
const NO_KEY = "Clé refusée. Crée-en une nouvelle dans Cockpit › Connexions.", UNREAD = "Format non reconnu. Vérifie le réglage dans Cockpit › Connexions.", NOTHING = "Envoi reçu, mais aucune mesure lisible : vérifie les mesures choisies et la date.";
const BLANK = "Envoi vide : ton iPhone était verrouillé, ou le Raccourci n'a pas l'accès à Santé.";
const SHORT: Partial<Record<MeasureKey, string>> = { sommeil: "sommeil", recuperation: "récupération", vfc: "variabilité cardiaque", fc_repos: "cœur au repos", activite: "activité", pas: "pas", energie: "énergie" };
/** Les mesures d'un envoi, sans leurs valeurs : « sommeil, pas ». */
const contents = (rows: readonly HealthRow[]) => HEALTH_KEYS.filter((k) => rows.some((r) => r.key === k)).map((k) => SHORT[k]!).join(", ");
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
    // Trop de clés jamais vues en une minute, tous visiteurs confondus : on ne cherche plus chacune en base. Une seule liste, relue
    // de temps en temps, laisse passer les vraies, même toute neuves ou juste après un redémarrage.
    if (!deps.limits.known.has(hash) && deps.limits.unknown("tous", UNKNOWN_MAX, MINUTE)) {
      const { saved } = deps.limits, t = deps.now().getTime();
      if (!saved.hashes.has(hash) && Math.abs(t - saved.at) >= FRESH) { saved.at = t; saved.hashes = new Set(await deps.hashes()); }
      if (!saved.hashes.has(hash)) return slow();
    }
    found = await deps.find(hash);
    if (!found || !sameHash(found.hash, hash)) { deps.limits.known.delete(hash); return reply(401, NO_KEY); }
    if (deps.limits.known.size >= 100) deps.limits.known.clear();
    deps.limits.known.add(hash);
  } catch (e) {
    deps.logError(`[cockpit] lien santé : clé non vérifiée (${code(e)})`);
    return reply(503, "Indisponible pour le moment. Réessaie plus tard.", { "Retry-After": "300" });
  }

  const { owner } = found;
  const mark = (error: string | null, got: string | null = null) => deps.mark(owner, hash, error, got).catch((e) => deps.logError(`[cockpit] lien santé : état non noté (${code(e)})`));
  const text = await readCapped(req).catch(() => null);
  if (text === null) { await mark("Envoi trop lourd : dans l'app, allume « Summarize Data » et choisis un regroupement par jour."); return reply(413, "Envoi trop lourd (256 Ko au plus). Allume « Summarize Data », par jour."); }
  let body: unknown;
  try { body = JSON.parse(text); } catch { await mark(UNREAD); return reply(400, UNREAD); }

  // La base refuse un jour de plus que demain à l'heure UTC ; le téléphone, lui, peut déjà être au lendemain de Paris.
  const now = deps.now(), payload = readHealth(body, { today: dayOf(now), last: addDays(now.toISOString().slice(0, 10), 1) });
  if (!payload) { await mark(UNREAD); return reply(400, UNREAD); }
  if (!payload.rows.length) {
    if (payload.empty) { await mark(null, "rien de nouveau"); return reply(200, "Reçu : rien de nouveau."); }
    // Le lien marche, il n'y avait simplement rien à noter : ce n'est pas un refus.
    const why = payload.notes.map((n) => n.text).join(" ");
    if (why && !payload.notes.some((n) => n.fix)) { await mark(null, payload.notes.map((n) => n.short).join(", ")); return reply(200, `Reçu, mais rien à noter. ${why}`); }
    const problem = payload.blank ? BLANK : why || NOTHING;
    await mark(problem);
    return reply(400, problem);
  }
  try { await deps.write(owner, payload.rows); }
  catch (e) {
    deps.logError(`[cockpit] lien santé : écriture impossible (${code(e)})`);
    await mark("Le dernier envoi n'a pas pu être enregistré.");
    return reply(503, "Pas enregistré pour le moment. Réessaie plus tard.", { "Retry-After": "300" });
  }
  await mark(null, [contents(payload.rows), ...payload.notes.map((n) => n.short)].join(", "));
  const more = [payload.skipped ? `${payload.skipped} ligne${payload.skipped > 1 ? "s" : ""} illisible${payload.skipped > 1 ? "s" : ""}, laissée${payload.skipped > 1 ? "s" : ""} de côté.` : "", ...payload.notes.map((n) => n.text)].filter(Boolean).join(" ");
  // Le nombre vient de l'envoi, pas de la base : la réponse ne dit rien de ce qui y était.
  return reply(200, `Reçu : ${payload.rows.length} mesure${payload.rows.length > 1 ? "s" : ""}.${more ? ` ${more}` : ""}`);
}
