/**
 * Whop dans Finance : ses ventes prennent la même forme que les virements d'Airwallex, et se rattachent aux factures avec les mêmes écrans.
 * Rien de plus en base : une vente rattachée est un paiement normal, par carte, dont la référence est son numéro Whop. C'est ce numéro qui
 * empêche de la compter deux fois. Fonctions pures (aucun import serveur).
 */
import { cents, round2 } from "@/lib/data/money";
import { isForeign, isShort, isTaken, isWaiting, toMovement } from "./bank";
import type { Bank, Movement, MovementMatch } from "./bank-types";
import { addDays } from "./calc";
import { filedAs, type Payment, type WhopOff, type WhopPrefs } from "./types";
import type { WhopAccount, WhopPayout } from "./whop";

const PREFIX = "whop:";
/** L'identifiant d'une vente Whop parmi les virements. */
export const whopId = (id: string): string => `${PREFIX}${id}`;
export const isWhop = (movement_id: string): boolean => movement_id.startsWith(PREFIX);
/** Les mêmes phrases pour une vente Whop : « ce virement » devient « ce paiement ». */
export const worded = (text: string, whop: boolean): string => (whop ? text.replace(/([Vv])irement/g, (_, v: string) => `${v === "V" ? "P" : "p"}aiement`) : text);
/** Ce que porte le paiement né d'une vente Whop. */
export const WHOP_NOTE = "Payé sur Whop";
export const whopRef = (id: string): string => `Whop ${id}`;
const REF = /\bWhop (pay_[A-Za-z0-9]{1,60})(?![A-Za-z0-9])/;
/** Le numéro Whop écrit dans la référence d'un paiement, ou null. */
export const refOf = (reference: string | null | undefined): string | null => REF.exec(reference ?? "")?.[1] ?? null;
/** La référence sans ce numéro ; null si elle ne disait que ça. */
export const withoutRef = (reference: string | null | undefined): string | null => (reference ?? "").replace(REF, "").replace(/^[\s·]+|[\s·]+$/g, "").trim() || null;

/** Ce qui a été lu chez Whop, compte par compte. `readAt` : la dernière lecture réussie, null s'il n'y en a pas encore eu. */
export interface WhopRead { accounts: (WhopAccount & { slot: number; readAt: string | null; error: string | null })[] }

/** Un compte Whop relié. `off` : ses ventes n'entrent pas dans Finance. `cut` : il en reste de plus anciennes, non lues. */
export interface WhopLine { id: string; name: string; named: boolean; slot: number; error: string | null; off: boolean; sales: number; cut: boolean }
/** Les ventes, sous la forme d'une banque, plus ce qui n'existe que chez Whop. */
export interface WhopBank extends Bank { accounts: WhopLine[]; payouts: WhopPayout[] }
/** Éteint dans les réglages. Le compte se reconnaît à son identifiant ; tant que Whop ne le donne pas (droit manquant, clé coupée), au rang de sa clé. */
export const isOff = (a: { id: string; slot: number }, off: readonly WhopOff[]): boolean => off.some((o) => (o.id && a.id.startsWith("biz_") ? o.id === a.id : o.slot === a.slot));
/** Allumer ou éteindre un compte. */
export const switched = (off: readonly WhopOff[], a: { id: string; slot: number }, on: boolean): WhopOff[] => { const rest = off.filter((o) => !isOff(a, [o])); return on ? rest : [...rest, { id: a.id.startsWith("biz_") ? a.id : null, slot: a.slot }]; };
/** Les ventes des comptes suivis, avec les paiements déjà rattachés. `hands_off` : rien ne se rattache tout seul, une personne dit oui. */
export function whopBank(read: WhopRead, payments: readonly Pick<Payment, "id" | "invoice_id" | "amount" | "reference" | "note" | "created_at">[], prefs: WhopPrefs): WhopBank {
  const by = new Map<string, MovementMatch[]>();
  for (const p of [...payments].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) { const id = p.amount > 0 ? refOf(p.reference) : null; if (id) by.set(id, [...(by.get(id) ?? []), { payment_id: p.id, invoice_id: p.invoice_id, amount: p.amount, auto: false, linked: p.note !== WHOP_NOTE }]); }
  const counted = read.accounts.filter((a) => !isOff(a, prefs.off)), seen = new Set<string>(), error = counted.find((a) => a.error)?.error ?? null, times = counted.flatMap((a) => a.readAt ?? []).sort(), at = counted.some((a) => !a.readAt && !a.error) ? null : times[0] ?? null;
  // Deux clés du même compte donnent deux fois les mêmes ventes : chacune ne compte qu'une fois.
  const sales = counted.flatMap((a) => a.payments).filter((p) => !seen.has(p.id) && !!seen.add(p.id)), filed = (p: { id: string }) => filedAs(prefs.filed[p.id]);
  const movements = sales.map((p) => toMovement({
    id: whopId(p.id), provider: "whop", external_id: p.id, status: p.status, amount: p.amount, currency: p.currency, received_on: p.paid_on, payer: p.payer, reference: p.label,
    reason: filed(p)?.reason ?? null, decided_at: null, hands_off: true, own: false,
  }, by.get(p.id) ?? [], { email: p.email, fee: p.fee, refunded: p.refunded, dispute: p.dispute, ...(filed(p)?.reason === "saisi" && p.status === "recu" && cents(p.refunded) > cents(filed(p)!.refunded) ? { lowered: true } : {}) }));
  // La plus ancienne des dernières lectures, et rien tant qu'un compte n'a pas encore été lu : un total à moitié ne se montre pas.
  return { state: { provider: "whop", last_sync_at: at, last_try_at: at, last_error: error, read_from: null, unread: 0 }, balances: [], movements: movements.sort((a, b) => b.received_on.localeCompare(a.received_on) || a.id.localeCompare(b.id)),
    accounts: read.accounts.map((a) => ({ id: a.id, name: a.name, named: a.named, slot: a.slot, error: a.error, off: isOff(a, prefs.off), sales: a.payments.filter((p) => p.status === "recu").length, cut: a.cut })), payouts: read.accounts.flatMap((a) => a.payouts ?? []) };
}

/** Un mois de Whop : ce que les clients ont payé (remboursements déduits), ce que Whop a gardé, et le reste, en euros. Les autres devises sont à côté, jamais converties. */
export interface WhopMonth { /** Toutes devises. */ count: number; amount: number; fee: number; /** Ventes en euros dont les frais ne sont pas connus en euros. */ unknown: number; net: number; others: { currency: string; amount: number; /** null : inconnus pour une vente au moins. */ fee: number | null }[] }
export function whopMonth(bank: Bank, month: string): WhopMonth {
  const all = bank.movements.filter((m) => m.status === "recu" && m.received_on.startsWith(month) && (!m.reason || m.reason === "saisi")), rows = all.filter((m) => m.currency === "EUR"), foreign = all.filter((m) => m.currency !== "EUR"), sum = (f: (m: Movement) => number) => rows.reduce((a, m) => a + cents(f(m)), 0) / 100;
  const amount = sum((m) => m.amount), fee = sum((m) => m.fee ?? 0);
  const others = [...new Set(foreign.map((m) => m.currency))].sort().map((currency) => { const list = foreign.filter((m) => m.currency === currency), total = (f: (m: Movement) => number) => list.reduce((a, m) => a + cents(f(m)), 0) / 100; return { currency, amount: total((m) => m.amount), fee: list.every((m) => typeof m.fee === "number") ? total((m) => m.fee!) : null }; });
  return { count: all.length, amount, fee, unknown: rows.filter((m) => m.fee === null || m.fee === undefined).length, net: round2(amount - fee), others };
}
/** Ce que le Cockpit en dit. */
export interface WhopSummary { month: WhopMonth; waiting: { count: number; amount: number }; foreign: number; taken: number; changed: number; dispute: number; readAt: string | null; error: string | null }
/** Tous les comptes sont éteints dans les réglages : Whop ne compte nulle part. */
export const whopOff = (bank: Pick<WhopBank, "accounts">): boolean => bank.accounts.length > 0 && bank.accounts.every((a) => a.off);
export function whopSummary(bank: WhopBank, today: string): WhopSummary | null {
  if (whopOff(bank)) return null;
  const waiting = bank.movements.filter(isWaiting);
  return {
    month: whopMonth(bank, today.slice(0, 7)), waiting: { count: waiting.length, amount: waiting.reduce((a, m) => a + cents(m.left), 0) / 100 }, foreign: bank.movements.filter(isForeign).length,
    taken: bank.movements.filter(isTaken).length, changed: bank.movements.filter(isShort).length, dispute: bank.movements.filter((m) => m.dispute && m.status === "recu").length, readAt: bank.state?.last_sync_at ?? null, error: bank.state?.last_error ?? null,
  };
}

/** Un versement de Whop met jusqu'à deux semaines à arriver. */
const TRANSIT_DAYS = 14;
type Arrived = Pick<Movement, "id" | "provider" | "payer" | "reference" | "amount" | "currency" | "received_on" | "reason">;
const letters = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/**
 * Les versements de Whop parmi les virements arrivés sur Airwallex. Leurs ventes sont déjà comptées : ce ne sont pas de nouveaux revenus.
 * `sure` : le nom de Whop est écrit, ou le libellé du versement y est avec le bon montant. `same` : seulement le même montant, dans les
 * deux semaines, et pas un versement qu'un autre virement explique déjà ; c'est un indice, un client peut payer la même somme.
 */
export function payoutsAmong(whop: Pick<WhopBank, "payouts"> | null, arrived: readonly Arrived[] = []): { sure: (m: Arrived) => boolean; same: (m: Arrived) => string | null } {
  if (!whop) return { sure: () => false, same: () => null };
  const sent = whop.payouts.filter((p) => p.status !== "annule"), fits = (p: WhopPayout, m: Arrived) => m.received_on >= p.sent_on && m.received_on <= addDays(p.sent_on, TRANSIT_DAYS) && p.amounts.some((x) => x.currency === m.currency && cents(x.amount) === cents(m.amount));
  const sure = (m: Arrived): boolean => { if (m.provider === "whop") return false; const text = `${m.payer ?? ""} ${m.reference ?? ""}`, bare = letters(text); return /\bwhop\b/i.test(text) || sent.some((p) => fits(p, m) && p.marks.some((x) => letters(x).length >= 5 && bare.includes(letters(x)))); };
  return {
    sure,
    same: (m) => {
      if (m.provider === "whop" || sure(m)) return null;
      const mine = sent.filter((p) => fits(p, m)), taken = arrived.filter((o) => o.id !== m.id && o.provider !== "whop" && (o.reason === "moi" || sure(o)) && mine.some((p) => fits(p, o))).length;
      return mine.length > taken ? mine[0].sent_on : null;
    },
  };
}
