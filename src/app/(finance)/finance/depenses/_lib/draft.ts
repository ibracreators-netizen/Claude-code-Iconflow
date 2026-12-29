import { fromTtc, fromTtcAnd, rateOf } from "@/lib/finance/calc";
import type { Expense, ExpenseCategory, PaymentMethod, Recurrence } from "@/lib/finance/types";
import { amountText, rateText, readAmount, readRate, UNREADABLE } from "../../_lib/amount";
import { plain } from "../../_lib/params";

/** Ce qu'on saisit d'ordinaire pour un fournisseur : proposé dès qu'on le choisit. */
export interface Habit { supplier: string; category: ExpenseCategory; rate: string | null; reverse: boolean; method: PaymentMethod | "" }
const same = (a: string, b: string): boolean => plain(a).trim() === plain(b).trim();
export const habitOf = (habits: readonly Habit[], supplier: string): Habit | null => (supplier.trim() ? habits.find((h) => same(h.supplier, supplier)) ?? null : null);

/** Un fournisseur par ligne, le plus récent d'abord : sa catégorie la plus fréquente, et le taux et le moyen de paiement de son dernier achat. */
export function habitsOf(expenses: readonly Expense[]): Habit[] {
  const by = new Map<string, Expense[]>();
  for (const e of [...expenses].sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at))) {
    const key = plain(e.supplier).trim(), list = by.get(key);
    if (list) list.push(e); else by.set(key, [e]);
  }
  return [...by.values()].slice(0, 300).map((list) => {
    const last = list[0], count = new Map<ExpenseCategory, number>();
    for (const e of list) count.set(e.category, (count.get(e.category) ?? 0) + 1);
    const rate = last.reverse_charge ? 0 : rateOf(last.amount_ht, last.vat_amount);
    return { supplier: last.supplier, category: [...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0], rate: rate === null ? null : rateText(rate), reverse: last.reverse_charge, method: list.find((e) => e.method)?.method ?? "" };
  });
}

/** Le formulaire d'une dépense, en texte. `known` : HT ou TVA corrigé à la main ; le TTC, lui, ne bouge jamais tout seul. */
export interface ExpenseDraft {
  kind: "achat" | "avoir"; supplier: string; ttc: string; rate: string; known: { field: "ht" | "tva"; text: string } | null; reverse: boolean;
  day: string; category: ExpenseCategory | ""; status: "payee" | "a_payer"; paidOn: string | null; due: string; method: PaymentMethod | "";
  label: string; recurrence: Recurrence; client: string | null; note: string;
}
export const emptyDraft = (today: string, rate: number): ExpenseDraft => ({ kind: "achat", supplier: "", ttc: "", rate: rateText(rate), known: null, reverse: false, day: today, category: "", status: "payee", paidOn: null, due: "", method: "", label: "", recurrence: "aucune", client: null, note: "" });
export function draftOf(e: Expense): ExpenseDraft {
  const rate = e.reverse_charge ? 0 : rateOf(e.amount_ht, e.vat_amount), tva = Math.abs(e.vat_amount);
  // Le taux suffit s'il redonne la même TVA, au centime ; sinon on garde celle qui a été saisie.
  const known = rate !== null && fromTtc(Math.abs(e.amount_ttc), rate).tva === tva ? null : { field: "tva" as const, text: amountText(tva) };
  // Un avoir du fournisseur se saisit en positif : c'est le type « Avoir » qui porte le signe.
  return {
    kind: e.amount_ttc < 0 ? "avoir" : "achat", supplier: e.supplier, ttc: amountText(Math.abs(e.amount_ttc)), rate: rate === null ? "" : rateText(rate), known, reverse: e.reverse_charge,
    day: e.expense_date, category: e.category, status: e.status, paidOn: e.paid_on, due: e.due_date ?? "", method: e.method ?? "", label: e.label ?? "", recurrence: e.recurrence, client: e.client_id, note: e.note ?? "",
  };
}

/** HT et TVA tirés de la saisie, en positif ; null tant qu'elle n'est pas lisible. */
export function splitOf(d: Pick<ExpenseDraft, "ttc" | "rate" | "known" | "reverse">): { ht: number; tva: number; ttc: number } | null {
  const ttc = readAmount(d.ttc); if (ttc === null) return null;
  if (d.reverse) return fromTtcAnd(Math.abs(ttc), { tva: 0 });
  if (d.known) { const n = readAmount(d.known.text); return n === null ? null : fromTtcAnd(Math.abs(ttc), d.known.field === "ht" ? { ht: Math.abs(n) } : { tva: Math.abs(n) }); }
  const rate = readRate(d.rate);
  return rate === null ? null : fromTtc(Math.abs(ttc), rate);
}
/** Le paiement suit la date de la dépense tant qu'on ne choisit pas un autre jour, sans jamais tomber après aujourd'hui. */
export const paidDay = (d: Pick<ExpenseDraft, "paidOn" | "day">, today: string): string => d.paidOn ?? (d.day && d.day < today ? d.day : today);

/** Les champs à envoyer, ou la première chose à corriger. */
export function valuesOf(d: ExpenseDraft, today: string) {
  if (!d.supplier.trim()) return { error: "Indique le fournisseur." };
  if (!d.ttc.trim()) return { error: "Saisis le montant TTC." };
  if (readAmount(d.ttc) === null) return { error: UNREADABLE };
  const split = splitOf(d);
  if (!split) return { error: d.known ? UNREADABLE : "Choisis le taux de TVA." };
  if (split.ht < 0 || split.tva < 0) return { error: "Le HT et la TVA ne peuvent pas dépasser le montant TTC." };
  if (!d.category) return { error: "Choisis une catégorie." };
  const s = d.kind === "avoir" ? -1 : 1, paid = d.status === "payee";
  return {
    values: {
      supplier: d.supplier, label: d.label, category: d.category, expense_date: d.day, due_date: d.due || null, amount_ht: s * split.ht || 0, vat_amount: s * split.tva || 0, reverse_charge: d.reverse,
      status: d.status, paid_on: paid ? paidDay(d, today) : null, method: d.method || null, recurrence: d.recurrence, client_id: d.client, note: d.note,
    },
  };
}
