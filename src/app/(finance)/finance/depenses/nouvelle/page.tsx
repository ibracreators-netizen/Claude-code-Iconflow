import type { Metadata } from "next";
import { BackLink } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { DEFAULT_PREFS } from "@/lib/finance/types";
import { requireFinance } from "@/lib/finance/session";
import { loadFinance } from "../../_lib/load";
import { NewExpenseForm } from "../_components/expense-forms";
import { habitsOf } from "../_lib/draft";

export const metadata: Metadata = { title: "Ajouter une dépense" };
export default async function NewExpensePage() {
  const store = await requireFinance("finance_depenses");
  // Les fournisseurs, les clients et le taux proposés sont une aide : s'ils ne se lisent pas, la saisie reste possible.
  const { today, expenses, clients, settings } = await loadFinance(store, { expenses: true, clients: true, settings: true });
  const prefs = settings.ok ? settings.data.prefs : DEFAULT_PREFS;
  return (
    <>
      <BackLink href="/finance/depenses" label="Dépenses" title="Revenir aux dépenses" />
      <PageHeader title="Ajouter une dépense" />
      <NewExpenseForm today={today} rate={20} habits={expenses.ok ? habitsOf(expenses.data) : []} clients={clients.ok ? clients.data.map(({ id, name, contact_email }) => ({ id, name, contact_email })) : []} exempt={prefs.vat_exempt} outside={prefs.outside} />
    </>
  );
}
