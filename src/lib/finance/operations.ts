/**
 * Les opérations de Finance : ce que fait chaque action, une fois le droit et la saisie vérifiés (src/lib/actions/finance.ts).
 * Elles ne connaissent que le magasin (FinanceStore) : le même code tourne en production, en démo et dans les vérifications.
 *
 * Trois règles, tenues partout :
 *  1. rien de ce qui vient du navigateur n'est cru : la pièce est relue, puis rules.ts et calc.ts décident ;
 *  2. un double clic ou deux personnes ne créent ni doublon ni incohérence. Une création porte l'identifiant choisi par le
 *     formulaire (le même envoi répété rend ce qu'il a déjà créé) ; quand deux personnes peuvent créer la même chose, son
 *     identifiant est calculé (elles calculent le même : la base refuse le second). Une modification ne s'écrit que si la
 *     ligne est encore dans l'état lu ;
 *  3. ce qui est possible mais étonnant (trop-perçu, date en arrière) n'est pas fait : l'opération rend `done: false` et la
 *     question à poser. La page la montre, puis renvoie la même demande avec `confirm: true`.
 */
import { createHash } from "node:crypto";
import type { z } from "zod";
import { StoreError } from "@/lib/data/store";
import { amounts, cents } from "@/lib/data/money";
import type { Invoice, InvoiceLine } from "@/lib/data/types";
import { hasFullAccess } from "@/lib/permissions";
import { fmt } from "@/lib/utils";
import { canRead } from "./access";
import { certain, daysApart, isUntouched, SAME_MONEY_DAYS, typedPayments } from "./bank";
import type { Bank, Movement } from "./bank-types";
import { isWhop, refOf } from "./whop-bank";
import { addDays, buildLedger, daysBetween, instalments, invoiceView, isIssued, monthInvoices, monthLabel, overRefunded, paymentCheck, recurringDue, retainerDay, retainerLineId, retainersToInvoice, saleView, type InvoiceState, type InvoiceView } from "./calc";
import { refuse } from "./errors";
import { checkVat } from "./identifiers";
import { cleanReceiptName, pathExt, RECEIPT_MAX_BYTES, RECEIPT_REFUSED, RECEIPT_TOO_BIG, sameKind, sniffReceipt } from "./receipts";
import { creditError, creditLines, creditRoom, datesError, deleteError, displayNumber, editError, holeError, INVOICE_ERRORS, issueError, issueWarnings, lastNumber, reopenError } from "./rules";
import type * as S from "./schemas";
import type { FinanceStore } from "./store";
import type { ClientBilling, Expense, FinanceInvoice, FinancePrefs, FinanceSettings, InvoiceInput, Issuer, Numbering, Payment, Sale } from "./types";

type In<T extends z.ZodType> = z.output<T>;
/** Le jour (Paris) et le journal de Studio, fournis par l'action. Le journal ne bloque jamais une opération. */
export interface Ctx { today: string; journal?: (kind: "invoice.sent" | "invoice.paid", invoice: FinanceInvoice) => Promise<void> }

/** Fait, ou à confirmer : `confirm` contient les phrases à montrer avant de renvoyer la même demande avec `confirm: true`. */
export type Confirmable<T> = ({ done: true } & T) | { done: false; confirm: string[] };
/** Ce qu'une page doit savoir d'une pièce après une action. `number` est lisible (« Brouillon » tant qu'elle n'est pas émise). */
export interface PieceRef { id: string; type: Invoice["type"]; status: Invoice["status"]; number: string; client_id: string; issue_date: string; due_date: string; updated_at: string }
/** Où en est une facture après un mouvement de paiement. */
export interface PaidState { invoice_id: string; state: InvoiceState; paid: number; due: number; refund: number }

const pieceRef = (i: FinanceInvoice): PieceRef => ({ id: i.id, type: i.type, status: i.status, number: displayNumber(i), client_id: i.client_id, issue_date: i.issue_date, due_date: i.due_date, updated_at: i.updated_at });
const eur = (n: number) => fmt.eurCents(n);
/** Sans les clés absentes : un champ que le formulaire n'envoie pas n'est pas touché. */
const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
/** Rien à écrire : la base répondrait « aucune ligne modifiée », ce qui se lirait comme un changement fait par quelqu'un d'autre. */
const nothing = (patch: object): boolean => Object.keys(patch).length === 0;
const isCode = (e: unknown, code: string) => e instanceof StoreError && e.message === code;

/** Identifiant calculé : les mêmes ingrédients donnent toujours le même UUID. */
export function stableId(...parts: (string | number)[]): string {
  const h = createHash("sha256").update(`iconflow-finance|${parts.join("|")}`).digest("hex").slice(0, 32).split("");
  h[12] = "8"; h[16] = "89ab"[parseInt(h[16], 16) % 4]; // version 8 (calculé), variante normale
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
/** Premier identifiant calculé encore libre. `taken` : les pièces lues juste avant ; deux envois simultanés lisent les mêmes. */
function freeId(taken: readonly { id: string }[], ...parts: (string | number)[]): string {
  const ids = new Set(taken.map((x) => x.id));
  for (let n = 0; ; n++) { const id = stableId(...parts, n); if (!ids.has(id)) return id; }
}
/** Pièces créées par ce formulaire : leur première ligne porte son identifiant. */
const madeBy = (form: string, list: readonly FinanceInvoice[]) => list.filter((i) => i.lines[0]?.id.startsWith(form));
/** Crée, ou rend ce qui a déjà été créé par le même envoi. */
async function once<T>(create: () => Promise<T>, find: () => Promise<T | null>): Promise<{ row: T; existing: boolean }> {
  try { return { row: await create(), existing: false }; } catch (e) {
    const row = isCode(e, "already_exists") ? await find() : null;
    if (row) return { row, existing: true };
    throw e;
  }
}
const REUSED = "Ce formulaire a déjà servi pour autre chose : recharge la page avant de recommencer.";

/* ─── Lectures communes ────────────────────────────────────────────────── */

async function piece(store: FinanceStore, id: string): Promise<FinanceInvoice> {
  const i = await store.invoice(id);
  if (!i) throw new StoreError("invoice_not_found");
  return i;
}
/** Taux de TVA et délai de paiement à proposer : ceux du client, sinon ceux des réglages (0 % en franchise de TVA). */
export function invoiceDefaults(prefs: FinancePrefs, billing: Pick<ClientBilling, "default_vat_pct" | "payment_terms_days"> | null | undefined): { vat_pct: number; terms: number } {
  return { vat_pct: prefs.vat_exempt ? 0 : billing?.default_vat_pct ?? prefs.default_vat_pct, terms: billing?.payment_terms_days ?? prefs.payment_terms_days };
}
async function defaultsFor(store: FinanceStore, clientId: string) {
  const [{ prefs }, billing] = await Promise.all([store.settings(), store.billing()]);
  return invoiceDefaults(prefs, billing.find((b) => b.client_id === clientId));
}
async function clientOf(store: FinanceStore, id: string) {
  const c = (await store.clients()).find((x) => x.id === id);
  if (!c) throw new StoreError("client_not_found");
  return c;
}
/** Une pièce ne se relie qu'à une vente signée, et au client de cette vente s'il est connu. */
async function saleFor(store: FinanceStore, prospectId: string, clientId: string): Promise<Sale> {
  const sale = (await store.sales()).find((s) => s.prospect_id === prospectId);
  if (!sale) throw new StoreError("sale_not_found");
  if (sale.client_id && sale.client_id !== clientId) throw refuse(`Cette vente est celle de « ${sale.client_name} » : la pièce doit être au nom de ce client.`);
  return sale;
}
/** Les factures d'une vente dépassent son montant signé : la phrase à montrer, sans rien bloquer. null si tout va bien. */
async function saleWarning(store: FinanceStore, i: FinanceInvoice, today: string): Promise<string | null> {
  if (i.type !== "facture" || !i.prospect_id) return null;
  const [sales, invoices] = await Promise.all([store.sales(), store.invoices()]), sale = sales.find((s) => s.prospect_id === i.prospect_id);
  if (!sale?.amount_ht) return null;
  const { overHt } = saleView(sale, buildLedger(invoices, [], today));
  return overHt > 0 ? `Cette vente est signée à ${eur(sale.amount_ht)} HT, et ses factures font maintenant ${eur((cents(sale.amount_ht) + cents(overHt)) / 100)} HT : vérifie les montants.` : null;
}
/** Facture, ses paiements et ses avoirs, tels que la base les a maintenant. `without` : un paiement laissé de côté. */
async function paidView(store: FinanceStore, invoiceId: string, today: string, without?: string): Promise<InvoiceView> {
  const [i, payments, children] = await Promise.all([piece(store, invoiceId), store.payments({ invoiceId }), store.invoices({ originId: invoiceId })]);
  return invoiceView(i, payments.filter((p) => p.id !== without), children, today);
}
const paidState = (v: InvoiceView): PaidState => ({ invoice_id: v.invoice.id, state: v.state, paid: v.paid, due: v.due, refund: v.refund });
/** Validité proposée d'un devis, en jours. */
export const QUOTE_DAYS = 30;

/* ─── Factures et devis ────────────────────────────────────────────────── */

/** Nouveau brouillon. Dates, délai et taux absents : ceux du client, sinon des réglages. */
export async function createDraft(store: FinanceStore, v: In<typeof S.draftSchema>, ctx: Ctx): Promise<{ piece: PieceRef; existing: boolean }> {
  const same = (i: FinanceInvoice) => { if (i.type !== v.type || i.client_id !== v.client_id) throw refuse(REUSED); return { piece: pieceRef(i), existing: true }; };
  const had = await store.invoice(v.id); if (had) return same(had);
  await clientOf(store, v.client_id);
  if (v.prospect_id) { if (v.type === "avoir") throw refuse("Un avoir suit la vente de sa facture : crée-le depuis cette facture."); await saleFor(store, v.prospect_id, v.client_id); }
  const issue = v.issue_date ?? ctx.today, due = v.due_date ?? (v.type === "avoir" ? issue : addDays(issue, v.type === "devis" ? QUOTE_DAYS : (await defaultsFor(store, v.client_id)).terms));
  if (due < issue) throw new StoreError("invoice_bad_due");
  const { row, existing } = await once(() => store.createInvoice({ id: v.id, type: v.type, client_id: v.client_id, issue_date: issue, due_date: due, lines: v.lines ?? [], notes: v.notes ?? null, prospect_id: v.prospect_id ?? null }), () => store.invoice(v.id));
  return existing ? same(row) : { piece: pieceRef(row), existing };
}

/** Enregistre un brouillon. `warnings` : à montrer sans bloquer la saisie (avoir trop grand pour être émis, vente facturée au-delà de son montant). */
export async function saveDraft(store: FinanceStore, v: In<typeof S.saveDraftSchema>, ctx: Ctx): Promise<{ piece: PieceRef; warnings: string[] }> {
  const { id, updated_at, ...fields } = v, i = await piece(store, id), patch = defined(fields);
  const locked = editError(i); if (locked) throw new StoreError(locked);
  if (i.updated_at !== updated_at) throw new StoreError("changed");
  if (i.type === "avoir" && i.origin_id && patch.client_id && patch.client_id !== i.client_id) throw new StoreError("credit_wrong_client");
  const client = patch.client_id ?? i.client_id, sale = patch.prospect_id !== undefined ? patch.prospect_id : i.prospect_id;
  if (patch.client_id && patch.client_id !== i.client_id) await clientOf(store, patch.client_id);
  if (sale && (client !== i.client_id || sale !== i.prospect_id)) { if (i.type === "avoir") throw refuse("Un avoir suit la vente de sa facture."); await saleFor(store, sale, client); }
  const dates = patch.issue_date || patch.due_date ? datesError(i, patch.issue_date ?? i.issue_date, patch.due_date ?? i.due_date) : null; if (dates) throw new StoreError(dates);
  const saved = nothing(patch) ? i : await store.updateInvoice(id, patch, { status: ["brouillon"], updated_at }), warnings: string[] = [];
  const credit = await creditProblem(store, saved); if (credit) warnings.push(INVOICE_ERRORS[credit] ?? credit);
  const over = await saleWarning(store, saved, ctx.today); if (over) warnings.push(over);
  return { piece: pieceRef(saved), warnings };
}
/** Un avoir relié à sa facture : code d'erreur s'il ne peut pas être émis tel quel. */
async function creditProblem(store: FinanceStore, credit: FinanceInvoice): Promise<string | null> {
  if (credit.type !== "avoir" || !credit.origin_id) return null;
  const [origin, siblings] = await Promise.all([store.invoice(credit.origin_id), store.invoices({ originId: credit.origin_id })]);
  return creditError(credit, origin, siblings.filter((c) => c.type === "avoir" && c.id !== credit.id));
}

/** Pièce déjà émise, même payée : l'échéance et la note se modifient encore, comme dans Studio. Le reste est figé. */
export async function saveIssued(store: FinanceStore, v: In<typeof S.saveIssuedSchema>): Promise<{ piece: PieceRef }> {
  const { id, updated_at, ...fields } = v, i = await piece(store, id), patch = defined(fields);
  if (i.status === "brouillon" || i.updated_at !== updated_at) throw new StoreError("changed"); // reprise en brouillon entre-temps : la page est à recharger
  if (patch.due_date && patch.due_date < i.issue_date) throw new StoreError("invoice_bad_due");
  return { piece: pieceRef(nothing(patch) ? i : await store.updateInvoice(id, patch, { updated_at })) };
}

/** Émet un brouillon : la pièce reçoit son numéro définitif et ne se modifie plus. */
export async function issueInvoice(store: FinanceStore, v: In<typeof S.issueSchema>, ctx: Ctx): Promise<Confirmable<{ piece: PieceRef }>> {
  const i = await piece(store, v.id);
  // Deuxième envoi du même clic : la pièce est déjà émise, avec ces dates. C'est fait.
  if (isIssued(i) && i.issue_date === v.issue_date && i.due_date === v.due_date && i.updated_at !== v.updated_at) return { done: true, piece: pieceRef(i) };
  const error = issueError(i) ?? datesError(i, v.issue_date, v.due_date) ?? (i.updated_at !== v.updated_at ? "changed" : await creditProblem(store, i)); if (error) throw new StoreError(error);
  const confirm = issueWarnings(i, v.issue_date, await store.invoices(), ctx.today);
  if (confirm.length && !v.confirm) return { done: false, confirm };
  const out = await store.updateInvoice(i.id, { status: "envoyee", issue_date: v.issue_date, due_date: v.due_date }, { status: ["brouillon"], updated_at: i.updated_at });
  await ctx.journal?.("invoice.sent", out);
  return { done: true, piece: pieceRef(out) };
}

const children = async (store: FinanceStore, id: string) => {
  const list = (await store.invoices({ originId: id })).filter((c) => c.status !== "annulee");
  return { credits: list.filter((c) => c.type === "avoir"), invoices: list.filter((c) => c.type === "facture") };
};
const QUOTE_BILLED = "Ce devis a déjà sa facture : supprime d'abord cette facture si elle est encore en brouillon.";
/** Repasse en brouillon une pièce que le client n'a pas encore reçue. Elle garde son numéro. */
export async function reopenInvoice(store: FinanceStore, v: In<typeof S.idSchema>): Promise<{ piece: PieceRef }> {
  const i = await piece(store, v.id);
  if (i.status === "brouillon") return { piece: pieceRef(i) };
  const [payments, kids] = await Promise.all([i.type === "facture" ? store.payments({ invoiceId: i.id }) : [], children(store, i.id)]);
  if (i.type === "devis" && kids.invoices.length) throw refuse(QUOTE_BILLED);
  const error = reopenError(i, payments.length > 0, kids.credits.length > 0); if (error) throw new StoreError(error);
  const out = await store.updateInvoice(i.id, { status: "brouillon" }, { status: ["envoyee", "en_retard"], updated_at: i.updated_at });
  // Un paiement saisi à cet instant précis se retrouverait sur un brouillon : on relit, et la facture reprend sa place.
  if (i.type === "facture" && (await store.payments({ invoiceId: i.id })).length) { await store.updateInvoice(i.id, { status: "envoyee" }, { status: ["brouillon"] }); throw new StoreError("invoice_has_payments"); }
  return { piece: pieceRef(out) };
}

/** Supprime un brouillon. Déjà supprimé : c'est fait. */
export async function deleteDraft(store: FinanceStore, v: In<typeof S.idSchema>): Promise<{ id: string }> {
  const i = await store.invoice(v.id); if (!i) return { id: v.id };
  const error = deleteError(i, i.type === "facture" && (await store.payments({ invoiceId: i.id })).length > 0) ?? holeError(i, (await store.invoices()).map((x) => x.number)); if (error) throw new StoreError(error);
  await store.deleteInvoice(i.id).catch((e) => { if (!isCode(e, "invoice_not_found")) throw e; });
  return { id: i.id };
}

/** Copie une facture ou un devis dans un nouveau brouillon daté d'aujourd'hui. La copie n'est reliée à aucune vente. */
export async function duplicateInvoice(store: FinanceStore, v: In<typeof S.duplicateSchema>, ctx: Ctx): Promise<{ piece: PieceRef; existing: boolean }> {
  const i = await piece(store, v.id);
  if (i.type === "avoir") throw refuse("Un avoir se fait depuis sa facture, avec « Faire un avoir ».");
  return createDraft(store, { id: v.new_id, type: i.type, client_id: i.client_id, prospect_id: null, lines: freshLines(i.lines, v.new_id), notes: i.notes }, ctx);
}
const freshLines = (lines: readonly InvoiceLine[], id: string): InvoiceLine[] => lines.map((l, n) => ({ ...l, id: `${id}-${n + 1}` }));

/**
 * Prépare un avoir, en brouillon : total (ce que la facture vaut encore) ou partiel (`amount_ht`). Un avoir déjà en
 * brouillon sur cette facture est rendu tel quel : il n'y en a jamais deux en préparation.
 */
export async function createCreditNote(store: FinanceStore, v: In<typeof S.creditSchema>, ctx: Ctx): Promise<{ piece: PieceRef; existing: boolean }> {
  const i = await piece(store, v.invoice_id); if (i.type !== "facture" || !isIssued(i)) throw new StoreError("credit_needs_invoice");
  const all = (await store.invoices({ originId: i.id })).filter((c) => c.type === "avoir"), draft = all.find((c) => c.status === "brouillon");
  if (draft) return { piece: pieceRef(draft), existing: true };
  const issued = all.filter(isIssued), room = creditRoom(i, issued), amount = v.amount_ht ?? null;
  if (cents(room.ht) <= 0) throw refuse("Cette facture est déjà entièrement annulée par avoir.");
  if (amount !== null && cents(amount) > cents(room.ht)) throw refuse(`Cette facture vaut encore ${eur(room.ht)} HT : l'avoir ne peut pas dépasser ce montant.`);
  const id = freeId(all, "avoir", i.id);
  const { row, existing } = await once(() => store.createInvoice({
    id, type: "avoir", client_id: i.client_id, origin_id: i.id, issue_date: ctx.today, due_date: ctx.today, lines: creditLines(i, issued, amount, (n) => `${id}-${n + 1}`),
    notes: v.notes || `Avoir sur la facture ${i.number} du ${fmt.dateLong(`${i.issue_date}T12:00:00Z`)}.`,
  }), () => store.invoice(id));
  return { piece: pieceRef(row), existing };
}

/** Une facture marquée payée à la main (dans Studio) redevient à encaisser. Les paiements saisis, eux, se retirent un par un. */
export async function undoManualPaid(store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx): Promise<PaidState> {
  const i = await piece(store, v.id);
  if (i.type !== "facture") throw refuse("Seule une facture se marque payée.");
  if (i.status === "payee") {
    if (i.paid_from_payments) throw refuse("Cette facture est payée par les paiements saisis : retire celui qui est en trop.");
    await store.updateInvoice(i.id, { status: "envoyee" }, { status: ["payee"], updated_at: i.updated_at });
  } else if (!isIssued(i)) throw new StoreError("payment_needs_issued_invoice");
  return paidState(await paidView(store, i.id, ctx.today));
}

/* ─── Devis ────────────────────────────────────────────────────────────── */

async function quote(store: FinanceStore, id: string): Promise<FinanceInvoice> {
  const i = await piece(store, id);
  if (i.type !== "devis") throw refuse("Cette pièce n'est pas un devis.");
  if (i.status === "brouillon") throw refuse("Ce devis est encore un brouillon : envoie-le d'abord.");
  return i;
}
/** Change la réponse à un devis : accepté, refusé, ou de nouveau en attente. Un devis déjà facturé ne change plus. */
async function answer(store: FinanceStore, id: string, status: "payee" | "annulee" | "envoyee", ctx: Ctx): Promise<{ piece: PieceRef }> {
  const i = await quote(store, id);
  if (i.status === status || (status === "envoyee" && i.status === "en_retard")) return { piece: pieceRef(i) };
  if (status !== "payee" && (await children(store, i.id)).invoices.length) throw refuse(QUOTE_BILLED);
  const out = await store.updateInvoice(i.id, { status, ...(status === "payee" ? { paid_at: `${ctx.today}T11:00:00.000Z` } : {}) }, { status: [i.status], updated_at: i.updated_at });
  if (status === "payee") await ctx.journal?.("invoice.paid", out);
  return { piece: pieceRef(out) };
}
/** Le client a dit oui (même après la date de validité). */
export const acceptQuote = (store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx) => answer(store, v.id, "payee", ctx);
/** Le client a dit non. */
export const refuseQuote = (store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx) => answer(store, v.id, "annulee", ctx);
/** Réponse saisie par erreur : le devis est de nouveau en attente. */
export const reopenQuote = (store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx) => answer(store, v.id, "envoyee", ctx);

/** Transforme un devis en facture (brouillon) : mêmes lignes, même vente. Le devis est accepté du même coup. `warning` : la vente est alors plus que facturée. */
export async function quoteToInvoice(store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx): Promise<{ piece: PieceRef; existing: boolean; warning: string | null }> {
  const q = await quote(store, v.id);
  if (q.status === "annulee") throw refuse("Ce devis est refusé : remets-le en attente avant de le facturer.");
  const born = (await store.invoices({ originId: q.id })).filter((c) => c.type === "facture"), live = born.find((c) => c.status !== "annulee");
  if (live) return { piece: pieceRef(live), existing: true, warning: null };
  const id = freeId(born, "devis", q.id), { terms } = await defaultsFor(store, q.client_id);
  const { row, existing } = await once(() => store.createInvoice({ id, type: "facture", client_id: q.client_id, origin_id: q.id, prospect_id: q.prospect_id, issue_date: ctx.today, due_date: addDays(ctx.today, terms), lines: freshLines(q.lines, id), notes: `Selon le devis ${q.number}.` }), () => store.invoice(id));
  if (q.status !== "payee") await answer(store, q.id, "payee", ctx).catch((e) => { if (!isCode(e, "changed")) throw e; });
  return { piece: pieceRef(row), existing, warning: await saleWarning(store, row, ctx.today) };
}

/* ─── Ventes signées et forfaits ───────────────────────────────────────── */

/** Relie une facture ou un devis à une vente signée, ou l'en détache (`prospect_id` null). `warning` : la vente est alors plus que facturée. */
export async function linkSale(store: FinanceStore, v: In<typeof S.linkSaleSchema>, ctx: Ctx): Promise<{ piece: PieceRef; warning: string | null }> {
  const i = await piece(store, v.invoice_id);
  if (i.type === "avoir") throw refuse("Un avoir suit la vente de sa facture : relie la facture.");
  if (i.status === "annulee") throw refuse("Cette pièce est annulée.");
  if (i.prospect_id === v.prospect_id) return { piece: pieceRef(i), warning: null };
  if (v.prospect_id) await saleFor(store, v.prospect_id, i.client_id);
  const out = await store.updateInvoice(i.id, { prospect_id: v.prospect_id }, { updated_at: i.updated_at });
  return { piece: pieceRef(out), warning: await saleWarning(store, out, ctx.today) };
}

/**
 * Factures d'une vente signée, en 1 à 12 échéances mensuelles, toutes en brouillon à leur date prévue. Jamais plus que le
 * reste à facturer. `seen_left` : le reste affiché dans le formulaire ; s'il a changé entre-temps, rien n'est créé.
 */
export async function createSaleInvoices(store: FinanceStore, v: In<typeof S.saleInvoicesSchema>, ctx: Ctx): Promise<{ pieces: PieceRef[]; total_ht: number; existing: boolean }> {
  const [sales, invoices] = await Promise.all([store.sales(), store.invoices()]), sale = sales.find((s) => s.prospect_id === v.prospect_id);
  if (!sale) throw new StoreError("sale_not_found");
  const had = madeBy(v.id, invoices); if (had.length) return { pieces: had.sort((a, b) => a.issue_date.localeCompare(b.issue_date)).map(pieceRef), total_ht: total(had), existing: true };
  if (!sale.amount_ht || sale.amount_ht <= 0) throw refuse("Le montant de cette vente n'est pas saisi : renseigne-le d'abord sur le prospect, dans Marketing.");
  const clientId = sale.client_id ?? v.client_id; if (!clientId) throw refuse("Cette vente n'a pas encore de client dans Studio : choisis le client à facturer.");
  if (sale.client_id && v.client_id && v.client_id !== sale.client_id) throw refuse(`Cette vente est celle de « ${sale.client_name} » : la facture doit être au nom de ce client.`);
  if (!sale.client_id) await clientOf(store, clientId);
  const { leftHt } = saleView(sale, buildLedger(invoices, [], ctx.today));
  if (cents(leftHt) === 0) throw refuse("Tout est déjà préparé ou facturé pour cette vente. Recharge la page.");
  if (cents(leftHt) !== cents(v.seen_left)) throw refuse(`Le reste à facturer a changé : il est maintenant de ${eur(leftHt)} HT. Recharge la page avant de continuer.`);
  const amount = v.total_ht ?? leftHt; if (cents(amount) > cents(leftHt)) throw refuse(`Il reste ${eur(leftHt)} HT à facturer sur cette vente : le total demandé (${eur(amount)}) le dépasse.`);
  if (cents(amount) < v.parts) throw refuse("Ce montant est trop petit pour être partagé en autant de factures.");
  const d = await defaultsFor(store, clientId), vat_pct = v.vat_pct ?? d.vat_pct, label = v.label || "Prestation", used = [...invoices];
  const inputs: InvoiceInput[] = instalments(amount, v.parts, v.first_date).map(({ rank, amount: ht, day }) => {
    const id = freeId(used, "vente", sale.prospect_id, rank);
    return { id, type: "facture", client_id: clientId, prospect_id: sale.prospect_id, issue_date: day, due_date: addDays(day, d.terms), lines: [{ id: `${v.id}-${rank}`, label: v.parts > 1 ? `${label} · échéance ${rank}/${v.parts}` : label, qty: 1, unit_price: ht, vat_pct }] };
  });
  const made = await store.createInvoices(inputs).catch((e) => { throw isCode(e, "already_exists") ? refuse("Quelqu'un vient de créer des factures pour cette vente, au même moment. Recharge la page.") : e; });
  return { pieces: made.map(pieceRef), total_ht: amount, existing: false };
}
const total = (list: readonly Pick<Invoice, "lines">[]) => list.reduce((a, i) => a + cents(amounts(i.lines).ht), 0) / 100;

/** Relie une vente à son client de Studio (administrateur). Refusé si des factures de cette vente sont déjà au nom d'un autre client. */
export async function linkSaleClient(store: FinanceStore, v: In<typeof S.saleClientSchema>): Promise<{ prospect_id: string; client_id: string }> {
  if (!hasFullAccess(store.session.profile)) throw new StoreError("admin_only");
  const sale = (await store.sales()).find((s) => s.prospect_id === v.prospect_id); if (!sale) throw new StoreError("sale_not_found");
  const client = await clientOf(store, v.client_id), others = (await store.invoices()).filter((i) => i.prospect_id === v.prospect_id && i.status !== "annulee" && i.client_id !== v.client_id);
  if (others.length) throw refuse(`Cette vente a déjà ${others.length > 1 ? "des factures" : "une facture"} au nom d'un autre client : détache-${others.length > 1 ? "les" : "la"} d'abord.`);
  if (sale.client_id !== client.id) await store.linkSaleClient(v.prospect_id, client.id);
  return v;
}

/** Brouillon de la facture du forfait mensuel d'un client. S'il a déjà une facture ce mois-ci (hors ventes signées), on demande avant. */
export async function createRetainerInvoice(store: FinanceStore, v: In<typeof S.retainerSchema>, ctx: Ctx): Promise<Confirmable<{ piece: PieceRef; existing: boolean }>> {
  const month = v.month ?? ctx.today.slice(0, 7), [client, invoices, d] = await Promise.all([clientOf(store, v.client_id), store.invoices(), defaultsFor(store, v.client_id)]);
  if (!(client.retainer > 0)) throw refuse(`${client.name} n'a pas de forfait mensuel dans Studio : renseigne-le sur sa fiche, ou crée une facture libre.`);
  if (client.status === "archived") throw refuse(`${client.name} est archivé dans Studio.`);
  const mine = monthInvoices(client.id, invoices, month), had = madeBy(v.id, mine)[0];
  if (had) return { done: true, piece: pieceRef(had), existing: true };
  if (mine.length && !v.confirm) return { done: false, confirm: [`${client.name} a déjà ${mine.length > 1 ? `${mine.length} factures` : "une facture"} pour ${monthLabel(month).toLowerCase()} (${mine.map((i) => `${displayNumber(i)}, ${eur(amounts(i.lines).ht)} HT`).join(" ; ")}). Créer quand même celle du forfait ?`] };
  if (!mine.length && client.status !== "active" && !v.confirm) return { done: false, confirm: [`${client.name} n'est pas un client actif dans Studio. Créer quand même la facture de son forfait ?`] };
  const id = freeId(invoices, "forfait", client.id, month), day = retainerDay(month, ctx.today);
  const { row, existing } = await once(() => store.createInvoice({ id, type: "facture", client_id: client.id, issue_date: day, due_date: addDays(day, d.terms), lines: [{ id: retainerLineId(v.id, month), label: `Forfait mensuel · ${monthLabel(month).toLowerCase()}`, qty: 1, unit_price: client.retainer, vat_pct: d.vat_pct }] }), () => store.invoice(id));
  return { done: true, piece: pieceRef(row), existing };
}
/** Clients au forfait sans facture ce mois-ci, prêts à passer à createRetainerInvoice. */
export const retainersLeft = async (store: FinanceStore, month: string) => retainersToInvoice(await store.clients(), await store.invoices(), month);

/* ─── Paiements ────────────────────────────────────────────────────────── */

const FUTURE = "La date du paiement est à venir : saisis-le quand l'argent est arrivé.";
/** Un paiement dépasse ou solde la facture : on relit, et le journal de Studio note « payée » quand elle vient de le devenir. */
async function settle(store: FinanceStore, before: Invoice["status"], invoiceId: string, ctx: Ctx): Promise<PaidState> {
  const after = await paidView(store, invoiceId, ctx.today);
  if (before !== "payee" && after.invoice.status === "payee") await ctx.journal?.("invoice.paid", after.invoice);
  return paidState(after);
}
/** Le même mouvement est déjà saisi (même montant, même jour) : la question à poser, ou null. `view` : la facture sans celui qu'on saisit. */
function twinPayment(view: InvoiceView, amount: number, day: string): string | null {
  const twin = view.receipts.find((r) => !r.implicit && cents(r.amount) === cents(amount) && r.paid_on === day);
  return twin ? `Un ${amount < 0 ? "remboursement" : "paiement"} de ${eur(Math.abs(amount))} du ${fmt.dateLong(`${day}T12:00:00Z`)} est déjà saisi sur cette facture${twin.reference ? ` (référence ${twin.reference})` : ""}. C'en est un autre ?` : null;
}
/**
 * Le même argent est déjà là, venu de la banque à quelques jours près : une personne note rarement le jour exact du virement. Un
 * paiement le même jour a déjà sa question (twinPayment). La banque ne se lit que si un paiement lui ressemble.
 */
async function twinTransfer(store: FinanceStore, view: InvoiceView, amount: number, day: string): Promise<string | null> {
  const like = new Map(view.receipts.filter((r) => !r.implicit && cents(r.amount) === cents(amount) && r.paid_on !== day).map((r) => [r.id, r])); if (amount <= 0 || !like.size) return null;
  const twin = (await allMovements(store)).filter((m) => daysApart(day, m) <= SAME_MONEY_DAYS).flatMap((m) => m.matches.flatMap((x) => like.get(x.payment_id) ?? []))[0];
  return twin ? `Un ${refOf(twin.reference) ? "paiement Whop" : "virement"} de ${eur(amount)} du ${fmt.dateLong(`${twin.paid_on}T12:00:00Z`)} paie déjà cette facture. Ce paiement est-il un autre versement ?` : null;
}
/** Enregistre un paiement reçu (positif) ou un remboursement (négatif). Au-delà du reste dû, ou déjà saisi : seulement confirmé. */
export async function addPayment(store: FinanceStore, v: In<typeof S.paymentSchema>, ctx: Ctx): Promise<Confirmable<{ payment_id: string; invoice: PaidState }>> {
  const same = (p: Payment) => { if (p.invoice_id !== v.invoice_id || cents(p.amount) !== cents(v.amount) || p.paid_on !== v.paid_on) throw refuse(REUSED); };
  const had = await store.payment(v.id);
  if (had) { same(had); return { done: true, payment_id: had.id, invoice: paidState(await paidView(store, v.invoice_id, ctx.today)) }; }
  const view = await paidView(store, v.invoice_id, ctx.today), i = view.invoice;
  if (i.type !== "facture" || !isIssued(i)) throw new StoreError("payment_needs_issued_invoice");
  if (v.paid_on > ctx.today) throw refuse(FUTURE);
  const { error, confirm } = paymentCheck(view, v.amount); if (error) throw refuse(error);
  const ask = [twinPayment(view, v.amount, v.paid_on), await twinTransfer(store, view, v.amount, v.paid_on), confirm].filter((x) => x !== null);
  if (ask.length && !v.confirm) return { done: false, confirm: ask };
  const { row, existing } = await once(() => store.addPayment({ id: v.id, invoice_id: v.invoice_id, amount: v.amount, paid_on: v.paid_on, method: v.method, reference: v.reference ?? null, note: v.note ?? null }), () => store.payment(v.id));
  if (existing) same(row);
  // Deux personnes saisissent le même virement au même instant : chacune a vu la facture encore due. On relit après avoir
  // écrit ; si l'autre paiement a pris la place, celui-ci est retiré. Au pire les deux le sont, jamais l'argent compté deux fois.
  const rest = v.confirm || existing ? null : await paidView(store, v.invoice_id, ctx.today, row.id);
  if (rest && (paymentCheck(rest, v.amount).confirm || twinPayment(rest, v.amount, v.paid_on) || await twinTransfer(store, rest, v.amount, v.paid_on))) {
    await store.deletePayment(row.id).catch((e) => { if (!isCode(e, "payment_not_found")) throw e; });
    throw refuse("Un autre paiement vient d'être saisi sur cette facture, au même moment : celui-ci n'a pas été enregistré. Vérifie la liste avant de recommencer.");
  }
  return { done: true, payment_id: row.id, invoice: await settle(store, i.status, v.invoice_id, ctx) };
}

/** Corrige un paiement. `seen` : montant et date affichés avant la modification. */
export async function updatePayment(store: FinanceStore, v: In<typeof S.updatePaymentSchema>, ctx: Ctx): Promise<Confirmable<{ payment_id: string; invoice: PaidState }>> {
  const p = await store.payment(v.id); if (!p) throw new StoreError("payment_not_found");
  if (cents(p.amount) !== cents(v.seen.amount) || p.paid_on !== v.seen.paid_on) throw new StoreError("changed");
  // Son numéro Whop est ce qui empêche de le compter deux fois : tant qu'il y est, le paiement ne se retouche pas.
  if (refOf(p.reference)) throw new StoreError("payment_from_whop");
  if (v.paid_on && v.paid_on !== p.paid_on && v.paid_on > ctx.today) throw refuse(FUTURE);
  const before = await piece(store, p.invoice_id);
  if (v.amount !== undefined && cents(v.amount) !== cents(p.amount)) {
    const rest = await paidView(store, p.invoice_id, ctx.today, p.id), check = paymentCheck(rest, v.amount), error = check.error ?? overRefunded(rest, v.amount); if (error) throw refuse(error);
    if (check.confirm && !v.confirm) return { done: false, confirm: [check.confirm] };
  }
  const patch = defined({ amount: v.amount, paid_on: v.paid_on, method: v.method, reference: v.reference, note: v.note });
  if (!nothing(patch)) await store.updatePayment(p.id, patch, { amount: p.amount, paid_on: p.paid_on });
  return { done: true, payment_id: p.id, invoice: await settle(store, before.status, p.invoice_id, ctx) };
}

/** Retire un paiement saisi par erreur : la facture se rouvre toute seule. Refusé si un remboursement en dépend. `invoice` null : il était déjà retiré. */
export async function removePayment(store: FinanceStore, v: In<typeof S.idSchema>, ctx: Ctx): Promise<{ invoice: PaidState | null }> {
  if (v.id.endsWith(":payee")) throw refuse("Cette facture a été marquée payée dans Studio, sans paiement saisi : utilise « Annuler payée » sur la facture.");
  const p = await store.payment(v.id); if (!p) return { invoice: null };
  const error = p.amount > 0 ? overRefunded(await paidView(store, p.invoice_id, ctx.today, p.id)) : null; if (error) throw refuse(error);
  await store.deletePayment(p.id).catch((e) => { if (!isCode(e, "payment_not_found")) throw e; });
  return { invoice: paidState(await paidView(store, p.invoice_id, ctx.today)) };
}

/* ─── Virements de la banque ───────────────────────────────────────────── */

/** Virements et ventes Whop ensemble : un paiement déjà rattaché d'un côté n'est plus « saisi à la main » de l'autre. */
async function allMovements(store: FinanceStore): Promise<Movement[]> { const [bank, whop] = await Promise.all([store.bank(), store.whop()]); return [...(bank?.movements ?? []), ...(whop?.movements ?? [])]; }
async function movementOf(store: FinanceStore, id: string): Promise<{ bank: Pick<Bank, "movements">; m: Movement }> {
  const [transfers, whop] = await Promise.all([store.bank(), store.whop()]); if (!(isWhop(id) ? whop : transfers)) throw new StoreError(isWhop(id) ? "whop_not_ready" : "bank_not_ready");
  const bank = { movements: [...(transfers?.movements ?? []), ...(whop?.movements ?? [])] };
  const m = bank.movements.find((x) => x.id === id); if (!m) throw new StoreError("movement_not_found");
  return { bank, m };
}
/** Ce qui empêche ce virement de payer `amount` ; null s'il le peut. La base refait les mêmes contrôles au moment d'écrire. */
function movementError(m: Movement, amount: number): string | null {
  return m.status !== "recu" ? "movement_not_received" : m.reason ? "movement_not_income" : m.currency !== "EUR" ? "movement_currency" : cents(amount) > cents(m.left) ? "movement_amount" : null;
}
/** Total des paiements saisis sur une facture : s'il change avant l'écriture, la base n'écrit rien. */
const entered = (v: InvoiceView): number => v.receipts.reduce((a, r) => a + (r.implicit ? 0 : cents(r.amount)), 0) / 100;

/**
 * Rattache un virement reçu à une facture : c'est un paiement, avec les mêmes contrôles qu'à la main (trop-perçu, paiement déjà
 * saisi). Le virement n'est utilisé qu'une fois : la base le verrouille, et refuse si la facture a reçu un autre paiement entre-temps.
 */
export async function matchTransfer(store: FinanceStore, v: In<typeof S.matchTransferSchema>, ctx: Ctx): Promise<Confirmable<PaidState>> {
  const had = await store.payment(v.id), { bank, m } = await movementOf(store, v.movement_id);
  if (had) {
    if (had.invoice_id !== v.invoice_id || cents(had.amount) !== cents(v.amount) || !m.matches.some((x) => x.payment_id === v.id)) throw refuse(REUSED);
    return { done: true, ...paidState(await paidView(store, v.invoice_id, ctx.today)) };
  }
  const error = movementError(m, v.amount); if (error) throw new StoreError(error);
  const view = await paidView(store, v.invoice_id, ctx.today), i = view.invoice;
  if (i.type !== "facture" || !isIssued(i)) throw new StoreError("payment_needs_issued_invoice");
  if (m.received_on > ctx.today) throw refuse(FUTURE);
  const check = paymentCheck(view, v.amount); if (check.error) throw refuse(check.error);
  // Le même argent déjà saisi à la main sur cette facture : le relier évite de le compter deux fois, quelle que soit la date notée. Un paiement qui vient d'un autre virement n'est pas un doublon.
  const [twin] = typedPayments(bank, view.receipts, v.amount);
  const ask = [twin ? `Un paiement de ${eur(twin.amount)} du ${fmt.dateLong(`${twin.paid_on}T12:00:00Z`)} est déjà saisi à la main sur cette facture. ${isWhop(m.id) ? "C'en est un autre ?" : "Ce virement est-il un autre paiement ?"}` : null, check.confirm].filter((x) => x !== null);
  if (ask.length && !v.confirm) return { done: false, confirm: ask };
  await store.matchMovement({ movement_id: m.id, invoice_id: i.id, amount: v.amount, payment_id: v.id, seen_paid: entered(view) });
  return { done: true, ...(await settle(store, i.status, i.id, ctx)) };
}

/** Relie un virement à un paiement déjà saisi à la main : rien n'est compté en plus. Déjà relié à ce virement : c'est fait. */
export async function linkTransfer(store: FinanceStore, v: In<typeof S.linkTransferSchema>): Promise<{ payment_id: string }> {
  const [p, { bank, m }] = await Promise.all([store.payment(v.payment_id), movementOf(store, v.movement_id)]); if (!p) throw new StoreError("payment_not_found");
  if (m.matches.some((x) => x.payment_id === p.id)) return { payment_id: p.id };
  if (bank.movements.some((o) => o.matches.some((x) => x.payment_id === p.id))) throw new StoreError("payment_already_matched"); // déjà relié ailleurs : un virement et une vente Whop ne sont pas le même argent
  const error = p.amount <= 0 ? "payment_mismatch" : movementError(m, p.amount); if (error) throw new StoreError(error);
  await store.matchMovement({ movement_id: m.id, invoice_id: p.invoice_id, amount: p.amount, payment_id: p.id });
  return { payment_id: p.id };
}

/** « Défaire » un rattachement. Un paiement né du virement est retiré ; un paiement que quelqu'un avait saisi avant reste, seul le lien part. Déjà défait : rien à faire. */
export async function undoMatch(store: FinanceStore, v: In<typeof S.undoMatchSchema>, ctx: Ctx): Promise<{ kept: boolean }> {
  const match = (await allMovements(store)).flatMap((m) => m.matches).find((x) => x.payment_id === v.payment_id); if (!match) return { kept: false };
  if (match.linked) await store.unlinkMovement(v.payment_id); else await removePayment(store, { id: v.payment_id }, ctx);
  return { kept: match.linked };
}

/**
 * Whop a remboursé une partie d'une vente déjà rattachée : ses paiements redescendent à ce qui a vraiment été reçu, saisis à la main ou non.
 * « Défaire » n'irait pas : un paiement saisi à la main resterait au montant plein, et la vente redemanderait une facture.
 */
export async function lowerSale(store: FinanceStore, v: In<typeof S.movementSchema>, ctx: Ctx): Promise<{ amount: number }> {
  if (!isWhop(v.movement_id)) throw new StoreError("movement_not_found");
  const { m } = await movementOf(store, v.movement_id); let extra = m.matches.reduce((a, x) => a + cents(x.amount), 0) - cents(m.amount);
  if (m.status !== "recu") throw new StoreError("movement_not_received");
  // Le dernier rattaché baisse d'abord. Un paiement qui tomberait à zéro s'en va.
  for (const x of [...m.matches].reverse()) {
    if (extra <= 0) break;
    const p = await store.payment(x.payment_id); if (!p) continue;
    const cut = Math.min(extra, cents(p.amount)); extra -= cut;
    if (cut === cents(p.amount)) { await removePayment(store, { id: p.id }, ctx); continue; }
    const amount = (cents(p.amount) - cut) / 100, error = overRefunded(await paidView(store, p.invoice_id, ctx.today, p.id), amount); if (error) throw refuse(error);
    await store.updatePayment(p.id, { amount }, { amount: p.amount, paid_on: p.paid_on });
  }
  return { amount: m.amount };
}

/** « Ce n'est pas un revenu », avec sa raison, ou « saisi en euros » pour une autre devise ; `reason` null pour revenir dessus. */
export async function setNotIncome(store: FinanceStore, v: In<typeof S.notIncomeSchema>): Promise<{ movement_id: string }> {
  const { m } = await movementOf(store, v.movement_id);
  if (v.reason === "saisi" && m.currency === "EUR") throw refuse("Ce virement est déjà en euros : rattache-le à sa facture.");
  if (m.reason !== v.reason || m.lowered) await store.decideMovement(m.id, v.reason);
  return { movement_id: m.id };
}

/**
 * La règle automatique, lancée par le serveur après chaque lecture de la banque : rattache seule ce qui est certain (bank.ts).
 * Chaque facture est relue juste avant d'écrire, et l'identifiant du paiement est calculé : deux serveurs ne paient pas deux fois.
 */
export async function matchCertain(store: FinanceStore, ctx: Ctx, owners: readonly string[] = []): Promise<number> {
  const bank = await store.bank(); if (!bank?.movements.some((m) => isUntouched(m) && m.reference)) return 0;
  const [invoices, payments, { issuer }] = await Promise.all([store.invoices(), store.payments(), store.settings()]);
  let done = 0;
  for (const { movement, invoice_id, amount } of certain({ bank, ledger: buildLedger(invoices, payments, ctx.today), today: ctx.today, owners: [issuer.legal_name, ...owners], clientName: () => null })) {
    const now = await paidView(store, invoice_id, ctx.today);
    if (!isIssued(now.invoice) || cents(now.due) !== cents(amount)) continue;
    try { await store.matchMovement({ movement_id: movement.id, invoice_id, amount, payment_id: stableId("virement", movement.id, invoice_id), seen_paid: entered(now), auto: true }); }
    catch (e) { if (["changed", "movement_hands_off", "movement_amount", "movement_not_received", "movement_not_income", "payment_needs_issued_invoice", "already_exists"].some((c) => isCode(e, c))) continue; throw e; }
    await settle(store, now.invoice.status, invoice_id, ctx); done++;
  }
  return done;
}

/* ─── Dépenses ─────────────────────────────────────────────────────────── */

/** Une dépense payée a une date, une dépense à payer n'en a pas ; une TVA autoliquidée ne se saisit pas ; HT et TVA vont dans le même sens. */
function expenseRules(e: Pick<Expense, "amount_ht" | "vat_amount" | "reverse_charge" | "status" | "paid_on" | "expense_date" | "due_date">, today: string): void {
  if (cents(e.amount_ht) === 0 && cents(e.vat_amount) === 0) throw refuse("Saisis le montant de la dépense.");
  if (e.reverse_charge && cents(e.vat_amount) !== 0) throw refuse("Un achat autoliquidé est facturé sans TVA : mets la TVA à 0, ou décoche l'autoliquidation.");
  if (cents(e.amount_ht) * cents(e.vat_amount) < 0) throw refuse("Le montant HT et la TVA vont dans le même sens : tous les deux positifs, ou tous les deux négatifs pour un avoir du fournisseur.");
  if (e.status === "payee" && !e.paid_on) throw refuse("Choisis la date du paiement, ou indique que la dépense reste à payer.");
  if (e.paid_on && e.paid_on > today) throw refuse("La date du paiement est à venir : laisse la dépense « à payer » jusque-là.");
}
/** Permis mais étonnant (possible sur un document de douane) : la page l'affiche, la dépense est quand même enregistrée. */
const expenseWarnings = (e: Expense): string[] => (Math.abs(cents(e.vat_amount)) > Math.abs(cents(e.amount_ht)) ? ["La TVA est plus grande que le montant HT : vérifie que les deux montants ne sont pas inversés."] : []);
/** Le fichier déposé est relu avant d'être accepté : ni le nom ni le type annoncés ne prouvent ce qu'il contient. */
async function verifyReceipt(store: FinanceStore, r: { path: string; name: string }, expenseId: string): Promise<{ receipt_path: string; receipt_name: string }> {
  const bytes = await store.receiptBytes(r.path), found = sniffReceipt(bytes), ext = pathExt(r.path);
  if (!found || !sameKind(found, ext) || bytes.length > RECEIPT_MAX_BYTES) { await store.removeReceipt(r.path).catch(() => undefined); throw refuse(bytes.length > RECEIPT_MAX_BYTES ? RECEIPT_TOO_BIG : RECEIPT_REFUSED); }
  if ((await store.expenses()).some((e) => e.receipt_path === r.path && e.id !== expenseId)) throw refuse("Ce justificatif est déjà rattaché à une autre dépense : dépose le fichier de nouveau.");
  return { receipt_path: r.path, receipt_name: cleanReceiptName(r.name, ext) };
}
const dropFile = async (store: FinanceStore, path: string | null) => { if (path) await store.removeReceipt(path).catch((e) => console.error("[finance] justificatif non supprimé", e)); };

export async function createExpense(store: FinanceStore, v: In<typeof S.expenseSchema>, ctx: Ctx): Promise<{ expense: Expense; existing: boolean; warnings: string[] }> {
  const same = (e: Expense) => { if (e.supplier !== v.supplier || cents(e.amount_ht) !== cents(v.amount_ht) || e.expense_date !== v.expense_date) throw refuse(REUSED); return { expense: e, existing: true, warnings: expenseWarnings(e) }; };
  const had = await store.expense(v.id); if (had) return same(had);
  const input = {
    id: v.id, supplier: v.supplier, label: v.label ?? null, category: v.category, expense_date: v.expense_date, due_date: v.due_date ?? null, amount_ht: v.amount_ht, vat_amount: v.vat_amount, reverse_charge: v.reverse_charge ?? false,
    status: v.status, paid_on: v.status === "payee" ? v.paid_on ?? null : null, method: v.method ?? null, recurrence: v.recurrence ?? ("aucune" as const), client_id: v.client_id ?? null, note: v.note ?? null,
  };
  expenseRules(input, ctx.today);
  const receipt = v.receipt ? await verifyReceipt(store, v.receipt, v.id) : { receipt_path: null, receipt_name: null };
  const { row, existing } = await once(() => store.createExpense({ ...input, ...receipt }), () => store.expense(v.id));
  return existing ? same(row) : { expense: row, existing, warnings: expenseWarnings(row) };
}

export async function updateExpense(store: FinanceStore, v: In<typeof S.updateExpenseSchema>, ctx: Ctx): Promise<{ expense: Expense; warnings: string[] }> {
  const { id, updated_at, ...fields } = v, e = await store.expense(id); if (!e) throw new StoreError("expense_not_found");
  if (e.updated_at !== updated_at) throw new StoreError("changed");
  const patch = defined(fields), next = { ...e, ...patch };
  if (next.status === "a_payer") { next.paid_on = null; patch.paid_on = null; }
  expenseRules(next, ctx.today);
  const saved = nothing(patch) ? e : await store.updateExpense(id, patch, { updated_at });
  return { expense: saved, warnings: expenseWarnings(saved) };
}

/** Marque une dépense payée. Déjà payée : c'est fait, rien ne change. */
export async function payExpense(store: FinanceStore, v: In<typeof S.payExpenseSchema>, ctx: Ctx): Promise<{ expense: Expense }> {
  const e = await store.expense(v.id); if (!e) throw new StoreError("expense_not_found");
  if (e.status === "payee") return { expense: e };
  if (v.paid_on > ctx.today) throw refuse("La date du paiement est à venir : laisse la dépense « à payer » jusque-là.");
  return { expense: await store.updateExpense(e.id, { status: "payee", paid_on: v.paid_on, ...(v.method ? { method: v.method } : {}) }, { updated_at: e.updated_at }) };
}

/** Supprime une dépense, puis son justificatif. Déjà supprimée : c'est fait. */
export async function deleteExpense(store: FinanceStore, v: In<typeof S.idSchema>): Promise<{ id: string }> {
  const e = await store.expense(v.id); if (!e) return { id: v.id };
  await store.deleteExpense(e.id).catch((x) => { if (!isCode(x, "expense_not_found")) throw x; });
  await dropFile(store, e.receipt_path);
  return { id: e.id };
}

/**
 * Ressaisit une dépense régulière à sa prochaine date (recurringDue) : mêmes montants, sans justificatif, « à payer » sauf si
 * `paid_on` est donné. Un seul exemplaire par échéance, même en cliquant deux fois.
 */
export async function repeatExpense(store: FinanceStore, v: In<typeof S.repeatExpenseSchema>, ctx: Ctx): Promise<{ expense: Expense; existing: boolean }> {
  const [e, all] = await Promise.all([store.expense(v.id), store.expenses()]); if (!e) throw new StoreError("expense_not_found");
  if (e.recurrence === "aucune") throw refuse("Cette dépense n'est pas régulière : choisis d'abord sa fréquence.");
  if (v.paid_on && v.paid_on > ctx.today) throw refuse("La date du paiement est à venir : laisse la dépense « à payer » jusque-là.");
  const due = recurringDue(all, ctx.today).find((r) => r.last.id === e.id);
  if (!due) {
    const next = all.find((x) => x.id !== e.id && x.supplier.trim().toLowerCase() === e.supplier.trim().toLowerCase() && (x.label ?? "").trim().toLowerCase() === (e.label ?? "").trim().toLowerCase() && x.expense_date > e.expense_date);
    if (next) return { expense: next, existing: true };
    throw refuse("La prochaine échéance de cette dépense n'est pas encore arrivée.");
  }
  const id = freeId(all, "reguliere", e.id, due.next);
  const { row, existing } = await once(() => store.createExpense({
    id, supplier: e.supplier, label: e.label, category: e.category, expense_date: due.next, due_date: e.due_date && !v.paid_on ? addDays(due.next, Math.max(0, daysBetween(e.expense_date, e.due_date))) : null, amount_ht: e.amount_ht, vat_amount: e.vat_amount, reverse_charge: e.reverse_charge,
    status: v.paid_on ? "payee" : "a_payer", paid_on: v.paid_on ?? null, method: v.method ?? e.method, recurrence: e.recurrence, receipt_path: null, receipt_name: null, client_id: e.client_id, note: e.note,
  }), () => store.expense(id));
  return { expense: row, existing };
}

/** Rattache un fichier déposé à une dépense. L'ancien justificatif, s'il y en avait un, est supprimé. */
export async function attachReceipt(store: FinanceStore, v: In<typeof S.attachReceiptSchema>): Promise<{ expense: Expense }> {
  const e = await store.expense(v.expense_id); if (!e) throw new StoreError("expense_not_found");
  if (e.receipt_path === v.path) return { expense: e };
  const receipt = await verifyReceipt(store, v, e.id), out = await store.updateExpense(e.id, receipt, { updated_at: e.updated_at });
  await dropFile(store, e.receipt_path);
  return { expense: out };
}
/** Retire le justificatif d'une dépense et supprime le fichier. */
export async function removeReceipt(store: FinanceStore, v: In<typeof S.idSchema>): Promise<{ expense: Expense }> {
  const e = await store.expense(v.id); if (!e) throw new StoreError("expense_not_found");
  if (!e.receipt_path) return { expense: e };
  const out = await store.updateExpense(e.id, { receipt_path: null, receipt_name: null }, { updated_at: e.updated_at });
  await dropFile(store, e.receipt_path);
  return { expense: out };
}
/** Fichier déposé puis formulaire abandonné : supprimé, sauf s'il est rattaché à une dépense. */
export async function discardReceipt(store: FinanceStore, v: In<typeof S.receiptPathSchema>): Promise<{ removed: boolean }> {
  if ((await store.expenses()).some((e) => e.receipt_path === v.path)) return { removed: false };
  await store.removeReceipt(v.path).catch((e) => { if (!isCode(e, "receipt_not_found")) throw e; });
  return { removed: true };
}
/** Adresse temporaire du justificatif d'une dépense. Le chemin est relu en base : le navigateur ne choisit jamais le fichier. */
export async function openReceipt(store: FinanceStore, v: In<typeof S.idSchema>): Promise<{ url: string; name: string }> {
  const e = await store.expense(v.id); if (!e) throw new StoreError("expense_not_found");
  if (!e.receipt_path) throw refuse("Cette dépense n'a pas de justificatif.");
  return { url: await store.receiptUrl(e.receipt_path), name: e.receipt_name ?? "justificatif" };
}

/* ─── Coordonnées de facturation, réglages ─────────────────────────────── */

function vatMatches(vat: string | null | undefined, company: string | null | undefined): void { const r = checkVat(vat, company); if (!r.ok) throw refuse(r.error); }
export async function saveClientBilling(store: FinanceStore, v: In<typeof S.billingSchema>): Promise<ClientBilling> {
  const { client_id, ...fields } = v, patch = defined(fields); await clientOf(store, client_id);
  const next = { ...(await store.billing()).find((b) => b.client_id === client_id), ...patch };
  vatMatches(next.vat_number, next.siren);
  return store.saveBilling(client_id, patch);
}
export async function saveIssuer(store: FinanceStore, v: In<typeof S.issuerSchema>): Promise<Issuer> {
  const { issuer } = await store.settings(), next = { ...issuer };
  for (const [k, value] of Object.entries(v) as [keyof Issuer, string | null | undefined][]) if (value !== undefined) next[k] = value ?? "";
  vatMatches(next.vat_number, next.siret);
  await store.saveSettings("issuer", next);
  return next;
}
export async function savePrefs(store: FinanceStore, v: In<typeof S.prefsSchema>): Promise<FinancePrefs> { await store.saveSettings("prefs", v); return v; }

/**
 * Prochain numéro d'une série (quand des pièces ont été faites ailleurs). Jamais au niveau du dernier numéro donné, ni en
 * dessous. Sauter des numéros quand la série a commencé ici se confirme : cela laisse un trou.
 */
export async function saveNumbering(store: FinanceStore, v: In<typeof S.numberingSchema>): Promise<Confirmable<{ numbering: Numbering; last: number }>> {
  if (!canRead(store.session.profile, "factures")) throw refuse("Pour choisir un numéro, ton compte doit aussi voir les factures : demande la page « Factures et devis » à l'administrateur.");
  const [settings, invoices]: [FinanceSettings, FinanceInvoice[]] = await Promise.all([store.settings(), store.invoices()]), last = lastNumber(v.type, v.year, invoices.map((i) => i.number));
  const what = v.type === "devis" ? "devis" : v.type === "avoir" ? "avoir" : "facture";
  if (v.next !== null && v.next <= last) throw refuse(`Le dernier numéro donné en ${v.year} est le ${last} (${what}) : le prochain est au moins le ${last + 1}.`);
  if (v.next !== null && last > 0 && v.next > last + 1 && !v.confirm) return { done: false, confirm: [`Le dernier numéro donné en ${v.year} est le ${last} : en repartant du ${v.next}, les numéros ${last + 1} à ${v.next - 1} n'existeront pas ici. Continue seulement si ces pièces ont été faites ailleurs.`] };
  const years = { ...settings.numbering[v.type] }; if (v.next === null) delete years[v.year]; else years[v.year] = v.next;
  const numbering: Numbering = { ...settings.numbering, [v.type]: years }; if (!Object.keys(years).length) delete numbering[v.type];
  await store.saveSettings("numbering", numbering);
  return { done: true, numbering, last };
}
