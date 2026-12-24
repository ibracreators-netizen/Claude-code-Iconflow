import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { Pill } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { CLIENT_STATUS } from "@/lib/data/types";
import { clientTotals, collected, invoiced, NO_TOTALS, outstanding, shiftPeriod, sumClientTotals } from "@/lib/finance/calc";
import { requireFinance } from "@/lib/finance/session";
import { euros, plural } from "../_lib/format";
import { loadFinance } from "../_lib/load";
import { choice, matches, param, posed, readPeriod, readShown, sinceName, type Params } from "../_lib/params";
import { figure, problem, together } from "../_lib/part";
import { ChipFilter, FilterBar, SearchFilter } from "../_components/filters";
import { DataList } from "../_components/list";
import { PeriodNav } from "../_components/period-nav";
import { ReadError } from "../_components/read-error";
import { StatCard, StatGrid } from "../_components/stat";
import { missingBilling } from "./_lib/billing";

export const metadata: Metadata = { title: "Clients" };
const STATES = ["a_encaisser", "en_retard", "a_completer"] as const;

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_clients"), params = await searchParams;
  const { today, pieces, clients, billing } = await loadFinance(store, { pieces: true, clients: true, billing: true });
  const p = readPeriod(params, today, "annee"), before = shiftPeriod(p, -1), etat = choice(params, "etat", STATES), q = param(params, "q"), both = together(clients, pieces);
  const totals = pieces.ok ? clientTotals(pieces.data, p) : null, cards = billing.ok ? new Map(billing.data.map((b) => [b.client_id, b])) : null;
  const all = (both.ok ? both.data[0] : []).map((c) => { const b = cards?.get(c.id); return { c, t: totals?.get(c.id) ?? NO_TOTALS, b, missing: cards ? missingBilling(b).length : 0 }; });
  const found = all.filter(({ c, b }) => matches(q, c.name, c.contact_email, b?.legal_name, b?.siren, b?.email, b?.city));
  type Row = (typeof all)[number];
  const isIn = ({ t, missing, c }: Row, key: (typeof STATES)[number]) => (key === "a_encaisser" ? t.due > 0 : key === "en_retard" ? t.late > 0 : missing > 0 && c.status !== "archived");
  // Ce qui demande une action d'abord : les retards, puis le reste dû, puis les clients qui pèsent le plus.
  const rows = found.filter((r) => !etat || isIn(r, etat)).sort((x, y) => y.t.late - x.t.late || y.t.due - x.t.due || y.t.invoicedHt - x.t.invoicedHt || x.c.name.localeCompare(y.c.name, "fr"));
  const sum = sumClientTotals(rows.map((r) => r.t)), late = (n: number) => (n > 0 ? <span className="font-medium text-mk-logout">{euros(n)}</span> : <span className="text-mk-sub">{euros(n)}</span>);
  return (
    <>
      <PageHeader title="Clients" />
      <div className="space-y-4 lg:space-y-5">
        <PeriodNav period={p} today={today} />
        <StatGrid>
          <StatCard label="Facturé HT" info="Factures émises pendant la période, moins les avoirs, hors TVA." {...figure(pieces, (l) => invoiced(l, p).ht)} change={pieces.ok ? { before: invoiced(pieces.data, before).ht, than: sinceName(before), good: "up" } : undefined} />
          <StatCard label="Encaissé HT" info="Paiements reçus pendant la période, hors TVA." {...figure(pieces, (l) => collected(l, p).ht)} change={pieces.ok ? { before: collected(pieces.data, before).ht, than: sinceName(before), good: "up" } : undefined} />
          <StatCard label="À encaisser" info="Ce que tes clients te doivent aujourd'hui, TTC, quelle que soit la période." href="/finance/clients?etat=a_encaisser" {...figure(pieces, (l) => outstanding(l).due)} />
          <StatCard label="En retard" info="La part dont l'échéance est passée, TTC, à ce jour." href="/finance/clients?etat=en_retard" {...figure(pieces, (l) => outstanding(l).late)} tone={pieces.ok && outstanding(pieces.data).late > 0 ? "danger" : undefined} />
        </StatGrid>
        <FilterBar>
          <SearchFilter placeholder="Nom, raison sociale, SIREN…" />
          <ChipFilter param="etat" label="État" options={[{ value: "", label: "Tous", count: found.length }, { value: "a_encaisser", label: "À encaisser", count: found.filter((r) => isIn(r, "a_encaisser")).length }, { value: "en_retard", label: "En retard", count: found.filter((r) => isIn(r, "en_retard")).length },
            ...(cards ? [{ value: "a_completer", label: "Coordonnées à compléter", count: found.filter((r) => isIn(r, "a_completer")).length }] : [])].map((o) => ({ ...o, count: both.ok ? o.count : undefined }))} />
        </FilterBar>
        {problem(billing) ? <ReadError title="Coordonnées de facturation : lecture impossible" message={problem(billing)!} /> : null}
        <DataList label="Clients" rows={rows} rowKey={(r) => r.c.id} href={(r) => `/finance/clients/${r.c.id}`} error={problem(both)} shown={readShown(params)}
          columns={[
            { key: "client", head: "Client", cell: ({ c }) => c.name },
            { key: "statut", head: "Statut", wide: true, cell: ({ c, missing }) => <span className="inline-flex flex-wrap items-center gap-2 text-mk-sub">{CLIENT_STATUS[c.status]}{missing && c.status !== "archived" ? <Pill tone="warn" className="text-mk-warn-strong">À compléter</Pill> : null}</span> },
            { key: "facture", head: "Facturé HT", align: "right", cell: ({ t }) => euros(t.invoicedHt) }, { key: "encaisse", head: "Encaissé HT", align: "right", cell: ({ t }) => euros(t.collectedHt) },
            { key: "du", head: "À encaisser TTC", align: "right", cell: ({ t }) => euros(t.due) }, { key: "retard", head: "Dont en retard", align: "right", cell: ({ t }) => late(t.late) },
          ]}
          phone={({ c, t }) => ({ title: c.name, sub: `Facturé ${euros(t.invoicedHt)} HT · encaissé ${euros(t.collectedHt)} HT`, value: t.due > 0 ? euros(t.due) : undefined, note: t.late > 0 ? <Pill tone="danger" className="text-mk-logout">En retard</Pill> : t.due > 0 ? <span className="text-[13px] text-mk-sub">à encaisser</span> : t.refund > 0 ? <Pill tone="warn" className="text-mk-warn-strong">Trop-perçu</Pill> : null })}
          total={{ label: plural(rows.length, "client"), cells: { facture: euros(sum.invoicedHt), encaisse: euros(sum.collectedHt), du: euros(sum.due), retard: euros(sum.late) } }}
          filters={posed(params, ["etat", "q"])} empty={{ icon: Building2, title: "Aucun client pour l'instant", description: "Les clients viennent de Studio : dès qu'il y en a un, il apparaît ici." }} />
      </div>
    </>
  );
}
