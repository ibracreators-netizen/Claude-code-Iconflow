import type { Metadata } from "next";
import { ChartLine, Wallet } from "lucide-react";
import { EmptyBlock, Panel } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { PageHeader } from "@/components/ui/misc";
import { refreshBankAfterResponse } from "@/lib/finance/bank-server";
import { cashResult, collected, invoiced, monthLabel, monthlySeries, outstanding, shiftPeriod, spent, vatReport, type Ledger } from "@/lib/finance/calc";
import { requireFinance } from "@/lib/finance/session";
import type { Expense, FinanceSettings } from "@/lib/finance/types";
import { canAccess, type ModuleKey } from "@/lib/permissions";
import { fmt } from "@/lib/utils";
import { PeriodNav } from "./_components/period-nav";
import { ReadError, ReadErrors } from "./_components/read-error";
import { StatCard, StatGrid } from "./_components/stat";
import { BankStrip, WhopStrip } from "./_accueil/bank";
import { YearChart } from "./_accueil/chart";
import { Categories } from "./_accueil/categories";
import { tasks, TodoList } from "./_accueil/todo";
import { euros, plural } from "./_lib/format";
import { loadFinance, ownTransfers } from "./_lib/load";
import { periodTitle, readPeriod, sinceName, type Params } from "./_lib/params";
import { figure, mapPart, problem, together } from "./_lib/part";
import { transferGroups } from "./_lib/transfers";

// Titre complet : le modèle « … · IconFlow Finance » du cadre ne vaut que pour les pages en dessous.
export const metadata: Metadata = { title: { absolute: "Tableau de bord · IconFlow Finance" } };

/** Accueil de Finance : l'argent de la période, ce qui attend quelqu'un, douze mois en un coup d'œil. */
export default async function FinanceHome({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_accueil"), me = store.session.profile, can = (m: ModuleKey) => canAccess(me, m);
  const parts = await loadFinance(store, { pieces: true, sales: true, expenses: true, clients: true, settings: true, members: true, bank: true, whop: true }), { today, pieces, expenses, settings, members, bank, whop } = parts;
  refreshBankAfterResponse(); // cette page montre le solde : il se relit derrière, sans la faire attendre
  const p = readPeriod(await searchParams, today), before = shiftPeriod(p, -1), than = sinceName(before), to = (m: ModuleKey, href: string) => (can(m) ? href : undefined);

  const costs = together<[Expense[], FinanceSettings]>(expenses, settings), all = together<[Ledger, Expense[], FinanceSettings]>(pieces, expenses, settings);
  const cash = mapPart(pieces, (l) => collected(l, p)), due = mapPart(pieces, outstanding), out = mapPart(costs, ([list, s]) => spent(list, p, s.prefs));
  const result = mapPart(all, ([l, list, s]) => cashResult(l, list, p, s.prefs)), vat = mapPart(all, ([l, list, s]) => vatReport(l, list, p, s.prefs));
  // Une période en cours s'arrête à ce mois-ci : des mois à venir, vides, écraseraient la courbe.
  const last = p.to.slice(0, 7) < today.slice(0, 7) ? p.to.slice(0, 7) : p.from > today ? p.from.slice(0, 7) : today.slice(0, 7);
  const months = mapPart(all, ([l, list, s]) => monthlySeries(l, list, s.prefs, last, 12).map((m) => ({ key: m.key, label: fmt.date(`${m.key}-15`, { month: "short", year: "numeric" }), collected: m.collected, spent: m.spent, result: m.result })));
  const view = bank.ok && bank.data.shown ? bank.data : null, transfers = view?.bank ? transferGroups(view.bank, ownTransfers(pieces, { settings, members }, whop)) : null, sold = whop.ok && whop.data.summary ? whop.data : null, paid = sold?.bank ? transferGroups(sold.bank) : null;
  const todo = tasks({ ...parts, transfers, whop: paid, disputes: sold?.summary?.dispute ?? 0, unread: view?.bank?.state?.unread ?? 0 }, me);

  return (
    <>
      <PageHeader title="Tableau de bord" className="mk-keep-title" />
      <div className="space-y-4 lg:space-y-5">
        <div className="grid min-w-0 gap-4 empty:hidden lg:auto-cols-fr lg:grid-flow-col lg:gap-5">
          {view ? <BankStrip view={view} open={transfers?.open.length ?? 0} href={to("finance_encaissements", "/finance/encaissements?vue=virements") ?? null} /> : null}
          {sold ? <WhopStrip view={sold} open={paid?.open.length ?? 0} href={to("finance_encaissements", "/finance/encaissements?vue=whop") ?? null} /> : null}
        </div>
        <PeriodNav period={p} today={today} />
        <ReadErrors parts={[pieces, parts.sales, expenses, parts.clients, settings]} />
        <StatGrid>
          <StatCard className="col-span-2" label="Encaissé TTC" info="L'argent reçu pendant la période, à la date de chaque paiement." href={to("finance_encaissements", `/finance/encaissements?p=${p.key}`)} {...figure(cash, (c) => c.ttc)}
            change={pieces.ok ? { before: collected(pieces.data, before).ttc, than, good: "up" } : undefined} detail={cash.ok && cash.data.count ? `${plural(cash.data.count, "paiement")} · ${euros(cash.data.ht)} HT` : undefined} />
          <StatCard label="Facturé HT" info="Factures émises pendant la période, avoirs déduits, hors taxes. Les brouillons et les devis ne comptent pas." href={to("finance_factures", `/finance/factures?p=${p.key}`)} {...figure(pieces, (l) => invoiced(l, p).ht)}
            change={pieces.ok ? { before: invoiced(pieces.data, before).ht, than, good: "up" } : undefined} />
          <StatCard label={settings.ok && settings.data.prefs.vat_exempt ? "Dépenses" : "Dépenses HT"} info="Dépenses datées de la période, payées ou non : hors taxes si tu récupères la TVA, TTC sinon." href={to("finance_depenses", `/finance/depenses?p=${p.key}`)} {...figure(out, (s) => s.cost)}
            change={costs.ok ? { before: spent(costs.data[0], before, costs.data[1].prefs).cost, than, good: "down" } : undefined} />
          <StatCard label="À encaisser TTC" info="Tout ce qui reste dû aujourd'hui sur les factures émises, quelle que soit la période choisie." href={to("finance_encaissements", "/finance/encaissements?vue=attente")} {...figure(due, (d) => d.due)}
            detail={due.ok && due.data.dueCount ? plural(due.data.dueCount, "facture") : undefined} />
          <StatCard label="En retard" info="La part de ce qui reste à encaisser dont l'échéance est dépassée aujourd'hui, TTC." href={to("finance_factures", "/finance/factures?etat=en_retard")} tone={due.ok && due.data.late > 0 ? "danger" : undefined} {...figure(due, (d) => d.late)}
            detail={due.ok && due.data.lateCount ? plural(due.data.lateCount, "facture") : undefined} />
          <StatCard label="Résultat" info={`Encaissé HT moins dépenses payées pendant la période${result.ok ? ` : ${euros(result.data.collectedHt)} moins ${euros(result.data.paidCost)}` : ""}. Ce qui n'est pas encore payé n'y est pas.`} {...figure(result, (r) => r.result)} tone={result.ok && result.data.result < 0 ? "danger" : undefined} />
          <StatCard label="TVA à prévoir" info="TVA de tes ventes moins TVA récupérable sur tes dépenses payées. Calcul fait à partir de tes saisies : ton comptable valide." href={to("finance_exports", `/finance/exports?p=${p.key}`)} {...figure(vat, (v) => (v.exempt && !v.salesVat && !v.reverseVat ? null : v.net))}
            detail={vat.ok ? (vat.data.outside ? "Société hors de France" : vat.data.exempt ? "Franchise de TVA" : vat.data.net < 0 ? "Crédit de TVA" : undefined) : undefined} />
        </StatGrid>
        <div className="grid min-w-0 gap-4 lg:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
          <Panel title="À faire" flush className="xl:col-start-2 xl:row-span-2 xl:row-start-1"><TodoList list={todo} partial={[pieces, parts.sales, expenses, parts.clients, settings].some((x) => problem(x) !== null)} /></Panel>
          <Panel title={<>{last === today.slice(0, 7) ? "Douze derniers mois" : `Douze mois jusqu'à ${monthLabel(last)}`}<InfoTip label="Chaque mois : ce qui a été encaissé HT, les dépenses payées, et la différence entre les deux." className="text-mk-sub" /></>} className="xl:col-start-1 xl:row-start-1">
            {!months.ok ? <ReadError message={months.message} /> : months.data.some((m) => m.collected || m.spent) ? <YearChart data={months.data} />
              : <EmptyBlock icon={ChartLine} title="Rien d'encaissé ni de payé sur ces douze mois" className="py-6" />}
          </Panel>
          <Panel title={<>Dépenses par catégorie<span className="text-[14px] font-normal text-mk-sub">{periodTitle(p)}</span></>} className="xl:col-start-1">
            {!out.ok ? <ReadError message={out.message} /> : out.data.byCategory.length ? <Categories rows={out.data.byCategory} href={can("finance_depenses") ? (c) => `/finance/depenses?p=${p.key}&categorie=${c}` : null} />
              : <EmptyBlock icon={Wallet} title="Aucune dépense sur cette période" className="py-6" />}
          </Panel>
        </div>
      </div>
    </>
  );
}
