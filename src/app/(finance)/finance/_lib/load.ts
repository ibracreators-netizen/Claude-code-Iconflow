import "server-only";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { StoreError } from "@/lib/data/store";
import { canRead } from "@/lib/finance/access";
import { buildLedger, dayOf, type Ledger } from "@/lib/finance/calc";
import { FINANCE_ERRORS, financeError } from "@/lib/finance/errors";
import type { FinanceStore } from "@/lib/finance/store";
import type { ClientBilling, Expense, FinanceClient, FinanceSettings, Sale } from "@/lib/finance/types";
import type { Part } from "./part";

/** Ce qu'une page peut demander. `pieces` : factures, devis, avoirs et paiements, déjà calculés (buildLedger). */
export interface FinanceParts {
  pieces: Ledger;
  sales: Sale[];
  expenses: Expense[];
  clients: FinanceClient[];
  settings: FinanceSettings;
  billing: ClientBilling[];
  members: { id: string; display_name: string }[];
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
};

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
