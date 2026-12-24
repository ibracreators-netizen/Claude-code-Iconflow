"use server";
/**
 * Actions d'IconFlow Finance. Chacune fait la même chose : droit du compte, saisie contrôlée (schemas.ts), opération
 * (operations.ts : la pièce est relue et les règles appliquées côté serveur), puis pages rafraîchies. Elles rendent toutes
 * { ok: true, data } ou { ok: false, error } avec un message prêt à montrer ; elles ne lèvent jamais d'erreur vers la page.
 *
 * `id` d'une création : crypto.randomUUID(), choisi à l'ouverture du formulaire et gardé jusqu'à la réponse. Le même envoi
 * répété rend alors ce qu'il a déjà créé (`existing: true`). `updated_at` : celui de la fiche affichée ; si elle a changé
 * depuis, rien n'est écrit. `{ done: false, confirm }` : rien n'est fait, montrer les phrases puis renvoyer avec `confirm: true`.
 */
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { run, type ActionResult } from "@/lib/actions/result";
import { dayOf } from "@/lib/finance/calc";
import { financeError, refuse } from "@/lib/finance/errors";
import { studioJournal } from "@/lib/finance/journal";
import * as op from "@/lib/finance/operations";
import * as S from "@/lib/finance/schemas";
import { getFinanceStoreFor } from "@/lib/finance/session";
import type { FinanceStore } from "@/lib/finance/store";
import type { ModuleKey } from "@/lib/permissions";

type In<T extends z.ZodType> = z.input<T>;
/** Pages où se voient les pièces et les paiements : toute l'application Finance, Studio, et le portail du client. */
const PIECES = ["/studio", "/studio/factures", "/studio/factures/[id]", "/studio/inbox", "/studio/clients/[id]", "/app/factures", "/app/factures/[id]", "/print/factures/[id]"];
const finance = () => revalidatePath("/finance", "layout");
const pieces = () => { finance(); for (const p of PIECES) revalidatePath(p, "page"); };

async function act<T extends z.ZodType, R>(modules: ModuleKey[], schema: T, input: unknown, operation: (store: FinanceStore, v: z.output<T>, ctx: op.Ctx) => Promise<R>, refresh: (() => void) | null): Promise<ActionResult<R>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor(...modules), v = S.parse(schema, input);
      const result = await operation(store, v, { today: dayOf(new Date()), journal: studioJournal(store.session) });
      refresh?.();
      return result;
    } catch (e) { throw financeError(e); }
  });
}
const FACTURES: ModuleKey[] = ["finance_factures"], PAIEMENTS: ModuleKey[] = ["finance_encaissements", "finance_factures"], DEPENSES: ModuleKey[] = ["finance_depenses"], REGLAGES: ModuleKey[] = ["finance_reglages"];

/* ─── Factures, devis, avoirs ──────────────────────────────────────────── */

/** Nouveau brouillon. Dates absentes : aujourd'hui, et l'échéance du client ou des réglages. */
export async function createDraft(input: In<typeof S.draftSchema>) { return act(FACTURES, S.draftSchema, input, op.createDraft, pieces); }
/** Enregistre un brouillon (seulement les champs envoyés). `warnings` : phrases à montrer, sans rien bloquer. */
export async function saveDraft(input: In<typeof S.saveDraftSchema>) { return act(FACTURES, S.saveDraftSchema, input, op.saveDraft, pieces); }
/** Pièce déjà émise : repousse l'échéance ou change la note (rien d'autre ne se modifie). */
export async function saveIssued(input: In<typeof S.saveIssuedSchema>) { return act(FACTURES, S.saveIssuedSchema, input, op.saveIssued, pieces); }
/** Émet la pièce : numéro définitif, contenu figé. Demande confirmation si la date est à venir ou plus ancienne que la dernière émise. */
export async function issueInvoice(input: In<typeof S.issueSchema>) { return act(FACTURES, S.issueSchema, input, op.issueInvoice, pieces); }
/** Repasse en brouillon une pièce émise, sans paiement ni avoir. Elle garde son numéro. */
export async function reopenInvoice(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.reopenInvoice, pieces); }
export async function deleteDraft(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.deleteDraft, pieces); }
/** Copie une facture ou un devis dans un nouveau brouillon daté d'aujourd'hui. */
export async function duplicateInvoice(input: In<typeof S.duplicateSchema>) { return act(FACTURES, S.duplicateSchema, input, op.duplicateInvoice, pieces); }
/** Avoir en brouillon sur une facture émise : total sans `amount_ht`, partiel avec. `existing` : un avoir était déjà en préparation. */
export async function createCreditNote(input: In<typeof S.creditSchema>) { return act(FACTURES, S.creditSchema, input, op.createCreditNote, pieces); }
/** Annule « payée » posé à la main dans Studio, quand aucun paiement ne l'explique. */
export async function undoManualPaid(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.undoManualPaid, pieces); }

export async function acceptQuote(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.acceptQuote, pieces); }
export async function refuseQuote(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.refuseQuote, pieces); }
/** Remet en attente un devis accepté ou refusé par erreur. */
export async function reopenQuote(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.reopenQuote, pieces); }
/** Facture (brouillon) d'un devis envoyé ou accepté. `existing` : elle était déjà faite. `warning` : phrase à montrer, ou null. */
export async function quoteToInvoice(input: In<typeof S.idSchema>) { return act(FACTURES, S.idSchema, input, op.quoteToInvoice, pieces); }

/* ─── Ventes signées et forfaits ───────────────────────────────────────── */

/** Relie une facture ou un devis à une vente signée ; `prospect_id` null : l'en détache. */
export async function linkSale(input: In<typeof S.linkSaleSchema>) { return act(FACTURES, S.linkSaleSchema, input, op.linkSale, pieces); }
/** Factures d'une vente, en 1 à 12 brouillons mensuels. */
export async function createSaleInvoices(input: In<typeof S.saleInvoicesSchema>) { return act(FACTURES, S.saleInvoicesSchema, input, op.createSaleInvoices, pieces); }
/** Relie une vente à un client de Studio (administrateur seulement). */
export async function linkSaleClient(input: In<typeof S.saleClientSchema>) { return act(["finance_ventes", "finance_clients"], S.saleClientSchema, input, op.linkSaleClient, () => { pieces(); revalidatePath("/marketing", "layout"); }); }
/** Brouillon de la facture du forfait mensuel d'un client. Demande confirmation s'il a déjà une facture ce mois-ci. */
export async function createRetainerInvoice(input: In<typeof S.retainerSchema>) { return act(FACTURES, S.retainerSchema, input, op.createRetainerInvoice, pieces); }

/* ─── Paiements ────────────────────────────────────────────────────────── */

/** Paiement reçu (positif) ou remboursement (négatif). Demande confirmation au-delà du reste dû. */
export async function addPayment(input: In<typeof S.paymentSchema>) { return act(PAIEMENTS, S.paymentSchema, input, op.addPayment, pieces); }
export async function updatePayment(input: In<typeof S.updatePaymentSchema>) { return act(PAIEMENTS, S.updatePaymentSchema, input, op.updatePayment, pieces); }
/** Retire un paiement ; la facture se rouvre toute seule. */
export async function removePayment(input: In<typeof S.idSchema>) { return act(PAIEMENTS, S.idSchema, input, op.removePayment, pieces); }

/* ─── Dépenses et justificatifs ────────────────────────────────────────── */

export async function createExpense(input: In<typeof S.expenseSchema>) { return act(DEPENSES, S.expenseSchema, input, op.createExpense, finance); }
export async function updateExpense(input: In<typeof S.updateExpenseSchema>) { return act(DEPENSES, S.updateExpenseSchema, input, op.updateExpense, finance); }
export async function payExpense(input: In<typeof S.payExpenseSchema>) { return act(DEPENSES, S.payExpenseSchema, input, op.payExpense, finance); }
/** Supprime la dépense et son justificatif. */
export async function deleteExpense(input: In<typeof S.idSchema>) { return act(DEPENSES, S.idSchema, input, op.deleteExpense, finance); }
/** Ressaisit une dépense régulière à sa prochaine date. */
export async function repeatExpense(input: In<typeof S.repeatExpenseSchema>) { return act(DEPENSES, S.repeatExpenseSchema, input, op.repeatExpense, finance); }

/** Première étape d'un dépôt direct vers le stockage. Les pages passent par sendReceipt (src/lib/finance/receipt-file.ts). */
export async function prepareReceipt(input: In<typeof S.receiptFileSchema>) { return act(DEPENSES, S.receiptFileSchema, input, (store, v) => store.prepareReceipt(v), null); }
/** Dépôt par le serveur (champ « file » d'un formulaire) : petits fichiers et démonstration. */
export async function uploadReceipt(form: FormData): Promise<ActionResult<{ path: string; name: string }>> {
  return run(async () => {
    try {
      const store = await getFinanceStoreFor(...DEPENSES), file = form instanceof FormData ? form.get("file") : null;
      if (!(file instanceof File)) throw refuse("Choisis un fichier.");
      return await store.uploadReceipt(file);
    } catch (e) { throw financeError(e); }
  });
}
/** Rattache un fichier déposé à une dépense existante (l'ancien justificatif est supprimé). */
export async function attachReceipt(input: In<typeof S.attachReceiptSchema>) { return act(DEPENSES, S.attachReceiptSchema, input, op.attachReceipt, finance); }
/** Retire le justificatif d'une dépense (`id` de la dépense) et supprime le fichier. */
export async function removeReceipt(input: In<typeof S.idSchema>) { return act(DEPENSES, S.idSchema, input, op.removeReceipt, finance); }
/** Fichier déposé, puis formulaire abandonné : le supprime. */
export async function discardReceipt(input: In<typeof S.receiptPathSchema>) { return act(DEPENSES, S.receiptPathSchema, input, op.discardReceipt, null); }
/** Adresse du justificatif d'une dépense, valable 10 minutes. */
export async function openReceipt(input: In<typeof S.idSchema>) { return act(["finance_depenses", "finance_exports"], S.idSchema, input, op.openReceipt, null); }

/* ─── Coordonnées de facturation, réglages ─────────────────────────────── */

/** Coordonnées de facturation d'un client (seulement les champs envoyés ; vide : effacé). */
export async function saveClientBilling(input: In<typeof S.billingSchema>) { return act(["finance_clients", "finance_factures"], S.billingSchema, input, op.saveClientBilling, pieces); }
/** Émetteur des factures (seulement les champs envoyés ; vide : effacé). */
export async function saveIssuer(input: In<typeof S.issuerSchema>) { return act(REGLAGES, S.issuerSchema, input, op.saveIssuer, pieces); }
export async function savePrefs(input: In<typeof S.prefsSchema>) { return act(REGLAGES, S.prefsSchema, input, op.savePrefs, finance); }
/** Prochain numéro d'une série ; `next` null : la numérotation reprend simplement à la suite. */
export async function saveNumbering(input: In<typeof S.numberingSchema>) { return act(REGLAGES, S.numberingSchema, input, op.saveNumbering, finance); }
