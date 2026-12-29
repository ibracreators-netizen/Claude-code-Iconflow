import { INVOICE_TYPE } from "@/lib/data/types";
import { buildLedger, dayOf, INVOICE_STATE, QUOTE_STATE, quoteState, type Ledger } from "@/lib/finance/calc";
import { displayNumber } from "@/lib/finance/rules";
import type { FinanceStore } from "@/lib/finance/store";
import { categoryLabel, saleName } from "@/lib/finance/types";
import type { ModuleKey } from "@/lib/permissions";
import { fmt } from "@/lib/utils";
import { readAmount } from "./amount";

/**
 * Recherche dans Finance : factures et devis, clients, ventes signées, dépenses. Chaque famille demande le droit de sa page.
 * Une lecture qui échoue se dit (`failed`) : elle ne passe jamais pour « aucun résultat ».
 */
export interface FinanceHit { id: string; href: string; title: string; sub: string; meta?: string }
export interface FinanceSection { key: "factures" | "clients" | "ventes" | "depenses"; title: string; hits: FinanceHit[]; total: number; failed?: boolean }
type Source = Pick<FinanceStore, "invoices" | "payments" | "clients" | "sales" | "expenses">;

export const MAX_HITS = 8;
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const day = (d: string) => fmt.date(d, { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
const join = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" · ");

/** Un montant cherchable. `label` : dit à côté du résultat quand c'est lui qu'on a trouvé et qu'il n'est pas déjà affiché (« HT », « reste dû »). */
interface Money { value: number | null; label?: string }
/** Une ligne cherchable : `text` et `amounts` sont ce qu'on fouille, `at` range les plus récentes d'abord. */
interface Line extends FinanceHit { text: string; amounts?: Money[]; at: string }

/** « 1 200 », « 1 200,50 € » : les espaces d'un montant ne séparent pas deux mots. */
const GROUPED = /(?<![\p{L}\d.,-])\d{1,3}(?:\s\d{3})+(?![\d])/gu;
/** Les mots cherchés ; ceux qui se lisent comme un montant gardent sa valeur, et savent si les centimes ont été tapés. */
function wordsOf(q: string): { word: string; amount: number | null; exact: boolean }[] {
  return norm(q).replace(GROUPED, (m) => m.replace(/\s/g, "")).replace(/€/g, " ").split(/\s+/).filter(Boolean)
    .map((word) => { const n = readAmount(word); return { word, amount: n === null ? null : Math.abs(n), exact: /[.,]\d/.test(word) }; });
}
/** « 1200 » trouve 1 200,00 et 1 200,50 ; « 1200,00 » ne trouve que 1 200,00. Le signe ne compte pas (un avoir se cherche par son montant). */
const sameAmount = (value: number, amount: number, exact: boolean): boolean => (exact ? Math.round(Math.abs(value) * 100) === Math.round(amount * 100) : Math.trunc(Math.abs(value) + 1e-9) === amount);
/** La ligne répond-elle à tous les mots ? Rend aussi le montant trouvé qui n'est pas affiché. */
function match(l: Line, words: ReturnType<typeof wordsOf>): { note: string | null } | null {
  const hay = norm(l.text);
  let note: string | null = null;
  for (const w of words) {
    const hit = w.amount === null ? undefined : l.amounts?.find((a) => a.value !== null && sameAmount(a.value, w.amount!, w.exact));
    if (!hit && !hay.includes(w.word)) return null;
    if (hit?.label) note = `${fmt.eurCents(hit.value)} ${hit.label}`;
  }
  return { note };
}

/** Où en est une pièce, avec les mots de son type, comme sur les pages : une facture se paie, un devis s'accepte, un avoir s'émet. */
function stateOf({ invoice, state }: Ledger["views"][number], ledger: Ledger): string {
  if (invoice.type === "devis") return QUOTE_STATE[quoteState(invoice, ledger.views.map((v) => v.invoice), ledger.today)];
  if (invoice.type === "avoir" && state !== "brouillon") return state === "annulee" ? "Annulé" : state === "payee" ? "Réglé" : "Émis";
  return INVOICE_STATE[state];
}

export async function searchFinance(store: Source, q: string, can: (m: ModuleKey) => boolean): Promise<FinanceSection[]> {
  const words = wordsOf(q);
  const section = async (key: FinanceSection["key"], title: string, read: () => Promise<Line[]>): Promise<FinanceSection> => {
    try {
      const found = words.length ? (await read()).flatMap((l) => { const m = match(l, words); return m ? [{ l, note: m.note }] : []; }).sort((a, b) => b.l.at.localeCompare(a.l.at)) : [];
      return { key, title, total: found.length, hits: found.slice(0, MAX_HITS).map(({ l, note }) => ({ id: l.id, href: l.href, title: l.title, sub: join(note, l.sub), meta: l.meta })) };
    } catch { return { key, title, hits: [], total: 0, failed: true }; }
  };
  const jobs: Array<Promise<FinanceSection>> = [];
  if (can("finance_factures")) jobs.push(section("factures", "Factures et devis", async () => {
    // Les paiements en plus des pièces : « En retard » ou « Payée en partie » se calculent, le statut enregistré ne le dit pas.
    const [invoices, payments, clients] = await Promise.all([store.invoices(), store.payments(), store.clients()]);
    const name = new Map(clients.map((c) => [c.id, c.name])), ledger = buildLedger(invoices, payments, dayOf(new Date()));
    return ledger.views.map((v) => {
      const i = v.invoice, client = name.get(i.client_id) ?? "Client supprimé", number = displayNumber(i), state = stateOf(v, ledger);
      return { id: i.id, href: `/finance/factures/${i.id}`, title: `${number} · ${client}`, sub: join(INVOICE_TYPE[i.type], state === number ? null : state, day(i.issue_date)), meta: fmt.eurCents(i.type === "avoir" ? -v.ttc : v.ttc),
        text: [number, client, INVOICE_TYPE[i.type], state, i.notes, ...i.lines.map((l) => l.label)].join(" "),
        amounts: [{ value: v.ttc }, { value: v.ht, label: "HT" }, ...(v.due > 0 && v.due !== v.ttc ? [{ value: v.due, label: "reste dû" }] : [])], at: i.issue_date };
    });
  }));
  if (can("finance_clients")) jobs.push(section("clients", "Clients", async () => (await store.clients())
    .map((c) => ({ id: c.id, href: `/finance/clients/${c.id}`, title: c.name, sub: c.contact_email ?? "", text: `${c.name} ${c.contact_email ?? ""}`, at: c.created_at }))));
  if (can("finance_ventes")) jobs.push(section("ventes", "Ventes signées", async () => (await store.sales())
    .map((s) => ({ id: s.prospect_id, href: `/finance/ventes/${s.prospect_id}`, title: saleName(s), sub: join(`Signée le ${day(s.signed_at)}`, s.closer_name), meta: s.amount_ht === null ? "à compléter" : `${fmt.eurCents(s.amount_ht)} HT`,
      text: [s.company, s.contact_name, s.client_name, s.email, s.closer_name].join(" "), amounts: [{ value: s.amount_ht }], at: s.signed_at }))));
  if (can("finance_depenses")) jobs.push(section("depenses", "Dépenses", async () => (await store.expenses())
    .map((e) => ({ id: e.id, href: `/finance/depenses/${e.id}`, title: e.supplier, sub: join(e.label, categoryLabel(e.category), day(e.expense_date)), meta: fmt.eurCents(e.amount_ttc),
      text: [e.supplier, e.label, categoryLabel(e.category), e.note, e.receipt_name].join(" "), amounts: [{ value: e.amount_ttc }, { value: e.amount_ht, label: "HT" }], at: e.expense_date }))));
  return Promise.all(jobs);
}
