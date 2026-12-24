import { amounts } from "@/lib/data/money";
import { INVOICE_STATUS, INVOICE_TYPE } from "@/lib/data/types";
import { displayNumber } from "@/lib/finance/rules";
import type { FinanceStore } from "@/lib/finance/store";
import { categoryLabel, saleName } from "@/lib/finance/types";
import type { ModuleKey } from "@/lib/permissions";
import { fmt } from "@/lib/utils";

/**
 * Recherche dans Finance : factures et devis, clients, ventes signées, dépenses. Chaque famille demande le droit de sa page.
 * Une lecture qui échoue se dit (`failed`) : elle ne passe jamais pour « aucun résultat ».
 */
export interface FinanceHit { id: string; href: string; title: string; sub: string; meta?: string }
export interface FinanceSection { key: "factures" | "clients" | "ventes" | "depenses"; title: string; hits: FinanceHit[]; total: number; failed?: boolean }
type Source = Pick<FinanceStore, "invoices" | "clients" | "sales" | "expenses">;

export const MAX_HITS = 8;
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const day = (d: string) => fmt.date(d, { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
const join = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" · ");

/** Une ligne cherchable : `text` est ce qu'on fouille, `at` range les plus récentes d'abord. */
interface Line extends FinanceHit { text: string; at: string }

export async function searchFinance(store: Source, q: string, can: (m: ModuleKey) => boolean): Promise<FinanceSection[]> {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const section = async (key: FinanceSection["key"], title: string, read: () => Promise<Line[]>): Promise<FinanceSection> => {
    try {
      const found = (await read()).filter((l) => { const hay = norm(l.text); return words.every((w) => hay.includes(w)); }).sort((a, b) => b.at.localeCompare(a.at));
      return { key, title, total: found.length, hits: found.slice(0, MAX_HITS).map(({ id, href, title: t, sub, meta }) => ({ id, href, title: t, sub, meta })) };
    } catch { return { key, title, hits: [], total: 0, failed: true }; }
  };
  const jobs: Array<Promise<FinanceSection>> = [];
  if (can("finance_factures")) jobs.push(section("factures", "Factures et devis", async () => {
    const [invoices, clients] = await Promise.all([store.invoices(), store.clients()]);
    const name = new Map(clients.map((c) => [c.id, c.name]));
    return invoices.map((i) => {
      const client = name.get(i.client_id) ?? "Client supprimé", number = displayNumber(i);
      return { id: i.id, href: `/finance/factures/${i.id}`, title: `${number} · ${client}`, sub: join(INVOICE_TYPE[i.type], INVOICE_STATUS[i.status], day(i.issue_date)), meta: fmt.eurCents(amounts(i.lines).ttc),
        text: [number, client, INVOICE_TYPE[i.type], INVOICE_STATUS[i.status], i.notes, ...i.lines.map((l) => l.label)].join(" "), at: i.issue_date };
    });
  }));
  if (can("finance_clients")) jobs.push(section("clients", "Clients", async () => (await store.clients())
    .map((c) => ({ id: c.id, href: `/finance/clients/${c.id}`, title: c.name, sub: c.contact_email ?? "", text: `${c.name} ${c.contact_email ?? ""}`, at: c.created_at }))));
  if (can("finance_ventes")) jobs.push(section("ventes", "Ventes signées", async () => (await store.sales())
    .map((s) => ({ id: s.prospect_id, href: `/finance/ventes/${s.prospect_id}`, title: saleName(s), sub: join(`Signée le ${day(s.signed_at)}`, s.closer_name), meta: s.amount_ht === null ? "à compléter" : `${fmt.eurCents(s.amount_ht)} HT`,
      text: [s.company, s.contact_name, s.client_name, s.email, s.closer_name].join(" "), at: s.signed_at }))));
  if (can("finance_depenses")) jobs.push(section("depenses", "Dépenses", async () => (await store.expenses())
    .map((e) => ({ id: e.id, href: `/finance/depenses/${e.id}`, title: e.supplier, sub: join(e.label, categoryLabel(e.category), day(e.expense_date)), meta: fmt.eurCents(e.amount_ttc),
      text: [e.supplier, e.label, categoryLabel(e.category), e.note, e.receipt_name].join(" "), at: e.expense_date }))));
  return Promise.all(jobs);
}
