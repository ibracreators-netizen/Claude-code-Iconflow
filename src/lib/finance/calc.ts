/**
 * IconFlow Finance — tous les calculs, au même endroit : état d'une facture, encaissements, TVA, ventes, tableau de bord.
 * Module pur (aucun accès à la base ni à l'horloge : le jour est toujours passé en argument), vérifié par
 * `pnpm dlx tsx scripts/finance-selfcheck.ts`.
 *
 * Vocabulaire :
 *  - une facture compte dès qu'elle est émise (jamais en brouillon ni annulée) ; un avoir compte en négatif ; un devis ne compte pas ;
 *  - « encaissé » = paiements saisis, plus ce qui manque aux factures marquées payées à la main dans Studio, à leur date de paiement ;
 *  - « à encaisser » = total TTC − avoirs − encaissé.
 */
import { cents, amounts, share, splitAmount, type VatGroup } from "@/lib/data/money";
import { fmt } from "@/lib/utils";
import type { Expense, FinanceClient, FinanceInvoice, FinancePrefs, Payment, PaymentMethod, Recurrence, Sale } from "./types";

/* ─── Jours et périodes (chaînes AAAA-MM-JJ, sans fuseau) ──────────────── */

/** Jour civil à Paris d'un instant (ou d'une date déjà au format jour). */
export function dayOf(value: string | number | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number): string => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / 86400000);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m : 1 à 12
/** Même jour `n` mois plus tard ; le 31 devient le dernier jour du mois s'il n'existe pas. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number), i = y * 12 + (m - 1) + n, yy = Math.floor(i / 12), mm = (i % 12 + 12) % 12 + 1;
  return `${String(yy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(Math.min(d, lastDay(yy, mm))).padStart(2, "0")}`;
}

export interface Range { from: string; to: string } // jours inclus
export const inRange = (day: string | null | undefined, r: Range): boolean => !!day && day >= r.from && day <= r.to;
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export interface Period extends Range { key: string; label: string; kind: "mois" | "trimestre" | "annee" }
/** « 2026-12 » (mois), « 2026-T4 » (trimestre) ou « 2026 » (année). null si la clé est illisible. */
export function period(key: string | null | undefined): Period | null {
  const r = /^(\d{4})(?:-(?:(0[1-9]|1[0-2])|T([1-4])))?$/.exec(key ?? "");
  if (!r) return null;
  const y = Number(r[1]);
  if (r[2]) { const m = Number(r[2]); return { key: key!, kind: "mois", label: `${MONTHS[m - 1]} ${y}`, from: `${key}-01`, to: `${key}-${lastDay(y, m)}` }; }
  if (r[3]) { const q = Number(r[3]), m = q * 3; return { key: key!, kind: "trimestre", label: `${q === 1 ? "1er" : `${q}e`} trimestre ${y}`, from: `${y}-${String(m - 2).padStart(2, "0")}-01`, to: `${y}-${String(m).padStart(2, "0")}-${lastDay(y, m)}` }; }
  return { key: key!, kind: "annee", label: `Année ${y}`, from: `${y}-01-01`, to: `${y}-12-31` };
}
/** Période voisine de même nature (n = −1 : la précédente). */
export function shiftPeriod(p: Period, n: number): Period {
  if (p.kind === "annee") return period(String(Number(p.key) + n))!;
  const day = addMonths(p.from, n * (p.kind === "mois" ? 1 : 3));
  return period(p.kind === "mois" ? day.slice(0, 7) : `${day.slice(0, 4)}-T${Math.ceil(Number(day.slice(5, 7)) / 3)}`)!;
}
export const monthLabel = (key: string): string => period(key)?.label ?? key;

/* ─── État d'une facture ───────────────────────────────────────────────── */

export type InvoiceState = "brouillon" | "envoyee" | "partielle" | "en_retard" | "payee" | "creditee" | "annulee";
export const INVOICE_STATE: Record<InvoiceState, string> = { brouillon: "Brouillon", envoyee: "À encaisser", partielle: "Payée en partie", en_retard: "En retard", payee: "Payée", creditee: "Annulée par avoir", annulee: "Annulée" };
export type QuoteState = "brouillon" | "envoye" | "accepte" | "facture" | "expire" | "refuse";
export const QUOTE_STATE: Record<QuoteState, string> = { brouillon: "Brouillon", envoye: "Envoyé", accepte: "Accepté", facture: "Facturé", expire: "Expiré", refuse: "Refusé" };

/** Ce qu'il faut d'une facture pour la calculer : Studio et le portail client passent leurs propres lignes. */
type Piece = Pick<FinanceInvoice, "id" | "type" | "status" | "issue_date" | "due_date" | "lines" | "paid_at"> & { origin_id?: string | null; paid_from_payments?: boolean; created_at?: string };
type Paid = Pick<Payment, "invoice_id" | "amount" | "paid_on"> & Partial<Pick<Payment, "id" | "method" | "reference" | "note" | "created_at" | "created_by">>;
/** Pièce émise : elle a un numéro définitif et compte dans les totaux. */
export const isIssued = (i: Pick<Piece, "status">): boolean => i.status !== "brouillon" && i.status !== "annulee";

/** Un encaissement : paiement saisi, ou part d'une facture marquée payée sans détail (`implicit`). TVA répartie au prorata, au centime. */
export interface Receipt {
  id: string; invoice_id: string; amount: number; ht: number; tva: number; groups: VatGroup[]; paid_on: string;
  method: PaymentMethod | null; reference: string | null; note: string | null; created_by: string | null; implicit: boolean;
}
/**
 * Part d'argent déjà reçu qui change de taux de TVA quand un avoir ne corrige pas tous les taux d'une facture dans la même
 * proportion. Aucun argent ne bouge (HT + TVA = 0) : l'écart se compte à la date de l'avoir, jamais dans un mois passé.
 */
export interface VatShift { invoice_id: string; credit_id: string; day: string; ht: number; tva: number; groups: VatGroup[] }
export interface InvoiceView<T extends Piece = FinanceInvoice> {
  invoice: T; ht: number; tva: number; ttc: number; groups: VatGroup[];
  /** Encaissé, paiements saisis et part « marquée payée » confondus. */
  paid: number;
  /** Part marquée payée à la main, sans paiement saisi. */
  undetailed: number;
  /** Avoirs émis sur cette facture, TTC. */
  credited: number;
  /** Reste à encaisser, TTC (0 pour un brouillon, un devis, un avoir ou une facture annulée). */
  due: number;
  /** Trop-perçu à rembourser au client. */
  refund: number;
  state: InvoiceState; lateDays: number; lastPaidOn: string | null; receipts: Receipt[];
  /** TVA replacée par un avoir. `collected`, `saleView` et les totaux la comptent déjà ; ce n'est pas un paiement. */
  shifts: VatShift[];
}

const byDay = (a: Paid, b: Paid) => a.paid_on.localeCompare(b.paid_on) || (a.created_at ?? "").localeCompare(b.created_at ?? "") || (a.id ?? "").localeCompare(b.id ?? "");

/**
 * Répartit chaque encaissement entre HT et TVA, sans perdre un centime : à facture soldée, la TVA encaissée est exactement
 * celle de la facture moins celle de ses avoirs. L'argent reçu paie d'abord ce que la facture vaut encore ; au-delà (déjà payé
 * quand l'avoir arrive), il correspond à ce qui a été crédité, et le remboursement le reprend aux mêmes taux.
 */
function allocate(total: ReturnType<typeof amounts>, credits: readonly Piece[], list: (Paid & { implicit: boolean })[]): { receipts: Receipt[]; shifts: VatShift[] } {
  type Row = { pct: number; ht: number; tva: number };
  const T = cents(total.ttc), made = credits.map((c) => ({ c, sum: amounts(c.lines) })).sort((a, b) => a.c.issue_date.localeCompare(b.c.issue_date) || a.c.id.localeCompare(b.c.id));
  const G: Row[] = [...new Set([total, ...made.map((m) => m.sum)].flatMap((x) => x.groups.map((g) => g.pct)))].map((pct) => { const g = total.groups.find((x) => x.pct === pct); return { pct, ht: cents(g?.ht ?? 0), tva: cents(g?.tva ?? 0) }; });
  const off: Row[] = G.map((g) => ({ pct: g.pct, ht: 0, tva: 0 })); let given = off.map((g) => ({ ...g })), credited = 0, seen = 0;
  const at = (g: number, c: number): number => {
    const net = T - credited;
    if (seen === 0) return 0;
    if (net > 0 && seen <= net) return share(g - c, seen, net);
    return credited > 0 && seen <= T ? g - c + share(c, seen - net, credited) : share(g, seen, T);
  };
  /** Ce qui s'ajoute, par taux, depuis le dernier mouvement. */
  const step = (): VatGroup[] => {
    const now = G.map((g, n) => ({ pct: g.pct, ht: at(g.ht, off[n].ht), tva: at(g.tva, off[n].tva) })), out = now.map((g, n) => ({ pct: g.pct, ht: (g.ht - given[n].ht) / 100, tva: (g.tva - given[n].tva) / 100 }));
    given = now;
    return out.filter((g) => g.ht !== 0 || g.tva !== 0 || total.groups.some((x) => x.pct === g.pct));
  };
  const vatOf = (groups: VatGroup[]) => groups.reduce((a, g) => a + cents(g.tva), 0), shifts: VatShift[] = [];
  const credit = (until: string | null) => {
    while (made.length && (until === null || made[0].c.issue_date <= until)) {
      const { c, sum } = made.shift()!;
      credited += cents(sum.ttc);
      for (const g of sum.groups) { const row = off.find((x) => x.pct === g.pct)!; row.ht += cents(g.ht); row.tva += cents(g.tva); }
      const groups = step(), tva = vatOf(groups);
      if (groups.some((g) => g.ht !== 0 || g.tva !== 0)) shifts.push({ invoice_id: c.origin_id!, credit_id: c.id, day: c.issue_date, ht: tva === 0 ? 0 : -tva / 100, tva: tva / 100, groups });
    }
  };
  const receipts = list.map((p) => {
    credit(p.paid_on);
    seen += cents(p.amount);
    const groups = step(), tva = vatOf(groups);
    return {
      id: p.id ?? `${p.invoice_id}:${p.paid_on}`, invoice_id: p.invoice_id, amount: cents(p.amount) / 100, ht: (cents(p.amount) - tva) / 100, tva: tva / 100, groups, paid_on: p.paid_on,
      method: p.method ?? null, reference: p.reference ?? null, note: p.note ?? null, created_by: p.created_by ?? null, implicit: p.implicit,
    };
  });
  credit(null);
  return { receipts, shifts };
}

/**
 * Facture marquée payée à la main : le jour, et ce qui était alors dû (total moins les avoirs déjà faits), en centimes. Un
 * avoir créé après, même daté du même jour ou d'avant, est à rembourser. Même calcul en base (finance_sync_invoice).
 */
export function markedPaid(invoice: Pick<Piece, "lines" | "paid_at" | "issue_date">, issuedCredits: readonly Pick<Piece, "lines" | "issue_date" | "created_at">[]): { day: string; amount: number } {
  const day = invoice.paid_at ? dayOf(invoice.paid_at) : invoice.issue_date, at = invoice.paid_at ? Date.parse(invoice.paid_at) : Infinity;
  const before = issuedCredits.filter((c) => c.issue_date <= day && !(c.created_at && Date.parse(c.created_at) > at));
  return { day, amount: before.reduce((a, c) => a - cents(amounts(c.lines).ttc), cents(amounts(invoice.lines).ttc)) };
}

/** Calcule une facture à partir de ses paiements et des avoirs émis sur elle. `today` : AAAA-MM-JJ. */
export function invoiceView<T extends Piece>(invoice: T, payments: readonly Paid[], credits: readonly Piece[], today: string): InvoiceView<T> {
  const total = amounts(invoice.lines), base = { invoice, ht: total.ht, tva: total.tva, ttc: total.ttc, groups: total.groups };
  const none = { paid: 0, undetailed: 0, credited: 0, due: 0, refund: 0, lateDays: 0, lastPaidOn: null, receipts: [] as Receipt[], shifts: [] as VatShift[] };
  if (invoice.status === "brouillon" || invoice.status === "annulee") return { ...base, ...none, state: invoice.status };
  if (invoice.type !== "facture") return { ...base, ...none, state: invoice.status === "payee" ? "payee" : "envoyee" };

  const mine = payments.filter((p) => p.invoice_id === invoice.id).sort(byDay);
  const issued = credits.filter((c) => c.type === "avoir" && c.origin_id === invoice.id && isIssued(c));
  const T = cents(total.ttc), less = issued.map((c) => amounts(c.lines)), credited = less.reduce((a, c) => a + cents(c.ttc), 0), entered = mine.reduce((a, p) => a + cents(p.amount), 0);
  // Marquée payée à la main : ce qui manque aux paiements saisis (hors remboursements) est compté reçu à la date de paiement,
  // avoirs déjà faits à ce moment-là déduits. Quand « payée » vient des paiements saisis, il ne manque rien.
  let implicit = 0, paidDay = "";
  if (invoice.status === "payee" && !invoice.paid_from_payments) {
    const marked = markedPaid(invoice, issued); paidDay = marked.day;
    implicit = Math.max(0, marked.amount - mine.reduce((a, p) => a + Math.max(0, cents(p.amount)), 0));
  }
  const all: (Paid & { implicit: boolean })[] = mine.map((p) => ({ ...p, implicit: false }));
  if (implicit > 0) { all.push({ id: `${invoice.id}:payee`, invoice_id: invoice.id, amount: implicit / 100, paid_on: paidDay, implicit: true }); all.sort(byDay); }
  // Chaque avoir arrondit sa TVA : quand tout le HT est crédité, le centime qui reste n'est dû par personne.
  const voided = credited > 0 && mergeGroups([...total.groups, ...less.flatMap((c) => c.groups.map((g) => ({ pct: g.pct, ht: -g.ht, tva: 0 })))]).every((g) => g.ht === 0);
  const { receipts, shifts } = allocate(total, issued, all), paid = entered + implicit, net = voided ? 0 : T - credited;
  const due = Math.max(0, net - Math.max(0, paid)), refund = Math.max(0, paid - Math.max(0, net));
  const lateDays = due > 0 && today > invoice.due_date ? daysBetween(invoice.due_date, today) : 0;
  const state: InvoiceState = net <= 0 && credited > 0 ? "creditee" : due === 0 ? "payee" : lateDays > 0 ? "en_retard" : paid > 0 ? "partielle" : "envoyee";
  return { ...base, paid: paid / 100, undetailed: implicit / 100, credited: credited / 100, due: due / 100, refund: refund / 100, state, lateDays, lastPaidOn: receipts.at(-1)?.paid_on ?? null, receipts, shifts };
}

export function quoteState(quote: Piece, invoices: readonly Piece[], today: string): QuoteState {
  if (quote.status === "brouillon") return "brouillon";
  if (quote.status === "annulee") return "refuse";
  if (invoices.some((i) => i.type === "facture" && i.origin_id === quote.id && i.status !== "annulee")) return "facture";
  if (quote.status === "payee") return "accepte";
  return today > quote.due_date ? "expire" : "envoye";
}

/** Toutes les pièces calculées, prêtes pour les pages. */
export interface Ledger<T extends Piece = FinanceInvoice> { today: string; views: InvoiceView<T>[]; byId: Map<string, InvoiceView<T>>; receipts: Receipt[] }
export function buildLedger<T extends Piece>(invoices: readonly T[], payments: readonly Paid[], today: string): Ledger<T> {
  const byInvoice = new Map<string, Paid[]>(), byOrigin = new Map<string, T[]>();
  for (const p of payments) { const l = byInvoice.get(p.invoice_id); if (l) l.push(p); else byInvoice.set(p.invoice_id, [p]); }
  for (const i of invoices) if (i.type === "avoir" && i.origin_id) { const l = byOrigin.get(i.origin_id); if (l) l.push(i); else byOrigin.set(i.origin_id, [i]); }
  const views = invoices.map((i) => invoiceView(i, byInvoice.get(i.id) ?? [], byOrigin.get(i.id) ?? [], today));
  return { today, views, byId: new Map(views.map((v) => [v.invoice.id, v])), receipts: views.flatMap((v) => v.receipts).sort((a, b) => b.paid_on.localeCompare(a.paid_on)) };
}

/* ─── Totaux d'une période ─────────────────────────────────────────────── */

const sum = (list: readonly number[]): number => list.reduce((a, n) => a + cents(n), 0) / 100;
/** Facturé sur la période (factures émises − avoirs), à la date de la pièce. */
export function invoiced<T extends Piece>(ledger: Ledger<T>, r: Range): { ht: number; tva: number; ttc: number; groups: VatGroup[] } {
  const list = ledger.views.filter((v) => v.invoice.type !== "devis" && isIssued(v.invoice) && inRange(v.invoice.issue_date, r)).map((v) => ({ v, s: v.invoice.type === "avoir" ? -1 : 1 }));
  return { ht: sum(list.map(({ v, s }) => s * v.ht)), tva: sum(list.map(({ v, s }) => s * v.tva)), ttc: sum(list.map(({ v, s }) => s * v.ttc)), groups: mergeGroups(list.flatMap(({ v, s }) => v.groups.map((g) => ({ pct: g.pct, ht: s * g.ht, tva: s * g.tva })))) };
}
export function mergeGroups(groups: readonly VatGroup[]): VatGroup[] {
  const m = new Map<number, { ht: number; tva: number }>();
  for (const g of groups) { const x = m.get(g.pct) ?? { ht: 0, tva: 0 }; x.ht += cents(g.ht); x.tva += cents(g.tva); m.set(g.pct, x); }
  return [...m].sort((a, b) => b[0] - a[0]).map(([pct, x]) => ({ pct, ht: x.ht / 100, tva: x.tva / 100 })).filter((g) => g.ht !== 0 || g.tva !== 0);
}
/** Encaissé sur la période, à la date du paiement ; la TVA qu'un avoir replace, à la date de l'avoir. `count` : les paiements. */
export function collected<T extends Piece>(ledger: Ledger<T>, r: Range): { ttc: number; ht: number; tva: number; groups: VatGroup[]; count: number } {
  const list = ledger.receipts.filter((x) => inRange(x.paid_on, r)), all = [...list, ...vatShifts(ledger, r)];
  return { ttc: sum(list.map((x) => x.amount)), ht: sum(all.map((x) => x.ht)), tva: sum(all.map((x) => x.tva)), groups: mergeGroups(all.flatMap((x) => x.groups)), count: list.length };
}
export const vatShifts = <T extends Piece>(ledger: Ledger<T>, r: Range): VatShift[] => ledger.views.flatMap((v) => v.shifts.filter((x) => inRange(x.day, r)));
/** Situation à ce jour : reste à encaisser (en retard d'un côté, pas encore échu de l'autre), trop-perçus. */
export function outstanding<T extends Piece>(ledger: Ledger<T>): { due: number; late: number; waiting: number; lateCount: number; dueCount: number; refund: number } {
  const open = ledger.views.filter((v) => v.due > 0), late = open.filter((v) => v.state === "en_retard");
  return { due: sum(open.map((v) => v.due)), dueCount: open.length, late: sum(late.map((v) => v.due)), waiting: sum(open.filter((v) => v.state !== "en_retard").map((v) => v.due)), lateCount: late.length, refund: sum(ledger.views.map((v) => v.refund)) };
}

export interface PieceTotals {
  /** Pièces émises : ce sont elles que comptent les montants. */
  count: number; ht: number; tva: number; ttc: number; paid: number; credited: number; due: number; late: number; lateCount: number; undetailed: number; refund: number;
  /** À part : brouillons (avec leur montant) et pièces annulées ou refusées. */
  drafts: number; draftHt: number; draftTtc: number; cancelled: number;
}
/** Totaux d'une liste de pièces du même type, celle affichée filtres compris. Un avoir y garde son montant positif. */
export function pieceTotals<T extends Piece>(views: readonly InvoiceView<T>[]): PieceTotals {
  const on = views.filter((v) => isIssued(v.invoice)), draft = views.filter((v) => v.invoice.status === "brouillon"), late = on.filter((v) => v.state === "en_retard");
  return {
    count: on.length, ht: sum(on.map((v) => v.ht)), tva: sum(on.map((v) => v.tva)), ttc: sum(on.map((v) => v.ttc)), paid: sum(on.map((v) => v.paid)), credited: sum(on.map((v) => v.credited)), due: sum(on.map((v) => v.due)),
    late: sum(late.map((v) => v.due)), lateCount: late.length, undetailed: sum(on.map((v) => v.undetailed)), refund: sum(on.map((v) => v.refund)),
    drafts: draft.length, draftHt: sum(draft.map((v) => v.ht)), draftTtc: sum(draft.map((v) => v.ttc)), cancelled: views.length - on.length - draft.length,
  };
}

/** Taux appliqué à un achat autoliquidé (taux normal). */
export const REVERSE_PCT = 20;
/** TVA que l'agence calcule elle-même sur un achat autoliquidé ; 0 pour les autres. */
export const reverseVat = (e: Pick<Expense, "amount_ht"> & Partial<Pick<Expense, "reverse_charge">>): number => (e.reverse_charge ? share(cents(e.amount_ht), REVERSE_PCT, 100) / 100 : 0);
/** Coût d'une dépense pour l'agence : HT quand la TVA se récupère ; en franchise, TTC, plus la TVA autoliquidée, qui reste à payer. */
export const expenseCost = (e: Pick<Expense, "amount_ht" | "amount_ttc"> & Partial<Pick<Expense, "reverse_charge">>, prefs: Pick<FinancePrefs, "vat_exempt" | "outside">): number => (prefs.vat_exempt ? (cents(e.amount_ttc) + (prefs.outside ? 0 : cents(reverseVat(e)))) / 100 : e.amount_ht);
export function spent(expenses: readonly Expense[], r: Range, prefs: Pick<FinancePrefs, "vat_exempt" | "outside">): { cost: number; ttc: number; paidCost: number; toPay: number; byCategory: { category: string; cost: number }[] } {
  const list = expenses.filter((e) => inRange(e.expense_date, r)), cat = new Map<string, number>();
  for (const e of list) cat.set(e.category, (cat.get(e.category) ?? 0) + cents(expenseCost(e, prefs)));
  return {
    cost: sum(list.map((e) => expenseCost(e, prefs))), ttc: sum(list.map((e) => e.amount_ttc)), paidCost: sum(expenses.filter((e) => inRange(e.paid_on, r)).map((e) => expenseCost(e, prefs))),
    toPay: sum(expenses.filter((e) => e.status === "a_payer").map((e) => e.amount_ttc)), byCategory: [...cat].map(([category, c]) => ({ category, cost: c / 100 })).sort((a, b) => b.cost - a.cost),
  };
}

/** Toutes les dates : pour totaliser une liste déjà filtrée avec `spent`, `invoiced` ou `collected`. */
export const ALWAYS: Range = { from: "0001-01-01", to: "9999-12-31" };
/** Dépenses qui restent à payer à ce jour, TTC, et la part dont l'échéance est passée. */
export function expensesDue(expenses: readonly Expense[], today: string): { due: number; count: number; late: number; lateCount: number } {
  const open = expenses.filter((e) => e.status === "a_payer"), late = open.filter((e) => !!e.due_date && e.due_date < today);
  return { due: sum(open.map((e) => e.amount_ttc)), count: open.length, late: sum(late.map((e) => e.amount_ttc)), lateCount: late.length };
}

/** Encaissé HT, dépenses payées et résultat, mois par mois (le plus ancien d'abord). */
export function monthlySeries(ledger: Ledger, expenses: readonly Expense[], prefs: Pick<FinancePrefs, "vat_exempt" | "outside">, lastMonth: string, count: number): { key: string; label: string; collected: number; invoiced: number; spent: number; result: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const key = addMonths(`${lastMonth}-01`, i - count + 1).slice(0, 7), p = period(key)!, c = collected(ledger, p).ht, s = spent(expenses, p, prefs).paidCost;
    return { key, label: p.label, collected: c, invoiced: invoiced(ledger, p).ht, spent: s, result: (cents(c) - cents(s)) / 100 };
  });
}
/** Résultat d'une période : encaissé HT moins dépenses payées, comme une colonne de `monthlySeries`. */
export function cashResult(ledger: Ledger, expenses: readonly Expense[], r: Range, prefs: Pick<FinancePrefs, "vat_exempt" | "outside">): { collectedHt: number; paidCost: number; result: number } {
  const collectedHt = collected(ledger, r).ht, { paidCost } = spent(expenses, r, prefs);
  return { collectedHt, paidCost, result: (cents(collectedHt) - cents(paidCost)) / 100 };
}

/* ─── TVA ──────────────────────────────────────────────────────────────── */

export interface VatReport {
  basis: FinancePrefs["vat_basis"]; exempt: boolean; /** Établie hors de France : pas de TVA à déclarer ici. */ outside: boolean;
  /** TVA des ventes, par taux. */
  sales: VatGroup[]; salesVat: number;
  /** TVA récupérable sur les dépenses payées dans la période. */
  purchasesHt: number; purchasesVat: number;
  /** Achats à l'étranger autoliquidés : base HT, et TVA due. Récupérée en même temps (effet nul), sauf en franchise : elle est alors à payer, et comptée dans `net`. */
  reverseHt: number; reverseVat: number;
  /** À payer (positif) ou crédit de TVA (négatif). */
  net: number;
}
/**
 * TVA de la période, à partir des saisies — à valider par le comptable. Ventes : au paiement, ou à la facture (option débits).
 * Dépenses : à la date de paiement, la règle la plus prudente (jamais récupérée trop tôt).
 */
export function vatReport(ledger: Ledger, expenses: readonly Expense[], r: Range, prefs: FinancePrefs): VatReport {
  const sales = prefs.vat_basis === "debits" ? invoiced(ledger, r).groups : collected(ledger, r).groups;
  const paid = expenses.filter((e) => inRange(e.paid_on, r)), local = paid.filter((e) => !e.reverse_charge), abroad = prefs.outside ? [] : paid.filter((e) => e.reverse_charge);
  const salesVat = sum(sales.map((g) => g.tva)), purchasesVat = prefs.vat_exempt ? 0 : sum(local.map((e) => e.vat_amount)), reverseHt = sum(abroad.map((e) => e.amount_ht)), selfVat = sum(abroad.map(reverseVat));
  return { basis: prefs.vat_basis, exempt: prefs.vat_exempt, outside: prefs.outside === true, sales, salesVat, purchasesHt: sum(local.map((e) => e.amount_ht)), purchasesVat, reverseHt, reverseVat: selfVat, net: (cents(salesVat) - cents(purchasesVat) + (prefs.vat_exempt ? cents(selfVat) : 0)) / 100 };
}

/* ─── Ventes signées dans Marketing ────────────────────────────────────── */

export type SaleState = "sans_montant" | "a_facturer" | "en_cours" | "facturee" | "encaissee";
export const SALE_STATE: Record<SaleState, string> = { sans_montant: "Montant à saisir", a_facturer: "À facturer", en_cours: "En cours de facturation", facturee: "Facturée", encaissee: "Encaissée" };
export interface SaleView {
  sale: Sale; state: SaleState; pieces: InvoiceView[];
  /** Facturé (émis, avoirs déduits), en préparation (brouillons), reste à préparer : HT. */
  invoicedHt: number; draftHt: number; leftHt: number;
  /** Facturé ou préparé au-delà du montant signé, HT (0 : rien de trop, ou montant non saisi). À signaler sur la vente. */
  overHt: number;
  /** Encaissé HT et TTC, reste à encaisser TTC. */
  collectedHt: number; collectedTtc: number; due: number;
}
export function saleView(sale: Sale, ledger: Ledger): SaleView {
  const pieces = ledger.views.filter((v) => v.invoice.prospect_id === sale.prospect_id && v.invoice.type === "facture" && v.invoice.status !== "annulee");
  const ids = new Set(pieces.map((v) => v.invoice.id));
  const credits = ledger.views.filter((v) => v.invoice.type === "avoir" && isIssued(v.invoice) && !!v.invoice.origin_id && ids.has(v.invoice.origin_id));
  const issued = pieces.filter((v) => isIssued(v.invoice)), invoicedHt = sum([...issued.map((v) => v.ht), ...credits.map((v) => -v.ht)]), draftHt = sum(pieces.filter((v) => !isIssued(v.invoice)).map((v) => v.ht));
  const receipts = issued.flatMap((v) => v.receipts), collectedHt = sum([...receipts, ...issued.flatMap((v) => v.shifts)].map((x) => x.ht)), due = sum(issued.map((v) => v.due));
  const total = cents(sale.amount_ht ?? 0), booked = cents(invoicedHt) + cents(draftHt), leftHt = Math.max(0, total - booked) / 100, overHt = total ? Math.max(0, booked - total) / 100 : 0;
  const state: SaleState = !total ? (pieces.length ? (due > 0 || draftHt > 0 ? "facturee" : "encaissee") : "sans_montant")
    : cents(invoicedHt) >= total ? (due > 0 ? "facturee" : "encaissee") : pieces.length ? "en_cours" : "a_facturer";
  return { sale, state, pieces, invoicedHt, draftHt, leftHt, overHt, collectedHt, collectedTtc: sum(receipts.map((x) => x.amount)), due };
}

/**
 * Prochaine échéance d'une vente : la facture due la plus ancienne (`late` : déjà dépassée) ; si rien n'est dû, le prochain
 * brouillon, à sa date d'émission prévue. null : plus rien à attendre. Montant TTC.
 */
export interface NextDue { kind: "due" | "late" | "draft"; day: string; amount: number }
export function nextDue(view: Pick<SaleView, "pieces">): NextDue | null {
  const first = (list: { day: string; v: InvoiceView }[]) => list.sort((a, b) => a.day.localeCompare(b.day))[0];
  const due = first(view.pieces.filter((v) => isIssued(v.invoice) && v.due > 0).map((v) => ({ day: v.invoice.due_date, v })));
  if (due) return { kind: due.v.lateDays > 0 ? "late" : "due", day: due.day, amount: due.v.due };
  const draft = first(view.pieces.filter((v) => !isIssued(v.invoice)).map((v) => ({ day: v.invoice.issue_date, v })));
  return draft ? { kind: "draft", day: draft.day, amount: draft.v.ttc } : null;
}

/** Totaux d'une liste de ventes (celle affichée, filtres compris). `withoutAmount` : ventes sans montant, absentes de `amountHt`. */
export function salesTotals(views: readonly SaleView[]): { count: number; withoutAmount: number; amountHt: number; invoicedHt: number; draftHt: number; leftHt: number; collectedHt: number; collectedTtc: number; due: number } {
  const known = views.filter((v) => v.sale.amount_ht !== null);
  return {
    count: views.length, withoutAmount: views.length - known.length, amountHt: sum(known.map((v) => v.sale.amount_ht!)), invoicedHt: sum(views.map((v) => v.invoicedHt)), draftHt: sum(views.map((v) => v.draftHt)),
    leftHt: sum(views.map((v) => v.leftHt)), collectedHt: sum(views.map((v) => v.collectedHt)), collectedTtc: sum(views.map((v) => v.collectedTtc)), due: sum(views.map((v) => v.due)),
  };
}

export interface CloserSales {
  closer_id: string | null; name: string | null;
  /** Ventes signées sur la période : combien, pour quel montant HT, et combien sans montant saisi. */
  count: number; signedHt: number; withoutAmount: number;
  /** Facturé HT (avoirs déduits) et encaissé sur la période, pour ses ventes de toutes dates : à leur propre date, comme partout. */
  invoicedHt: number; collectedHt: number; collectedTtc: number;
}
/**
 * Par closer, sur une période : signé à la date de signature, facturé à la date des factures, encaissé à la date des
 * paiements. L'encaissé se compare donc jour pour jour au « cash collecté » déclaré dans les KPI de Marketing (declared.ts).
 */
export function salesByCloser(sales: readonly Sale[], ledger: Ledger, r: Range): CloserSales[] {
  const by = new Map<string, Sale[]>();
  for (const s of sales) { const k = s.closer_id ?? "", l = by.get(k); if (l) l.push(s); else by.set(k, [s]); }
  return [...by.values()].map((mine) => {
    const ids = new Set(mine.map((s) => s.prospect_id)), pieces = ledger.views.filter((v) => v.invoice.type === "facture" && !!v.invoice.prospect_id && ids.has(v.invoice.prospect_id)), own = new Set(pieces.map((v) => v.invoice.id));
    const part = partOf(ledger, [...pieces, ...ledger.views.filter((v) => v.invoice.type === "avoir" && !!v.invoice.origin_id && own.has(v.invoice.origin_id))]);
    const signed = mine.filter((s) => inRange(dayOf(s.signed_at), r)), cash = collected(part, r);
    return {
      closer_id: mine[0].closer_id, name: mine[0].closer_name, count: signed.length, signedHt: sum(signed.map((s) => s.amount_ht ?? 0)), withoutAmount: signed.filter((s) => s.amount_ht === null).length,
      invoicedHt: invoiced(part, r).ht, collectedHt: cash.ht, collectedTtc: cash.ttc,
    };
  }).filter((c) => c.count || c.invoicedHt || c.collectedTtc).sort((a, b) => b.signedHt - a.signedHt || b.collectedTtc - a.collectedTtc || (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "fr"));
}

/** Ventes qui ont encore une part à facturer : ni émise, ni en brouillon. */
export const salesToInvoice = (views: readonly SaleView[]): SaleView[] => views.filter((v) => cents(v.leftHt) > 0);

/** Un closer : ce que ses ventes ont rapporté (Finance) face à ce qu'il a déclaré dans les KPI (Marketing). */
export interface CloserRow {
  key: string; name: string | null; sales: CloserSales | null;
  /** Encaissé déclaré ; null : rien de déclaré par cette personne sur la période, ou chiffres illisibles. */
  declared: number | null;
  /** Reçu − déclaré : négatif, il manque des paiements reçus ; null si rien n'est déclaré. */
  gap: number | null;
}
/**
 * Rapproche les ventes par closer des chiffres déclarés, par compte. Une personne qui a déclaré sans aucune vente dans
 * Finance (lien personnel, prospect sans closer) garde sa ligne : son montant ne disparaît pas. `declared` null : illisible.
 */
export function compareDeclared(closers: readonly CloserSales[], declared: readonly { who: string; profile_id: string | null; name: string; cash: number; days: number }[] | null): CloserRow[] {
  const said = (declared ?? []).filter((d) => d.days > 0), used = new Set<string>();
  const rows = closers.map((c): CloserRow => {
    const d = c.closer_id ? said.find((x) => x.profile_id === c.closer_id) : undefined; if (d) used.add(d.who);
    return { key: c.closer_id ?? "sans", name: c.name, sales: c, declared: d ? d.cash : null, gap: d ? (cents(c.collectedTtc) - cents(d.cash)) / 100 : null };
  });
  return [...rows, ...said.filter((d) => !used.has(d.who)).map((d): CloserRow => ({ key: d.who, name: d.name, sales: null, declared: d.cash, gap: -cents(d.cash) / 100 || 0 }))];
}
/** Reçu sur les ventes face au total déclaré, sur la même période. */
export const declaredGap = (closers: readonly CloserSales[], cash: number): { received: number; gap: number } => {
  const received = sum(closers.map((c) => c.collectedTtc));
  return { received, gap: (cents(received) - cents(cash)) / 100 };
};

/* ─── Par client, par ancienneté ───────────────────────────────────────── */

/** Le même grand livre, réduit à quelques pièces : les totaux d'une période s'y calculent comme sur l'ensemble. */
const partOf = (ledger: Ledger, views: InvoiceView[]): Ledger => ({ today: ledger.today, views, byId: new Map(views.map((v) => [v.invoice.id, v])), receipts: views.flatMap((v) => v.receipts) });

export interface ClientTotals {
  /** Sur la période. */
  invoicedHt: number; collectedHt: number; collectedTtc: number;
  /** À ce jour, TTC. */
  due: number; late: number; refund: number;
}
export const NO_TOTALS: ClientTotals = { invoicedHt: 0, collectedHt: 0, collectedTtc: 0, due: 0, late: 0, refund: 0 };
/** Totaux par client (clé : id du client). Un client sans aucune pièce n'y figure pas : lire `NO_TOTALS`. */
export function clientTotals(ledger: Ledger, r: Range): Map<string, ClientTotals> {
  const by = new Map<string, InvoiceView[]>();
  for (const v of ledger.views) { const l = by.get(v.invoice.client_id); if (l) l.push(v); else by.set(v.invoice.client_id, [v]); }
  return new Map([...by].map(([id, views]) => {
    const part = partOf(ledger, views), cash = collected(part, r), now = outstanding(part);
    return [id, { invoicedHt: invoiced(part, r).ht, collectedHt: cash.ht, collectedTtc: cash.ttc, due: now.due, late: now.late, refund: now.refund }];
  }));
}

/** Total de plusieurs clients : le pied de la liste. */
export function sumClientTotals(list: readonly ClientTotals[]): ClientTotals {
  const of = (k: keyof ClientTotals) => sum(list.map((t) => t[k]));
  return { invoicedHt: of("invoicedHt"), collectedHt: of("collectedHt"), collectedTtc: of("collectedTtc"), due: of("due"), late: of("late"), refund: of("refund") };
}

/** Reste à encaisser rangé par retard, du moins au plus ancien ; les cinq tranches sont toujours là. */
export const AGES = [
  { key: "a_venir", label: "Pas encore à échéance", max: 0 }, { key: "30", label: "1 à 30 jours de retard", max: 30 }, { key: "60", label: "31 à 60 jours", max: 60 },
  { key: "90", label: "61 à 90 jours", max: 90 }, { key: "plus", label: "Plus de 90 jours", max: Infinity },
] as const;
export function aging(ledger: Ledger): { key: (typeof AGES)[number]["key"]; label: string; due: number; views: InvoiceView[] }[] {
  const open = ledger.views.filter((v) => v.due > 0).sort((a, b) => b.lateDays - a.lateDays || a.invoice.due_date.localeCompare(b.invoice.due_date));
  return AGES.map(({ key, label, max }, i) => {
    const views = open.filter((v) => v.lateDays <= max && (i === 0 || v.lateDays > AGES[i - 1].max));
    return { key, label, views, due: sum(views.map((v) => v.due)) };
  });
}

/**
 * Échéances d'une vente facturée en plusieurs fois : `total` HT partagé au centime près, une part par mois à partir de
 * `first` (le 31 devient le dernier jour des mois plus courts).
 */
export function instalments(total: number, parts: number, first: string): { rank: number; amount: number; day: string }[] {
  return splitAmount(total, parts).map((amount, i) => ({ rank: i + 1, amount, day: addMonths(first, i) }));
}

/* ─── Saisie d'un paiement ─────────────────────────────────────────────── */

/**
 * Un paiement est-il normal sur cette facture ? `view` : la facture calculée SANS ce paiement (utile quand on le modifie).
 * `error` : refusé. `confirm` : possible, mais seulement après une confirmation explicite (trop-perçu, remboursement sans trop-perçu).
 * Une facture marquée payée à la main accepte des paiements sans question jusqu'à son total : ils la détaillent.
 */
export function paymentCheck(view: Pick<InvoiceView, "due" | "undetailed" | "refund" | "paid">, amount: number): { error: string | null; confirm: string | null } {
  const a = cents(amount), room = cents(view.due) + cents(view.undetailed), eur = (c: number) => fmt.eurCents(c / 100), none = { error: null, confirm: null };
  if (a === 0) return { ...none, error: "Saisis le montant reçu." };
  if (a > 0) {
    if (a <= room) return none;
    return { ...none, confirm: room > 0 ? `Il reste ${eur(room)} à recevoir sur cette facture : ce paiement dépasse de ${eur(a - room)}. Le trop-perçu sera à rembourser au client.` : `Cette facture est déjà soldée : ce paiement de ${eur(a)} serait un trop-perçu, à rembourser au client.` };
  }
  const paid = cents(view.paid), over = cents(view.refund);
  if (-a > paid) return { ...none, error: paid > 0 ? `Le client a payé ${eur(paid)} sur cette facture : tu ne peux pas lui rembourser plus.` : "Rien n'a été reçu sur cette facture : il n'y a rien à rembourser." };
  if (-a <= over) return none;
  return { ...none, confirm: over > 0 ? `Le trop-perçu est de ${eur(over)} : ce remboursement dépasse de ${eur(-a - over)}, qui seront de nouveau à encaisser.` : `Il n'y a pas de trop-perçu sur cette facture : ${eur(-a)} seront de nouveau à encaisser. Pour annuler tout ou partie de la facture, fais d'abord un avoir.` };
}

/**
 * Retirer ou baisser un paiement ne doit pas laisser plus de remboursé que de reçu. `view` : la facture calculée SANS ce
 * paiement ; `amount` : son nouveau montant (0 : il est retiré). Rend la raison du refus, ou null.
 */
export function overRefunded(view: Pick<InvoiceView, "paid">, amount = 0): string | null {
  const left = cents(view.paid) + cents(amount);
  return left >= 0 ? null : `Un remboursement au client est saisi sur cette facture : il dépasserait de ${fmt.eurCents(-left / 100)} ce qui a été reçu. Corrige ou retire d'abord ce remboursement.`;
}

/* ─── Saisie d'une dépense ─────────────────────────────────────────────── */

/** HT et TVA à partir du TTC payé (ce qu'on lit sur le relevé) et du taux : HT + TVA = TTC, toujours. */
export function fromTtc(ttc: number, pct: number): { ht: number; tva: number; ttc: number } {
  const T = cents(ttc), ht = share(T, 100, 100 + pct);
  return { ht: ht / 100, tva: (T - ht) / 100, ttc: T / 100 };
}
/** TVA et TTC à partir du HT et du taux. */
export function fromHt(ht: number, pct: number): { ht: number; tva: number; ttc: number } {
  const H = cents(ht), tva = share(H, pct, 100);
  return { ht: H / 100, tva: tva / 100, ttc: (H + tva) / 100 };
}

/** Le TTC est sûr (c'est ce qui a été payé) : corriger le HT donne la TVA, corriger la TVA donne le HT. */
export function fromTtcAnd(ttc: number, known: { ht: number } | { tva: number }): { ht: number; tva: number; ttc: number } {
  const T = cents(ttc), ht = "ht" in known ? cents(known.ht) : T - cents(known.tva);
  return { ht: ht / 100, tva: (T - ht) / 100, ttc: T / 100 };
}
/** Taux français qui explique cette TVA, au centime près ; null si aucun (plusieurs taux sur le même ticket, montant corrigé à la main). */
export function rateOf(ht: number, tva: number): number | null {
  const H = cents(ht), V = cents(tva);
  return V === 0 ? 0 : [20, 10, 5.5, 2.1].find((pct) => Math.abs(share(H, pct, 100) - V) <= 1) ?? null;
}

/* ─── À faire ──────────────────────────────────────────────────────────── */

/** Le mois d'un forfait est gardé dans l'identifiant de sa ligne : la facture de décembre émise en janvier reste celle de décembre. */
export const retainerLineId = (form: string, month: string): string => `${form}:forfait-${month}`;
const retainerMonth = (i: Pick<FinanceInvoice, "lines">): string | null => i.lines.map((l) => /:forfait-(\d{4}-\d{2})$/.exec(l.id)?.[1]).find(Boolean) ?? null;
/** Factures d'un client qui comptent pour ce mois, hors ventes signées : son forfait, et les factures libres datées du mois. */
export const monthInvoices = (clientId: string, invoices: readonly FinanceInvoice[], month: string): FinanceInvoice[] =>
  invoices.filter((i) => i.type === "facture" && i.client_id === clientId && i.status !== "annulee" && !i.prospect_id && (retainerMonth(i) ?? i.issue_date.slice(0, 7)) === month);
/**
 * Clients au forfait mensuel dont le forfait de ce mois n'est pas facturé. `month` : AAAA-MM. Une facture libre du mois d'au
 * moins le montant du forfait vaut forfait ; plus petite (frais, déplacement), elle est rendue dans `others`, à signaler.
 */
export function retainersToInvoice(clients: readonly FinanceClient[], invoices: readonly FinanceInvoice[], month: string): (FinanceClient & { others: FinanceInvoice[] })[] {
  return clients.filter((c) => c.status === "active" && c.retainer > 0 && c.created_at.slice(0, 7) <= month && (!c.contract_end || c.contract_end.slice(0, 7) >= month))
    .map((c) => ({ ...c, others: monthInvoices(c.id, invoices, month) }))
    .filter((c) => !c.others.some((i) => retainerMonth(i) === month || cents(amounts(i.lines).ht) >= cents(c.retainer)));
}
/** Total HT des forfaits mensuels de ces clients. */
export const retainersTotal = (clients: readonly Pick<FinanceClient, "retainer">[]): number => sum(clients.map((c) => c.retainer));
/** Brouillons dont la date prévue est arrivée (échéances d'une vente, forfaits préparés). */
export const draftsToIssue = (ledger: Ledger): InvoiceView[] => ledger.views.filter((v) => v.invoice.type === "facture" && v.invoice.status === "brouillon" && v.ttc > 0 && v.invoice.issue_date <= ledger.today).sort((a, b) => a.invoice.issue_date.localeCompare(b.invoice.issue_date));
/** Combien de lignes, et leur total au centime : « 3 brouillons à émettre, 4 200,00 € ». */
export const tally = <T,>(rows: readonly T[], amount: (row: T) => number): { count: number; amount: number } => ({ count: rows.length, amount: sum(rows.map(amount)) });

/** Forfait d'un mois : la facture proposée est datée d'aujourd'hui pour le mois en cours, sinon du 1er (mois à venir) ou du dernier jour (mois passé). */
export function retainerDay(month: string, today: string): string {
  const p = period(month);
  return !p || p.kind !== "mois" || today.startsWith(month) ? today : p.from > today ? p.from : p.to;
}

const STEP: Record<Exclude<Recurrence, "aucune">, number> = { mensuelle: 1, trimestrielle: 3, annuelle: 12 };
/** Dépenses régulières dont la prochaine occurrence est arrivée et n'est pas encore saisie. */
export function recurringDue(expenses: readonly Expense[], today: string): { last: Expense; next: string }[] {
  const latest = new Map<string, Expense>();
  for (const e of expenses) {
    const key = `${e.supplier.trim().toLowerCase()}|${(e.label ?? "").trim().toLowerCase()}`, seen = latest.get(key);
    if (!seen || e.expense_date > seen.expense_date || (e.expense_date === seen.expense_date && e.created_at > seen.created_at)) latest.set(key, e);
  }
  return [...latest.values()].flatMap((last) => {
    if (last.recurrence === "aucune") return [];
    const next = addMonths(last.expense_date, STEP[last.recurrence]);
    return next <= today ? [{ last, next }] : [];
  }).sort((a, b) => a.next.localeCompare(b.next));
}

/* ─── Exports ──────────────────────────────────────────────────────────── */

/** CSV pour Excel en français : « ; », virgule décimale, accents lisibles, aucune cellule ne peut lancer une formule. */
export function csv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const cell = (v: string | number | null | undefined): string => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
    const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}
