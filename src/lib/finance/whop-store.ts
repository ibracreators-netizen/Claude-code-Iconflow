/**
 * Rattacher une vente Whop à une facture : les mêmes règles que finance_bank_match pour un virement, tenues ici parce que rien de Whop
 * n'est en base. La vente devient un paiement par carte dont la référence est son numéro. Vaut pour la vraie base comme pour la démo.
 */
import { cents } from "@/lib/data/money";
import { StoreError } from "@/lib/data/store";
import type { Filed } from "./bank-types";
import type { FinanceStore, MatchInput } from "./store";
import type { Payment } from "./types";
import { refOf, WHOP_NOTE, whopRef, withoutRef } from "./whop-bank";

type Store = Pick<FinanceStore, "whop" | "payment" | "payments" | "addPayment" | "updatePayment" | "deletePayment" | "settings" | "saveSettings">;
const sale = async (store: Store, id: string) => { const bank = await store.whop(); if (!bank) throw new StoreError("whop_not_ready"); const m = bank.movements.find((x) => x.id === id); if (!m) throw new StoreError("movement_not_found"); return m; };
/** Au-delà, les ventes de plus d'un an (plus lues) quittent les réglages : la base y limite la place. */
const FILED_MAX = 300;
/** Longueur maximale d'une référence en base. */
const REF_MAX = 120;

export async function matchWhop(store: Store, v: MatchInput): Promise<void> {
  const m = await sale(store, v.movement_id), p = await store.payment(v.payment_id), tag = whopRef(m.external_id);
  if (p && refOf(p.reference) === m.external_id) return; // la même demande, renvoyée
  if (m.status !== "recu") throw new StoreError("movement_not_received");
  if (m.reason) throw new StoreError("movement_not_income");
  if (m.currency !== "EUR") throw new StoreError("movement_currency");
  if (!(v.amount > 0) || cents(v.amount) > cents(m.left)) throw new StoreError("movement_amount");
  if (p) {
    // Déjà saisi à la main : son numéro Whop s'ajoute à sa référence, rien n'est compté en plus.
    if (p.invoice_id !== v.invoice_id || cents(p.amount) !== cents(v.amount)) throw new StoreError("payment_mismatch");
    if (refOf(p.reference)) throw new StoreError("payment_already_matched");
    await store.updatePayment(p.id, { reference: p.reference ? `${p.reference.slice(0, REF_MAX - tag.length - 3)} · ${tag}` : tag }, { amount: p.amount, paid_on: p.paid_on });
    return;
  }
  const paid = (await store.payments({ invoiceId: v.invoice_id })).reduce((a, x) => a + cents(x.amount), 0);
  if (v.seen_paid !== undefined && cents(v.seen_paid) !== paid) throw new StoreError("changed");
  await store.addPayment({ id: v.payment_id, invoice_id: v.invoice_id, amount: v.amount, paid_on: m.received_on, method: "carte", reference: tag, note: WHOP_NOTE });
  // Deux personnes au même instant : on relit après avoir écrit. Si la vente compte trop, ce paiement-ci est retiré.
  const now = (await store.whop())?.movements.find((x) => x.id === m.id);
  if (now && now.matches.reduce((a, x) => a + cents(x.amount), 0) > cents(now.amount)) { await store.deletePayment(v.payment_id); throw new StoreError("changed"); }
}
/** Sépare une vente d'un paiement saisi à la main avant elle : le paiement reste, sans le numéro Whop. */
export async function unlinkWhop(store: Pick<FinanceStore, "updatePayment">, p: Payment): Promise<void> {
  if (p.note === WHOP_NOTE) throw new StoreError("payment_from_whop");
  await store.updatePayment(p.id, { reference: withoutRef(p.reference) }, { amount: p.amount, paid_on: p.paid_on });
}
/** « Ce n'est pas un revenu », ou l'inverse. Gardé avec les réglages de Finance. */
export async function decideWhop(store: Store, id: string, reason: Filed | null): Promise<void> {
  const bank = await store.whop(), m = bank?.movements.find((x) => x.id === id); if (!bank) throw new StoreError("whop_not_ready"); if (!m) throw new StoreError("movement_not_found");
  if (reason && m.matches.length) throw new StoreError("movement_matched");
  const { whop } = await store.settings(), known = new Set(bank.movements.map((x) => x.external_id)), many = Object.keys(whop.filed).length > FILED_MAX && !bank.state?.last_error;
  const filed = Object.fromEntries(Object.entries(whop.filed).filter(([k]) => !many || known.has(k))); if (reason) filed[m.external_id] = reason === "saisi" && m.refunded ? `saisi@${m.refunded}` : reason; else delete filed[m.external_id];
  await store.saveSettings("whop", { ...whop, filed });
}
