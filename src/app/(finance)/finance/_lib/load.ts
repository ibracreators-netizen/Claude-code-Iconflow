import "server-only";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { StoreError } from "@/lib/data/store";
import { canRead } from "@/lib/finance/access";
import { bankSummary, suggest } from "@/lib/finance/bank";
import { bankConfigured, syncBank } from "@/lib/finance/bank-server";
import type { Bank, BankSummary, Movement, Suggestion } from "@/lib/finance/bank-types";
import { buildLedger, dayOf, type Ledger } from "@/lib/finance/calc";
import { FINANCE_ERRORS, financeError } from "@/lib/finance/errors";
import type { FinanceStore } from "@/lib/finance/store";
import type { ClientBilling, Expense, FinanceClient, FinanceSettings, Sale } from "@/lib/finance/types";
import { bankExample, exampleSuggestion } from "./bank-exemple";
import type { Part } from "./part";

/** Le compte bancaire relié. `shown` : il y a de quoi en parler (clé en place, ou virements déjà lus) ; sinon les pages n'en disent rien. */
export interface BankView {
  /** null : la base attend sa mise à jour (0032), ou le compte n'a pas le droit de lire la banque. */
  bank: Bank | null; summary: BankSummary | null;
  /** Les deux variables sont posées chez l'hébergeur. */
  configured: boolean; shown: boolean;
}

/** Ce qu'une page peut demander. `pieces` : factures, devis, avoirs et paiements, déjà calculés (buildLedger). */
export interface FinanceParts {
  pieces: Ledger;
  sales: Sale[];
  expenses: Expense[];
  clients: FinanceClient[];
  settings: FinanceSettings;
  billing: ClientBilling[];
  members: { id: string; display_name: string }[];
  bank: BankView;
}

/** Aujourd'hui à Paris, le même pour toute la page : un calcul fait à minuit ne mélange pas deux jours. */
export const parisToday = cache((): string => dayOf(new Date()));

async function read<T>(allowed: boolean, run: () => Promise<T>): Promise<Part<T>> {
  if (!allowed) return { ok: false, forbidden: true, message: FINANCE_ERRORS.forbidden_module };
  try { return { ok: true, data: await run() }; }
  catch (e) {
    unstable_rethrow(e); // une redirection de Next.js n'est pas une panne
    const shown = financeError(e);
    if (shown !== e || e instanceof StoreError) return { ok: false, forbidden: false, message: (shown as Error).message };
    console.error("[finance] lecture impossible", e);
    return { ok: false, forbidden: false, message: "Ces données n'ont pas pu être lues. Réessaie dans un instant." };
  }
}

/** Une lecture par partie et par requête : le cadre, la page et ses blocs peuvent demander la même chose sans relire la base. */
const READ: { [K in keyof FinanceParts]: (store: FinanceStore) => Promise<Part<FinanceParts[K]>> } = {
  pieces: cache((s: FinanceStore) => read(canRead(s.session.profile, "factures") && canRead(s.session.profile, "paiements"), async () => {
    const [invoices, payments] = await Promise.all([s.invoices(), s.payments()]);
    return buildLedger(invoices, payments, parisToday());
  })),
  sales: cache((s: FinanceStore) => read(canRead(s.session.profile, "ventes"), () => s.sales())),
  expenses: cache((s: FinanceStore) => read(canRead(s.session.profile, "depenses"), () => s.expenses())),
  clients: cache((s: FinanceStore) => read(true, () => s.clients())),
  settings: cache((s: FinanceStore) => read(true, () => s.settings())),
  billing: cache((s: FinanceStore) => read(canRead(s.session.profile, "coordonnees"), () => s.billing())),
  members: cache((s: FinanceStore) => read(true, () => s.members())),
  bank: cache((s: FinanceStore) => read(true, async () => {
    const bank = await s.bank();
    // PROVISOIRE (exemple) : à retirer avec _lib/bank-exemple.ts.
    if (s.session.demo && !bank) { const x = await bankExample(parisToday()); return { ...x, shown: !!x.bank && (x.configured || x.bank.movements.length > 0) }; }
    const configured = s.session.demo || bankConfigured(); // la démo montre une banque reliée
    return { bank, configured, summary: bank && bankSummary(bank, parisToday()), shown: !!bank && (configured || bank.movements.length > 0 || bank.balances.length > 0) };
  })),
};

/** Une page qui montre la banque la relit en arrière-plan, après avoir répondu (syncBank ne fait rien si le dernier relevé est récent). */
export function wakeBank(store: FinanceStore): void {
  if (!store.session.demo && bankConfigured()) after(async () => { await syncBank(); });
}
/** Ce que l'application propose pour chaque virement. */
export function proposer(store: FinanceStore, bank: Bank, ledger: Ledger, who: { settings: Part<FinanceSettings>; members: Part<{ id: string; display_name: string }[]>; clients: Part<FinanceClient[]>; billing: Part<ClientBilling[]> }): (m: Movement) => Suggestion {
  if (store.session.demo && bank.movements.some((m) => m.id.startsWith("ex-"))) return exampleSuggestion; // PROVISOIRE (exemple)
  const names = new Map(who.clients.ok ? who.clients.data.map((c) => [c.id, c.name]) : []), legal = new Map(who.billing.ok ? who.billing.data.map((b) => [b.client_id, b.legal_name]) : []);
  const owners = [who.settings.ok ? who.settings.data.issuer.legal_name : "", ...(who.members.ok ? who.members.data.map((m) => m.display_name) : [])].filter((n) => n.trim());
  const input = { bank, ledger, today: ledger.today, owners, clientName: (id: string) => names.get(id) ?? null, legalName: (id: string) => legal.get(id) ?? null };
  return (m) => suggest(m, input);
}

/**
 * Lit en parallèle ce dont une page a besoin, avec le magasin rendu par requireFinance() :
 *   const store = await requireFinance("finance_accueil");
 *   const { today, pieces, expenses } = await loadFinance(store, { pieces: true, expenses: true });
 * Chaque partie se juge seule : { ok: true, data }, ou { ok: false, message, forbidden }. Une panne n'empêche pas le reste de
 * s'afficher ; une partie interdite au compte n'est pas lue (`forbidden` : la page cache le bloc).
 */
export async function loadFinance<K extends keyof FinanceParts>(store: FinanceStore, want: Record<K, true>): Promise<{ today: string } & { [P in K]: Part<FinanceParts[P]> }> {
  const keys = Object.keys(want) as K[], parts = await Promise.all(keys.map((k) => READ[k](store)));
  return { today: parisToday(), ...Object.fromEntries(keys.map((k, i) => [k, parts[i]])) } as { today: string } & { [P in K]: Part<FinanceParts[P]> };
}
