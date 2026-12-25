import "server-only";
/**
 * Airwallex, en lecture seule. Ce module ne sait faire que deux choses : demander un jeton, et lire l'une des deux adresses de
 * `READ`. Aucune autre méthode ni adresse ne peut partir d'ici, quoi qu'on lui passe : il ne peut ni envoyer ni déplacer d'argent.
 *
 * Rien de ce que répond la banque n'est écrit dans un journal ni recopié dans un message : ni clé, ni jeton, ni nom, ni réponse
 * brute. Les coordonnées bancaires sont laissées de côté dès la lecture.
 */
import { round2 } from "@/lib/data/money";
import { cleanText } from "@/lib/marketing/payments";
import type { MovementStatus } from "./bank-types";
import { dayOf } from "./calc";
import { checkIban } from "./identifiers";

const LIVE = "https://api.airwallex.com", LOGIN = "/api/v1/authentication/login";
const READ = { soldes: { path: "/api/v1/balances/current", scope: "Balances : Read" }, virements: { path: "/api/v1/deposits", scope: "Deposits : Read" } } as const;
const CALL_MS = 10_000, PAGE = 100, MAX_PAGES = 100;

/** Un message prêt à montrer. `scope` : la seule permission qui manque ; l'autre lecture peut quand même réussir. */
export class AirwallexError extends Error { constructor(message: string, readonly scope: string | null = null) { super(message); this.name = "AirwallexError"; } }
export const missingScope = (scopes: readonly string[]): string => `Il manque ${scopes.length > 1 ? "des permissions" : "une permission"} à la clé Airwallex : ${scopes.map((s) => `« ${s} »`).join(" et ")}. Ajoute-${scopes.length > 1 ? "les" : "la"} dans Airwallex, ou crée une nouvelle clé.`;
const REFUSED = "Airwallex refuse la clé. Vérifie AIRWALLEX_CLIENT_ID et AIRWALLEX_API_KEY chez ton hébergeur, ou crée une nouvelle clé.";
const SILENT = "Airwallex ne répond pas. Nouvel essai dans quelques minutes.", UNREADABLE = "La réponse d'Airwallex est illisible. Nouvel essai dans quelques minutes.";

/* ─── Réglages de l'hébergeur ──────────────────────────────────────────── */

const env = (name: string): string => (process.env[name] ?? "").trim();
/** Les deux variables sont posées (jamais leur valeur). */
export const airwallexReady = (): boolean => !!env("AIRWALLEX_CLIENT_ID") && !!env("AIRWALLEX_API_KEY");
/** La clé ne part que chez Airwallex, en https. Une adresse de cette machine n'est permise que pour les essais, hors production. */
export function airwallexBase(raw = env("AIRWALLEX_API_URL"), production = process.env.NODE_ENV === "production"): string {
  if (!raw) return LIVE;
  let u: URL | null = null; try { u = new URL(raw); } catch { /* refusée plus bas */ }
  const bare = !!u && !u.username && !u.password && u.pathname === "/" && !u.search && !u.hash;
  if (u && bare && u.protocol === "https:" && !u.port && (u.hostname === "airwallex.com" || u.hostname.endsWith(".airwallex.com"))) return u.origin;
  if (u && bare && !production && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
  throw new AirwallexError("AIRWALLEX_API_URL n'est pas une adresse d'Airwallex : retire cette variable chez ton hébergeur.");
}

/* ─── Appels ───────────────────────────────────────────────────────────── */

interface Reply { status: number; body: unknown; wait: number }
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const left = (until: number) => until - Date.now();
/** Un appel, au plus deux fois : une panne passagère (réseau, réponse coupée, 429, 5xx) mérite un second essai, rien d'autre. */
async function call(url: string, init: { method: "GET" | "POST"; headers: Record<string, string> }, until: number): Promise<Reply> {
  for (let attempt = 1; ; attempt++) {
    const r = await once(url, init, until), again = typeof r === "string" || r.status === 429 || r.status >= 500;
    if (!again) return r;
    const wait = typeof r === "string" ? 300 : Math.min(r.wait, 5_000);
    if (attempt === 2 || left(until) < wait + 1_000) throw new AirwallexError(r === "illisible" ? UNREADABLE : typeof r !== "string" && r.status === 429 ? "Airwallex demande de ralentir. Nouvel essai dans quelques minutes." : SILENT);
    await pause(wait);
  }
}
async function once(url: string, init: { method: "GET" | "POST"; headers: Record<string, string> }, until: number): Promise<Reply | "muet" | "illisible"> {
  if (left(until) <= 0) return "muet";
  try {
    // Une redirection emmènerait la clé ailleurs : elle est refusée. Le délai couvre aussi la lecture de la réponse.
    const res = await fetch(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(Math.min(CALL_MS, left(until))) });
    const text = await res.text(), seconds = Number(res.headers.get("retry-after"));
    let body: unknown = null; try { body = JSON.parse(text); } catch { if (res.ok) return "illisible"; }
    return { status: res.status, body, wait: seconds > 0 ? seconds * 1000 : 800 };
  } catch { return "muet"; } // l'erreur d'origine peut contenir l'adresse et ses paramètres : elle ne sort pas d'ici
}
const field = (o: unknown, key: string): unknown => (typeof o === "object" && o !== null ? (o as Record<string, unknown>)[key] : undefined);

/* ─── Jeton ────────────────────────────────────────────────────────────── */

/** Gardé en mémoire (jamais ailleurs) jusqu'à une minute avant sa fin ; une seule demande à la fois pour tout le serveur. */
interface Token { value: string; until: number; of: string }
const memory = globalThis as unknown as { __iconflowAirwallex?: { token: Token | null; asking: Promise<Token> | null } };
const box = () => (memory.__iconflowAirwallex ??= { token: null, asking: null });
async function token(base: string, until: number): Promise<Token> {
  const b = box(), of = `${base}|${env("AIRWALLEX_CLIENT_ID")}|${env("AIRWALLEX_ACCOUNT_ID")}`;
  if (b.token && b.token.of === of && b.token.until > Date.now() + 60_000) return b.token;
  b.asking ??= login(base, of, until).finally(() => { b.asking = null; });
  return (b.token = await b.asking);
}
async function login(base: string, of: string, until: number): Promise<Token> {
  const account = env("AIRWALLEX_ACCOUNT_ID");
  const { status, body } = await call(base + LOGIN, { method: "POST", headers: { "x-client-id": env("AIRWALLEX_CLIENT_ID"), "x-api-key": env("AIRWALLEX_API_KEY"), ...(account ? { "x-login-as": account } : {}) } }, until);
  if (status === 401) throw new AirwallexError(field(body, "code") === "credentials_expired" ? "La clé Airwallex a expiré : crée une nouvelle clé, puis remplace-la chez ton hébergeur." : REFUSED);
  if (status >= 400) throw new AirwallexError(account ? "Airwallex refuse l'accès à ce compte : vérifie AIRWALLEX_ACCOUNT_ID chez ton hébergeur, ou retire cette variable." : REFUSED);
  const value = field(body, "token"), end = instant(field(body, "expires_at"));
  if (typeof value !== "string" || !value) throw new AirwallexError(UNREADABLE);
  return { value, until: end ?? Date.now() + 10 * 60_000, of };
}
async function read(what: keyof typeof READ, query: Record<string, string>, until: number): Promise<unknown> {
  const base = airwallexBase(), { path, scope } = READ[what], url = `${base}${path}${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ""}`;
  for (let attempt = 1; ; attempt++) {
    const t = await token(base, until), { status, body } = await call(url, { method: "GET", headers: { authorization: `Bearer ${t.value}` } }, until);
    if (status < 300) return body;
    if (status === 401 && attempt === 1) { const b = box(); if (b.token?.value === t.value) b.token = null; continue; } // jeton périmé avant l'heure
    if (status === 401) throw new AirwallexError(REFUSED);
    if (status === 403) throw new AirwallexError(missingScope([scope]), scope);
    throw new AirwallexError(`Airwallex a refusé la lecture des ${what} (code ${status}).`);
  }
}

/* ─── Lire ─────────────────────────────────────────────────────────────── */

export interface BalanceLine { currency: string; amount: number }
export interface Deposit { external_id: string; status: MovementStatus; amount: number; currency: string; received_on: string; payer: string | null; reference: string | null; own: boolean }

/** Une date d'Airwallex, en millisecondes : le décalage arrive souvent sans deux-points (« +0800 »). null si elle est illisible. */
export function instant(raw: unknown): number | null {
  const r = typeof raw === "string" ? /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i.exec(raw.trim()) : null; if (!r) return null;
  const zone = !r[3] || /z/i.test(r[3]) ? "Z" : `${r[3].slice(0, 3)}:${r[3].slice(3).replace(":", "") || "00"}`, ms = Date.parse(`${r[1]}T${r[2] ?? "00:00"}${zone}`);
  return Number.isFinite(ms) ? ms : null;
}
const amountOf = (v: unknown): number | null => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) ? round2(n) : null; };
const currencyOf = (v: unknown): string | null => { const c = typeof v === "string" ? v.trim().toUpperCase() : ""; return /^[A-Z]{3}$/.test(c) ? c : null; };
/** Un IBAN glissé dans un libellé n'est pas gardé. Une année juste après deux lettres est un numéro de facture, pas une clé d'IBAN. */
export function withoutIban(text: string): string {
  return text.replace(/\b[A-Z]{2}(?!20[23]\d)\d{2}[A-Z0-9 ]{11,40}/gi, (run) => {
    for (let n = run.length; n >= 15; n--) if (run[n - 1] !== " " && checkIban(run.slice(0, n)).ok) return `[compte]${run.slice(n)}`;
    return run;
  });
}
const label = (v: unknown, max: number): string | null => withoutIban(cleanText(v)).slice(0, max).trim() || null;
/** Un statut inconnu attend : le virement se voit, sans pouvoir payer une facture. */
const STATUS: Record<string, MovementStatus> = { PENDING: "en_attente", SETTLED: "recu", REJECTED: "annule", REVERSED: "annule" };

/** Ce qu'on garde d'un virement reçu. null : montant, devise, date ou identifiant illisibles ; la ligne est laissée de côté. */
export function toDeposit(raw: unknown, today: string): Deposit | null {
  const id = field(raw, "id"), amount = amountOf(field(raw, "amount")), currency = currencyOf(field(raw, "currency")), status = field(raw, "status");
  const made = instant(field(raw, "created_at")), day = [instant(field(raw, "settled_at")), made].map((ms) => (ms === null ? null : dayOf(ms))).find((d) => d !== null && d <= today) ?? null;
  if (typeof id !== "string" || !id || id.length > 80 || amount === null || amount <= 0 || amount >= 1e10 || !currency || !day || typeof status !== "string") return null;
  const payer = field(raw, "payer"), name = [field(payer, "name"), field(field(payer, "bank_account"), "name"), field(field(payer, "digital_wallet"), "account_name")].map((n) => label(n, 160)).find(Boolean) ?? null;
  return { external_id: id, status: STATUS[status.toUpperCase()] ?? "en_attente", amount, currency, received_on: day, payer: name, reference: label(field(raw, "reference"), 300), own: field(raw, "type") === "DIRECT_DEBIT" };
}

/** Le solde disponible de chaque devise, comme l'affiche Airwallex : celles qui ne sont pas à zéro, et l'euro toujours. */
export async function readBalances(until: number): Promise<BalanceLine[]> {
  const body = await read("soldes", {}, until); if (!Array.isArray(body)) throw new AirwallexError(UNREADABLE);
  const lines = body.flatMap((r): BalanceLine[] => { const currency = currencyOf(field(r, "currency")), amount = amountOf(field(r, "available_amount")) ?? amountOf(field(r, "total_amount")); return currency && amount !== null ? [{ currency, amount }] : []; });
  if (body.length && !lines.length) throw new AirwallexError(UNREADABLE);
  return [...lines.filter((l) => l.currency === "EUR" || l.amount !== 0), ...(lines.some((l) => l.currency === "EUR") ? [] : [{ currency: "EUR", amount: 0 }])];
}

/** Les virements créés entre deux instants (31 jours au plus), toutes pages lues. `skipped` : lignes illisibles, laissées de côté. */
export async function readDeposits(from: number, to: number, today: string, until: number): Promise<{ rows: Deposit[]; skipped: number }> {
  const rows = new Map<string, Deposit>(), iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"); let skipped = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await read("virements", { from_created_at: iso(from), to_created_at: iso(to), page_num: String(page), page_size: String(PAGE) }, until), items = field(body, "items");
    if (!Array.isArray(items)) throw new AirwallexError(UNREADABLE);
    for (const item of items) { const d = toDeposit(item, today); if (d) rows.set(d.external_id, d); else skipped++; }
    if (field(body, "has_more") !== true || !items.length) return { rows: [...rows.values()], skipped };
  }
  throw new AirwallexError(UNREADABLE);
}
