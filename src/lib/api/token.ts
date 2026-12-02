/**
 * Jeton du cockpit fondateur : un seul jeton, créé par un administrateur à accès complet dans Studio › Paramètres, qui
 * donne à une application côté serveur (le cockpit) les mêmes droits que ce compte, par l'API REST /api/v1 et par MCP.
 *
 * Rien n'est stocké en plus dans la base (aucune migration) :
 *   • le jeton n'est jamais enregistré : « ifc_<charge>.<signature> », où charge = base64url(JSON { sub, v }) (le compte
 *     qui l'a créé et la version) et signature = HMAC-SHA256(clé, charge), avec une clé DÉRIVÉE d'un secret serveur
 *     (la clé service de Supabase en ligne, un secret fixe de démo sans base) ;
 *   • seul le réglage { enabled, version, created_at, created_by } est gardé, dans marketing_settings (clé « cockpit_api »),
 *     lu et écrit avec la clé service seulement. La version seule ne permet pas de fabriquer le jeton ;
 *   • « Remplacer le jeton » = version + 1 : l'ancien cesse aussitôt de marcher. « Accès actif » coupé : aucun jeton ne passe.
 *
 * Vérifié à CHAQUE requête : format, signature (en temps constant), réglage actif, même version, même créateur, puis le
 * compte existe, n'est pas désactivé et a toujours l'accès complet. Sinon : une seule réponse, « Jeton invalide ou révoqué. »
 *
 * Ce module ne dépend que de node:crypto : il sert au serveur et au script de vérification hors ligne
 * (scripts/cockpit-api-selfcheck.ts).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SETTING_KEY = "cockpit_api";
export const TOKEN_PREFIX = "ifc_";
/** Secret fixe des essais sans base (démo, développement). En ligne, c'est la clé service de Supabase. */
export const DEMO_SECRET = "demo-cockpit-api";
/** Le seul message d'un refus d'authentification, quelle qu'en soit la raison. */
export const INVALID_TOKEN = "Jeton invalide ou révoqué.";
/** Débit autorisé par jeton. */
export const RATE_MAX = 120;
export const RATE_WINDOW_MS = 60_000;

/* ─────────────────────────── Réglage ─────────────────────────── */

export interface CockpitSetting { enabled: boolean; version: number; created_at: string | null; created_by: string | null }
const MAX_VERSION = Number.MAX_SAFE_INTEGER - 1;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Réglage lu dans marketing_settings, nettoyé. null : aucun jeton n'a encore été créé (ou réglage illisible). */
export function parseSetting(raw: unknown): CockpitSetting | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.version !== "number" || !Number.isInteger(r.version) || r.version < 1 || r.version > MAX_VERSION) return null;
  if (typeof r.created_by !== "string" || !ID_RE.test(r.created_by)) return null;
  return {
    enabled: r.enabled === true,
    version: r.version,
    created_at: typeof r.created_at === "string" ? r.created_at.slice(0, 40) : null,
    created_by: r.created_by,
  };
}
/** « Créer le jeton » la première fois, puis « Remplacer le jeton » : version suivante, au nom de l'administrateur qui le fait. */
export function nextSetting(current: CockpitSetting | null, adminId: string, now = new Date()): CockpitSetting {
  if (!ID_RE.test(adminId)) throw new Error("Compte invalide.");
  return { enabled: true, version: (current?.version ?? 0) + 1, created_at: now.toISOString(), created_by: adminId };
}

/* ─────────────────────────── Jeton ─────────────────────────── */

/** Clé dérivée du secret serveur : SHA-256(« iconflow-cockpit-api: » + secret). */
export const deriveKey = (secret: string): Buffer => createHash("sha256").update(`iconflow-cockpit-api:${secret}`, "utf8").digest();
const sign = (key: Buffer, body: string) => createHmac("sha256", key).update(`cockpit-api:${body}`, "utf8").digest("base64url");

/** Format : « ifc_ », la charge (base64url), un point, la signature (43 caractères base64url). */
export const TOKEN_RE = /^ifc_[A-Za-z0-9_-]{8,400}\.[A-Za-z0-9_-]{43}$/;
export const looksLikeToken = (t: unknown): t is string => typeof t === "string" && TOKEN_RE.test(t);

/** Le jeton d'une version, au nom de son créateur. Toujours le même pour une même clé, un même compte et une même version. */
export function tokenFor(key: Buffer, setting: Pick<CockpitSetting, "version" | "created_by">): string {
  if (!setting.created_by) throw new Error("Jeton sans créateur.");
  const body = Buffer.from(JSON.stringify({ sub: setting.created_by, v: setting.version }), "utf8").toString("base64url");
  return `${TOKEN_PREFIX}${body}.${sign(key, body)}`;
}

/** Comparaison en temps constant (longueurs différentes : faux, sans comparer). */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Charge d'un jeton bien formé ET bien signé, ou null. Ne dit rien de la version ni du compte. */
export function readToken(key: Buffer, token: unknown): { sub: string; v: number } | null {
  if (!looksLikeToken(token)) return null;
  const dot = token.lastIndexOf(".");
  const body = token.slice(TOKEN_PREFIX.length, dot), sig = token.slice(dot + 1);
  if (!sameSecret(sig, sign(key, body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { sub?: unknown; v?: unknown };
    if (typeof p.sub !== "string" || !ID_RE.test(p.sub) || typeof p.v !== "number" || !Number.isInteger(p.v) || p.v < 1) return null;
    return { sub: p.sub, v: p.v };
  } catch { return null; }
}

/**
 * Le jeton reçu ouvre-t-il l'API ? Signature juste, réglage actif, version actuelle, créé par le compte inscrit dans le
 * réglage. Renvoie l'identifiant du compte, ou null (une seule réponse pour toutes les raisons).
 */
export function tokenSubject(key: Buffer, setting: CockpitSetting | null, token: unknown): string | null {
  const p = readToken(key, token);
  if (!p || !setting || !setting.enabled || p.v !== setting.version || p.sub !== setting.created_by) return null;
  return p.sub;
}

/** Compte qui peut porter le jeton : il existe, n'est pas désactivé, et a toujours l'accès complet (membre agence sans liste de modules). */
export interface AccountLike { id: string; role: string; permissions: unknown; disabled_at: string | null }
export const accountAllowed = (p: AccountLike | null | undefined): boolean => !!p && p.role === "agency" && p.permissions === null && !p.disabled_at;

/**
 * Authentification complète d'une requête : le jeton, le réglage, puis le compte relu à chaque fois. Les sources sont
 * injectées (base en production, mémoire en démo et pendant les vérifications) ; toute erreur de lecture vaut un refus.
 */
export async function authenticate<P extends AccountLike, C>(token: unknown, src: {
  key: Buffer | null;
  setting: () => Promise<CockpitSetting | null>;
  account: (id: string) => Promise<P | null>;
  build: (account: P) => Promise<C>;
}): Promise<C | null> {
  if (!src.key || !looksLikeToken(token)) return null;
  // Signature vérifiée avant toute lecture en base : un jeton fabriqué ne coûte qu'un calcul.
  if (!readToken(src.key, token)) return null;
  let setting: CockpitSetting | null;
  try { setting = await src.setting(); } catch { return null; }
  const sub = tokenSubject(src.key, setting, token);
  if (!sub) return null;
  let account: P | null;
  try { account = await src.account(sub); } catch { return null; }
  if (!account || account.id !== sub || !accountAllowed(account)) return null;
  return src.build(account);
}

/* ─────────────────────────── En-têtes, adresse, journaux ─────────────────────────── */

/** Jeton de l'en-tête « Authorization: Bearer … », ou null. */
export function bearerOf(headers: Headers): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(headers.get("authorization") ?? "");
  return m ? m[1] : null;
}
/** Paramètres d'adresse qui ressemblent à un jeton : refusés, même si le jeton est bon (il finirait dans les journaux). */
const URL_SECRET_PARAMS = new Set(["token", "jeton", "access_token", "api_key", "apikey", "key", "bearer", "authorization", "auth"]);
export function tokenInUrl(url: URL): boolean {
  for (const [k, v] of url.searchParams) if (URL_SECRET_PARAMS.has(k.toLowerCase()) || v.includes(TOKEN_PREFIX)) return true;
  return url.pathname.includes(TOKEN_PREFIX);
}
/** Jeton masqué pour l'affichage : « ifc_••••••••a1b2 ». */
export const maskToken = (t: string) => `${TOKEN_PREFIX}${"•".repeat(12)}${t.slice(-4)}`;
/** Jamais un jeton du cockpit ni un en-tête Bearer dans un journal. */
export const redactTokens = (s: string) => s
  .replace(/ifc_[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?/g, "ifc_[jeton]")
  .replace(/(bearer\s+)[^\s"',;]+/gi, "$1[jeton]");
/** Clé du limiteur de débit : une empreinte courte du jeton, jamais le jeton lui-même. */
export const rateKey = (token: string) => `cockpit:${createHash("sha256").update(token, "utf8").digest("base64url").slice(0, 22)}`;
