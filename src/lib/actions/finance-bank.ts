"use server";
/**
 * Les gestes de la banque dans Finance. Mêmes règles que les autres actions de Finance (actions/finance.ts) : droit, saisie, opération,
 * puis pages rafraîchies ; { ok: false, error } porte un message prêt à montrer. « Défaire » un rattachement, c'est retirer son paiement
 * (removePayment) : le virement redevient à rattacher.
 */
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { NotIncome } from "@/lib/finance/bank-types";
import { syncBank, type BankSync } from "@/lib/finance/bank-server";
import { dayOf } from "@/lib/finance/calc";
import { financeError, refuse } from "@/lib/finance/errors";
import { studioJournal } from "@/lib/finance/journal";
import * as op from "@/lib/finance/operations";
import * as S from "@/lib/finance/schemas";
import { getFinanceStoreFor } from "@/lib/finance/session";
import type { FinanceStore } from "@/lib/finance/store";
import { run, type ActionResult } from "./result";

async function act<T extends z.ZodType, R>(schema: T, input: unknown, operation: (store: FinanceStore, v: z.output<T>, ctx: op.Ctx) => Promise<R>): Promise<ActionResult<R>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor("finance_encaissements", "finance_factures"), v = S.parse(schema, input);
      const result = await operation(store, v, { today: dayOf(new Date()), journal: studioJournal(store.session) });
      // Une question ({ done: false }) n'a rien écrit : relire la page changerait la carte sous la question, et elle disparaîtrait.
      if ((result as { done?: boolean }).done !== false) revalidatePath("/", "layout"); // une facture payée se voit dans Finance, Studio, le Cockpit et l'espace du client
      return result;
    } catch (e) { throw financeError(e); }
  });
}
/** Rattache un virement à une facture (`id` : identifiant du formulaire, pour qu'un double clic ne compte pas deux fois). */
export async function matchTransfer(input: { id: string; movement_id: string; invoice_id: string; amount: number | string; confirm?: boolean }): Promise<ActionResult<op.Confirmable<op.PaidState>>> { return act(S.matchTransferSchema, input, op.matchTransfer); }
/** Relie un virement à un paiement déjà saisi à la main. */
export async function linkTransfer(input: { movement_id: string; payment_id: string }): Promise<ActionResult<{ payment_id: string }>> { return act(S.linkTransferSchema, input, op.linkTransfer); }
/** « Ce n'est pas un revenu » ; `reason` null pour revenir dessus. */
export async function setNotIncome(input: { movement_id: string; reason: NotIncome | null }): Promise<ActionResult<{ movement_id: string }>> { return act(S.notIncomeSchema, input, op.setNotIncome); }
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
