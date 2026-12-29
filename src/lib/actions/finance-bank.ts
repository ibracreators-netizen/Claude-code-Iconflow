"use server";
/**
 * Les gestes de la banque dans Finance. Mêmes règles que les autres actions de Finance (actions/finance.ts) : droit, saisie, opération,
 * puis pages rafraîchies ; { ok: false, error } porte un message prêt à montrer. « Défaire » un rattachement retire son paiement, sauf
 * s'il avait été saisi à la main avant ; dans les deux cas le virement redevient à rattacher.
 */
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { Filed } from "@/lib/finance/bank-types";
import { syncBank, type BankSync } from "@/lib/finance/bank-server";
import { dayOf } from "@/lib/finance/calc";
import { financeError, refuse } from "@/lib/finance/errors";
import { studioJournal } from "@/lib/finance/journal";
import * as op from "@/lib/finance/operations";
import * as S from "@/lib/finance/schemas";
import { getFinanceStoreFor } from "@/lib/finance/session";
import type { FinanceStore } from "@/lib/finance/store";
import { isOff, isWhop, switched, worded } from "@/lib/finance/whop-bank";
import { whopRead } from "@/lib/finance/whop-server";
import { run, type ActionResult } from "./result";

async function act<T extends z.ZodType, R>(schema: T, input: unknown, operation: (store: FinanceStore, v: z.output<T>, ctx: op.Ctx) => Promise<R>): Promise<ActionResult<R>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor("finance_encaissements", "finance_factures"), v = S.parse(schema, input);
      const result = await operation(store, v, { today: dayOf(new Date()), journal: studioJournal(store.session) });
      // Une question ({ done: false }) n'a rien écrit : relire la page changerait la carte sous la question, et elle disparaîtrait.
      if ((result as { done?: boolean }).done !== false) revalidatePath("/", "layout"); // une facture payée se voit dans Finance, Studio, le Cockpit et l'espace du client
      return result;
    } catch (e) {
      const said = financeError(e), id = (input as { movement_id?: unknown } | null)?.movement_id; if (said instanceof Error && typeof id === "string" && isWhop(id)) said.message = worded(said.message, true);
      throw said;
    }
  });
}
/** Rattache un virement à une facture (`id` : identifiant du formulaire, pour qu'un double clic ne compte pas deux fois). */
export async function matchTransfer(input: { id: string; movement_id: string; invoice_id: string; amount: number | string; confirm?: boolean }): Promise<ActionResult<op.Confirmable<op.PaidState>>> { return act(S.matchTransferSchema, input, op.matchTransfer); }
/** Relie un virement à un paiement déjà saisi à la main. */
export async function linkTransfer(input: { movement_id: string; payment_id: string }): Promise<ActionResult<{ payment_id: string }>> { return act(S.linkTransferSchema, input, op.linkTransfer); }
/** Défait un rattachement. `kept` : le paiement, saisi à la main avant le virement, reste. */
export async function undoMatch(input: { payment_id: string }): Promise<ActionResult<{ kept: boolean }>> { return act(S.undoMatchSchema, input, op.undoMatch); }
/** « Ce n'est pas un revenu », ou « saisi en euros » pour une autre devise ; `reason` null pour revenir dessus. */
export async function setNotIncome(input: { movement_id: string; reason: Filed | null }): Promise<ActionResult<{ movement_id: string }>> { return act(S.notIncomeSchema, input, op.setNotIncome); }
/** Whop a remboursé une partie d'une vente déjà rattachée : ses paiements redescendent à ce qui a été reçu. */
export async function lowerSale(input: { movement_id: string }): Promise<ActionResult<{ amount: number }>> { return act(S.movementSchema, input, op.lowerSale); }
/** Relit la banque maintenant. Une lecture ratée rend { ok: false, error } ; `message` : à montrer quand tout va bien (lecture déjà en cours, démonstration). */
export async function refreshBank(): Promise<ActionResult<BankSync>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor("finance_encaissements", "finance_accueil");
      if (store.session.demo) return { ran: false, ok: true, fresh: 0, matched: 0, message: "Démonstration : ces virements sont des exemples, il n'y a rien à relire." };
      const r = await syncBank({ force: true });
      if (r.ran) revalidatePath("/", "layout");
      if (!r.ok) throw refuse(r.message ?? "La banque n'a pas pu être lue.");
      return r;
    } catch (e) { throw financeError(e); }
  });
}
/** Relit Whop maintenant. */
export async function refreshWhop(): Promise<ActionResult<{ message: string }>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor("finance_encaissements", "finance_accueil");
      if (store.session.demo) return { message: "Démonstration : ces ventes sont des exemples." };
      const read = await whopRead({ force: true }); if (!read) throw refuse("Whop n'est pas encore relié : l'administrateur suit les étapes dans Réglages › Connexions.");
      revalidatePath("/", "layout");
      const { whop } = await store.settings(), error = read.accounts.find((a) => a.error && !isOff(a, whop.off))?.error; if (error) throw refuse(error);
      return { message: "Whop est à jour" };
    } catch (e) { throw financeError(e); }
  });
}
/** Compter ou non les ventes d'un compte Whop. `slot` : le rang de sa clé ; le compte derrière est relu ici, jamais donné par la page. */
export async function setWhopAccount(input: { slot: number; on: boolean }): Promise<ActionResult<{ slot: number }>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor("finance_reglages"), { slot, on } = S.parse(S.whopAccountSchema, input), [bank, { whop }] = await Promise.all([store.whop(), store.settings()]), account = bank?.accounts.find((a) => a.slot === slot);
      if (!account) throw refuse("Ce compte n'est plus relié. Recharge la page.");
      await store.saveSettings("whop", { ...whop, off: switched(whop.off, account, on) });
      revalidatePath("/", "layout");
      return { slot };
    } catch (e) { throw financeError(e); }
  });
}
