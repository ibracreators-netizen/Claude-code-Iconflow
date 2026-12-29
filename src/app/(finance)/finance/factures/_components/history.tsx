import * as React from "react";
import Link from "next/link";
import { Banknote, CreditCard, FileCheck2, FileMinus2, FileText, Handshake, Landmark, type LucideIcon, Send } from "lucide-react";
import { Panel } from "@/components/marketing/kit";
import { pieceLinks, pieceName, pieceState } from "@/lib/data/invoices";
import { isShort } from "@/lib/finance/bank";
import type { Movement } from "@/lib/finance/bank-types";
import type { InvoiceView, Ledger } from "@/lib/finance/calc";
import { PAYMENT_METHODS, saleName, type Sale } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { PaymentButton, RemovePaymentButton } from "../../_components/payment-sheet";
import { StatePill } from "../../_components/state-pill";
import { dateFr, euros } from "../../_lib/format";
import { editable, payable } from "../../_lib/payable";
import { LowerButton, TakenButton, UndoMatchButton } from "../../encaissements/_components/transfer-actions";

const ROW = "flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left sm:px-5";
function Body({ icon: Icon, title, sub, amount, note }: { icon: LucideIcon; title: string; sub?: string; amount?: string; note?: React.ReactNode }) {
  return (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-mk-chip text-mk-icon"><Icon className="size-[18px]" strokeWidth={1.8} aria-hidden /></span>
      <span className="min-w-0 flex-1 whitespace-normal"><span className="block text-[15px] font-medium leading-snug text-mk-strong [overflow-wrap:anywhere]">{title}</span>{sub ? <span className="block text-[13px] font-normal leading-snug text-mk-sub [overflow-wrap:anywhere]">{sub}</span> : null}</span>
      {amount || note ? <span className="flex shrink-0 flex-col items-end gap-1">{amount ? <span className="text-[15px] font-semibold text-mk-strong tabular-nums">{amount}</span> : null}{note}</span> : null}
    </>
  );
}
const LINK = cn(ROW, "transition hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent");

/** Tout ce qui est rattaché à une pièce, chaque élément s'ouvre : devis d'origine, vente, émission, paiements, avoirs, factures nées du devis. */
export function History({ view: v, ledger, sale, saleHref, client, today, pay, transfers }: { view: InvoiceView; ledger: Ledger; sale: Sale | null; saleHref: string | null; client: string; today: string; pay: boolean; /** Virements reçus, par paiement qu'ils expliquent. */ transfers: ReadonlyMap<string, Movement> }) {
  const i = v.invoice, links = pieceLinks(v, ledger), rows: { day: string; rank: number; key: string; node: React.ReactNode }[] = [];
  const piece = (id: string, day: string, rank: number, icon: LucideIcon, title: string, sub: string, amount?: string, note?: React.ReactNode) => rows.push({ day, rank, key: id, node: <Link href={`/finance/factures/${id}`} className={LINK}><Body {...{ icon, title, sub, amount, note }} /></Link> });
  if (sale) rows.push({ day: "", rank: 0, key: "vente", node: saleHref ? <Link href={saleHref} className={LINK}><Body icon={Handshake} title={`Vente ${saleName(sale)}`} sub={`Signée le ${dateFr(sale.signed_at)}`} amount={sale.amount_ht === null ? undefined : `${euros(sale.amount_ht)} HT`} /></Link> : <div className={ROW}><Body icon={Handshake} title={`Vente ${saleName(sale)}`} sub={`Signée le ${dateFr(sale.signed_at)}`} /></div> });
  if (links.origin) { const o = links.origin, ov = ledger.byId.get(o.id); piece(o.id, "", 1, FileText, `${o.type === "devis" ? "Devis d'origine" : "Facture corrigée"} ${pieceName(o)}`, `Du ${dateFr(o.issue_date)}`, ov && `${euros(ov.ttc)}`); }
  if (i.status !== "brouillon") rows.push({ day: i.issue_date, rank: 2, key: "emission", node: <div className={ROW}><Body icon={Send} title={i.type === "facture" ? "Facture émise" : i.type === "devis" ? "Devis émis" : "Avoir émis"} sub={dateFr(i.issue_date)} amount={euros(v.ttc)} /></div> });
  if (i.type === "devis" && i.status === "payee") rows.push({ day: i.paid_at?.slice(0, 10) ?? i.issue_date, rank: 3, key: "accepte", node: <div className={ROW}><Body icon={FileCheck2} title="Accepté par le client" sub={dateFr(i.paid_at)} /></div> });
  for (const c of links.credits) piece(c.invoice.id, c.invoice.issue_date, 4, FileMinus2, c.invoice.status === "brouillon" ? "Avoir en préparation" : `Avoir ${c.invoice.number}`, dateFr(c.invoice.issue_date), euros(-c.ttc), <StatePill state={pieceState(c, ledger)} />);
  for (const f of links.billed) piece(f.invoice.id, f.invoice.issue_date, 5, FileText, f.invoice.status === "brouillon" ? "Facture en brouillon" : `Facture ${f.invoice.number}`, dateFr(f.invoice.issue_date), euros(f.ttc), <StatePill state={pieceState(f, ledger)} />);
  for (const r of v.receipts) {
    const from = transfers.get(r.id);
    if (from) {
      const taken = from.status === "annule", short = isShort(from), whop = from.provider === "whop", match = from.matches.find((x) => x.payment_id === r.id)!;
      rows.push({ day: r.paid_on, rank: 3, key: r.id, node: (
        <div className="flex items-center pr-2 sm:pr-3">
          <div className={cn(ROW, "min-w-0 flex-1 pr-2")}><Body icon={whop ? CreditCard : Landmark} title={whop ? (taken ? "Remboursé sur Whop" : "Payé sur Whop") : taken ? "Virement repris par la banque" : "Virement Airwallex"} sub={[dateFr(r.paid_on), taken ? "à retirer" : short ? `${whop ? "il n'en reste" : "la banque n'a reçu"} que ${euros(from.amount)}` : whop && from.dispute ? "contesté par le client" : match.auto ? "rattaché tout seul" : null].filter(Boolean).join(" · ")} amount={euros(r.amount)} /></div>
          {!pay ? null : taken ? <TakenButton payments={[r.id]} what={`${i.number} est`} small /> : whop && short ? <LowerButton small id={from.id} amount={from.amount} /> : <UndoMatchButton whop={whop} matches={[match]} what={i.number} className="shrink-0 px-2.5 max-lg:border-0 lg:px-2.5" />}
        </div>
      ) });
      continue;
    }
    const e = editable(r), back = r.amount < 0, sub = [dateFr(r.paid_on), r.method ? PAYMENT_METHODS[r.method] : null, r.reference, r.note].filter(Boolean).join(" · ");
    const body = <Body icon={Banknote} title={r.implicit ? "Marquée payée, sans détail" : back ? "Remboursement" : "Paiement reçu"} sub={sub} amount={euros(r.amount)} />;
    rows.push({ day: r.paid_on, rank: 3, key: r.id, node: e && pay ? (
      <div className="flex items-center pr-2 sm:pr-3">
        <PaymentButton variant="ghost" invoice={payable(v, client)} payment={e} today={today} aria-label={`Modifier : ${back ? "remboursement" : "paiement"} de ${euros(Math.abs(r.amount))}, le ${dateFr(r.paid_on)}`} className={cn(LINK, "h-auto min-w-0 flex-1 justify-start rounded-none pr-2 active:scale-100 sm:pl-5 lg:h-auto lg:pl-5 [&_svg]:size-[18px]")}>{body}</PaymentButton>
        <RemovePaymentButton payment={e} variant="ghost" className="shrink-0 px-2.5 text-mk-logout lg:px-2.5" />
      </div>
    ) : <div className={ROW}>{body}</div> });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank);
  return <Panel title="Historique" flush><ul className="divide-y divide-mk-line">{rows.map((r) => <li key={r.key}>{r.node}</li>)}</ul></Panel>;
}
