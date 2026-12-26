import type { InvoiceView, Receipt } from "@/lib/finance/calc";
import { splitNote } from "@/lib/finance/paylink";
import { displayNumber } from "@/lib/finance/rules";

/**
 * Ce que la fenêtre de paiement doit savoir d'une facture. La page le prépare sur le serveur, `payable(vue, nom du client)` :
 * seules ces valeurs partent au navigateur, pas tout le grand livre.
 */
export interface Payable { id: string; number: string; client: string | null; ttc: number; credited: number; paid: number; due: number; undetailed: number; refund: number; due_date: string; lateDays: number; /** Payée par un lien : le moyen proposé est la carte. */ online: boolean }
export const payable = (v: InvoiceView, client?: string | null): Payable => ({
  id: v.invoice.id, number: displayNumber(v.invoice), client: client ?? null, ttc: v.ttc, credited: v.credited, paid: v.paid, due: v.due, undetailed: v.undetailed, refund: v.refund, due_date: v.invoice.due_date, lateDays: v.lateDays, online: !!splitNote(v.invoice.notes).link,
});
const rank = (v: InvoiceView): number => (v.due > 0 ? 0 : v.refund > 0 ? 1 : 2);
/** Factures sur lesquelles un mouvement peut être saisi : celles à encaisser d'abord (la plus ancienne échéance en tête), puis les trop-perçus à rendre, puis les payées sans détail. */
export const awaiting = (views: readonly InvoiceView[]): InvoiceView[] =>
  views.filter((v) => v.invoice.type === "facture" && (v.due > 0 || v.undetailed > 0 || v.refund > 0)).sort((a, b) => rank(a) - rank(b) || a.invoice.due_date.localeCompare(b.invoice.due_date));

/** Le paiement à modifier ou à retirer, tiré de `view.receipts` : `editable(r)`. null pour une ligne `implicit` : marquée payée à la main dans Studio, elle n'est pas un paiement saisi. */
export type EditablePayment = Pick<Receipt, "id" | "amount" | "paid_on" | "method" | "reference" | "note">;
export const editable = (r: Receipt): EditablePayment | null => (r.implicit ? null : { id: r.id, amount: r.amount, paid_on: r.paid_on, method: r.method, reference: r.reference, note: r.note });
