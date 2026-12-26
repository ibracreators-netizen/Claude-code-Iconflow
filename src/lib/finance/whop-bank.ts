/**
 * Whop dans Finance : ses ventes prennent la même forme que les virements d'Airwallex, et se rattachent aux factures avec les mêmes écrans.
 * Rien de plus en base : une vente rattachée est un paiement normal, par carte, dont la référence est son numéro Whop. C'est ce numéro qui
 * empêche de la compter deux fois. Fonctions pures (aucun import serveur).
 */
import { cents, round2 } from "@/lib/data/money";
import { isForeign, isShort, isTaken, isWaiting, toMovement } from "./bank";
import type { Bank, Filed, Movement, MovementMatch } from "./bank-types";
import { addDays } from "./calc";
import type { Payment, WhopPrefs } from "./types";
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
export interface WhopLine { id: string; name: string; slot: number; error: string | null; off: boolean; sales: number; cut: boolean }
/** Les ventes, sous la forme d'une banque, plus ce qui n'existe que chez Whop. */
export interface WhopBank extends Bank { accounts: WhopLine[]; payouts: WhopPayout[] }
/** Les ventes des comptes suivis, avec les paiements déjà rattachés. `hands_off` : rien ne se rattache tout seul, une personne dit oui. */
export function whopBank(read: WhopRead, payments: readonly Pick<Payment, "id" | "invoice_id" | "amount" | "reference" | "note">[], prefs: WhopPrefs): WhopBank {
  const by = new Map<string, MovementMatch[]>();
  for (const p of payments) { const id = p.amount > 0 ? refOf(p.reference) : null; if (id) by.set(id, [...(by.get(id) ?? []), { payment_id: p.id, invoice_id: p.invoice_id, amount: p.amount, auto: false, linked: p.note !== WHOP_NOTE }]); }
  const counted = read.accounts.filter((a) => !prefs.off.includes(a.id)), error = counted.find((a) => a.error)?.error ?? null, times = counted.flatMap((a) => a.readAt ?? []).sort(), at = counted.some((a) => !a.readAt && !a.error) ? null : times[0] ?? null;
  const movements = counted.flatMap((a) => a.payments.map((p) => toMovement({
    id: whopId(p.id), provider: "whop", external_id: p.id, status: p.status, amount: p.amount, currency: p.currency, received_on: p.paid_on, payer: p.payer, reference: p.label,
    reason: (prefs.filed[p.id] ?? null) as Filed | null, decided_at: null, hands_off: true, own: false,
  }, by.get(p.id) ?? [], { email: p.email, fee: p.fee, refunded: p.refunded, dispute: p.dispute })));
  // La plus ancienne des dernières lectures, et rien tant qu'un compte n'a pas encore été lu : un total à moitié ne se montre pas.
  return { state: { provider: "whop", last_sync_at: at, last_try_at: at, last_error: error, read_from: null, unread: 0 }, balances: [], movements: movements.sort((a, b) => b.received_on.localeCompare(a.received_on) || a.id.localeCompare(b.id)),
    accounts: read.accounts.map((a) => ({ id: a.id, name: a.name, slot: a.slot, error: a.error, off: prefs.off.includes(a.id), sales: a.payments.filter((p) => p.status === "recu").length, cut: a.cut })), payouts: read.accounts.flatMap((a) => a.payouts ?? []) };
}

/** Un mois de Whop, en euros : ce que les clients ont payé (remboursements déduits), ce que Whop a gardé, et le reste. */
export interface WhopMonth { count: number; amount: number; fee: number; /** Ventes dont les frais ne sont pas connus en euros. */ unknown: number; net: number }
export function whopMonth(bank: Bank, month: string): WhopMonth {
  const rows = bank.movements.filter((m) => m.status === "recu" && m.currency === "EUR" && m.received_on.startsWith(month) && (!m.reason || m.reason === "saisi")), sum = (f: (m: Movement) => number) => rows.reduce((a, m) => a + cents(f(m)), 0) / 100;
  const amount = sum((m) => m.amount), fee = sum((m) => m.fee ?? 0);
  return { count: rows.length, amount, fee, unknown: rows.filter((m) => m.fee === null || m.fee === undefined).length, net: round2(amount - fee) };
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
/** Un virement arrivé sur Airwallex est-il un versement de Whop ? Ses ventes sont déjà comptées : ce n'est pas un nouveau revenu. */
export function payoutOf(whop: Pick<WhopBank, "payouts"> | null): (m: Pick<Movement, "provider" | "payer" | "reference" | "amount" | "currency" | "received_on">) => boolean {
  if (!whop) return () => false;
  const sent = whop.payouts.filter((p) => p.status !== "annule");
  return (m) => m.provider !== "whop" && (/\bwhop\b/i.test(`${m.payer ?? ""} ${m.reference ?? ""}`) || sent.some((p) => m.received_on >= p.sent_on && m.received_on <= addDays(p.sent_on, TRANSIT_DAYS) && p.amounts.some((x) => x.currency === m.currency && cents(x.amount) === cents(m.amount))));
}
