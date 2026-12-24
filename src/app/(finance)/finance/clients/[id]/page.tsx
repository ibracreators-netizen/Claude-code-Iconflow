import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileText, HandCoins, TriangleAlert } from "lucide-react";
import { MkHeaderTitle } from "@/components/marketing/chrome";
import { BackLink, Notice, Panel, Pill } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { InfoTip } from "@/components/shared/info-tip";
import { pieceState } from "@/lib/data/invoices";
import { CLIENT_STATUS } from "@/lib/data/types";
import { canWrite } from "@/lib/finance/access";
import { ALWAYS, clientTotals, NO_TOTALS, saleView } from "@/lib/finance/calc";
import { formatCompany } from "@/lib/finance/identifiers";
import { displayNumber } from "@/lib/finance/rules";
import { requireFinance } from "@/lib/finance/session";
import { DEFAULT_PREFS, PAYMENT_METHODS, saleName } from "@/lib/finance/types";
import { canAccess } from "@/lib/permissions";
import { dateFr, euros, plural, rate } from "../../_lib/format";
import { loadFinance } from "../../_lib/load";
import { figure, problem, together } from "../../_lib/part";
import { readShown, type Params } from "../../_lib/params";
import { DataList } from "../../_components/list";
import { ReadError } from "../../_components/read-error";
import { StatCard, StatGrid } from "../../_components/stat";
import { saleStateOf, StatePill } from "../../_components/state-pill";
import { EditBilling } from "../_components/billing-form";
import { NewInvoice } from "../_components/new-invoice";
import { missingBilling } from "../_lib/billing";

export const metadata: Metadata = { title: "Client" };
export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_clients"), { id } = await params, me = store.session.profile, back = <BackLink href="/finance/clients" label="Clients" title="Revenir aux clients" />;
  const { pieces, clients, billing, sales, settings } = await loadFinance(store, { pieces: true, clients: true, billing: true, sales: true, settings: true });
  if (!clients.ok) return <>{back}<PageHeader title="Client" /><ReadError message={clients.message} /></>;
  const c = clients.data.find((x) => x.id === id);
  if (!c) notFound();
  const views = (pieces.ok ? pieces.data.views : []).filter((v) => v.invoice.client_id === id).sort((a, b) => b.invoice.issue_date.localeCompare(a.invoice.issue_date) || b.invoice.number.localeCompare(a.invoice.number, "fr", { numeric: true }));
  const total = pieces.ok ? clientTotals(pieces.data, ALWAYS).get(id) ?? NO_TOTALS : NO_TOTALS, receipts = views.flatMap((v) => v.receipts.map((r) => ({ r, v }))).sort((a, b) => b.r.paid_on.localeCompare(a.r.paid_on));
  const deals = together(sales, pieces), signed = deals.ok ? deals.data[0].filter((s) => s.client_id === id).map((s) => saleView(s, deals.data[1])) : [];
  const openPiece = canAccess(me, "finance_factures"), b = billing.ok ? billing.data.find((x) => x.client_id === id) ?? null : null, missing = missingBilling(b), prefs = settings.ok ? settings.data.prefs : DEFAULT_PREFS;
  const edit = billing.ok && canWrite(me, "coordonnees") ? <EditBilling primary={missing.length > 0} clientId={id} name={c.name} billing={b} defaults={{ pct: prefs.default_vat_pct, terms: prefs.payment_terms_days }} /> : null;
  const lines: [string, React.ReactNode][] = b ? [
    ["Raison sociale", b.legal_name], ["Adresse", [b.address, [b.postal_code, b.city].filter(Boolean).join(" "), b.country].filter(Boolean).join("\n")], ["SIREN ou SIRET", b.siren ? formatCompany(b.siren) : null], ["N° de TVA", b.vat_number], ["E-mail", b.email ?? c.contact_email],
    ["TVA", b.default_vat_pct === null ? `${rate(prefs.default_vat_pct)}, comme les réglages` : rate(b.default_vat_pct)], ["Délai de paiement", b.payment_terms_days === null ? `${plural(prefs.payment_terms_days, "jour")}, comme les réglages` : plural(b.payment_terms_days, "jour")],
    ...(b.vat_note ? [["Mention de TVA", b.vat_note] as [string, string]] : []), ...(b.note ? [["Note interne", b.note] as [string, string]] : []),
  ] : [];
  return (
    <>
      <MkHeaderTitle title="Client" />
      {back}
      <PageHeader className="mk-keep-title" title={<span className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><span className="[overflow-wrap:anywhere]">{c.name}</span><Pill tone={c.status === "active" ? "success" : "neutral"} className={c.status === "active" ? "text-accent-2" : undefined}>{CLIENT_STATUS[c.status]}</Pill></span>} actions={canWrite(me, "factures") ? <NewInvoice clientId={id} /> : null} />
      <div className="space-y-4 lg:space-y-5">
        <StatGrid>
          <StatCard label="Facturé HT" info="Toutes ses factures émises depuis le début, moins les avoirs, hors TVA." {...figure(pieces, () => total.invoicedHt)} />
          <StatCard label="Encaissé HT" info="Tous ses paiements depuis le début, hors TVA." {...figure(pieces, () => total.collectedHt)} />
          <StatCard label="À encaisser" info="Ce qu'il te doit aujourd'hui, TTC." {...figure(pieces, () => total.due)} detail={total.refund > 0 ? `${euros(total.refund)} à lui rembourser` : undefined} />
          <StatCard label="En retard" info="La part dont l'échéance est passée, TTC." {...figure(pieces, () => total.late)} tone={total.late > 0 ? "danger" : undefined} />
        </StatGrid>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-5">
          <div className="min-w-0 space-y-4 lg:space-y-5">
            <DataList label="Factures, devis et avoirs" title="Factures, devis et avoirs" rows={views} rowKey={(v) => v.invoice.id} href={openPiece ? (v) => `/finance/factures/${v.invoice.id}` : undefined} error={problem(pieces)} shown={readShown(await searchParams)}
              columns={[
                { key: "numero", head: "Numéro", className: "whitespace-nowrap", cell: (v) => displayNumber(v.invoice) }, { key: "date", head: "Date", className: "whitespace-nowrap", cell: (v) => dateFr(v.invoice.issue_date) },
                { key: "etat", head: "État", cell: (v) => (pieces.ok ? <StatePill state={pieceState(v, pieces.data)} /> : null) },
                { key: "ttc", head: "Total TTC", align: "right", cell: (v) => euros(v.invoice.type === "avoir" ? -v.ttc : v.ttc) }, { key: "du", head: "Reste dû", align: "right", cell: (v) => (v.invoice.type === "facture" && v.invoice.status !== "brouillon" ? euros(v.due) : "—") },
              ]}
              phone={(v) => ({ title: displayNumber(v.invoice), sub: [dateFr(v.invoice.issue_date), v.due > 0 && v.due !== v.ttc ? `reste ${euros(v.due)}` : null].filter(Boolean).join(" · "), value: euros(v.invoice.type === "avoir" ? -v.ttc : v.ttc), note: pieces.ok ? <StatePill state={pieceState(v, pieces.data)} /> : null })}
              empty={{ icon: FileText, title: "Aucune facture pour ce client" }} />
            {pieces.ok ? (
              <DataList label="Paiements" title="Paiements" rows={receipts} rowKey={({ r }) => r.id} href={openPiece ? ({ v }) => `/finance/factures/${v.invoice.id}` : undefined}
                columns={[
                  { key: "date", head: "Date", className: "whitespace-nowrap", cell: ({ r }) => dateFr(r.paid_on) }, { key: "facture", head: "Facture", className: "whitespace-nowrap", cell: ({ v }) => displayNumber(v.invoice) },
                  { key: "moyen", head: "Moyen", cell: ({ r }) => (r.implicit ? "Marquée payée, sans détail" : [r.method ? PAYMENT_METHODS[r.method] : null, r.reference].filter(Boolean).join(" · ") || "—") }, { key: "montant", head: "Montant TTC", align: "right", cell: ({ r }) => euros(r.amount) },
                ]}
                phone={({ r, v }) => ({ title: dateFr(r.paid_on), sub: [displayNumber(v.invoice), r.implicit ? "sans détail" : r.method ? PAYMENT_METHODS[r.method] : null].filter(Boolean).join(" · "), value: euros(r.amount), note: r.amount < 0 ? <Pill>Remboursé</Pill> : null })}
                empty={{ icon: HandCoins, title: "Aucun paiement reçu" }} />
            ) : null}
            {problem(sales) || signed.length ? (
              <DataList label="Ventes signées" title="Ventes signées" rows={signed} rowKey={(s) => s.sale.prospect_id} href={canAccess(me, "finance_ventes") ? (s) => `/finance/ventes/${s.sale.prospect_id}` : undefined} error={problem(deals)}
                columns={[
                  { key: "vente", head: "Vente", cell: (s) => saleName(s.sale) }, { key: "date", head: "Signée le", className: "whitespace-nowrap", cell: (s) => dateFr(s.sale.signed_at) }, { key: "etat", head: "État", cell: (s) => <StatePill state={saleStateOf(s)} /> },
                  { key: "montant", head: "Montant HT", align: "right", cell: (s) => euros(s.sale.amount_ht) }, { key: "facture", head: "Facturé HT", align: "right", cell: (s) => euros(s.invoicedHt) },
                ]}
                phone={(s) => ({ title: saleName(s.sale), sub: `Signée le ${dateFr(s.sale.signed_at)}`, value: s.sale.amount_ht === null ? "À compléter" : `${euros(s.sale.amount_ht)} HT`, note: <StatePill state={saleStateOf(s)} /> })} empty={{ title: "Aucune vente" }} />
            ) : null}
          </div>

          <div className="space-y-4 lg:space-y-5">
            <Panel title="Coordonnées de facturation" action={edit}>
              {problem(billing) ? <ReadError message={problem(billing)!} /> : (
                <>
                  {missing.length ? <Notice tone="warn" icon={TriangleAlert} className="text-mk-warn-strong">À compléter pour ses factures : {missing.join(", ")}.</Notice> : null}
                  {b ? <dl className={missing.length ? "mt-3 divide-y divide-mk-line" : "-mt-2 divide-y divide-mk-line"}>{lines.map(([label, value]) => <div key={label} className="py-2.5 text-[15px] lg:text-[14px]"><dt className="text-[13px] text-mk-sub">{label}</dt><dd className="mt-0.5 whitespace-pre-line font-medium text-mk-strong [overflow-wrap:anywhere]">{value || "—"}</dd></div>)}</dl> : null}
                </>
              )}
            </Panel>
            <Panel title={<>Forfait mensuel<InfoTip label="Le forfait et la fin de contrat se règlent sur la fiche du client, dans Studio." /></>}>
              <p className="text-[22px] font-semibold leading-8 text-mk-strong tabular-nums">{c.retainer > 0 ? <>{euros(c.retainer)} <span className="text-[14px] font-medium text-mk-sub">HT par mois</span></> : <span className="text-[15px] font-medium text-mk-sub lg:text-[14px]">Pas de forfait</span>}</p>
              {c.retainer > 0 ? <p className="mt-1 text-[14px] text-mk-sub">{c.contract_end ? `Fin du contrat : ${dateFr(c.contract_end)}` : "Pas de date de fin"}</p> : null}
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}
