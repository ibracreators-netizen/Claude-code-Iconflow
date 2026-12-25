/**
 * Jeton du cockpit fondateur : un seul jeton, créé par un administrateur à accès complet dans Studio › Paramètres, qui
 * donne à une application côté serveur (le cockpit) les mêmes droits que ce compte, par l'API REST /api/v1 et par MCP.
 *
 * Rien n'est stocké en plus dans la base (aucune migration) :
 *   • le jeton n'est jamais enregistré : « ifc_<charge>.<signature> », où charge = base64url(JSON { sub, v, n }) (le
 *     compte qui l'a créé, la version et un nombre aléatoire tiré à chaque création ou remplacement) et signature =
 *     HMAC-SHA256(clé, charge), avec une clé DÉRIVÉE d'un secret serveur (la clé service de Supabase en ligne, un secret
 *     fixe de démo sans base) ;
 *   • seul le réglage { enabled, version, nonce, created_at, created_by } est gardé, dans app_settings (clé « cockpit_api ») :
 *     la RLS de cette table n'y autorise que la lecture (membres de l'agence) ; seule la clé service l'écrit
 *     (setting-source.ts). Ce qu'un membre peut y lire ne permet pas de fabriquer le jeton : il manque la clé du serveur ;
 *   • « Remplacer le jeton » = version + 1 et nouveau nombre aléatoire : l'ancien cesse aussitôt de marcher, et aucun
 *     ancien jeton ne revient jamais, même si le réglage est effacé puis recréé. « Accès actif » coupé : aucun jeton ne passe ;
 *   • le jeton est celui de l'administrateur qui l'a créé : lui seul peut l'afficher, le copier, ou rallumer un accès
 *     coupé. Un autre administrateur à accès complet peut seulement couper l'accès ou remplacer le jeton (il en devient
 *     alors le créateur) ;
 *   • chaque écriture du réglage est conditionnelle (sur la ligne lue) : deux clics simultanés ne peuvent pas remettre
 *     une ancienne version (voir SettingSource).
 *
 * Vérifié à CHAQUE requête : format, signature (en temps constant), réglage actif, même version, même nombre aléatoire,
 * même créateur, puis le compte existe, n'est pas désactivé et a toujours l'accès complet. Sinon : une seule réponse,
 * « Jeton invalide ou révoqué. »
 *
 * Ce module ne dépend que de node:crypto : il sert au serveur et au script de vérification hors ligne
 * (scripts/cockpit-api-selfcheck.ts).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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

export interface CockpitSetting { enabled: boolean; version: number; nonce: string; created_at: string | null; created_by: string | null }
const MAX_VERSION = Number.MAX_SAFE_INTEGER - 1;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
/** Nombre aléatoire du jeton : 16 octets en base64url (22 caractères). */
const NONCE_RE = /^[A-Za-z0-9_-]{22}$/;
export const newNonce = () => randomBytes(16).toString("base64url");

/** Réglage lu dans app_settings, nettoyé. null : aucun jeton n'a encore été créé (ou réglage illisible ou incomplet). */
export function parseSetting(raw: unknown): CockpitSetting | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.version !== "number" || !Number.isInteger(r.version) || r.version < 1 || r.version > MAX_VERSION) return null;
  if (typeof r.created_by !== "string" || !ID_RE.test(r.created_by)) return null;
  if (typeof r.nonce !== "string" || !NONCE_RE.test(r.nonce)) return null;
  return {
    enabled: r.enabled === true,
    version: r.version,
    nonce: r.nonce,
    created_at: typeof r.created_at === "string" ? r.created_at.slice(0, 40) : null,
    created_by: r.created_by,
  };
}
/**
 * « Créer le jeton » la première fois, puis « Remplacer le jeton » : version suivante et nouveau nombre aléatoire, au nom
 * de l'administrateur qui le fait. Même si la version repart de 1 (réglage effacé), le jeton est neuf.
 */
export function nextSetting(current: CockpitSetting | null, adminId: string, now = new Date(), nonce = newNonce()): CockpitSetting {
  if (!ID_RE.test(adminId)) throw new Error("Compte invalide.");
  if (!NONCE_RE.test(nonce)) throw new Error("Nombre aléatoire invalide.");
  return { enabled: true, version: (current?.version ?? 0) + 1, nonce, created_at: now.toISOString(), created_by: adminId };
}

/**
 * Où vit le réglage : une ligne (valeur brute + marque d'écriture), lue puis réécrite seulement si elle n'a pas changé
 * entre-temps. En production : app_settings, avec la clé service (setting-source.ts) ; sans base et pendant les
 * vérifications : la mémoire (memorySettingSource).
 */
export interface SettingRow { raw: unknown; stamp: string }
export interface SettingSource {
  read(): Promise<SettingRow | null>;
  /** Écrit `next` si la ligne est toujours `seen` (null : seulement si elle n'existe pas). Faux si elle a changé entre-temps. */
  write(seen: SettingRow | null, next: CockpitSetting): Promise<boolean>;
}
/** Deux changements en même temps (deux onglets, deux administrateurs) : le second est refusé, rien n'est écrasé. */
export const SETTING_CHANGED = "Le jeton vient de changer : recharge la page.";
export class SettingConflict extends Error { constructor() { super(SETTING_CHANGED); this.name = "SettingConflict"; } }

export async function readSettingFrom(src: SettingSource): Promise<CockpitSetting | null> { return parseSetting((await src.read())?.raw); }
/** « Créer » ou « Remplacer » : écrit la version suivante, seulement sur la ligne lue. */
export async function issueSetting(src: SettingSource, adminId: string, now = new Date()): Promise<CockpitSetting> {
  const seen = await src.read();
  const next = nextSetting(parseSetting(seen?.raw), adminId, now);
  if (!(await src.write(seen, next))) throw new SettingConflict();
  return next;
}
/**
 * « Accès actif » : ne change que `enabled` (même version, même jeton), et refuse si le jeton a changé entre-temps.
 * Couper : tout administrateur à accès complet. Rallumer : seulement l'administrateur qui a créé le jeton (un autre
 * remettrait en service, au nom du créateur, un jeton qu'il ne peut pas voir) ; lui peut le remplacer.
 */
export async function toggleSetting(src: SettingSource, enabled: boolean, viewerId: string, ownerName: (ownerId: string) => Promise<string | null> = async () => null): Promise<CockpitSetting> {
  const seen = await src.read();
  const cur = parseSetting(seen?.raw);
  if (!seen || !cur) throw new Error("Crée d'abord le jeton.");
  if (enabled === true && cur.created_by !== viewerId) {
    const name = cur.created_by ? await ownerName(cur.created_by).catch(() => null) : null;
    throw new Error(`Seul ${name ?? "l'administrateur qui a créé ce jeton"} peut rallumer l'accès. Remplace le jeton pour qu'il passe à ton nom.`);
  }
  const next: CockpitSetting = { ...cur, enabled: enabled === true };
  if (!(await src.write(seen, next))) throw new SettingConflict();
  return next;
}
/** Réglage en mémoire (démo sans base, vérifications) : même règle d'écriture conditionnelle que la base. */
export function memorySettingSource(bag: Record<string, unknown>, slot = "__cockpit_api"): SettingSource {
  return {
    async read() {
      const row = bag[slot] as SettingRow | undefined;
      return row ? { raw: JSON.parse(JSON.stringify(row.raw)), stamp: row.stamp } : null;
    },
    async write(seen, next) {
      const row = bag[slot] as SettingRow | undefined;
      if (seen ? !row || row.stamp !== seen.stamp : !!row) return false;
      bag[slot] = { raw: JSON.parse(JSON.stringify(next)), stamp: randomBytes(12).toString("base64url") };
      return true;
    },
  };
}

/* ─────────────────────────── Jeton ─────────────────────────── */

/** Clé dérivée du secret serveur : SHA-256(« iconflow-cockpit-api: » + secret). */
export const deriveKey = (secret: string): Buffer => createHash("sha256").update(`iconflow-cockpit-api:${secret}`, "utf8").digest();
const sign = (key: Buffer, body: string) => createHmac("sha256", key).update(`cockpit-api:${body}`, "utf8").digest("base64url");

/** Format : « ifc_ », la charge (base64url), un point, la signature (43 caractères base64url). */
export const TOKEN_RE = /^ifc_[A-Za-z0-9_-]{8,400}\.[A-Za-z0-9_-]{43}$/;
export const looksLikeToken = (t: unknown): t is string => typeof t === "string" && TOKEN_RE.test(t);

/** Le jeton du réglage, au nom de son créateur. Toujours le même tant que le réglage ne change pas (il peut être réaffiché). */
export function tokenFor(key: Buffer, setting: Pick<CockpitSetting, "version" | "nonce" | "created_by">): string {
  if (!setting.created_by) throw new Error("Jeton sans créateur.");
  if (!NONCE_RE.test(setting.nonce)) throw new Error("Jeton sans nombre aléatoire.");
  const body = Buffer.from(JSON.stringify({ sub: setting.created_by, v: setting.version, n: setting.nonce }), "utf8").toString("base64url");
  return `${TOKEN_PREFIX}${body}.${sign(key, body)}`;
}

/**
 * « Afficher » et « Copier » : le jeton en clair, seulement pour l'administrateur qui l'a créé. Un co-administrateur qui
 * le copierait garderait l'accès complet après avoir été désactivé ou rétrogradé, et ses actions seraient au nom du
 * créateur. Les autres administrateurs peuvent couper l'accès ou remplacer le jeton (qui passe alors à leur nom).
 */
export function revealToken(key: Buffer, setting: CockpitSetting | null, viewerId: string, ownerName: string | null = null): string {
  if (!setting) throw new Error("Crée d'abord le jeton.");
  if (setting.created_by !== viewerId) throw new Error(`Seul ${ownerName ?? "l'administrateur qui l'a créé"} peut afficher ce jeton. Remplace-le pour qu'il passe à ton nom.`);
  return tokenFor(key, setting);
}

/** Comparaison en temps constant (longueurs différentes : faux, sans comparer). */
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Charge d'un jeton bien formé ET bien signé, ou null. Ne dit rien de la version ni du compte. Aucune lecture en base. */
export function readToken(key: Buffer, token: unknown): { sub: string; v: number; n: string } | null {
  if (!looksLikeToken(token)) return null;
  const dot = token.lastIndexOf(".");
  const body = token.slice(TOKEN_PREFIX.length, dot), sig = token.slice(dot + 1);
  if (!sameSecret(sig, sign(key, body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { sub?: unknown; v?: unknown; n?: unknown };
    if (typeof p.sub !== "string" || !ID_RE.test(p.sub) || typeof p.v !== "number" || !Number.isInteger(p.v) || p.v < 1) return null;
    if (typeof p.n !== "string" || !NONCE_RE.test(p.n)) return null;
    return { sub: p.sub, v: p.v, n: p.n };
  } catch { return null; }
}
/** Signature juste (calcul local, sans base) : seul un jeton signé par ce serveur compte dans la limite par jeton. */
export const signatureOk = (key: Buffer | null, token: unknown): boolean => !!key && readToken(key, token) !== null;

/**
 * Le jeton reçu ouvre-t-il l'API ? Signature juste, réglage actif, version et nombre aléatoire actuels, créé par le compte
 * inscrit dans le réglage. Renvoie l'identifiant du compte, ou null (une seule réponse pour toutes les raisons).
 */
export function tokenSubject(key: Buffer, setting: CockpitSetting | null, token: unknown): string | null {
  const p = readToken(key, token);
  if (!p || !setting || !setting.enabled || p.v !== setting.version || p.sub !== setting.created_by || !sameSecret(p.n, setting.nonce)) return null;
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
/**
 * Ce que la carte montre avant « Afficher » : au créateur, son jeton masqué avec ses 4 derniers caractères (pour le
 * reconnaître) ; à un autre administrateur, rien du jeton, pas même ces caractères.
 */
export const maskedFor = (key: Buffer, setting: CockpitSetting, viewerId: string) => (setting.created_by === viewerId ? maskToken(tokenFor(key, setting)) : maskToken(""));
/** Jamais un jeton du cockpit ni un en-tête Bearer dans un journal. */
export const redactTokens = (s: string) => s
  .replace(/ifc_[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?/g, "ifc_[jeton]").replace(/ifs_[A-Za-z0-9_-]+/g, "ifs_[clé]")
  .replace(/(bearer\s+)[^\s"',;]+/gi, "$1[jeton]");
/** Clé du limiteur de débit : une empreinte courte du jeton, jamais le jeton lui-même. */
export const rateKey = (token: string) => `cockpit:${createHash("sha256").update(token, "utf8").digest("base64url").slice(0, 22)}`;
