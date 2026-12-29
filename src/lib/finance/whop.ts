import "server-only";
/**
 * Whop, en lecture seule. Ce module ne sait lire que les trois adresses de `READ` : à qui est la clé, les ventes, les versements vers la
 * banque. Aucune autre méthode ni adresse ne peut partir d'ici : il ne peut ni rembourser, ni encaisser, ni déplacer d'argent.
 *
 * Rien de ce que répond Whop n'est écrit dans un journal ni recopié dans un message : ni clé, ni nom, ni e-mail, ni réponse brute.
 */
import { cents, round2 } from "@/lib/data/money";
import { cleanText } from "@/lib/safe-url";
import { textOf } from "./airwallex";
import type { MovementStatus } from "./bank-types";
import { addDays, dayOf } from "./calc";

const LIVE = "https://api.whop.com", VERSION = "2026-12-23";
const READ = { compte: "/api/v1/accounts/me", ventes: "/api/v1/payments", versements: "/api/v1/payouts" } as const;
const CALL_MS = 10_000, PAGE = 100, MAX_PAGES = 20;
/** Les ventes sont lues sur un an, comme les virements. */
const HISTORY_DAYS = 365;

/** Une vente encaissée sur Whop. `amount` : ce que le client a payé, moins ce qui lui a été remboursé. */
export interface WhopPayment {
  id: string; status: MovementStatus; gross: number; refunded: number; amount: number; currency: string;
  /** Ce que Whop a gardé. null : inconnu, ou compté dans une autre devise. */
  fee: number | null;
  paid_on: string; payer: string | null; email: string | null; label: string | null;
  /** Le client conteste ce paiement : l'argent peut repartir. */
  dispute: boolean;
}
/** Un versement de Whop vers la banque. Il arrive ensuite sur Airwallex, où ce n'est pas une nouvelle vente. */
export interface WhopPayout { id: string; amounts: { amount: number; currency: string }[]; sent_on: string; arrives_on: string | null; status: "en_route" | "arrive" | "annule"; /** Ce que la banque peut recopier dans le libellé du virement. */ marks: string[] }
export interface WhopAccount {
  /** « biz_… », ou « cle-1 » tant que Whop ne le dit pas. */ id: string; name: string; /** Whop a donné son nom : il faut pour ça le droit « company:basic:read ». */ named: boolean; payments: WhopPayment[];
  /** null : la clé n'a pas le droit de les lire. `late` : ils n'ont pas répondu cette fois, ceux d'avant restent bons. */ payouts: WhopPayout[] | null; late: boolean;
  /** Ventes plus anciennes que la dernière page lue. */ cut: boolean;
}

/** Un message prêt à montrer. `refused` : la clé elle-même, inutile d'insister. */
export class WhopError extends Error { constructor(message: string, readonly refused = false) { super(message); this.name = "WhopError"; } }
const SILENT = "Whop ne répond pas. Nouvel essai dans quelques minutes.", UNREADABLE = "La réponse de Whop est illisible. Nouvel essai dans quelques minutes.";

/* ─── Réglages de l'hébergeur ──────────────────────────────────────────── */

export type WhopSlot = 1 | 2;
const NAMES: Record<WhopSlot, string> = { 1: "WHOP_API_KEY", 2: "WHOP_API_KEY_2" };
const env = (name: string): string => (process.env[name] ?? "").trim();
/** Les comptes dont la clé est posée (jamais sa valeur). */
export const whopSlots = (): WhopSlot[] => ([1, 2] as const).filter((n) => !!env(NAMES[n]));
function keyOf(slot: WhopSlot): string {
  const v = env(NAMES[slot]); if (v && /^[\x21-\x7E]*$/.test(v)) return v;
  throw new WhopError(`La clé du compte Whop ${slot} est mal recopiée : relance la commande Whop dans le terminal.`, true);
}
/** La clé ne part que chez Whop, en https. Une adresse de cette machine n'est permise que pour les essais, hors production. */
export function whopBase(raw = env("WHOP_API_URL"), production = process.env.NODE_ENV === "production"): string {
  if (!raw) return LIVE;
  let u: URL | null = null; try { u = new URL(raw); } catch { /* refusée plus bas */ }
  if (u && u.pathname === "/" && !u.search && !u.username && !production && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return u.origin;
  throw new WhopError("WHOP_API_URL n'est pas permise ici : retire cette variable chez ton hébergeur.", true);
}

/* ─── Appels ───────────────────────────────────────────────────────────── */

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {}), list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Un appel, au plus deux fois : une panne passagère (réseau, 429, 5xx) mérite un second essai, rien d'autre. */
async function get(slot: WhopSlot, what: keyof typeof READ, params: Record<string, string>, until: number): Promise<{ status: number; body: Json }> {
  const key = keyOf(slot), url = `${whopBase()}${READ[what]}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;
  for (let attempt = 1; ; attempt++) {
    let status = 0, text: string | null = null, wait = 800;
    try {
      const left = until - Date.now(); if (left <= 0) throw new Error("temps");
      // Une redirection emmènerait la clé ailleurs : elle est refusée. Le délai couvre aussi la lecture de la réponse.
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, "Api-Version-Date": VERSION, Accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(Math.min(CALL_MS, left)) });
      status = res.status; wait = Math.min(5_000, (Number(res.headers.get("retry-after")) || 0.8) * 1000);
      text = await textOf(res);
    } catch { status = 0; } // l'erreur d'origine peut contenir l'adresse et ses paramètres : elle ne sort pas d'ici
    if (status && status !== 429 && status < 500) {
      if (status === 401) throw new WhopError(`Whop refuse la clé du compte ${slot} : relance la commande Whop dans le terminal, avec une nouvelle clé.`, true);
      let body: unknown = null; try { body = text === null ? null : JSON.parse(text); } catch { /* illisible */ }
      if (status < 300 && !body) throw new WhopError(UNREADABLE);
      return { status, body: obj(body) };
    }
    if (attempt === 2 || until - Date.now() < wait + 1_000) throw new WhopError(status === 429 ? "Whop demande de ralentir. Nouvel essai dans quelques minutes." : SILENT);
    await pause(wait);
  }
}

const biz = (v: unknown): string | null => { const id = str(v); return id && /^biz_[A-Za-z0-9]{1,60}$/.test(id) ? id : null; };
/** Le compte, ses ventes sur un an (les plus récentes d'abord) et ses versements. */
export async function readWhop(slot: WhopSlot, until: number, today = dayOf(new Date())): Promise<WhopAccount> {
  const since = addDays(today, -HISTORY_DAYS), me = await get(slot, "compte", {}, until);
  // 403 : la clé marche, mais ne dit pas à qui elle est.
  if (me.status >= 300 && me.status !== 403) throw new WhopError(UNREADABLE);
  const title = cleanText(me.body.title).slice(0, 80), name = title || `Whop ${slot}`, payments: WhopPayment[] = [];
  let id = biz(me.body.id), after: string | null = null, cut = false;
  for (let page = 1; ; page++) {
    const r = await get(slot, "ventes", { first: String(PAGE), order: "created_at", direction: "desc", created_after: `${since}T00:00:00Z`, ...(after ? { after } : {}) }, until);
    if (r.status === 403) throw new WhopError(`Il manque un droit à la clé${title ? ` de « ${title} »` : ` du compte ${slot}`} : « payment:basic:read ». Ajoute-le dans Whop.`, true);
    if (r.status >= 300 || !Array.isArray(r.body.data)) throw new WhopError(UNREADABLE);
    // Sans le droit de lire le compte, ses ventes disent quand même à qui il est.
    for (const raw of list(r.body.data)) { id ??= biz(raw.account_id); const p = toPayment(raw); if (p) payments.push(p); }
    const info = obj(r.body.page_info), next = str(info.end_cursor); if (info.has_next_page !== true || !next || next === after) break;
    if (page === MAX_PAGES) { cut = true; break; }
    after = next;
  }
  const sent = await readPayouts(slot, id, since, until);
  return { id: id ?? `cle-${slot}`, name, named: !!title, payments, payouts: sent === "panne" ? null : sent, late: sent === "panne", cut };
}
/** Les versements ne servent qu'à reconnaître leur arrivée sur Airwallex : sans le droit de les lire (null) ou en cas de panne, les ventes restent justes. */
async function readPayouts(slot: WhopSlot, account: string | null, since: string, until: number): Promise<WhopPayout[] | null | "panne"> {
  try {
    const r = await get(slot, "versements", { first: String(PAGE), created_after: `${since}T00:00:00Z`, ...(account ? { account_id: account } : {}) }, until);
    return r.status >= 300 ? null : Array.isArray(r.body.data) ? list(r.body.data).flatMap((x) => toPayout(x) ?? []) : "panne";
  } catch (e) { if (e instanceof WhopError && !e.refused) return "panne"; throw e; }
}

/* ─── Traduire ─────────────────────────────────────────────────────────── */

interface Money { amount: number; currency: string }
/** « { amount: "10.00", currency: "eur" } ». Un montant illisible vaut null, jamais zéro. */
export function money(v: unknown): Money | null {
  const m = obj(v), raw = m.amount, n = typeof raw === "string" && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : typeof raw === "number" ? raw : NaN, currency = String(m.currency ?? "").toUpperCase();
  return Number.isFinite(n) && Math.abs(n) < 1e10 && /^[A-Z]{3}$/.test(currency) ? { amount: round2(n), currency } : null;
}
const day = (v: unknown): string | null => { const t = str(v), at = t ? Date.parse(t) : NaN; return Number.isFinite(at) ? dayOf(at) : null; };
const LOST = new Set(["dispute_lost", "resolution_lost"]), GONE = new Set(["refunded", "auto_refunded"]);
const DISPUTED = /^(?:dispute_(?:warning|needs_response|under_review)|dispute_warning_(?:needs_response|under_review)|resolution_(?:needs_response|under_review)|open_dispute|open_resolution)$/;

/**
 * Une vente de Whop, ou null si aucun argent n'est arrivé (gratuite, échouée, jamais payée). Le montant est celui que le client a payé en
 * euros quand il y en a un : c'est lui qui est sur la facture, même si Whop le garde ensuite dans une autre devise.
 */
export function toPayment(raw: Json): WhopPayment | null {
  const id = str(raw.id); if (!id || !/^pay_[A-Za-z0-9]{1,60}$/.test(id)) return null;
  const own = money(raw.total), shown = money(raw.presentment_total), local = own?.currency !== "EUR" && shown?.currency === "EUR", total = local ? shown : own ?? shown; if (!total || total.amount <= 0) return null;
  const paid = day(raw.paid_at), sub = str(raw.substatus) ?? "", clearing = !paid && raw.status === "pending"; if (!paid && !clearing) return null;
  const back = money(local ? raw.presentment_refunded_amount : raw.refunded_amount), kept = money(raw.amount_after_fees);
  // Un remboursement se convertit au taux de son jour : « tout remboursé » se lit dans l'état, et une part se calcule dans la devise du client.
  const paidIn = shown && shown.currency !== total.currency && shown.amount > 0 ? shown : null, backIn = paidIn && money(raw.presentment_refunded_amount), part = paidIn && backIn?.currency === paidIn.currency ? round2((total.amount * backIn.amount) / paidIn.amount) : back && back.currency === total.currency ? back.amount : 0;
  const lost = LOST.has(sub) || GONE.has(sub) || cents(part) >= cents(total.amount), refunded = GONE.has(sub) ? total.amount : Math.min(total.amount, Math.max(0, part));
  const user = obj(raw.user), item = list(raw.line_items)[0] ?? {}, title = [...new Set([item.label, item.product_title, item.variant_title].map((x) => cleanText(x)).filter(Boolean))].slice(0, 2).join(" · "), handle = cleanText(user.username);
  return {
    id, status: lost ? "annule" : paid ? "recu" : "en_attente", gross: total.amount, refunded, amount: lost ? total.amount : round2(total.amount - refunded), currency: total.currency,
    fee: kept && kept.currency === total.currency && kept.amount <= total.amount ? round2(total.amount - kept.amount) : null,
    paid_on: paid ?? day(raw.created_at) ?? dayOf(new Date()), payer: (cleanText(user.name) || cleanText(raw.customer_email) || (handle ? `@${handle}` : "")).slice(0, 160) || null,
    email: cleanText(raw.customer_email).toLowerCase().slice(0, 254) || null, label: title.slice(0, 200) || null, dispute: DISPUTED.test(sub),
  };
}
const number = (v: unknown): number | null => { const n = typeof v === "string" && v.trim() ? Number(v) : typeof v === "number" ? v : NaN; return Number.isFinite(n) && n > 0 ? round2(n) : null; };
export function toPayout(raw: Json): WhopPayout | null {
  const id = str(raw.id), sent = day(raw.created_at); if (!id || !sent) return null;
  const at = (amount: unknown, currency: unknown): { amount: number; currency: string }[] => { const n = number(amount), c = String(currency ?? "").toUpperCase(); return n && /^[A-Z]{3}$/.test(c) ? [{ amount: n, currency: c }] : []; };
  // Ce qui arrive à la banque : le montant converti s'il l'est, sinon le net. Le brut aussi : tous les virements n'en retirent pas les frais.
  const amounts = [...at(raw.destination_amount, raw.destination_currency), ...at(raw.net_amount, raw.currency), ...at(raw.amount, raw.currency)];
  return { id, amounts, sent_on: sent, arrives_on: day(raw.estimated_arrival), marks: [raw.statement_descriptor, raw.trace_code].flatMap((x) => cleanText(x) || []), status: raw.status === "completed" ? "arrive" : ["canceled", "failed", "denied", "reversed"].includes(String(raw.status)) ? "annule" : "en_route" };
}
