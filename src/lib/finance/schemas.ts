/**
 * Contrôle de saisie de Finance (zod) : ce que chaque action accepte, et le message à montrer sinon. Module pur, les
 * formulaires peuvent s'en servir aussi. Rien n'est cru sur parole côté serveur : chaque action repasse par ces schémas,
 * puis relit la base et applique les règles (operations.ts).
 */
import { z } from "zod";
import { round2 } from "@/lib/data/money";
import type { InvoiceLine } from "@/lib/data/types";
import { cleanText } from "@/lib/marketing/payments";
import { FILED, type Filed } from "./bank-types";
import { checkBic, checkCompany, checkIban, checkSiret, checkVat, type Check } from "./identifiers";
import { isReceiptPath } from "./receipts";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, RECURRENCES, type ExpenseCategory, type PaymentMethod, type Recurrence } from "./types";

/* ─── Briques ──────────────────────────────────────────────────────────── */

/** « 1 500,50 € », « 1500.5 », « 1.500,50 », « −12 » → nombre ; null si ce n'est pas un montant clair (« 1.500 » est ambigu). */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[\s\u00A0\u202F€]|EUR/gi, "").replace(/[\u2212\u2013]/g, "-");
  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : null;
}
const MAX = 10_000_000;
const money = (missing = "Saisis un montant.") => z.union([z.number(), z.string()], { error: missing }).transform((v, ctx) => {
  const n = typeof v === "number" ? v : v.trim() ? parseAmount(v) : null;
  if (n === null || !Number.isFinite(n)) { ctx.addIssue(typeof v === "string" && v.trim() ? "Ce montant n'est pas lisible : écris par exemple 1500 ou 1 500,50." : missing); return z.NEVER; }
  if (Math.abs(n) > MAX) { ctx.addIssue("Ce montant dépasse 10 000 000 €."); return z.NEVER; }
  return round2(n);
});
const positive = (missing?: string) => money(missing).refine((n) => n > 0, "Le montant doit être plus grand que zéro.");
/** Identifiant d'une ligne existante (UUID en production, texte court en démo). */
const ref = z.string({ error: "Élément manquant : recharge la page." }).trim().regex(/^[A-Za-z0-9:_-]{1,64}$/, "Adresse non valide : recharge la page.");
const optionalRef = z.union([ref, z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null));
/** Identifiant choisi par le formulaire à son ouverture (crypto.randomUUID()) : le même envoi répété ne crée qu'une ligne. */
const newId = z.uuid({ error: "Recharge la page avant de recommencer." });
const seen = z.string({ error: "Recharge la page avant de recommencer." }).min(1).max(64);
const real = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d && d >= "2000-01-01" && d <= "2099-12-31";
const day = (missing = "Choisis une date.") => z.string({ error: missing }).trim().refine((d) => d !== "", missing).refine((d) => d === "" || real(d), "Cette date n'est pas valide.");
const optionalDay = z.union([z.literal("").transform(() => null), z.null(), day()]).optional();
/** Texte facultatif : vide devient null, les caractères invisibles sont retirés. `lines` : retours à la ligne gardés. */
const text = (max: number, what: string, lines = false) => z.union([z.string(), z.null()]).optional().transform((v) => (v === undefined ? undefined : cleanText(v, lines) || null)).refine((v) => !v || v.length <= max, `${what} : ${max} caractères au plus.`);
const oneOf = <K extends string>(list: Record<K, unknown>, message: string) => z.string({ error: message }).refine((v): v is K => Object.hasOwn(list, v), message);
const method = oneOf<PaymentMethod>(PAYMENT_METHODS, "Choisis un moyen de paiement.");
const pct = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number(v.replace(/[\s\u00A0\u202F%]/g, "").replace(",", ".") || NaN);
  if (!Number.isFinite(n) || n < 0 || n > 100) { ctx.addIssue("Le taux de TVA est entre 0 et 100 %."); return z.NEVER; }
  return round2(n);
});
const email = text(254, "E-mail").refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "Cette adresse e-mail n'est pas valide.");
/** Un identifiant d'entreprise passe par son contrôle ; vide devient null. */
const checked = (check: (raw: string) => Check) => z.union([z.string(), z.null()]).optional().transform((v, ctx) => {
  if (v === undefined) return undefined;
  const r = check(v ?? "");
  if (!r.ok) { ctx.addIssue(r.error); return z.NEVER; }
  return r.value || null;
});

/* ─── Factures, devis, avoirs ──────────────────────────────────────────── */

const quantity = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number(v.replace(/[\s\u00A0\u202F]/g, "").replace(",", ".") || NaN);
  if (!Number.isFinite(n) || Math.abs(n) > 1_000_000) { ctx.addIssue("Une quantité n'est pas lisible : écris par exemple 1 ou 2,5."); return z.NEVER; }
  return Math.round(n * 1000) / 1000;
});
const lineSchema = z.object({
  id: z.string().max(64).optional(), label: z.union([z.string(), z.null()]).optional().transform((v) => cleanText(v, true)).refine((v) => v.length <= 500, "Une désignation fait 500 caractères au plus."),
  qty: quantity, unit_price: money("Complète le prix de chaque ligne (0 si la ligne est offerte)."), vat_pct: pct,
}).transform((l): InvoiceLine => ({ id: l.id?.trim() || globalThis.crypto.randomUUID(), label: l.label, qty: l.qty, unit_price: l.unit_price, vat_pct: l.vat_pct }));
const lines = z.array(lineSchema, { error: "Les lignes ne sont pas lisibles : recharge la page." }).max(100, "Une pièce a 100 lignes au plus.");
const notes = text(4000, "Note", true);
const kind = z.enum(["facture", "devis", "avoir"], { error: "Choisis facture, devis ou avoir." });

export const draftSchema = z.object({ id: newId, type: kind, client_id: ref, prospect_id: optionalRef, issue_date: day().optional(), due_date: day().optional(), lines: lines.optional(), notes });
export const saveDraftSchema = z.object({ id: ref, updated_at: seen, client_id: ref.optional(), prospect_id: optionalRef, issue_date: day().optional(), due_date: day().optional(), lines: lines.optional(), notes });
/** Pièce déjà émise : l'échéance et la note seulement, le reste est figé. */
export const saveIssuedSchema = z.object({ id: ref, updated_at: seen, due_date: day("Choisis l'échéance.").optional(), notes });
export const issueSchema = z.object({ id: ref, updated_at: seen, issue_date: day("Choisis la date d'émission."), due_date: day("Choisis l'échéance."), confirm: z.boolean().optional() });
export const idSchema = z.object({ id: ref });
export const duplicateSchema = z.object({ id: ref, new_id: newId });
/** `amount_ht` absent ou null : avoir total (ce que la facture vaut encore). */
export const creditSchema = z.object({ invoice_id: ref, amount_ht: z.union([positive(), z.literal("").transform(() => null), z.null()]).optional(), notes });
export const linkSaleSchema = z.object({ invoice_id: ref, prospect_id: z.union([ref, z.null()]) });
export const saleInvoicesSchema = z.object({
  id: newId, prospect_id: ref, client_id: optionalRef, parts: z.number({ error: "Choisis le nombre d'échéances." }).int("Choisis le nombre d'échéances.").min(1, "Au moins une facture.").max(12, "Douze échéances au plus."),
  first_date: day("Choisis la date de la première facture."), total_ht: positive().optional(), label: text(300, "Désignation"), vat_pct: pct.optional(), seen_left: money("Recharge la page avant de recommencer."),
});
export const saleClientSchema = z.object({ prospect_id: ref, client_id: ref });
export const retainerSchema = z.object({ id: newId, client_id: ref, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Ce mois n'est pas valide.").optional(), confirm: z.boolean().optional() });

/* ─── Paiements ────────────────────────────────────────────────────────── */

const reference = text(120, "Référence"), paymentNote = text(1000, "Note", true);
export const paymentSchema = z.object({ id: newId, invoice_id: ref, amount: money("Saisis le montant reçu.").refine((n) => n !== 0, "Saisis le montant reçu."), paid_on: day("Choisis la date du paiement."), method, reference, note: paymentNote, confirm: z.boolean().optional() });
export const updatePaymentSchema = z.object({
  id: ref, seen: z.object({ amount: z.number(), paid_on: z.string() }, { error: "Recharge la page avant de recommencer." }), amount: money("Saisis le montant reçu.").refine((n) => n !== 0, "Saisis le montant reçu.").optional(),
  paid_on: day("Choisis la date du paiement.").optional(), method: method.optional(), reference, note: paymentNote, confirm: z.boolean().optional(),
});

/* ─── Virements de la banque ───────────────────────────────────────────── */

export const matchTransferSchema = z.object({ id: newId, movement_id: ref, invoice_id: ref, amount: positive("Saisis le montant à rattacher."), confirm: z.boolean().optional() });
export const movementSchema = z.object({ movement_id: ref });
export const undoMatchSchema = z.object({ payment_id: ref });
export const linkTransferSchema = z.object({ movement_id: ref, payment_id: ref });
export const whopAccountSchema = z.object({ slot: z.union([z.literal(1), z.literal(2)], { error: "Ce compte n'existe plus. Recharge la page." }), on: z.boolean() });
export const notIncomeSchema = z.object({ movement_id: ref, reason: z.union([oneOf<Filed>(FILED, "Choisis une raison."), z.null()]) });

/* ─── Dépenses ─────────────────────────────────────────────────────────── */

const receipt = z.object({ path: z.string().refine(isReceiptPath, "Ce justificatif n'est pas valide : dépose-le de nouveau."), name: z.string().max(400) });
const expenseFields = {
  supplier: z.string({ error: "Indique le fournisseur." }).transform((v) => cleanText(v)).refine((v) => v.length > 0, "Indique le fournisseur.").refine((v) => v.length <= 160, "Fournisseur : 160 caractères au plus."),
  label: text(300, "Objet"), category: oneOf<ExpenseCategory>(EXPENSE_CATEGORIES, "Choisis une catégorie."), expense_date: day("Choisis la date de la dépense."), due_date: optionalDay,
  amount_ht: money("Saisis le montant HT."), vat_amount: money("Saisis la TVA (0 s'il n'y en a pas)."), reverse_charge: z.boolean().optional(), status: z.enum(["a_payer", "payee"], { error: "Indique si la dépense est payée." }),
  paid_on: optionalDay, method: z.union([method, z.literal("").transform(() => null), z.null()]).optional(), recurrence: oneOf<Recurrence>(RECURRENCES, "Choisis une fréquence.").optional(), client_id: optionalRef, note: text(1000, "Note", true),
};
export const expenseSchema = z.object({ id: newId, ...expenseFields, receipt: receipt.nullable().optional() });
export const updateExpenseSchema = z.object({ id: ref, updated_at: seen, ...expenseFields }).partial().required({ id: true, updated_at: true });
export const payExpenseSchema = z.object({ id: ref, paid_on: day("Choisis la date du paiement."), method: method.nullable().optional() });
/** `paid_on` absent : la nouvelle dépense reste « à payer ». */
export const repeatExpenseSchema = z.object({ id: ref, paid_on: optionalDay, method: method.nullable().optional() });
export const receiptFileSchema = z.object({ name: z.string().min(1).max(400), type: z.string().max(120), size: z.number().int().nonnegative() });
export const attachReceiptSchema = z.object({ expense_id: ref, path: receipt.shape.path, name: receipt.shape.name });
export const receiptPathSchema = z.object({ path: receipt.shape.path });

/* ─── Coordonnées de facturation, réglages ─────────────────────────────── */

const terms = z.number({ error: "Le délai de paiement est un nombre de jours." }).int("Le délai de paiement est un nombre de jours.").min(0, "Le délai de paiement est entre 0 et 365 jours.").max(365, "Le délai de paiement est entre 0 et 365 jours.");
export const billingSchema = z.object({
  client_id: ref, legal_name: text(200, "Raison sociale"), address: text(400, "Adresse", true), postal_code: text(20, "Code postal"), city: text(120, "Ville"), country: text(80, "Pays"),
  siren: checked(checkCompany), vat_number: checked((v) => checkVat(v)), email, default_vat_pct: pct.nullable().optional(), vat_note: text(300, "Mention de TVA"), payment_terms_days: terms.nullable().optional(), note: text(1000, "Note", true),
});
/** Un champ absent garde sa valeur, un champ vide l'efface. La cohérence TVA et SIREN se vérifie sur la fiche complète (operations.ts). */
export const issuerSchema = z.object({
  legal_name: text(200, "Raison sociale"), legal_form: text(80, "Forme juridique"), capital: text(80, "Capital"), address: text(400, "Adresse", true), postal_code: text(20, "Code postal"), city: text(120, "Ville"), country: text(80, "Pays"),
  siret: checked(checkSiret), rcs: text(120, "RCS"), tax_id: text(40, "Identifiant fiscal"), vat_number: checked((v) => checkVat(v)), email, phone: text(40, "Téléphone"), iban: checked(checkIban), bic: checked(checkBic), bank: text(120, "Banque"), pay_by: z.enum(["", "virement", "lien"], { error: "Choisis comment tes clients paient." }).optional(), terms: text(2000, "Conditions de règlement", true),
});
export const prefsSchema = z.object({ vat_basis: z.enum(["encaissements", "debits"], { error: "Choisis quand la TVA est comptée." }), vat_exempt: z.boolean(), default_vat_pct: pct, payment_terms_days: terms });
/** `next` null : la numérotation reprend simplement à la suite. */
export const numberingSchema = z.object({ type: kind, year: z.string().regex(/^20\d{2}$/, "Cette année n'est pas valide."), next: z.number({ error: "Le prochain numéro est un nombre entier." }).int("Le prochain numéro est un nombre entier.").min(1, "Le premier numéro est 1.").max(9_999_999, "Ce numéro est trop grand.").nullable(), confirm: z.boolean().optional() });

/** Première erreur, en clair. Avec plusieurs lignes, on dit laquelle. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const e = r.error.issues[0], at = e?.path.indexOf("lines") ?? -1, n = at >= 0 ? e.path[at + 1] : null;
  const message = e?.code === "custom" || !/^(Invalid|Expected|Too|Unrecognized|Required)/i.test(e?.message ?? "") ? e?.message : null;
  throw new Error(`${typeof n === "number" ? `Ligne ${n + 1} : ` : ""}${message ?? "La saisie n'est pas complète : vérifie les champs, puis recommence."}`);
}
