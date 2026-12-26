/**
 * Règles d'une facture, communes à Studio et à Finance (et à l'API du cockpit). Module pur.
 *  - brouillon : tout se modifie, se supprime ;
 *  - émise, payée ou annulée : le contenu est figé, seules les notes et l'échéance se modifient encore. On corrige par un avoir,
 *    ou on repasse une pièce émise en brouillon tant que le client ne l'a pas reçue et que rien n'y est rattaché (paiement, avoir).
 */
import type { Invoice } from "@/lib/data/types";
import { amounts, cents, share } from "@/lib/data/money";
import { markedPaid } from "./calc";
import type { InvoiceLine, Numbering, Payment } from "./types";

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
export function paidPatch(i: Pick<Invoice, "id" | "type" | "status" | "lines" | "issue_date" | "paid_at" | "paid_from_payments">, payments: readonly Pick<Payment, "invoice_id" | "amount" | "paid_on">[], credits: readonly Pick<Invoice, "type" | "status" | "lines" | "origin_id" | "issue_date" | "created_at">[]): Pick<Invoice, "status" | "paid_at" | "paid_from_payments"> | null {
  if (i.type !== "facture" || i.status === "brouillon" || i.status === "annulee") return null;
  const mine = payments.filter((p) => p.invoice_id === i.id), paid = mine.reduce((a, p) => a + cents(p.amount), 0);
  const issued = credits.filter((c) => c.type === "avoir" && c.origin_id === i.id && c.status !== "brouillon" && c.status !== "annulee"), net = issued.reduce((a, c) => a - cents(amounts(c.lines).ttc), cents(amounts(i.lines).ttc));
  // Marquée payée à la main : elle le reste tant que les versements saisis n'expliquent pas tout ce qui avait été marqué payé.
  if (i.status === "payee" && !i.paid_from_payments && mine.reduce((a, p) => a + Math.max(0, cents(p.amount)), 0) < markedPaid(i, issued).amount) return null;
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
 * Une pièce émise garde ses notes et son échéance modifiables ; le reste ne bouge plus.
 */
export function patchError(i: Invoice, patch: Partial<Invoice>, hasPayments: boolean, hasCredits: boolean): string | null {
  const to = patch.status ?? i.status;
  // Émettre en même temps qu'on enregistre : c'est le contenu envoyé qui doit être complet.
  const refused = statusError({ ...i, type: patch.type ?? i.type, lines: patch.lines ?? i.lines }, to, hasPayments, hasCredits);
  if (refused || i.status === "brouillon" || to === "brouillon") return refused;
  return changedFields(i, patch).some((k) => (FROZEN_FIELDS as readonly string[]).includes(k)) ? "invoice_locked" : null;
}

/** Une pièce s'émet avec au moins une ligne nommée et un total différent de zéro. */
export function issueError(i: Piece): string | null {
  if (i.status !== "brouillon") return "invoice_locked";
  if (!i.lines.some((l) => l.label.trim())) return "invoice_no_line";
  const { ttc } = amounts(i.lines);
  return ttc === 0 ? "invoice_zero" : ttc < 0 ? (i.type === "avoir" ? "credit_negative" : "invoice_negative") : null;
}

/* ─── Dates et suite des numéros ───────────────────────────────────────── */

type Numbered = Pick<Invoice, "id" | "type" | "status" | "number" | "issue_date">;
const isDay = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
/** « F-2026-0042 » → série F-2026, rang 42 ; null pour un numéro provisoire ou d'une autre forme. */
export function numberParts(number: string): { series: string; year: string; rank: number } | null {
  const r = /^([FDA])-(\d{4})-(\d{1,8})$/.exec(number);
  return r ? { series: `${r[1]}-${r[2]}`, year: r[2], rank: Number(r[3]) } : null;
}
/** Une pièce déjà numérotée garde l'année de son numéro. */
export function yearError(i: Pick<Invoice, "number">, issueDate: string): string | null {
  const kept = numberParts(i.number);
  return kept && kept.year !== issueDate.slice(0, 4) ? "invoice_year_locked" : null;
}
/** Pourquoi ces dates empêchent d'émettre ; null si elles vont. */
export function datesError(i: Pick<Invoice, "number" | "type">, issueDate: string, dueDate: string): string | null {
  if (!isDay(issueDate) || !isDay(dueDate)) return "invoice_bad_date";
  if (dueDate < issueDate) return "invoice_bad_due";
  return yearError(i, issueDate);
}
const PIECE: Record<Invoice["type"], { last: string; none: string }> = { facture: { last: "La dernière facture émise", none: "facture" }, devis: { last: "Le dernier devis émis", none: "devis" }, avoir: { last: "Le dernier avoir émis", none: "avoir" } };
const frDay = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
/**
 * Ce qu'il faut confirmer avant d'émettre à cette date : une date plus ancienne que la dernière pièce émise du même type
 * (les numéros ne seraient plus dans l'ordre des dates), ou une date à venir. Une pièce reprise en brouillon garde son
 * numéro : on la compare alors à ses voisines de la même série.
 */
export function issueWarnings(i: Pick<Invoice, "id" | "type" | "number">, issueDate: string, pieces: readonly Numbered[], today: string): string[] {
  const out: string[] = [], others = pieces.filter((p) => p.id !== i.id && p.type === i.type && p.status !== "brouillon" && !isProvisional(p.number)), kept = numberParts(i.number);
  if (kept) {
    const near = others.flatMap((p) => { const n = numberParts(p.number); return n && n.series === kept.series ? [{ p, rank: n.rank }] : []; });
    const before = near.filter((x) => x.rank < kept.rank && x.p.issue_date > issueDate).sort((a, b) => b.p.issue_date.localeCompare(a.p.issue_date))[0]?.p;
    const after = near.filter((x) => x.rank > kept.rank && x.p.issue_date < issueDate).sort((a, b) => a.p.issue_date.localeCompare(b.p.issue_date))[0]?.p;
    if (before) out.push(`${before.number}, qui porte un numéro plus petit, est datée du ${frDay(before.issue_date)} : les numéros ne suivraient plus l'ordre des dates.`);
    if (after) out.push(`${after.number}, qui porte un numéro plus grand, est datée du ${frDay(after.issue_date)} : les numéros ne suivraient plus l'ordre des dates.`);
  } else {
    const last = [...others].sort((a, b) => b.issue_date.localeCompare(a.issue_date) || (numberParts(b.number)?.rank ?? 0) - (numberParts(a.number)?.rank ?? 0))[0];
    if (last && issueDate < last.issue_date) out.push(`${PIECE[i.type].last} (${last.number}) est ${i.type === "facture" ? "datée" : "daté"} du ${frDay(last.issue_date)} : les numéros ne suivraient plus l'ordre des dates.`);
  }
  if (issueDate > today) out.push(`La date d'émission est à venir (${frDay(issueDate)}).`);
  return out;
}
/**
 * Un brouillon déjà numéroté (émis, puis repris) ne se supprime que s'il porte le dernier numéro de sa série : ce numéro
 * servira alors à la pièce suivante. Sinon la suppression laisserait un trou dans la numérotation.
 */
export function holeError(i: Pick<Invoice, "number">, numbers: readonly string[]): string | null {
  const mine = numberParts(i.number);
  return mine && numbers.some((n) => { const p = numberParts(n); return p?.series === mine.series && p.rank > mine.rank; }) ? "invoice_number_kept" : null;
}
/** Dernier numéro donné dans une série : le prochain numéro choisi dans les réglages doit être plus grand. */
export function lastNumber(type: Invoice["type"], year: string, numbers: readonly string[]): number {
  const series = `${type === "devis" ? "D" : type === "avoir" ? "A" : "F"}-${year}`;
  return numbers.reduce((max, n) => { const p = numberParts(n); return p?.series === series ? Math.max(max, p.rank) : max; }, 0);
}

/* ─── Avoirs ───────────────────────────────────────────────────────────── */

type Credit = Pick<Invoice, "type" | "status" | "lines" | "client_id">;
type Origin = Pick<Invoice, "type" | "status" | "lines" | "client_id" | "number">;
const live = (i: Pick<Invoice, "status">) => i.status !== "brouillon" && i.status !== "annulee";
/** Ce qu'une facture vaut encore, avoirs émis déduits : HT, TTC et HT par taux de TVA. */
export function creditRoom(origin: Pick<Invoice, "lines">, issuedCredits: readonly Pick<Invoice, "lines">[]): { ht: number; ttc: number; groups: { pct: number; ht: number }[] } {
  const total = amounts(origin.lines), used = issuedCredits.map((c) => amounts(c.lines));
  const less = (all: number, list: number[]) => (cents(all) - list.reduce((a, n) => a + cents(n), 0)) / 100;
  return {
    ht: less(total.ht, used.map((u) => u.ht)), ttc: less(total.ttc, used.map((u) => u.ttc)),
    groups: total.groups.map((g) => ({ pct: g.pct, ht: less(g.ht, used.map((u) => u.groups.find((x) => x.pct === g.pct)?.ht ?? 0)) })),
  };
}
/**
 * Un avoir se fait sur une facture émise du même client, et jamais au-delà de ce qu'elle vaut encore. `credits` : les
 * autres avoirs de cette facture. Un centime de TVA d'écart par avoir et par taux est admis : chaque pièce arrondit la sienne.
 */
export function creditError(credit: Credit, origin: Origin | null, credits: readonly Pick<Invoice, "status" | "lines">[]): string | null {
  if (!origin || origin.type !== "facture" || !live(origin)) return "credit_needs_invoice";
  if (origin.client_id !== credit.client_id) return "credit_wrong_client";
  const issued = credits.filter(live), room = creditRoom(origin, issued), mine = amounts(credit.lines), slack = (issued.length + 1) * Math.max(1, room.groups.length);
  return cents(mine.ht) > cents(room.ht) || cents(mine.ttc) > cents(room.ttc) + slack ? "credit_too_big" : null;
}
/**
 * Lignes d'un avoir, en montants positifs (il compte en négatif dans les calculs, voir calc.ts).
 *  - total, premier avoir : les lignes de la facture, telles quelles ;
 *  - total après d'autres avoirs : ce qu'il reste, une ligne par taux de TVA ;
 *  - partiel : `amountHt`, réparti entre les taux au prorata, au centime près.
 */
export function creditLines(origin: Pick<Invoice, "lines" | "number">, issuedCredits: readonly Pick<Invoice, "lines">[], amountHt: number | null, newId: (n: number) => string): InvoiceLine[] {
  if (amountHt === null && !issuedCredits.length) return origin.lines.map((l, i) => ({ ...l, id: newId(i) }));
  const room = creditRoom(origin, issuedCredits), total = cents(room.ht), amount = amountHt === null ? total : cents(amountHt), rates = room.groups.filter((g) => cents(g.ht) !== 0);
  let seen = 0;
  return rates.map((g, i) => {
    const before = seen; seen += cents(g.ht);
    const ht = (share(amount, seen, total) - share(amount, before, total)) / 100;
    return { id: newId(i), label: `Avoir ${amount === total ? "pour le solde de" : "partiel sur"} la facture ${origin.number}${rates.length > 1 ? ` (TVA ${String(g.pct).replace(".", ",")} %)` : ""}`, qty: 1, unit_price: ht, vat_pct: g.pct };
  }).filter((l) => cents(l.unit_price) !== 0);
}

/** Messages lisibles (aussi affichés par Studio et rendus par l'API). */
export const INVOICE_ERRORS: Record<string, string> = {
  invoice_locked: "Cette pièce est déjà émise : son contenu ne change plus. Fais un avoir, ou repasse-la en brouillon si ton client ne l'a pas encore reçue.",
  invoice_has_payments: "Un paiement est rattaché à cette facture : retire-le d'abord, ou fais un avoir.",
  invoice_has_credits: "Un avoir a déjà été fait sur cette facture : elle ne s'annule plus et ne repasse plus en brouillon.",
  invoice_no_line: "Ajoute au moins une ligne avec une désignation avant d'émettre.",
  invoice_zero: "Le total est à zéro : complète les montants avant d'émettre.",
  invoice_negative: "Le total est négatif : pour rendre de l'argent à un client, fais un avoir depuis sa facture.",
  invoice_bad_date: "Choisis une date d'émission et une échéance valides.",
  invoice_bad_due: "L'échéance est avant la date d'émission : choisis une date égale ou postérieure.",
  invoice_year_locked: "Cette pièce garde son numéro, qui contient l'année : choisis une date d'émission de la même année.",
  invoice_number_kept: "Ce brouillon a déjà un numéro définitif, et d'autres pièces ont été émises après lui : le supprimer laisserait un trou dans la numérotation. Émets-le de nouveau, puis fais un avoir.",
  credit_needs_invoice: "Un avoir se fait sur une facture émise : celle-ci ne l'est pas, ou ne l'est plus.",
  credit_wrong_client: "Un avoir est au nom du même client que la facture qu'il corrige.",
  credit_negative: "Un avoir se saisit avec des montants positifs : il est déduit tout seul.",
  credit_too_big: "Cet avoir dépasse ce que la facture vaut encore (avoirs déjà émis déduits) : baisse son montant.",
  payment_needs_issued_invoice: "Un paiement se rattache à une facture émise (pas à un brouillon, un devis, un avoir ou une facture annulée).",
};
