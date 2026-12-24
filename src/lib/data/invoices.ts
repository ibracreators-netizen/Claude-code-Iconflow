/**
 * Les pièces de facturation telles qu'on les montre et telles que Studio les écrit : une seule vérité pour Studio, le portail
 * client, l'impression et l'API du cockpit. Les montants viennent de finance/calc.ts, les règles de finance/rules.ts ; ici, on
 * lit ensemble factures, avoirs et paiements, et on nomme les états. Module pur : le magasin est passé en argument.
 */
import { INVOICE_STATE, QUOTE_STATE, buildLedger, dayOf, isIssued, quoteState, type InvoiceState, type InvoiceView, type Ledger, type QuoteState } from "@/lib/finance/calc";
import { changedFields, datesError, deleteError, holeError, isProvisional, patchError, statusError } from "@/lib/finance/rules";
import { canAccess, type ModuleKey } from "@/lib/permissions";
import { StoreError, type DataStore } from "./store";
import { INVOICE_STATUS, type ActivityKind, type Invoice, type InvoiceStatus, type InvoiceType, type Profile } from "./types";

export type InvoiceLedger = Ledger<Invoice>;
export type PieceView = InvoiceView<Invoice>;

/* ─── Lire ─────────────────────────────────────────────────────────────── */

/** Pages de Finance qui montrent des factures : comme en base (0030), l'une d'elles ouvre toutes les pièces et le détail des paiements. */
const BOOK_PAGES: ModuleKey[] = ["finance_accueil", "finance_ventes", "finance_factures", "finance_encaissements", "finance_clients", "finance_exports"];
/** L'agence et un comptable lisent toutes les pièces, brouillons compris ; un client, les siennes une fois émises. */
export const readsAllPieces = (p: Pick<Profile, "role" | "permissions">): boolean => p.role === "agency" || BOOK_PAGES.some((m) => canAccess(p, m));

/**
 * Toutes les pièces calculées (reste dû, « payée en partie », « en retard », avoirs déduits), ou celles d'un client.
 * Sans la migration 0030, il n'y a ni paiement saisi ni avoir relié : une facture est due en entier ou payée, comme avant.
 */
export async function invoiceLedger(store: Pick<DataStore, "invoices" | "invoicePayments">, opts: { clientId?: string; today?: string } = {}): Promise<InvoiceLedger> {
  const today = opts.today ?? dayOf(new Date());
  if (!opts.clientId) { const [invoices, payments] = await Promise.all([store.invoices(), store.invoicePayments()]); return buildLedger(invoices, payments, today); }
  const invoices = await store.invoices({ clientId: opts.clientId });
  return buildLedger(invoices, await store.invoicePayments({ invoiceIds: invoices.map((i) => i.id) }), today);
}
/** Rien à calculer : pour une page dont le compte n'a pas la facturation. */
export const emptyLedger = (): InvoiceLedger => buildLedger<Invoice>([], [], dayOf(new Date()));

/** Factures en retard, la plus ancienne d'abord : échéance dépassée et reste dû. Le statut « en retard » posé à la main ne sert plus. */
export const lateInvoices = (ledger: InvoiceLedger): PieceView[] => ledger.views.filter((v) => v.state === "en_retard").sort((a, b) => a.invoice.due_date.localeCompare(b.invoice.due_date));

/* ─── Nommer ───────────────────────────────────────────────────────────── */

export type CreditState = "emis" | "regle";
export type PieceState = InvoiceState | QuoteState | CreditState;
const CREDIT_STATE: Record<CreditState, string> = { emis: "Émis", regle: "Réglé" };

/** États proposés dans les filtres, par type de pièce. « Brouillon » est commun aux trois. */
export const STATES_OF: Record<InvoiceType, PieceState[]> = {
  facture: ["envoyee", "partielle", "en_retard", "payee", "creditee", "annulee"], devis: ["envoye", "accepte", "facture", "expire", "refuse"], avoir: ["emis", "regle"],
};

/**
 * Où en est une pièce, avec les mots de son type : une facture se paie, un devis s'accepte, un avoir s'émet.
 * `client` : les mots adressés à celui qui paie (« À régler » plutôt que « À encaisser »).
 */
export function pieceState(v: PieceView, ledger: InvoiceLedger, client = false): { key: PieceState; label: string } {
  const { type, status } = v.invoice;
  if (type === "devis") { const key = quoteState(v.invoice, ledger.views.map((x) => x.invoice), ledger.today); return { key, label: QUOTE_STATE[key] }; }
  if (type === "avoir" && isIssued(v.invoice)) { const key = status === "payee" ? "regle" : "emis"; return { key, label: CREDIT_STATE[key] }; }
  if (type === "avoir" && status === "annulee") return { key: "annulee", label: "Annulé" };
  return { key: v.state, label: client && v.state === "envoyee" ? "À régler" : INVOICE_STATE[v.state] };
}
export const stateLabel = (key: PieceState): string => ({ ...QUOTE_STATE, ...INVOICE_STATE, ...CREDIT_STATE })[key];

const DRAFT_NAME: Record<InvoiceType, string> = { facture: "Brouillon de facture", devis: "Brouillon de devis", avoir: "Brouillon d'avoir" };
/** Nom d'une pièce dans un titre ou une phrase : son numéro, ou « Brouillon de facture » tant qu'il est provisoire. */
export const pieceName = (i: Pick<Invoice, "number" | "type">): string => (isProvisional(i.number) ? DRAFT_NAME[i.type] : i.number);

/* ─── Agir ─────────────────────────────────────────────────────────────── */

export interface PieceLinks { origin: Invoice | null; credits: PieceView[]; billed: PieceView[] }
/** Ce qui est relié à une pièce : celle dont elle vient, les avoirs faits sur elle, les factures nées d'un devis. */
export function pieceLinks(v: PieceView, ledger: InvoiceLedger): PieceLinks {
  const from = (type: InvoiceType) => ledger.views.filter((x) => x.invoice.type === type && x.invoice.origin_id === v.invoice.id);
  return { origin: (v.invoice.origin_id && ledger.byId.get(v.invoice.origin_id)?.invoice) || null, credits: from("avoir"), billed: from("facture") };
}

/**
 * La base a la migration 0030 : la pièce en porte les colonnes. Avant elle, un brouillon a déjà son numéro : le supprimer ou
 * changer son année reste permis, comme avant.
 */
const financeBase = (i: Invoice): boolean => i.paid_from_payments !== undefined;

export interface PieceActions {
  /** Contenu modifiable (brouillon). Les notes et l'échéance le restent toujours. */
  edit: boolean;
  /** Marquer payée, acceptée, réglée. */
  settle: boolean;
  /** Statut d'avant, quand on peut y revenir (« payée » posée à la main, devis refusé, brouillon abandonné). */
  back: InvoiceStatus | null;
  reopen: boolean; cancel: boolean; remove: boolean;
  payments: boolean; credits: boolean;
}
/** Ce qu'on peut faire d'une pièce maintenant, selon les règles du serveur : l'écran ne propose jamais un geste qui serait refusé. */
export function pieceActions(v: PieceView, ledger: InvoiceLedger): PieceActions {
  const i = v.invoice, draft = i.status === "brouillon", open = i.status === "envoyee" || i.status === "en_retard";
  const payments = v.receipts.some((r) => !r.implicit), credits = pieceLinks(v, ledger).credits.length > 0;
  const may = (to: InvoiceStatus) => !statusError(i, to, payments, credits);
  return {
    edit: draft, settle: open && may("payee") && (i.type !== "facture" || v.due > 0),
    back: draft || open ? null : may("envoyee") ? "envoyee" : i.status === "annulee" && may("brouillon") ? "brouillon" : null,
    reopen: open && may("brouillon"), cancel: open && may("annulee"), remove: draft && !deleteError(i, payments) && !(financeBase(i) && holeError(i, ledger.views.map((x) => x.invoice.number))), payments, credits,
  };
}

/* ─── Écrire ───────────────────────────────────────────────────────────── */

const STUDIO_FIELDS = ["type", "client_id", "status", "issue_date", "due_date", "lines", "notes"] as const;
/**
 * Ce que Studio et l'API écrivent d'une pièce, et rien d'autre. Le numéro vient de la base ; la vente, la pièce d'origine et
 * « payée par les paiements » viennent de Finance (migration 0030) : ces colonnes peuvent manquer, elles ne partent jamais d'ici.
 */
export function studioFields(input: Partial<Invoice>): Partial<Pick<Invoice, (typeof STUDIO_FIELDS)[number]>> {
  return Object.fromEntries(STUDIO_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));
}

/** Repasse en brouillon ou s'annule : le seul cas où il faut savoir si un paiement ou un avoir y est rattaché. */
export const leavesIssued = (cur: Pick<Invoice, "status">, patch: Partial<Invoice>): boolean => cur.status !== "brouillon" && (patch.status === "brouillon" || patch.status === "annulee");
/**
 * Ce qu'il faut vraiment écrire pour une modification, une fois les règles passées ; null si rien ne change. Refus : StoreError.
 * Commun aux deux magasins, donc à Studio et à l'API. `links` : ce qui est rattaché à la pièce.
 */
export function invoiceChange(cur: Invoice, patch: Partial<Invoice>, links: { payments: boolean; credits: boolean }): Partial<Invoice> | null {
  const input: Partial<Invoice> = studioFields(patch), refused = patchError(cur, input, links.payments, links.credits);
  if (refused) throw new StoreError(refused);
  const keys = changedFields(cur, input);
  if (!keys.length) return null;
  const values: Partial<Invoice> = Object.fromEntries(keys.map((k) => [k, input[k]]));
  // Dates vérifiées quand elles changent et quand la pièce s'émet, comme dans Finance : un numéro F-2026 garde une date de 2026.
  const issues = cur.status === "brouillon" && !!values.status && values.status !== "annulee";
  const dates = financeBase(cur) && (issues || values.issue_date || values.due_date) ? datesError(cur, values.issue_date ?? cur.issue_date, values.due_date ?? cur.due_date) : null;
  if (dates) throw new StoreError(dates);
  // Marquée payée à la main : la date du jour ; plus payée : plus de date.
  if (values.status) values.paid_at = values.status === "payee" ? new Date().toISOString() : null;
  return values;
}

const WORDS: Record<InvoiceType, Record<InvoiceStatus, string>> = {
  facture: { brouillon: "repassée en brouillon", envoyee: "envoyée", en_retard: "envoyée", payee: "payée", annulee: "annulée" },
  devis: { brouillon: "repassé en brouillon", envoyee: "envoyé", en_retard: "envoyé", payee: "accepté", annulee: "refusé" },
  avoir: { brouillon: "repassé en brouillon", envoyee: "émis", en_retard: "émis", payee: "réglé", annulee: "annulé" },
};
/** Statut enregistré, avec les mots du type : un devis « payé » est « Accepté ». L'état calculé, lui, vient de pieceState. */
export function statusLabel(i: Pick<Invoice, "type" | "status">): string {
  const word = i.type === "facture" || i.status === "brouillon" ? INVOICE_STATUS[i.status] : WORDS[i.type][i.status];
  return word.charAt(0).toUpperCase() + word.slice(1);
}
/**
 * Ligne du journal pour un changement de statut, ou null s'il ne dit rien à personne (« envoyée » ↔ « en retard », qui se calcule).
 * Émise et payée sont visibles du client ; le reste (note) reste à l'agence.
 */
export function statusEvent(from: Pick<Invoice, "status">, i: Pick<Invoice, "number" | "type" | "status">): { kind: ActivityKind; summary: string } | null {
  const open = (s: InvoiceStatus) => s === "envoyee" || s === "en_retard";
  if (from.status === i.status || (open(from.status) && open(i.status))) return null;
  if (isProvisional(i.number)) return { kind: "note", summary: `${DRAFT_NAME[i.type]} ${i.status === "annulee" ? "abandonné" : "repris"}` };
  if (open(i.status) && from.status !== "brouillon") return { kind: "note", summary: `${i.number} ${i.type === "facture" ? "remise à encaisser" : "remis en attente"}` };
  return { kind: open(i.status) ? "invoice.sent" : i.status === "payee" ? "invoice.paid" : "note", summary: `${i.number} ${WORDS[i.type][i.status]}` };
}
