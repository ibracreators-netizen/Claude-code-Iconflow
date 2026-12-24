/**
 * Règles d'une facture, communes à Studio et à Finance (et à l'API du cockpit). Module pur.
 *  - brouillon : tout se modifie, se supprime ;
 *  - émise : le contenu est figé. On corrige par un avoir, ou on la repasse en brouillon tant que le client ne l'a pas reçue
 *    et qu'aucun paiement n'y est rattaché ;
 *  - payée ou annulée : plus rien ne se modifie.
 */
import type { Invoice } from "@/lib/data/types";
import { amounts, cents } from "@/lib/data/money";
import type { Numbering, Payment } from "./types";

type Piece = Pick<Invoice, "status" | "type" | "number" | "lines">;
export const isProvisional = (number: string): boolean => number.startsWith("Brouillon-");
/** « Brouillon » plutôt que le numéro provisoire, qui n'a de sens pour personne. */
export const displayNumber = (i: Pick<Invoice, "number">): string => (isProvisional(i.number) ? "Brouillon" : i.number);

/* ─── Ce que la base fait seule (0030), écrit une fois ici pour la démo et les vérifications ─── */

/** Numéro définitif d'une pièce qu'on émet : à la suite du plus grand du même type et de la même année (déclencheur invoices_assign_number). */
export function definitiveNumber(type: Invoice["type"], issueDate: string, numbers: readonly string[], numbering: Numbering = {}): string {
  const year = issueDate.slice(0, 4), prefix = `${type === "devis" ? "D" : type === "avoir" ? "A" : "F"}-${year}-`;
  const last = numbers.reduce((max, n) => (n.startsWith(prefix) && /^\d{1,8}$/.test(n.slice(prefix.length)) ? Math.max(max, Number(n.slice(prefix.length))) : max), 0);
  return `${prefix}${String(Math.max(last + 1, numbering[type]?.[year] ?? 1)).padStart(4, "0")}`;
}
/** Le numéro à écrire quand la pièce passe à `status` : provisoire tant qu'elle n'est pas émise, définitif ensuite, jamais changé. */
export function numberFor(i: Pick<Invoice, "type" | "issue_date" | "number">, status: Invoice["status"], numbers: readonly string[], numbering?: Numbering): string {
  if (i.number && !isProvisional(i.number)) return i.number;
  if (status === "brouillon" || status === "annulee") return i.number || `Brouillon-${Math.random().toString(16).slice(2, 10).padEnd(8, "0")}`;
  return definitiveNumber(i.type, i.issue_date, numbers, numbering);
}
/** Changement de statut dû aux paiements et aux avoirs ; null si rien ne change (fonction finance_sync_invoice). */
export function paidPatch(i: Pick<Invoice, "id" | "type" | "status" | "lines" | "paid_at" | "paid_from_payments">, payments: readonly Pick<Payment, "invoice_id" | "amount" | "paid_on">[], credits: readonly Pick<Invoice, "type" | "status" | "lines" | "origin_id">[]): Pick<Invoice, "status" | "paid_at" | "paid_from_payments"> | null {
  if (i.type !== "facture" || i.status === "brouillon" || i.status === "annulee") return null;
  const mine = payments.filter((p) => p.invoice_id === i.id), paid = mine.reduce((a, p) => a + cents(p.amount), 0);
  const net = cents(amounts(i.lines).ttc) - credits.filter((c) => c.type === "avoir" && c.origin_id === i.id && c.status !== "brouillon" && c.status !== "annulee").reduce((a, c) => a + cents(amounts(c.lines).ttc), 0);
  if (paid > 0 && paid >= net) {
    const paid_at = `${mine.reduce((d, p) => (p.paid_on > d ? p.paid_on : d), "")}T11:00:00.000Z`; // midi à Paris, à une heure près : le jour est le bon
    return i.status === "payee" && i.paid_from_payments && i.paid_at === paid_at ? null : { status: "payee", paid_at, paid_from_payments: true };
  }
  return i.status === "payee" && i.paid_from_payments ? { status: "envoyee", paid_at: null, paid_from_payments: false } : null;
}

/* ─── Ce qui se modifie ────────────────────────────────────────────────── */

/** Champs figés une fois la pièce émise. */
export const FROZEN_FIELDS = ["type", "client_id", "lines", "issue_date", "origin_id"] as const;
/** Pourquoi une modification du contenu est refusée ; null si elle est permise. */
export function editError(i: Piece): string | null {
  return i.status === "brouillon" ? null : "invoice_locked";
}
/** Un brouillon se supprime ; une pièce émise s'annule par un avoir. */
export const deleteError = (i: Piece, hasPayments: boolean): string | null => (i.status !== "brouillon" ? "invoice_locked" : hasPayments ? "invoice_has_payments" : null);
/** Retour en brouillon : seulement une pièce envoyée, sans paiement ni avoir. */
export const reopenError = (i: Piece, hasPayments: boolean, hasCredits: boolean): string | null =>
  i.status !== "envoyee" && i.status !== "en_retard" ? "invoice_locked" : hasPayments ? "invoice_has_payments" : hasCredits ? "invoice_has_credits" : null;
/** Une pièce s'émet avec au moins une ligne nommée et un total différent de zéro. */
export function issueError(i: Piece): string | null {
  if (i.status !== "brouillon") return "invoice_locked";
  if (!i.lines.some((l) => l.label.trim())) return "invoice_no_line";
  return amounts(i.lines).ttc === 0 ? "invoice_zero" : null;
}

/**
 * Pourquoi un changement de statut est refusé ; null s'il est permis. Commun à Studio, à Finance et à l'API.
 *  - brouillon : s'émet s'il est complet, ou s'abandonne ;
 *  - émise : se marque payée ; s'annule ou repasse en brouillon tant que rien n'y est rattaché (ni paiement ni avoir) ;
 *  - « payée » posé à la main se retire ; « payée » qui vient des paiements se corrige dans les paiements ;
 *  - annulée : c'est fini, sauf un brouillon abandonné (il se reprend) et un devis refusé (le client peut changer d'avis).
 */
export function statusError(i: Piece & Pick<Invoice, "paid_from_payments">, to: Invoice["status"], hasPayments: boolean, hasCredits: boolean): string | null {
  if (to === i.status) return null;
  if (i.status === "brouillon") return to === "annulee" ? null : issueError(i);
  if (i.status === "annulee") return (isProvisional(i.number) ? to === "brouillon" : i.type === "devis" && to === "envoyee") ? null : "invoice_locked";
  if (to === "brouillon") return reopenError(i, hasPayments, hasCredits);
  if (to === "annulee" && i.type !== "devis") return hasPayments ? "invoice_has_payments" : hasCredits ? "invoice_has_credits" : i.status === "payee" ? "invoice_locked" : null;
  return i.status === "payee" && i.paid_from_payments ? "invoice_has_payments" : null;
}

const content = (lines: Invoice["lines"]): string => JSON.stringify(lines.map((l) => [l.label, l.qty, l.unit_price, l.vat_pct]));
/** Les champs qu'une modification change vraiment : renvoyer la même valeur n'est pas une modification. */
export const changedFields = (i: Invoice, patch: Partial<Invoice>): (keyof Invoice)[] =>
  (Object.keys(patch) as (keyof Invoice)[]).filter((k) => patch[k] !== undefined && (k === "lines" ? content(patch.lines!) !== content(i.lines) : patch[k] !== (i[k] ?? null)));
/**
 * Pourquoi une modification (champs, statut, ou les deux) est refusée ; null si elle est permise.
 * Une pièce émise garde ses notes et son échéance modifiables ; payée ou annulée, plus rien ne bouge.
 */
export function patchError(i: Invoice, patch: Partial<Invoice>, hasPayments: boolean, hasCredits: boolean): string | null {
  const to = patch.status ?? i.status;
  // Émettre en même temps qu'on enregistre : c'est le contenu envoyé qui doit être complet.
  const refused = statusError({ ...i, type: patch.type ?? i.type, lines: patch.lines ?? i.lines }, to, hasPayments, hasCredits);
  if (refused || i.status === "brouillon" || to === "brouillon") return refused;
  const closed = i.status === "payee" || i.status === "annulee", frozen: readonly string[] = closed ? [...FROZEN_FIELDS, "notes", "due_date"] : FROZEN_FIELDS;
  return changedFields(i, patch).some((k) => frozen.includes(k)) ? "invoice_locked" : null;
}

/** Messages lisibles (aussi affichés par Studio et rendus par l'API). */
export const INVOICE_ERRORS: Record<string, string> = {
  invoice_locked: "Cette pièce est déjà émise : son contenu ne change plus. Fais un avoir, ou repasse-la en brouillon si ton client ne l'a pas encore reçue.",
  invoice_has_payments: "Un paiement est rattaché à cette facture : retire-le d'abord, ou fais un avoir.",
  invoice_has_credits: "Un avoir a déjà été fait sur cette facture : elle ne s'annule plus et ne repasse plus en brouillon.",
  invoice_no_line: "Ajoute au moins une ligne avec une désignation avant d'émettre.",
  invoice_zero: "Le total est à zéro : complète les montants avant d'émettre.",
  payment_needs_issued_invoice: "Un paiement se rattache à une facture émise (pas à un brouillon, un devis, un avoir ou une facture annulée).",
};
