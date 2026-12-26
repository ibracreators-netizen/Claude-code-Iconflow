import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Repeat, Wallet } from "lucide-react";
import { MkFab } from "@/components/marketing/chrome";
import { BTN, Panel, Pill } from "@/components/marketing/kit";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/misc";
import { ALWAYS, expensesDue, recurringDue, shiftPeriod, spent } from "@/lib/finance/calc";
import { requireFinance } from "@/lib/finance/session";
import { categoryLabel, EXPENSE_CATEGORIES, type Expense, type ExpenseCategory } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { dateFr, euros, plural } from "../_lib/format";
import { loadFinance } from "../_lib/load";
import { choice, inPeriod, matches, param, posed, readPeriodOrAll, readShown, sinceName, type Params } from "../_lib/params";
import { figure, problem, together } from "../_lib/part";
import { ChipFilter, FilterBar, SearchFilter, SelectFilter } from "../_components/filters";
import { DataList } from "../_components/list";
import { PeriodNav } from "../_components/period-nav";
import { StatCard, StatGrid } from "../_components/stat";
import { expenseState, StatePill } from "../_components/state-pill";
import { PayExpense, RepeatExpense } from "./_components/buttons";
import { ViewReceipt } from "./_components/receipt";

export const metadata: Metadata = { title: "Dépenses" };
const STATES = ["a_payer", "payee", "sans_justificatif"] as const;
const CATEGORIES = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[];
const isIn = (e: Expense, etat: (typeof STATES)[number]) => (etat === "sans_justificatif" ? !e.receipt_path : e.status === etat);

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_depenses"), params = await searchParams;
  const { today, expenses, clients, settings } = await loadFinance(store, { expenses: true, clients: true, settings: true });
  const p = readPeriodOrAll(params, today, "mois"), etat = choice(params, "etat", STATES), category = choice(params, "categorie", CATEGORIES), q = param(params, "q");
  const list = expenses.ok ? expenses.data : [], names = new Map(clients.ok ? clients.data.map((c) => [c.id, c.name]) : []), books = together(expenses, settings), exempt = settings.ok && settings.data.prefs.vat_exempt;
  const inTime = list.filter((e) => inPeriod(e.expense_date, p));
  const found = inTime.filter((e) => (!category || categoryKey(e) === category) && matches(q, e.supplier, e.label, categoryLabel(e.category), e.note, e.client_id ? names.get(e.client_id) : null, euros(e.amount_ttc), euros(e.amount_ht)));
  // Les plus récentes d'abord ; ce qui reste à payer se lit par échéance, la plus proche en tête.
  const rows = found.filter((e) => !etat || isIn(e, etat)).sort((a, b) => (etat === "a_payer" ? (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") : 0) || b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
  const total = settings.ok ? spent(rows, ALWAYS, settings.data.prefs) : null, due = recurringDue(list, today), missing = inTime.filter((e) => !e.receipt_path).length, before = p ? shiftPeriod(p, -1) : null;
  const add = <Link href="/finance/depenses/nouvelle" className={cn(buttonVariants(), BTN, "hidden lg:inline-flex")}><Plus aria-hidden />Ajouter une dépense</Link>;
  return (
    <>
      <PageHeader title="Dépenses" className="max-lg:!mb-0" actions={add} />
      <div className="space-y-4 lg:space-y-5">
        <PeriodNav period={p} today={today} all />
        <StatGrid cols={3}>
          <StatCard label={exempt ? "Dépenses" : "Dépenses HT"} info={exempt ? "Dépenses datées de la période, payées ou non. Sans TVA à récupérer, elles comptent pour leur montant TTC." : "Dépenses datées de la période, payées ou non, hors TVA."}
            {...figure(books, ([l, s]) => spent(l, p ?? ALWAYS, s.prefs).cost)} change={before && expenses.ok && settings.ok ? { before: spent(list, before, settings.data.prefs).cost, than: sinceName(before), good: "down" } : undefined} />
          <StatCard label="À payer" info="Tout ce qui reste à payer aujourd'hui, TTC, quelle que soit la date de la dépense." href="/finance/depenses?p=tout&etat=a_payer" {...figure(expenses, (l) => expensesDue(l, today).due)}
            detail={expenses.ok && expensesDue(list, today).late > 0 ? `dont ${euros(expensesDue(list, today).late)} en retard` : undefined} />
          <StatCard label="Sans justificatif" className="col-span-2 lg:col-span-1" info="Dépenses de la période sans photo ni PDF. Ton comptable en a besoin pour chaque achat." {...(expenses.ok ? { value: String(missing), href: missing ? `/finance/depenses?${new URLSearchParams({ ...(param(params, "p") ? { p: param(params, "p") } : {}), etat: "sans_justificatif" })}` : undefined } : { error: expenses.message })} />
        </StatGrid>

        {due.length ? (
          <Panel flush title={<><Repeat className="size-[18px] text-mk-icon" aria-hidden />À ressaisir<Pill tone="warn" className="text-mk-warn-strong">{due.length}</Pill></>}>
            <ul className="divide-y divide-mk-line">
              {due.map(({ last, next }) => (
                <li key={last.id} className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold leading-snug text-mk-strong [overflow-wrap:anywhere] lg:text-[14px]">{last.supplier}</p><p className="mt-0.5 text-[14px] leading-snug text-mk-sub">{last.label ? `${last.label} · ` : ""}prévue le {dateFr(next)}</p></div>
                    <span className="whitespace-nowrap text-[16px] font-semibold text-mk-strong tabular-nums lg:text-[14px]">{euros(last.amount_ttc)}</span>
                  </div>
                  <RepeatExpense id={last.id} day={next} />
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <FilterBar>
          <SearchFilter placeholder="Fournisseur, objet, montant…" />
          <SelectFilter param="categorie" label="Catégorie" all="Toutes les catégories" options={CATEGORIES.map((value) => ({ value, label: EXPENSE_CATEGORIES[value] }))} />
          <ChipFilter param="etat" label="État" options={[{ value: "", label: "Toutes" }, { value: "a_payer", label: "À payer" }, { value: "payee", label: "Payées" }, { value: "sans_justificatif", label: "Sans justificatif" }].map((o) => ({ ...o, count: expenses.ok ? found.filter((e) => !o.value || isIn(e, o.value as (typeof STATES)[number])).length : undefined }))} />
        </FilterBar>

        <DataList label="Dépenses" rows={rows} rowKey={(e) => e.id} href={(e) => `/finance/depenses/${e.id}`} error={problem(expenses)} shown={readShown(params)}
          columns={[
            { key: "fournisseur", head: "Fournisseur", cell: (e) => <><span className="block">{e.supplier}</span>{e.label ? <span className="block text-[13px] font-normal text-mk-sub">{e.label}</span> : null}</> },
            { key: "date", head: "Date", className: "whitespace-nowrap", cell: (e) => dateFr(e.expense_date) }, { key: "categorie", head: "Catégorie", wide: true, cell: (e) => categoryLabel(e.category) },
            { key: "etat", head: "État", cell: (e) => <span className="inline-flex flex-wrap items-center gap-2"><StatePill state={expenseState(e, today)} />{e.status === "a_payer" && e.due_date ? <span className="whitespace-nowrap text-[13px] text-mk-sub">avant le {dateFr(e.due_date)}</span> : null}</span> },
            ...(exempt ? [] : [{ key: "ht", head: "HT", align: "right" as const, cell: (e: Expense) => euros(e.amount_ht) }]), { key: "ttc", head: "TTC", align: "right", cell: (e) => euros(e.amount_ttc) },
            { key: "justificatif", head: "Justificatif", cell: (e) => (e.receipt_path ? <ViewReceipt expenseId={e.id} className="-ml-3" /> : <span className="text-mk-sub">Manquant</span>) },
          ]}
          phone={(e) => ({ title: e.supplier, sub: [dateFr(e.expense_date), e.label ?? categoryLabel(e.category), e.receipt_path ? null : "sans justificatif"].filter(Boolean).join(" · "), value: euros(e.amount_ttc), note: <StatePill state={expenseState(e, today)} /> })}
          action={etat === "a_payer" ? (e) => <PayExpense expense={{ id: e.id, method: e.method }} what={`${e.supplier} · ${euros(e.amount_ttc)}`} today={today} /> : undefined}
          total={total ? { label: plural(rows.length, "dépense"), cells: { ...(exempt ? {} : { ht: euros(total.cost) }), ttc: euros(total.ttc) } } : undefined}
          filters={posed(params, ["etat", "categorie", "q"])} empty={{ icon: Wallet, title: list.length ? "Aucune dépense sur cette période" : "Aucune dépense pour l'instant", description: list.length ? "Change de période, ou ajoute une dépense." : "Prends un ticket en photo : le reste se saisit en quelques secondes.", action: <Link href="/finance/depenses/nouvelle" className={cn(buttonVariants(), BTN)}>Ajouter une dépense</Link> }} />
      </div>
      <MkFab href="/finance/depenses/nouvelle" label="Ajouter une dépense" />
    </>
  );
}
/** Une catégorie inconnue se range dans « Autre », comme à l'affichage. */
const categoryKey = (e: Expense): ExpenseCategory => (e.category in EXPENSE_CATEGORIES ? e.category : "autre");
