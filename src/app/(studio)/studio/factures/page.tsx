import Link from "next/link";
import { Receipt, TrendingUp, Clock, AlertTriangle, ArrowUpRight, Wallet } from "lucide-react";
import { requireAgency } from "@/lib/auth/session";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Stat, Table, Td, Th, Tr } from "@/components/ui/misc";
import { ClientChip } from "@/components/shared/client-chip";
import { InvoiceState } from "@/components/shared/invoice-state";
import { invoiceLedger, pieceActions, pieceState } from "@/lib/data/invoices";
import { INVOICE_TYPE } from "@/lib/data/types";
import { collected, outstanding } from "@/lib/finance/calc";
import { financeLinks } from "@/lib/finance/sync-server";
import { displayNumber } from "@/lib/finance/rules";
import { cn, fmt } from "@/lib/utils";
import { last30Days } from "../_lib/insights";
import { CreateInvoiceDialog, InvoiceMenu } from "./_components/invoice-actions";
import { InvoiceFilters } from "./_components/filters";
import { SectionTabs } from "@/components/layout/section-tabs";

export const metadata = { title: "Facturation" };

const day = (d: string) => fmt.date(d, { day: "2-digit", month: "short", year: "numeric" });

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const store = await requireAgency("factures");
  const [clients, ledger, links] = await Promise.all([store.clients({ includeArchived: true }), invoiceLedger(store), financeLinks(store.session.profile)]);
  const names = new Map(clients.map((c) => [c.id, c.name])), name = (id: string) => names.get(id) ?? "—";
  const year = ledger.today.slice(0, 4), open = outstanding(ledger);
  const paid30 = collected(ledger, last30Days(ledger.today)).ttc, paidYear = collected(ledger, { from: `${year}-01-01`, to: `${year}-12-31` }).ttc;
  const rows = ledger.views.map((v) => ({ v, i: v.invoice, state: pieceState(v, ledger) }))
    .filter(({ i, state }) => (!sp.status || state.key === sp.status) && (!sp.client || i.client_id === sp.client) && (!sp.type || i.type === sp.type))
    // Un avoir se déduit : son montant s'affiche en négatif.
    .map((r) => ({ ...r, ttc: fmt.eurCents(r.i.type === "avoir" ? -r.v.ttc : r.v.ttc), due: r.v.due > 0 ? fmt.eurCents(r.v.due) : null, part: r.v.due > 0 && r.v.due !== r.v.ttc }));
  const active = clients.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, name: c.name, retainer: c.retainer }));

  return (
    <>
      <PageHeader eyebrow="Gestion" title="Facturation" description="Factures, devis et avoirs. Retainers, commissions performance : tout est suivi ici." actions={<>
        {/* Finance est une autre application : un vrai chargement de page, pas <Link>. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        {links.factures ? <a href="/finance/factures" className={cn(buttonVariants({ variant: "secondary" }), "h-11 sm:h-9")}><ArrowUpRight />Ouvrir dans Finance</a> : null}
        <CreateInvoiceDialog clients={active} autoOpen={sp.new === "1"} defaultClient={sp.client} finance={links.factures} />
      </>} />
      <SectionTabs section="facturation" current="/studio/factures" />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Encaissé · 30 jours" value={fmt.eurCents(paid30)} icon={TrendingUp} tone="accent" info="Paiements reçus ces 30 derniers jours, TTC. Une facture marquée payée à la main compte à sa date de paiement." />
        <Stat label={`Encaissé · ${year}`} value={fmt.eurCents(paidYear)} icon={Wallet} info="Paiements reçus depuis le 1er janvier, TTC, quelle que soit la date de la facture." />
        <Stat label="En attente" value={fmt.eurCents(open.waiting)} icon={Clock} info="Reste dû sur les factures dont l'échéance n'est pas passée, TTC. Paiements et avoirs sont déduits." hint={count(open.dueCount - open.lateCount, "facture", "Aucune facture en attente")} />
        <Stat label="En retard" value={fmt.eurCents(open.late)} icon={AlertTriangle} tone={open.lateCount ? "danger" : "neutral"} info="Reste dû sur les factures dont l'échéance est passée, TTC. Paiements et avoirs sont déduits." hint={open.lateCount ? `${count(open.lateCount, "facture")} à relancer` : "Aucun retard"} />
      </div>
      <div className="mb-4"><InvoiceFilters clients={clients.map((c) => ({ id: c.id, name: c.name }))} status={sp.status ?? ""} client={sp.client ?? ""} type={sp.type ?? ""} /></div>
      {!rows.length ? <EmptyState icon={Receipt} title="Aucune pièce" description={ledger.views.length ? "Aucune pièce ne correspond à ces filtres." : "Crée ta première facture : le numéro est attribué automatiquement."} /> : (
        <>
          {/* Téléphone : une ligne par pièce, sans défilement de côté. */}
          <ul className="card divide-y divide-border md:hidden">
            {rows.map(({ v, i, state, ttc, due, part }) => (
              <li key={i.id} className="flex items-center gap-1 pl-4 pr-1.5">
                <Link href={`/studio/factures/${i.id}`} className="min-w-0 flex-1 py-3">
                  <span className="flex items-baseline justify-between gap-3 text-[14px] font-medium"><span className="truncate">{displayNumber(i)}</span><span className="shrink-0 tabular">{ttc}</span></span>
                  <span className="mt-0.5 flex items-baseline justify-between gap-3 text-[12.5px] text-muted"><span className="truncate">{name(i.client_id)}</span>{part ? <span className="shrink-0 tabular">reste {due}</span> : null}</span>
                  <span className="mt-2 flex items-center gap-2 text-[12px] text-muted"><InvoiceState state={state} />{i.type !== "facture" ? INVOICE_TYPE[i.type] : v.due > 0 ? <span className="truncate">Échéance {day(i.due_date)}</span> : null}</span>
                </Link>
                <InvoiceMenu invoice={i} can={pieceActions(v, ledger)} finance={links.factures} />
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table>
              <thead><tr><Th>Numéro</Th><Th>Client</Th><Th className="hidden lg:table-cell">Émise</Th><Th>Échéance</Th><Th className="text-right">TTC</Th><Th className="text-right">Reste dû</Th><Th>État</Th><Th /></tr></thead>
              <tbody>
                {rows.map(({ v, i, state, ttc, due }) => (
                  <Tr key={i.id}>
                    <Td className="whitespace-nowrap"><Link href={`/studio/factures/${i.id}`} className="font-medium hover:text-accent-2">{displayNumber(i)}</Link>{i.type !== "facture" ? <Badge className="ml-2">{INVOICE_TYPE[i.type]}</Badge> : null}</Td>
                    <Td><ClientChip name={name(i.client_id)} href={`/studio/clients/${i.client_id}`} /></Td>
                    <Td className="hidden whitespace-nowrap text-muted lg:table-cell">{day(i.issue_date)}</Td>
                    <Td className="whitespace-nowrap text-muted">{i.type === "avoir" ? "—" : day(i.due_date)}</Td>
                    <Td className="whitespace-nowrap text-right font-medium tabular">{ttc}</Td>
                    <Td className="whitespace-nowrap text-right tabular">{due ?? <span className="text-muted-2">—</span>}</Td>
                    <Td><InvoiceState state={state} /></Td>
                    <Td className="text-right"><InvoiceMenu invoice={i} can={pieceActions(v, ledger)} finance={links.factures} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </>
      )}
    </>
  );
}

const count = (n: number, word: string, none = "") => (n ? `${n} ${word}${n > 1 ? "s" : ""}` : none);
