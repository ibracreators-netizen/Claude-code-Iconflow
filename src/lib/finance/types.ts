/**
 * IconFlow Finance — modèle. Les factures sont celles de Studio (table invoices) : les deux applications lisent et écrivent
 * les mêmes lignes. Paiements, dépenses, coordonnées de facturation et réglages viennent de la migration 0030.
 * Module pur : aucun import serveur.
 */
import type { ClientStatus, Invoice, InvoiceLine } from "@/lib/data/types";
import { FILED, type Filed } from "./bank-types";

/** Version de la base attendue par Finance (finance_settings, clé « schema »). */
export const FINANCE_SCHEMA = 30;
export const FINANCE_MIGRATION = "0030_finance.sql";

export type FinanceInvoice = Invoice & { prospect_id: string | null; origin_id: string | null };

export const PAYMENT_METHODS = { virement: "Virement", carte: "Carte", prelevement: "Prélèvement", cheque: "Chèque", especes: "Espèces", autre: "Autre" } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

/** Paiement reçu sur une facture émise. Montant négatif : remboursement au client. */
export interface Payment {
  id: string; invoice_id: string; amount: number; paid_on: string; method: PaymentMethod;
  reference: string | null; note: string | null; created_by: string | null; created_at: string;
}

export const EXPENSE_CATEGORIES = {
  publicite: "Publicité", sous_traitance: "Sous-traitance (monteurs, créateurs)", commissions: "Commissions (setters, closers)", logiciels: "Logiciels et abonnements",
  salaires: "Salaires et charges", honoraires: "Honoraires (comptable, avocat)", materiel: "Matériel", deplacements: "Déplacements et repas", formation: "Formation",
  loyer: "Loyer et bureau", banque: "Frais bancaires", impots: "Impôts et taxes", autre: "Autre",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
/** Une catégorie inconnue (ajoutée plus tard, ou saisie ailleurs) s'affiche « Autre ». */
export const categoryLabel = (key: string): string => EXPENSE_CATEGORIES[key as ExpenseCategory] ?? EXPENSE_CATEGORIES.autre;

export const RECURRENCES = { aucune: "Une seule fois", mensuelle: "Tous les mois", trimestrielle: "Tous les trois mois", annuelle: "Tous les ans" } as const;
export type Recurrence = keyof typeof RECURRENCES;

export interface Expense {
  id: string; supplier: string; label: string | null; category: ExpenseCategory; expense_date: string; due_date: string | null;
  amount_ht: number; vat_amount: number; amount_ttc: number;
  /** TVA autoliquidée : achat à un fournisseur étranger, facturé sans TVA. */
  reverse_charge: boolean;
  status: "a_payer" | "payee"; paid_on: string | null; method: PaymentMethod | null; recurrence: Recurrence;
  receipt_path: string | null; receipt_name: string | null; client_id: string | null; note: string | null;
  created_by: string | null; created_at: string; updated_at: string;
}
export type ExpenseInput = Omit<Expense, "id" | "amount_ttc" | "created_by" | "created_at" | "updated_at">;

/** Coordonnées de facturation d'un client, tenues dans Finance (le client lui-même vit dans Studio). */
export interface ClientBilling {
  client_id: string; legal_name: string | null; address: string | null; postal_code: string | null; city: string | null; country: string | null;
  siren: string | null; vat_number: string | null; email: string | null; default_vat_pct: number | null; vat_note: string | null;
  payment_terms_days: number | null; note: string | null;
}
export type ClientBillingInput = Partial<Omit<ClientBilling, "client_id">>;

/** Ce que Finance voit d'un client de Studio. */
export interface FinanceClient { id: string; name: string; status: ClientStatus; contact_email: string | null; retainer: number; contract_end: string | null; created_at: string }

/** Vente signée dans Marketing. `client_id` : le client correspondant dans Studio, quand il existe. */
export interface Sale {
  prospect_id: string; contact_name: string | null; company: string | null; email: string | null; amount_ht: number | null; signed_at: string;
  closer_id: string | null; closer_name: string | null; setter_name: string | null; client_id: string | null; client_name: string | null; client_status: ClientStatus | null;
}
export const saleName = (s: Pick<Sale, "company" | "contact_name" | "client_name" | "email">): string => s.company || s.contact_name || s.client_name || s.email || "Vente sans nom";

/* ─── Réglages ─────────────────────────────────────────────────────────── */

/** Émetteur des factures : ce qui s'imprime en haut et en bas de chaque pièce. Vide = à compléter. */
export interface Issuer {
  legal_name: string; legal_form: string; capital: string; address: string; postal_code: string; city: string; country: string;
  siret: string; /** RCS, ou numéro d'enregistrement d'une société hors de France. */ rcs: string; /** Identifiant fiscal d'une société hors de France (EIN aux États-Unis). */ tax_id: string; vat_number: string; email: string; phone: string; iban: string; bic: string; bank: string;
  /** Comment les clients paient : « lien » (un lien sur chaque facture) ; « virement » ou vide : l'IBAN. */
  pay_by: string;
  /** Conditions de règlement et pénalités, imprimées en bas des factures. */
  terms: string;
}
export const EMPTY_ISSUER: Issuer = { legal_name: "", legal_form: "", capital: "", address: "", postal_code: "", city: "", country: "France", siret: "", rcs: "", tax_id: "", vat_number: "", email: "", phone: "", iban: "", bic: "", bank: "", pay_by: "", terms: "" };
/** Ce qu'il faut remplir avant d'envoyer une facture propre (affiché seulement à l'équipe, jamais au client). */
export const ISSUER_REQUIRED: { key: keyof Issuer; label: string }[] = [
  { key: "legal_name", label: "Raison sociale" }, { key: "address", label: "Adresse" }, { key: "postal_code", label: "Code postal" }, { key: "city", label: "Ville" },
  { key: "siret", label: "SIRET" }, { key: "iban", label: "IBAN" },
];
export const isAbroad = (country: string | null | undefined): boolean => !!country?.trim() && !/^france$/i.test(country.trim());
/** Les clients paient par un lien : pas d'IBAN à donner. */
export const paysByLink = (i: Pick<Issuer, "pay_by"> | null | undefined): boolean => i?.pay_by === "lien";
/** Hors de France, le nom et l'adresse suffisent : elle tient souvent sur une seule ligne, il n'y a pas de SIRET, et le numéro d'enregistrement reste au choix. */
const FRENCH_ONLY = new Set<keyof Issuer>(["postal_code", "city", "siret"]);
/** Ce qui manque à l'émetteur. Payé par lien : pas d'IBAN. */
export const issuerMissing = (i: Issuer): string[] => ISSUER_REQUIRED.filter((f) => !(f.key === "iban" && paysByLink(i)) && !(isAbroad(i.country) && FRENCH_ONLY.has(f.key)) && !i[f.key].trim()).map((f) => f.label);

export interface FinancePrefs {
  /** Quand la TVA des ventes est comptée : au paiement (services, cas général) ou à la facture (option pour les débits). */
  vat_basis: "encaissements" | "debits";
  /** Franchise en base : factures sans TVA, dépenses comptées TTC. */
  vat_exempt: boolean;
  /** Société établie hors de France, sans TVA : rien à déclarer ici, même sur ses achats à l'étranger. Déduit du pays de l'émetteur, jamais enregistré. */
  outside?: boolean;
  default_vat_pct: number; payment_terms_days: number;
}
export const DEFAULT_PREFS: FinancePrefs = { vat_basis: "encaissements", vat_exempt: false, default_vat_pct: 20, payment_terms_days: 30 };
export const withCountry = (prefs: FinancePrefs, issuer: Pick<Issuer, "country">): FinancePrefs => (prefs.vat_exempt && isAbroad(issuer.country) ? { ...prefs, outside: true } : prefs);

/** Prochain numéro choisi, par type de pièce puis par année : { facture: { "2026": 58 } }. */
export type Numbering = Partial<Record<Invoice["type"], Record<string, number>>>;
/** Un compte Whop éteint : son identifiant quand Whop l'a donné, et le rang de sa clé, pour le reconnaître même quand il ne se lit plus. */
export interface WhopOff { id: string | null; slot: number }
/**
 * Whop : les comptes éteints, et les ventes rangées à la main avec leur raison. « saisi@30 » : saisie en euros quand 30 étaient déjà
 * remboursés ; au-delà, son paiement est à corriger.
 */
export interface WhopPrefs { off: WhopOff[]; filed: Record<string, string> }
export const DEFAULT_WHOP: WhopPrefs = { off: [], filed: {} };
const FILED_AS = /^([a-z]+)(?:@(\d{1,10}(?:\.\d{1,2})?))?$/;
/** La raison d'une vente rangée, et ce qui en était déjà remboursé ce jour-là. */
export function filedAs(v: string | undefined): { reason: Filed; refunded: number } | null { const r = FILED_AS.exec(v ?? ""); return r && r[1] in FILED ? { reason: r[1] as Filed, refunded: Number(r[2] ?? 0) } : null; }
/** Réglage relu depuis la base : ce qui n'a pas la bonne forme est ignoré. */
export function readWhopPrefs(v: unknown): WhopPrefs {
  const o = (v && typeof v === "object" ? v : {}) as { off?: unknown; filed?: unknown }, filed = o.filed && typeof o.filed === "object" ? Object.entries(o.filed) : [];
  const off = (Array.isArray(o.off) ? o.off : []).flatMap((x: unknown): WhopOff[] => { const { id, slot } = (x && typeof x === "object" ? x : {}) as Record<string, unknown>; return (slot === 1 || slot === 2) && (id === null || (typeof id === "string" && id.length <= 80)) ? [{ id, slot }] : []; });
  return { off, filed: Object.fromEntries(filed.filter((e): e is [string, string] => typeof e[1] === "string" && filedAs(e[1]) !== null)) };
}
export interface FinanceSettings { issuer: Issuer; prefs: FinancePrefs; numbering: Numbering; whop: WhopPrefs }

/** `id` facultatif sur les créations : choisi par le formulaire ou calculé, il empêche deux envois de créer deux lignes. */
export type InvoiceInput = Pick<Invoice, "client_id" | "type"> & Partial<Pick<FinanceInvoice, "id" | "lines" | "notes" | "issue_date" | "due_date" | "prospect_id" | "origin_id">>;
export type InvoicePatch = Partial<Pick<FinanceInvoice, "client_id" | "lines" | "notes" | "issue_date" | "due_date" | "status" | "paid_at" | "prospect_id" | "origin_id">>;
export type PaymentInput = Pick<Payment, "invoice_id" | "amount" | "paid_on" | "method"> & Partial<Pick<Payment, "id" | "reference" | "note">>;
export type PaymentPatch = Partial<Omit<PaymentInput, "id" | "invoice_id">>;
export type { InvoiceLine };
