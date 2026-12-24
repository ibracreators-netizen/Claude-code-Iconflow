import type { InvoiceView } from "@/lib/finance/calc";
import { displayNumber } from "@/lib/finance/rules";

/**
 * Ce que la fenêtre de paiement doit savoir d'une facture. La page le prépare sur le serveur, `payable(vue, nom du client)` :
 * seules ces valeurs partent au navigateur, pas tout le grand livre.
 */
export interface Payable { id: string; number: string; client: string | null; ttc: number; paid: number; due: number; undetailed: number; refund: number; due_date: string; lateDays: number }
export const payable = (v: InvoiceView, client?: string | null): Payable => ({
  id: v.invoice.id, number: displayNumber(v.invoice), client: client ?? null, ttc: v.ttc, paid: v.paid, due: v.due, undetailed: v.undetailed, refund: v.refund, due_date: v.invoice.due_date, lateDays: v.lateDays,
});
/** Factures sur lesquelles un paiement peut être attendu : reste dû, payée sans détail, ou trop-perçu à rendre. Les plus en retard d'abord. */
export const awaiting = (views: readonly InvoiceView[]): InvoiceView[] =>
  views.filter((v) => v.invoice.type === "facture" && (v.due > 0 || v.undetailed > 0 || v.refund > 0)).sort((a, b) => a.invoice.due_date.localeCompare(b.invoice.due_date));
