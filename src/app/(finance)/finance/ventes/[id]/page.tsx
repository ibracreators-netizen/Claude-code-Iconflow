import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, FileText, TriangleAlert } from "lucide-react";
import { BackLink, BTN_LIGHT, Notice, Panel } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { PageHeader } from "@/components/ui/misc";
import { pieceName, pieceState } from "@/lib/data/invoices";
import { canWrite } from "@/lib/finance/access";
import { buildLedger, isIssued, saleView } from "@/lib/finance/calc";
import { invoiceDefaults } from "@/lib/finance/operations";
import { displayNumber } from "@/lib/finance/rules";
import { requireFinance } from "@/lib/finance/session";
import { saleName } from "@/lib/finance/types";
import { canAccess, hasFullAccess } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { DataList } from "../../_components/list";
import { ReadError, ReadErrors } from "../../_components/read-error";
import { StatCard, StatGrid } from "../../_components/stat";
import { saleStateOf, StatePill } from "../../_components/state-pill";
import { dateFr, euros, NONE } from "../../_lib/format";
import { loadFinance } from "../../_lib/load";
import { figure, mapPart, problem } from "../../_lib/part";
import { CreateInvoices, type Terms } from "../_components/invoice-form";
import { LinkInvoice, SaleClientActions, UnlinkInvoice } from "../_components/links";

export const metadata: Metadata = { title: "Vente" };
const LINK = cn("inline-flex items-center justify-center gap-1.5 border", BTN_LIGHT, "[&_svg]:size-4"), TEXT_LINK = "font-medium text-accent-2 underline-offset-2 hover:underline";

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const store = await requireFinance("finance_ventes"), me = store.session.profile, id = decodeURIComponent((await params).id);
  const { today, sales, pieces, clients, settings, billing } = await loadFinance(store, { sales: true, pieces: true, clients: true, settings: true, billing: true });
  if (!sales.ok) return <><BackLink href="/finance/ventes" label="Ventes signées" title="Retour aux ventes signées" /><ReadError message={sales.message} /></>;
  const sale = sales.data.find((s) => s.prospect_id === id); if (!sale) notFound();

  const name = saleName(sale), admin = hasFullAccess(me), bills = canWrite(me, "factures"), opens = canAccess(me, "finance_factures"), crm = `/marketing/crm/${encodeURIComponent(sale.prospect_id)}`;
  const view = mapPart(pieces, (l) => saleView(sale, l)), ledger = pieces.ok ? pieces.data : buildLedger([], [], today);
  // Tout ce qui porte cette vente (devis et factures annulées compris), et les avoirs de ses factures.
  const own = ledger.views.filter((v) => v.invoice.prospect_id === id && v.invoice.type !== "avoir"), ids = new Set(own.map((v) => v.invoice.id));
  const rows = [...own, ...ledger.views.filter((v) => v.invoice.type === "avoir" && !!v.invoice.origin_id && ids.has(v.invoice.origin_id))].sort((a, b) => a.invoice.issue_date.localeCompare(b.invoice.issue_date));
  const names = new Map(clients.ok ? clients.data.map((c) => [c.id, c.name]) : []), pickable = clients.ok ? clients.data.map(({ id, name, contact_email }) => ({ id, name, contact_email })) : [];
  const free = ledger.views.filter((v) => v.invoice.type === "facture" && !v.invoice.prospect_id && v.invoice.status !== "annulee" && (!sale.client_id || v.invoice.client_id === sale.client_id)).sort((a, b) => b.invoice.issue_date.localeCompare(a.invoice.issue_date))
    .map((v) => ({ id: v.invoice.id, label: `${displayNumber(v.invoice)} · ${names.get(v.invoice.client_id) ?? NONE}`, sub: dateFr(v.invoice.issue_date), meta: euros(v.ttc) }));
  const base: Terms | null = settings.ok ? invoiceDefaults(settings.data.prefs, null) : null, byClient: Record<string, Terms> = settings.ok && billing.ok ? Object.fromEntries(billing.data.map((b) => [b.client_id, invoiceDefaults(settings.data.prefs, b)])) : {};
  const left = view.ok ? view.data.leftHt : 0, ready = bills && view.ok && left > 0 && base && billing.ok && (!!sale.client_id || clients.ok);

  const facts: [string, React.ReactNode][] = [
    ["Signée le", dateFr(sale.signed_at)], ["Closer", sale.closer_name ?? NONE], ["Setter", sale.setter_name ?? NONE], ["Contact", sale.contact_name ?? NONE],
    ["E-mail", sale.email ? <a key="mail" href={`mailto:${sale.email}`} className={cn(TEXT_LINK, "-my-2.5 inline-flex min-h-10 items-center [overflow-wrap:anywhere]")}>{sale.email}</a> : NONE],
  ];
  return (
    <>
      <BackLink href="/finance/ventes" label="Ventes signées" title="Retour aux ventes signées" />
      <PageHeader title={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{name}{view.ok ? <StatePill state={saleStateOf(view.data)} className="tracking-normal" /> : null}</span>} className="mk-keep-title"
        actions={admin ? <a href={crm} className={LINK}>Fiche prospect<ArrowUpRight aria-hidden /></a> : null} />
      <div className="space-y-4 lg:space-y-5">
        <ReadErrors parts={[pieces, clients, settings, billing]} />
        {sale.amount_ht === null ? <Notice tone="warn" icon={TriangleAlert} title="Montant à saisir">Cette vente a été signée sans montant : {admin ? "renseigne-le sur la fiche prospect" : "demande à un administrateur de le renseigner dans Marketing"} pour pouvoir la facturer.</Notice> : null}
        {view.ok && view.data.overHt > 0 ? <Notice tone="warn" icon={TriangleAlert} title="Plus facturé que signé">Les factures dépassent de {euros(view.data.overHt)} HT le montant signé : vérifie les montants, ou détache une facture.</Notice> : null}
        <StatGrid cols={3}>
          <StatCard label="Signé HT" amount={sale.amount_ht} />
          <StatCard label="Facturé HT" info="Factures émises, avoirs déduits." {...figure(view, (v) => v.invoicedHt)} />
          <StatCard label="En brouillon HT" info="Factures préparées, pas encore émises." {...figure(view, (v) => v.draftHt)} />
          <StatCard label="À facturer HT" info="Montant signé, moins ce qui est facturé ou en brouillon." {...figure(view, (v) => (sale.amount_ht === null ? null : v.leftHt))} />
          <StatCard label="Encaissé TTC" info="Paiements reçus sur les factures de cette vente." {...figure(view, (v) => v.collectedTtc)} />
          <StatCard label="À encaisser TTC" info="Reste dû sur ses factures émises." {...figure(view, (v) => v.due)} />
        </StatGrid>
        <DataList label="Factures de cette vente" title="Factures de cette vente" error={problem(pieces)} rows={rows} rowKey={(v) => v.invoice.id} href={opens ? (v) => `/finance/factures/${v.invoice.id}` : undefined}
          aside={bills && pieces.ok ? <><LinkInvoice prospectId={id} invoices={free} />{ready ? <CreateInvoices today={today} sale={{ prospect_id: id, name, client_id: sale.client_id, client_name: sale.client_name, left }} clients={pickable} base={base} byClient={byClient} /> : null}</> : null}
          columns={[
            { key: "n", head: "Pièce", className: "whitespace-nowrap", cell: (v) => pieceName(v.invoice) }, { key: "date", head: "Date", className: "whitespace-nowrap", cell: (v) => dateFr(v.invoice.issue_date) }, { key: "due", head: "Échéance", wide: true, className: "whitespace-nowrap", cell: (v) => (v.invoice.type === "facture" ? dateFr(v.invoice.due_date) : NONE) },
            { key: "etat", head: "État", cell: (v) => <StatePill state={pieceState(v, ledger)} /> }, { key: "ht", head: "HT", align: "right", cell: (v) => euros(v.ht) }, { key: "ttc", head: "TTC", align: "right", cell: (v) => euros(v.ttc) }, { key: "reste", head: "Reste dû", align: "right", cell: (v) => (v.invoice.type === "facture" && isIssued(v.invoice) ? euros(v.due) : NONE) },
          ]}
          phone={(v) => ({ title: pieceName(v.invoice), sub: `${dateFr(v.invoice.issue_date)} · ${euros(v.ht)} HT`, value: euros(v.ttc), note: <StatePill state={pieceState(v, ledger)} /> })}
          action={bills && own.some((v) => v.invoice.status !== "annulee") ? (v) => (v.invoice.type !== "avoir" && v.invoice.status !== "annulee" ? <UnlinkInvoice id={v.invoice.id} name={pieceName(v.invoice)} /> : null) : undefined}
          empty={{ icon: FileText, title: "Aucune facture pour cette vente", description: ready ? "Crée la facture, en une ou plusieurs fois, ou relie une facture déjà faite." : undefined }} />
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
          <Panel title="La vente">
            <dl className="-my-1.5 divide-y divide-mk-line">{facts.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4 py-2.5 text-[15px] lg:text-[14px]"><dt className="shrink-0 text-mk-sub">{k}</dt><dd className="min-w-0 text-right font-medium text-mk-strong">{v}</dd></div>)}</dl>
          </Panel>
          <Panel title={<>Client de Studio<InfoTip label="Le client au nom duquel cette vente est facturée. Marketing, Studio et Finance partagent ce lien." className="text-mk-sub" /></>}>
            <div className="space-y-4">
              {sale.client_id ? <p className="text-[16px] font-semibold text-mk-strong">{canAccess(me, "finance_clients") ? <Link href={`/finance/clients/${sale.client_id}`} className={TEXT_LINK}>{sale.client_name}</Link> : sale.client_name}</p>
                : <p className="text-[15px] leading-relaxed text-mk-text">{admin ? "Cette vente n'a pas encore de client dans Studio." : `Pas encore de client : un administrateur le crée ou le relie.${ready ? " Tu peux déjà facturer en choisissant le client." : ""}`}</p>}
              {admin && clients.ok ? <div className="flex flex-wrap gap-2"><SaleClientActions prospectId={id} name={name} clientId={sale.client_id} clients={pickable} />{sale.client_id ? <a href={`/studio/clients/${sale.client_id}`} className={LINK}>Ouvrir dans Studio<ArrowUpRight aria-hidden /></a> : null}</div> : null}
              {admin && !clients.ok ? <p className="text-[14px] text-mk-logout">{clients.message}</p> : null}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
