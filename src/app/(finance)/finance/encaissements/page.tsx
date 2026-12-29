import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Banknote, CircleCheck, Plus } from "lucide-react";
import { EmptyBlock, CARD } from "@/components/marketing/kit";
import { PageHeader } from "@/components/ui/misc";
import { pieceState } from "@/lib/data/invoices";
import { canWrite } from "@/lib/finance/access";
import { isShort } from "@/lib/finance/bank";
import { aging, collected, outstanding, pieceTotals, shiftPeriod, type InvoiceView, type Receipt } from "@/lib/finance/calc";
import { bankConfigured, refreshBankAfterResponse } from "@/lib/finance/bank-server";
import { requireFinance } from "@/lib/finance/session";
import { PAYMENT_METHODS } from "@/lib/finance/types";
import { whopOff } from "@/lib/finance/whop-bank";
import { canAccess, hasFullAccess } from "@/lib/permissions";
import { ChipFilter, FilterBar, SearchFilter, TabFilter } from "../_components/filters";
import { DataList, type Column } from "../_components/list";
import { PaymentButton, RemovePaymentButton } from "../_components/payment-sheet";
import { PeriodNav } from "../_components/period-nav";
import { ReadError, ReadErrors } from "../_components/read-error";
import { StatCard, StatGrid } from "../_components/stat";
import { StatePill } from "../_components/state-pill";
import { dateFr, euros, NONE, plural } from "../_lib/format";
import { loadFinance, ownTransfers, payoutLabel, proposer } from "../_lib/load";
import { choice, inPeriod, matches, param, posed, readPeriod, readShown, sinceName, type Params } from "../_lib/params";
import { figure, mapPart } from "../_lib/part";
import { awaiting, editable, payable } from "../_lib/payable";
import { gestures, transferGroups } from "../_lib/transfers";
import { MailButton } from "../factures/_components/mail-button";
import { UndoPaidButton } from "../factures/_components/piece-actions";
import { pieceMail } from "../factures/_lib/mail";
import { PayFab } from "./_components/pay-fab";
import { UndoMatchButton, LowerButton } from "./_components/transfer-actions";
import { Balance, Nothing, TransfersView } from "./_components/transfers";
import { WhopHead, WhopNothing } from "./_components/whop-head";

export const metadata: Metadata = { title: "Encaissements" };
const METHODS = [...Object.keys(PAYMENT_METHODS), "sans_detail"] as (keyof typeof PAYMENT_METHODS | "sans_detail")[];
const receiptMethod = (r: Receipt): string => (r.implicit ? "Sans détail" : r.method ? PAYMENT_METHODS[r.method] : NONE);

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const store = await requireFinance("finance_encaissements"), params = await searchParams, me = store.session.profile, pay = canWrite(me, "paiements"), bill = canWrite(me, "factures");
  const { today, pieces, clients, settings, billing, members, bank, whop } = await loadFinance(store, { pieces: true, clients: true, settings: true, billing: true, members: true, bank: true, whop: true });
  // La banque ne se montre que si elle est reliée ; sans elle, la page et ses onglets restent ceux d'avant.
  const view = bank.ok && bank.data.shown ? bank.data : null, groups = view?.bank ? transferGroups(view.bank, ownTransfers(pieces, { settings, members }, whop)) : null, waiting = groups ? gestures(groups) : 0, banked = !!view || (!bank.ok && bankConfigured());
  const sales = whop.ok && whop.data.configured && !(whop.data.bank && whopOff(whop.data.bank)) ? whop.data : null, sold = sales?.bank ? transferGroups(sales.bank) : null, owed = sold ? gestures(sold) : 0;
  refreshBankAfterResponse();
  if (waiting && !["vue", "p", "q", "moyen"].some((k) => param(params, k))) redirect("/finance/encaissements?vue=virements"); // quelque chose attend : on ouvre là
  if (!waiting && owed && !["vue", "p", "q", "moyen"].some((k) => param(params, k))) redirect("/finance/encaissements?vue=whop");
  const vue = choice(params, "vue", ["virements", "whop", "attente", "verifier"] as const) ?? "recus", q = param(params, "q");
  const people = new Map(clients.ok ? clients.data.map((c) => [c.id, c]) : []), nameOf = (v: InvoiceView) => people.get(v.invoice.client_id)?.name ?? NONE;
  const found = (v: InvoiceView) => matches(q, v.invoice.number, nameOf(v), euros(v.ttc), euros(v.due)), href = (v: InvoiceView) => (canAccess(me, "finance_factures") ? `/finance/factures/${v.invoice.id}` : null);
  // Un paiement venu d'un virement se défait, il ne se corrige pas : son montant est celui de la banque.
  // Le libellé du virement se lit sur lui, avec le droit de lire la banque : le paiement ne le recopie pas.
  const fromBank = new Map([...(view?.bank?.movements ?? []), ...(sales?.bank?.movements ?? [])].flatMap((m) => m.matches.map((x) => [x.payment_id, { m, match: x }] as const))), refOf = (r: Receipt) => r.reference ?? fromBank.get(r.id)?.m.reference ?? null, methodName = (r: Receipt) => (fromBank.has(r.id) ? (fromBank.get(r.id)!.m.provider === "whop" ? "Carte, sur Whop" : "Virement Airwallex") : receiptMethod(r));
  const views = pieces.ok ? pieces.data.views : [], open = awaiting(views).map((v) => payable(v, nameOf(v)));
  const vague = views.filter((v) => v.undetailed > 0).sort((a, b) => (b.lastPaidOn ?? "").localeCompare(a.lastPaidOn ?? "")), over = views.filter((v) => v.refund > 0), now = mapPart(pieces, outstanding);

  // Ce qui attend un geste passe devant ; un compte où tout est rangé passe après « Reçus ».
  const linked = banked || !!sales, received = { value: linked ? "recus" : "", label: "Reçus", count: undefined as number | undefined }, sources = [...(banked ? [{ value: "virements", label: "Virements", count: waiting || undefined }] : []), ...(sales ? [{ value: "whop", label: "Whop", count: owed || undefined }] : [])];
  const tabs = <TabFilter param="vue" label="Encaissements" reset={["q", "moyen", "p"]} current={linked ? "recus" : ""} options={[...sources.filter((s) => s.count), received, ...sources.filter((s) => !s.count), { value: "attente", label: "À encaisser", count: now.ok ? now.data.dueCount : undefined }, { value: "verifier", label: "À vérifier", count: pieces.ok ? vague.length + over.length : undefined }]} />;
  const top = (nav?: React.ReactNode) => (
    <>
      <PageHeader title="Encaissements" className="max-lg:!mb-0" actions={pay && open.length ? <PaymentButton variant="primary" className="hidden lg:inline-flex" invoices={open} today={today}><Plus aria-hidden />Enregistrer un paiement</PaymentButton> : null} />
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">{tabs}{nav}</div>
      <ReadErrors parts={[clients]} className="mb-4" />
    </>
  );

  const byId = new Map(views.map((v) => [v.invoice.id, payable(v, people.get(v.invoice.client_id)?.name)])), admin = hasFullAccess(me);
  const shared = { byId, open: awaiting(views).filter((v) => v.due > 0 || v.undetailed > 0).map((v) => byId.get(v.invoice.id)!), today, q, shown: readShown(params), href: (id: string) => (canAccess(me, "finance_factures") ? `/finance/factures/${id}` : null), create: bill };
  if (vue === "virements" && banked) {
    if (!view || !groups) return <>{top()}<ReadError message={bank.ok ? "Tes virements n'ont pas pu être lus. Réessaie dans un instant." : bank.message} /></>;
    return (
      <>
        {top()}
        {pieces.ok ? <TransfersView {...shared} groups={groups} payout={payoutLabel(whop, view.bank!.movements)} propose={proposer(view.bank!, pieces.data, { settings, members, clients, billing, whop })} head={<Balance view={view} admin={admin} />} nothing={<Nothing view={view} admin={admin} />} /> : <ReadError message={pieces.message} />}
      </>
    );
  }
  if (vue === "whop" && sales) {
    if (!sold) return <>{top()}<ReadError message="Tes ventes Whop n'ont pas pu être lues. Réessaie dans un instant." /></>;
    return (
      <>
        {top()}
        {pieces.ok ? <TransfersView {...shared} whop file={canWrite(me, "reglages")} groups={sold} propose={proposer(view?.bank ?? null, pieces.data, { settings, members, clients, billing, whop })} head={<WhopHead view={sales} admin={admin} />} nothing={<WhopNothing view={sales} />} /> : <ReadError message={pieces.message} />}
      </>
    );
  }

  if (vue === "attente") {
    const ages = pieces.ok ? aging(pieces.data).reverse().map((a) => ({ ...a, label: a.key === "a_venir" || a.key === "30" ? a.label : `${a.label} de retard`, views: a.views.filter(found) })).filter((a) => a.views.length) : [];
    const issuer = settings.ok ? settings.data.issuer : null, email = (v: InvoiceView) => (billing.ok && billing.data.find((b) => b.client_id === v.invoice.client_id)?.email) || people.get(v.invoice.client_id)?.contact_email || null;
    return (
      <>
        {top()}
        {pieces.ok ? null : <ReadError message={pieces.message} />}
        {now.ok && now.data.dueCount ? (
          <>
            <StatGrid cols={2} className="mb-4 lg:mb-5">
              <StatCard label="À encaisser TTC" amount={now.data.due} detail={plural(now.data.dueCount, "facture")} info="Reste dû sur toutes les factures émises, à ce jour, avoirs déduits." />
              <StatCard label="En retard" amount={now.data.late} tone={now.data.late > 0 ? "danger" : undefined} detail={now.data.lateCount ? plural(now.data.lateCount, "facture") : undefined} info="La part dont l'échéance est dépassée." />
            </StatGrid>
            <FilterBar className="mb-4"><SearchFilter placeholder="Numéro, client, montant…" /></FilterBar>
          </>
        ) : null}
        <div className="flex flex-col gap-4 lg:gap-5">
          {ages.map((a) => (
            <DataList key={a.key} label={a.label} title={a.label} aside={<span className="text-[15px] font-semibold text-mk-strong tabular-nums">{euros(pieceTotals(a.views).due)}</span>} rows={a.views} rowKey={(v) => v.invoice.id} href={href} empty={{ title: "Rien" }}
              columns={[
                { key: "numero", head: "Facture", cell: (v) => v.invoice.number, className: "whitespace-nowrap" }, { key: "client", head: "Client", cell: nameOf },
                { key: "echeance", head: "Échéance", cell: (v) => <>{dateFr(v.invoice.due_date)}{v.lateDays ? <span className="block text-[13px] text-mk-logout">{plural(v.lateDays, "jour")} de retard</span> : null}</>, className: "whitespace-nowrap" },
                { key: "ttc", head: "Total TTC", align: "right", wide: true, cell: (v) => euros(v.ttc) }, { key: "paye", head: "Déjà reçu", align: "right", wide: true, cell: (v) => euros(v.paid) }, { key: "due", head: "Reste dû", align: "right", cell: (v) => <b className="font-semibold text-mk-strong">{euros(v.due)}</b> },
              ]}
              phone={(v) => ({ title: nameOf(v), sub: <>{v.invoice.number} · {dateFr(v.invoice.due_date)}{v.lateDays ? <span className="block text-mk-logout">{plural(v.lateDays, "jour")} de retard</span> : null}</>, value: euros(v.due), note: v.paid > 0 ? <span className="text-[13px] text-mk-sub">sur {euros(v.ttc)}</span> : null })}
              action={(v) => <>{v.lateDays ? <MailButton mail={pieceMail(v, { name: nameOf(v), email: email(v) }, issuer)} className="max-lg:flex-1">Relancer</MailButton> : null}{pay ? <PaymentButton variant="primary" className="max-lg:flex-1" invoice={payable(v, nameOf(v))} today={today}>Encaisser</PaymentButton> : null}</>} />
          ))}
          {pieces.ok && !ages.length ? <div className={CARD}><EmptyBlock icon={CircleCheck} title={q ? "Aucun résultat" : "Tout est encaissé"} description={q ? "Aucune facture à encaisser ne correspond." : "Aucune facture émise n'attend de paiement."} /></div> : null}
        </div>
      </>
    );
  }

  if (vue === "verifier") {
    const base: Column<InvoiceView>[] = [{ key: "numero", head: "Facture", cell: (v) => v.invoice.number, className: "whitespace-nowrap" }, { key: "client", head: "Client", cell: nameOf }];
    return (
      <>
        {top()}
        {pieces.ok ? null : <ReadError message={pieces.message} />}
        <div className="flex flex-col gap-4 lg:gap-5">
          {over.length ? (
            <DataList label="Trop-perçus à rembourser" title="Trop-perçus à rembourser" rows={over} rowKey={(v) => v.invoice.id} href={href} empty={{ title: "Rien" }} aside={<span className="text-[15px] font-semibold text-mk-strong tabular-nums">{euros(pieceTotals(over).refund)}</span>}
              columns={[...base, { key: "paye", head: "Reçu", align: "right", cell: (v) => euros(v.paid) }, { key: "refund", head: "À rembourser", align: "right", cell: (v) => <b className="font-semibold text-mk-strong">{euros(v.refund)}</b> }]}
              phone={(v) => ({ title: nameOf(v), sub: v.invoice.number, value: euros(v.refund), note: <span className="text-[13px] text-mk-sub">sur {euros(v.paid)} reçus</span> })}
              action={pay ? (v) => <PaymentButton className="max-lg:flex-1" invoice={payable(v, nameOf(v))} today={today}>Enregistrer le remboursement</PaymentButton> : undefined} />
          ) : null}
          {vague.length ? (
            <DataList label="Marquées payées sans détail" title="Marquées payées sans détail" rows={vague} rowKey={(v) => v.invoice.id} href={href} shown={readShown(params)} empty={{ title: "Rien" }} aside={<span className="text-[15px] font-semibold text-mk-strong tabular-nums">{euros(pieceTotals(vague).undetailed)}</span>}
              columns={[...base, { key: "date", head: "Marquée payée le", cell: (v) => dateFr(v.receipts.find((r) => r.implicit)?.paid_on), className: "whitespace-nowrap" }, { key: "montant", head: "Sans détail", align: "right", cell: (v) => <b className="font-semibold text-mk-strong">{euros(v.undetailed)}</b> }]}
              phone={(v) => ({ title: nameOf(v), sub: `${v.invoice.number} · payée le ${dateFr(v.receipts.find((r) => r.implicit)?.paid_on)}`, value: euros(v.undetailed) })}
              action={(v) => <>{bill && v.receipts.every((r) => r.implicit) ? <UndoPaidButton id={v.invoice.id} number={v.invoice.number} className="max-lg:flex-1">Pas encore payée</UndoPaidButton> : null}{pay ? <PaymentButton variant="primary" className="max-lg:flex-1" invoice={payable(v, nameOf(v))} today={today}>Préciser</PaymentButton> : null}</>} />
          ) : null}
          {pieces.ok && !over.length && !vague.length ? <div className={CARD}><EmptyBlock icon={CircleCheck} title="Rien à vérifier" description="Chaque facture payée a son paiement, et aucun client n'a trop payé." /></div> : null}
        </div>
      </>
    );
  }

  const p = readPeriod(params, today), before = shiftPeriod(p, -1), moyen = choice(params, "moyen", METHODS), ledger = pieces.ok ? pieces.data : null, of = (r: Receipt) => ledger!.byId.get(r.invoice_id)!;
  const listed = (ledger?.receipts ?? []).filter((r) => inPeriod(r.paid_on, p) && matches(q, of(r).invoice.number, nameOf(of(r)), euros(r.amount), refOf(r), r.note)), key = (r: Receipt) => (r.implicit ? "sans_detail" : r.method ?? "autre");
  const rows = listed.filter((r) => !moyen || key(r) === moyen), sum = ledger ? collected({ ...ledger, receipts: rows }, p) : null;
  const change = (read: (c: ReturnType<typeof collected>) => number) => (ledger ? { before: read(collected(ledger, before)), than: sinceName(before), good: "up" as const } : undefined);
  return (
    <>
      {top(<PeriodNav period={p} today={today} />)}
      <StatGrid cols={3} className="mb-4 max-lg:[&>*:first-child]:col-span-2 lg:mb-5">
        <StatCard label="Encaissé TTC" info="Paiements reçus pendant la période, à leur date, remboursements déduits. Une facture marquée payée sans détail compte à la date où elle a été marquée payée." {...figure(pieces, (l) => collected(l, p).ttc)} change={change((c) => c.ttc)} />
        <StatCard label="Dont HT" info="La part hors taxes de ces paiements, au prorata de chaque facture." {...figure(pieces, (l) => collected(l, p).ht)} change={change((c) => c.ht)} />
        <StatCard label="Dont TVA" info="La TVA contenue dans ces paiements, au prorata de chaque facture." {...figure(pieces, (l) => collected(l, p).tva)} change={change((c) => c.tva)} />
      </StatGrid>
      <FilterBar className="mb-4">
        <SearchFilter placeholder="Client, facture, référence…" />
        {listed.length ? <ChipFilter param="moyen" label="Moyen" options={[{ value: "", label: "Tous", count: listed.length }, ...METHODS.map((k) => ({ value: k, label: k === "sans_detail" ? "Sans détail" : PAYMENT_METHODS[k], count: listed.filter((r) => key(r) === k).length })).filter((o) => o.count || o.value === moyen)]} /> : null}
      </FilterBar>
      <DataList label="Paiements reçus" rows={rows} rowKey={(r) => r.id} href={(r) => href(of(r))} error={pieces.ok ? null : pieces.message} shown={readShown(params)}
        columns={[
          { key: "date", head: "Date", cell: (r) => dateFr(r.paid_on), className: "whitespace-nowrap" }, { key: "client", head: "Client", cell: (r) => nameOf(of(r)) }, { key: "facture", head: "Facture", cell: (r) => of(r).invoice.number, className: "whitespace-nowrap" },
          { key: "etat", head: "État", wide: true, cell: (r) => <StatePill state={pieceState(of(r), ledger!)} /> }, { key: "moyen", head: "Moyen", cell: (r) => <>{methodName(r)}{refOf(r) ? <span className="block text-[13px] text-mk-sub [overflow-wrap:anywhere]">{refOf(r)}</span> : null}</> },
          { key: "ht", head: "HT", align: "right", cell: (r) => euros(r.ht) }, { key: "tva", head: "TVA", align: "right", wide: true, cell: (r) => euros(r.tva) }, { key: "ttc", head: "Reçu TTC", align: "right", cell: (r) => <b className="font-semibold text-mk-strong">{euros(r.amount)}</b> },
        ]}
        phone={(r) => ({ title: nameOf(of(r)), sub: <>{dateFr(r.paid_on)} · {of(r).invoice.number}<br />{[r.amount < 0 ? "Remboursement" : null, methodName(r), refOf(r)].filter(Boolean).join(" · ")}</>, value: euros(r.amount) })}
        action={pay ? (r) => { const e = editable(r), v = of(r), from = fromBank.get(r.id); return e && from ? (from.m.provider === "whop" && isShort(from.m) ? <LowerButton small id={from.m.id} amount={from.m.amount} /> : <UndoMatchButton whop={from.m.provider === "whop"} matches={[from.match]} what={v.invoice.number} />) : e ? <><PaymentButton invoice={payable(v, nameOf(v))} payment={e} today={today} variant="ghost" className="max-lg:border max-lg:border-mk-input">Modifier</PaymentButton><RemovePaymentButton payment={e} variant="ghost" className="text-mk-logout max-lg:border max-lg:border-mk-input" /></> : <PaymentButton invoice={payable(v, nameOf(v))} today={today} variant="ghost" className="max-lg:border max-lg:border-mk-input">Préciser</PaymentButton>; } : undefined}
        total={sum && rows.length ? { label: plural(sum.count, "paiement"), cells: { ht: euros(sum.ht), tva: euros(sum.tva), ttc: euros(sum.ttc) } } : undefined}
        filters={posed(params, ["q", "moyen"])} empty={{ icon: Banknote, title: "Aucun paiement sur cette période", description: "Change de période, ou enregistre un paiement sur une facture émise.", action: pay && open.length ? <PaymentButton variant="primary" invoices={open} today={today} /> : undefined }} />
      {pay && open.length ? <PayFab invoices={open} today={today} /> : null}
    </>
  );
}
