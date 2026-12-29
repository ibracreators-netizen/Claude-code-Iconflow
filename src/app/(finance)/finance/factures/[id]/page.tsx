import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Lock, TriangleAlert } from "lucide-react";
import { MkHeaderTitle } from "@/components/marketing/chrome";
import { BackLink, Notice, Panel } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { pieceActions, pieceLinks, pieceName, pieceState } from "@/lib/data/invoices";
import { lineHt } from "@/lib/data/money";
import { canRead, canWrite } from "@/lib/finance/access";
import { daysBetween } from "@/lib/finance/calc";
import { formatCompany } from "@/lib/finance/identifiers";
import { savedLinks } from "@/lib/finance/marketing-server";
import { invoiceDefaults } from "@/lib/finance/operations";
import { shortLink, splitNote } from "@/lib/finance/paylink";
import { creditRoom, deleteError, holeError, isProvisional } from "@/lib/finance/rules";
import { requireFinance } from "@/lib/finance/session";
import { issuerMissing, paysByLink, type ClientBilling } from "@/lib/finance/types";
import { canAccess } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { DataList } from "../../_components/list";
import { PaymentButton } from "../../_components/payment-sheet";
import { ReadError, ReadErrors } from "../../_components/read-error";
import { StatePill } from "../../_components/state-pill";
import { dateFr, euros, NONE, plural, rate } from "../../_lib/format";
import { loadFinance } from "../../_lib/load";
import { payable } from "../../_lib/payable";
import { ButtonLink } from "../_components/button-link";
import { DraftEditor } from "../_components/draft-editor";
import { History } from "../_components/history";
import { MailButton } from "../_components/mail-button";
import { BillingButton, CreditButton, DuplicateButton, QuoteAnswer, QuoteToInvoiceButton, ReopenButton, TermsButton, UndoPaidButton } from "../_components/piece-actions";
import { pieceMail } from "../_lib/mail";

export const metadata: Metadata = { title: "Fiche d'une facture" };

/** Ce qu'il faut du client pour une facture propre. */
const BUYER: { key: keyof ClientBilling; label: string }[] = [{ key: "legal_name", label: "raison sociale" }, { key: "address", label: "adresse" }, { key: "postal_code", label: "code postal" }, { key: "city", label: "ville" }, { key: "siren", label: "SIREN" }];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const store = await requireFinance("finance_factures"), { id } = await params, me = store.session.profile, write = canWrite(me, "factures"), pay = canWrite(me, "paiements");
  const { today, pieces, clients, sales, settings, billing, bank, whop } = await loadFinance(store, { pieces: true, clients: true, sales: true, settings: true, billing: true, bank: true, whop: true });
  if (!pieces.ok) return <><BackLink href="/finance/factures" label="Factures et devis" title="Revenir aux factures" /><ReadError message={pieces.message} /></>;
  const ledger = pieces.data, v = ledger.byId.get(id);
  if (!v) notFound();
  const i = v.invoice, draft = i.status === "brouillon", name = pieceName(i), state = pieceState(v, ledger), acts = pieceActions(v, ledger), links = pieceLinks(v, ledger);
  const client = clients.ok ? clients.data.find((c) => c.id === i.client_id) ?? null : null, clientName = client?.name ?? NONE, buyer = billing.ok ? billing.data.find((b) => b.client_id === i.client_id) ?? null : null;
  const issuer = settings.ok ? settings.data.issuer : null, prefs = settings.ok ? settings.data.prefs : null, sale = (i.prospect_id && sales.ok && sales.data.find((s) => s.prospect_id === i.prospect_id)) || null;
  const missingIssuer = issuer ? issuerMissing(issuer) : [], missingBuyer = billing.ok ? [...BUYER, ...(prefs?.outside ? [{ key: "vat_number" as const, label: "n° de TVA" }] : [])].filter((f) => !buyer?.[f.key]).map((f) => f.label) : [];
  const email = buyer?.email || client?.contact_email || null, open = draft || v.due > 0 || (i.type === "devis" && i.status !== "annulee");
  const billed = links.billed.find((b) => b.invoice.status !== "annulee"), pending = links.credits.find((c) => c.invoice.status === "brouillon"), issuedCredits = links.credits.filter((c) => c.invoice.status !== "brouillon" && c.invoice.status !== "annulee").map((c) => c.invoice);
  const room = creditRoom(i, issuedCredits), live = !draft && i.status !== "annulee", credit = live && i.type === "facture" && room.ht > 0;
  const mail = live || (i.type === "devis" && !draft) ? pieceMail(v, { name: clientName, email }, issuer) : null, reopen = acts.reopen && !billed;
  // Paiement par lien : attendu si c'est le choix des réglages, ou si cette facture en a déjà un.
  const note = i.type === "facture" ? splitNote(i.notes) : { link: null, text: i.notes ?? "" }, byLink = i.type === "facture" && (paysByLink(issuer) || !!note.link);
  const payLinks = write && i.type === "facture" && (draft || v.due > 0) ? await savedLinks(me) : [];
  const numbered = isProvisional(i.number) ? null : i.number, W = "flex-1 basis-[calc(50%-4px)] max-sm:px-2.5 max-sm:[&_svg]:hidden sm:flex-none sm:basis-auto";

  const header = (
    <>
      <MkHeaderTitle title={name} back="/finance/factures" />
      <BackLink href="/finance/factures" label="Factures et devis" title="Revenir aux factures" />
      <PageHeader title={name} className="mb-0" />
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] lg:mb-5 lg:mt-2">
        <StatePill state={state} />
        {client && canAccess(me, "finance_clients") ? <Link href={`/finance/clients/${i.client_id}`} className="inline-flex min-h-10 items-center font-medium text-accent-2 underline-offset-4 hover:underline lg:min-h-0">{clientName}</Link> : <span className="font-medium text-mk-strong">{clientName}</span>}
        {draft ? null : <span className="text-mk-sub">{dateFr(i.issue_date)}</span>}
      </div>
      <ReadErrors parts={[clients, sales, settings, billing]} className="mb-4" />
      {missingIssuer.length && open ? (
        <Notice tone="warn" icon={TriangleAlert} className="mb-4" title="Tes informations d&apos;émetteur sont incomplètes">
          <p className="text-mk-text">À compléter : {missingIssuer.join(", ")}.</p>
          {canWrite(me, "reglages") ? <Link href="/finance/reglages/entreprise" className="mt-1 inline-flex min-h-10 items-center font-medium text-accent-2 underline-offset-4 hover:underline lg:min-h-0">Compléter dans Réglages</Link> : <p className="mt-0.5 text-mk-text">Un administrateur peut les compléter dans Réglages.</p>}
        </Notice>
      ) : null}
    </>
  );
  const transfers = new Map([...(bank.ok ? bank.data.bank?.movements ?? [] : []), ...(whop.ok ? whop.data.bank?.movements ?? [] : [])].flatMap((m) => m.matches.map((x) => [x.payment_id, m] as const)));
  const history = <History transfers={transfers} view={v} ledger={ledger} sale={sale} saleHref={sale && canAccess(me, "finance_ventes") ? `/finance/ventes/${sale.prospect_id}` : null} client={clientName} today={today} pay={pay} />;
  const contact = canRead(me, "coordonnees") && billing.ok ? (
    <Panel title="Coordonnées de facturation">
      <div className="space-y-1 text-[14px] leading-relaxed text-mk-text [overflow-wrap:anywhere]">
        <p className="font-medium text-mk-strong">{buyer?.legal_name || clientName}</p>
        {buyer?.address ? <p className="whitespace-pre-line">{buyer.address}</p> : null}
        {buyer?.postal_code || buyer?.city ? <p>{[buyer.postal_code, buyer.city].filter(Boolean).join(" ")}</p> : null}
        {buyer?.siren ? <p>{buyer.siren.length > 9 ? "SIRET" : "SIREN"} {formatCompany(buyer.siren)}</p> : null}
        {buyer?.vat_number ? <p>TVA {buyer.vat_number}</p> : null}
        <p>{email ?? "E-mail à compléter"}</p>
        {missingBuyer.length ? <p className="flex items-start gap-2 pt-1 text-mk-warn-strong"><TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden />À compléter : {missingBuyer.join(", ")}.</p> : null}
      </div>
      {canWrite(me, "coordonnees") && client ? <div className="mt-3.5"><BillingButton clientId={i.client_id} clientName={clientName} billing={buyer} primary={missingBuyer.length > 0} /></div> : null}
    </Panel>
  ) : null;

  if (draft && write) {
    const base = prefs ? invoiceDefaults(prefs, null).vat_pct : 20, numbers = ledger.views.map((x) => x.invoice.number);
    return (
      <>
        {header}
        <div className="grid min-w-0 items-start gap-4 lg:gap-5 2xl:grid-cols-[minmax(0,1fr)_360px]">
          <DraftEditor key={i.id} piece={{ id: i.id, type: i.type, updated_at: i.updated_at, client_id: i.client_id, prospect_id: i.prospect_id, issue_date: i.issue_date, due_date: i.due_date, notes: i.notes, lines: i.lines }}
            clients={clients.ok ? clients.data.filter((c) => c.status !== "archived" || c.id === i.client_id).map(({ id, name, contact_email }) => ({ id, name, contact_email })) : null}
            sales={sales.ok ? sales.data.map(({ prospect_id, contact_name, company, email, client_name, client_id, amount_ht, signed_at }) => ({ prospect_id, contact_name, company, email, client_name, client_id, amount_ht, signed_at })) : null}
            rates={{ base, byClient: Object.fromEntries((billing.ok && prefs ? billing.data : []).map((b) => [b.client_id, invoiceDefaults(prefs!, b).vat_pct])) }}
            issue={{ type: i.type, day: numbered ? i.issue_date : today, delay: Math.max(0, daysBetween(i.issue_date, i.due_date)), number: numbered, missing: [...missingIssuer.length ? [`dans tes réglages : ${missingIssuer.join(", ").toLowerCase().replace("siret", "SIRET").replace("iban", "IBAN")}`] : [], ...missingBuyer.length ? [`pour ce client : ${missingBuyer.join(", ")}`] : []] }}
            pay={{ expected: byLink, links: payLinks }} removable={!deleteError(i, acts.payments) && !holeError(i, numbers)} />
          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2 lg:gap-5 2xl:grid-cols-1">{contact}{history}</div>
        </div>
      </>
    );
  }

  const facts: [string, React.ReactNode, boolean?][] = i.type === "facture" && live
    ? [["Total TTC", euros(v.ttc)], ...(v.credited ? [["Avoirs", euros(-v.credited)] as [string, string]] : []), ["Encaissé", euros(v.paid)], v.refund > 0 ? ["Trop-perçu à rembourser", euros(v.refund), true] : ["Reste dû", euros(v.due), v.state === "en_retard"], ["Échéance", <>{dateFr(i.due_date)}{v.lateDays ? <span className="block text-[13px] font-medium">{plural(v.lateDays, "jour")} de retard</span> : null}</>, v.lateDays > 0]]
    : [["Total HT", euros(v.ht)], ["Total TTC", euros(v.ttc)], ...(i.type === "devis" ? [["Valable jusqu'au", dateFr(i.due_date), state.key === "expire"] as [string, string, boolean]] : [])];
  const fix = [credit ? "un avoir" : "", reopen ? `« Repasser en brouillon » si ton client ne l'a pas encore ${i.type === "facture" ? "reçue" : "reçu"}` : ""].filter(Boolean).join(", ou ");
  return (
    <>
      {header}
      <div className="grid min-w-0 items-start gap-4 lg:gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <Panel>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">{facts.map(([k, val, bad]) => <div key={k} className="min-w-0"><dt className="text-[13px] font-medium text-mk-sub">{k}</dt><dd className={cn("mt-0.5 text-[19px] font-semibold leading-7 tabular-nums", bad ? "text-mk-logout" : "text-mk-strong")}>{val}</dd></div>)}</dl>
            <div className="mt-5 flex flex-wrap gap-2 empty:hidden">
              {pay && i.type === "facture" && live && (v.due > 0 || v.undetailed > 0 || v.refund > 0) ? <PaymentButton variant="primary" className="h-12 basis-full text-[16px] sm:h-10 sm:basis-auto sm:text-[14px]" invoice={payable(v, clientName)} today={today}>{v.due > 0 ? "Enregistrer un paiement" : v.undetailed > 0 ? "Préciser le paiement" : "Enregistrer le remboursement"}</PaymentButton> : null}
              {write && i.type === "devis" && (i.status === "envoyee" || i.status === "en_retard") ? <QuoteAnswer id={i.id} number={name} waiting className={W} /> : null}
              {write && i.type === "devis" && i.status !== "annulee" && !billed ? <QuoteToInvoiceButton id={i.id} className={cn(i.status === "payee" ? "h-12 basis-full text-[16px] sm:h-10 sm:basis-auto sm:text-[14px]" : W)} /> : null}
              {billed ? <ButtonLink primary href={`/finance/factures/${billed.invoice.id}`} className={W}>Voir la facture</ButtonLink> : null}
              {mail ? <MailButton mail={mail} className={W} /> : null}
              <ButtonLink external target="_blank" href={`/print/factures/${i.id}`} className={W}><FileText aria-hidden />PDF</ButtonLink>
              {write && credit ? (pending ? <ButtonLink href={`/finance/factures/${pending.invoice.id}`} className={W}>Voir l&apos;avoir en préparation</ButtonLink> : <CreditButton id={i.id} number={name} room={room} credited={issuedCredits.length > 0} className={W} />) : null}
              {write && i.type === "devis" && !billed && (i.status === "payee" || i.status === "annulee") && !isProvisional(i.number) ? <QuoteAnswer id={i.id} number={name} waiting={false} className={W} /> : null}
              {write && live && (i.type !== "facture" || v.due > 0) ? <TermsButton id={i.id} type={i.type} updated_at={i.updated_at} issue_date={i.issue_date} due_date={i.due_date} notes={i.notes} pay={byLink || payLinks.length ? { links: payLinks, due: v.due } : undefined} className={W} /> : null}
              {write && v.undetailed > 0 && !acts.payments ? <UndoPaidButton id={i.id} number={name} className={W} /> : null}
              {write && reopen ? <ReopenButton id={i.id} number={name} className={W} /> : null}
              {write && i.type !== "avoir" ? <DuplicateButton id={i.id} className={W} /> : null}
            </div>
          </Panel>
          <DataList label="Lignes" title="Lignes" rows={i.lines} rowKey={(l) => l.id} empty={{ title: "Aucune ligne" }}
            columns={[{ key: "label", head: "Désignation", cell: (l) => <span className="whitespace-pre-line [overflow-wrap:anywhere]">{l.label || NONE}</span> }, { key: "qty", head: "Quantité", align: "right", cell: (l) => String(l.qty).replace(".", ",") }, { key: "price", head: "Prix HT", align: "right", cell: (l) => euros(l.unit_price) }, { key: "vat", head: "TVA", align: "right", cell: (l) => rate(l.vat_pct) }, { key: "ht", head: "Total HT", align: "right", cell: (l) => euros(lineHt(l)) }]}
            phone={(l) => ({ title: l.label || NONE, sub: `${String(l.qty).replace(".", ",")} × ${euros(l.unit_price)} · TVA ${rate(l.vat_pct)}`, value: euros(lineHt(l)) })} />
          <Panel>
            <dl className="ml-auto grid max-w-[420px] grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 text-[14px] tabular-nums">
              <dt className="text-mk-sub">Total HT</dt><dd className="text-right font-medium text-mk-strong">{euros(v.ht)}</dd>
              {v.groups.map((g) => <div key={g.pct} className="contents"><dt className="text-mk-sub">TVA {rate(g.pct)}{v.groups.length > 1 ? ` sur ${euros(g.ht)}` : ""}</dt><dd className="text-right font-medium text-mk-strong">{euros(g.tva)}</dd></div>)}
              <dt className="text-[16px] font-semibold text-mk-strong">Total TTC</dt><dd className="text-right text-[18px] font-semibold text-mk-strong">{euros(v.ttc)}</dd>
            </dl>
            {note.link ? <p className="mt-4 border-t border-mk-line pt-4 text-[14px] leading-relaxed text-mk-sub">Lien de paiement<br /><a href={note.link} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-2 underline-offset-4 [overflow-wrap:anywhere] hover:underline">{shortLink(note.link)}</a></p>
              : byLink && live && v.due > 0 ? <p className="mt-4 flex items-start gap-2 border-t border-mk-line pt-4 text-[14px] leading-relaxed text-mk-warn-strong"><TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden />Il manque le lien de paiement.</p> : null}
            {note.text ? <p className="mt-4 whitespace-pre-line border-t border-mk-line pt-4 text-[14px] leading-relaxed text-mk-text [overflow-wrap:anywhere]">{note.text}</p> : null}
            {live && write ? <p className="mt-4 flex items-start gap-2 border-t border-mk-line pt-4 text-[14px] leading-relaxed text-mk-sub"><Lock className="mt-1 size-4 shrink-0" aria-hidden />{i.type === "devis" ? "Ce devis est envoyé : son contenu ne change plus." : i.type === "avoir" ? "Cet avoir est émis : son contenu ne change plus." : "Cette facture est émise : son contenu ne change plus."}{fix ? ` Pour corriger : ${fix}.` : ""}</p> : null}
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">{history}{contact}</div>
      </div>
    </>
  );
}
