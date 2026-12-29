import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MkHeaderTitle } from "@/components/marketing/chrome";
import { BackLink, Panel } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { recurringDue } from "@/lib/finance/calc";
import { requireFinance } from "@/lib/finance/session";
import { categoryLabel, PAYMENT_METHODS, RECURRENCES } from "@/lib/finance/types";
import { canAccess } from "@/lib/permissions";
import { dateFr, euros, NONE } from "../../_lib/format";
import { loadFinance } from "../../_lib/load";
import { ReadError } from "../../_components/read-error";
import { expenseState, StatePill } from "../../_components/state-pill";
import { DeleteExpense, PayExpense, RepeatExpense } from "../_components/buttons";
import { EditExpense } from "../_components/expense-forms";
import { ReceiptPanel } from "../_components/receipt";
import { habitsOf } from "../_lib/draft";

export const metadata: Metadata = { title: "Dépense" };
export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const store = await requireFinance("finance_depenses"), { id } = await params, back = <BackLink href="/finance/depenses" label="Dépenses" title="Revenir aux dépenses" />;
  const { today, expenses, clients, settings } = await loadFinance(store, { expenses: true, clients: true, settings: true });
  if (!expenses.ok) return <>{back}<PageHeader title="Dépense" /><ReadError message={expenses.message} /></>;
  const e = expenses.data.find((x) => x.id === id);
  if (!e) notFound();
  const client = e.client_id && clients.ok ? clients.data.find((c) => c.id === e.client_id) : null, due = recurringDue(expenses.data, today).find((r) => r.last.id === e.id), credit = e.amount_ttc < 0;
  const rows: [string, React.ReactNode][] = [
    ["Date", dateFr(e.expense_date)], ["Catégorie", categoryLabel(e.category)],
    e.status === "payee" ? ["Payée le", dateFr(e.paid_on)] : ["À payer avant le", dateFr(e.due_date)],
    ["Moyen de paiement", e.method ? PAYMENT_METHODS[e.method] : NONE], ["Objet", e.label ?? NONE], ["Revient", RECURRENCES[e.recurrence] ?? NONE],
    ["Client", e.client_id ? client ? canAccess(store.session.profile, "finance_clients") ? <Link href={`/finance/clients/${client.id}`} className="text-accent-2 underline-offset-4 hover:underline">{client.name}</Link> : client.name : clients.ok ? NONE : "Lecture impossible" : NONE],
  ];
  return (
    <>
      <MkHeaderTitle title={credit ? "Avoir fournisseur" : "Dépense"} />
      {back}
      <PageHeader className="mk-keep-title" title={<span className="[overflow-wrap:anywhere]">{e.supplier}</span>} actions={<>
        {e.status === "a_payer" ? <PayExpense primary expense={{ id: e.id, method: e.method }} what={`${e.supplier} · ${euros(e.amount_ttc)}`} today={today} /> : null}
        <EditExpense expense={e} today={today} habits={habitsOf(expenses.data)} clients={clients.ok ? clients.data.map(({ id, name, contact_email }) => ({ id, name, contact_email })) : []} exempt={settings.ok && settings.data.prefs.vat_exempt} outside={settings.ok && settings.data.prefs.outside} />
        <DeleteExpense id={e.id} receipt={!!e.receipt_path} />
      </>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-5">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div><p className="text-[14px] font-medium text-mk-sub">{credit ? "Montant rendu TTC" : "Montant TTC"}</p><p className="mt-0.5 text-[28px] font-semibold leading-9 text-mk-strong tabular-nums">{euros(e.amount_ttc)}</p></div>
            <StatePill state={expenseState(e, today)} />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-[10px] bg-mk-chip px-4 py-3 text-[14px]">
            <div><dt className="text-mk-sub">HT</dt><dd className="mt-0.5 text-[16px] font-semibold text-mk-strong tabular-nums">{euros(e.amount_ht)}</dd></div>
            <div><dt className="text-mk-sub">TVA</dt><dd className="mt-0.5 text-[16px] font-semibold text-mk-strong tabular-nums">{euros(e.vat_amount)}</dd></div>
          </dl>
          {e.reverse_charge ? <p className="mt-3 text-[14px] leading-relaxed text-mk-text">Achat à l&apos;étranger facturé sans TVA (autoliquidation) : {settings.ok && settings.data.prefs.vat_exempt ? "même en franchise, cette TVA peut être à déclarer, demande à ton comptable." : "tu déclares la TVA toi-même et tu la récupères en même temps, elle ne te coûte rien."}</p> : null}
          <dl className="mt-4 divide-y divide-mk-line border-t border-mk-line">
            {rows.map(([label, value]) => <div key={label} className="flex min-h-12 items-center justify-between gap-6 py-2.5 text-[15px] lg:min-h-11 lg:text-[14px]"><dt className="shrink-0 text-mk-sub">{label}</dt><dd className="min-w-0 text-right font-medium text-mk-strong [overflow-wrap:anywhere]">{value}</dd></div>)}
          </dl>
          {e.note ? <div className="border-t border-mk-line pt-3 text-[15px] lg:text-[14px]"><p className="text-mk-sub">Note</p><p className="mt-1 whitespace-pre-line text-mk-strong [overflow-wrap:anywhere]">{e.note}</p></div> : null}
        </Panel>
        <div className="space-y-4 lg:space-y-5">
          {due ? <Panel title="À ressaisir" description={`Elle revient le ${dateFr(due.next)}.`}><RepeatExpense id={e.id} day={due.next} /></Panel> : null}
          <ReceiptPanel expense={e} />
        </div>
      </div>
    </>
  );
}
