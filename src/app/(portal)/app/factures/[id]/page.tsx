import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";
import { requireClient } from "@/lib/auth/session";
import { invoiceLedger, pieceLinks, pieceName, pieceState, type PieceView } from "@/lib/data/invoices";
import { lineHt } from "@/lib/data/money";
import { INVOICE_TYPE } from "@/lib/data/types";
import { isIssued } from "@/lib/finance/calc";
import { splitNote } from "@/lib/finance/paylink";
import { displayNumber } from "@/lib/finance/rules";
import { fmt } from "@/lib/utils";
import { PageHeader } from "@/components/ui/misc";
import { InvoiceState } from "@/components/shared/invoice-state";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const store = await requireClient(); const i = await store.invoice(id);
  return { title: i ? pieceName(i) : "Facture" };
}

/** Où en est le règlement, en une phrase, pour celui qui paie. */
function situation(v: PieceView): { text: string; late?: boolean } | null {
  const { due_date } = v.invoice;
  if (v.refund) return { text: `Un trop-perçu de ${fmt.eurCents(v.refund)} vous sera remboursé.` };
  if (v.state === "en_retard") return { text: `Échéance dépassée depuis le ${fmt.dateLong(due_date)}`, late: true };
  if (v.due) return { text: `Au plus tard le ${fmt.dateLong(due_date)}` };
  if (v.state === "payee" && v.lastPaidOn) return { text: `Réglée le ${fmt.dateLong(v.lastPaidOn)}, merci !` };
  return null;
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await requireClient();
  const found = await store.invoice(id);
  if (!found) notFound();
  const [client, ledger] = await Promise.all([store.client(found.client_id), invoiceLedger(store, { clientId: store.clientId })]);
  const view = ledger.byId.get(id);
  if (!view) notFound(); // repassée en brouillon entre les deux lectures
  const { invoice: inv, groups } = view, state = pieceState(view, ledger, true), { origin, credits } = pieceLinks(view, ledger);
  const bill = inv.type === "facture" && isIssued(inv), now = bill ? situation(view) : null, name = `${INVOICE_TYPE[inv.type]} ${displayNumber(inv)}`;
  const note = inv.type === "facture" ? splitNote(inv.notes) : { link: null, text: inv.notes ?? "" }, pay = bill && view.due > 0 ? note.link : null;
  const minus = [
    ...credits.filter((c) => isIssued(c.invoice)).map((c) => ({ id: c.invoice.id, label: `Avoir ${displayNumber(c.invoice)}`, value: -c.ttc, href: `/app/factures/${c.invoice.id}` })),
    ...view.receipts.map((r) => ({ id: r.id, label: `${r.amount < 0 ? "Remboursé" : "Payé"} le ${fmt.dateLong(r.paid_on)}`, value: -r.amount, href: null })),
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader crumbs={[{ label: "Factures", href: "/app/factures" }, { label: displayNumber(inv) }]} title={name} description={<InvoiceState state={state} />}
        actions={<a href={`/print/factures/${inv.id}${store.preview ? "?vue=client" : ""}`} target="_blank" className="inline-flex h-11 items-center gap-2 rounded-md bg-surface-2 px-3.5 text-[13.5px] font-medium hairline transition hover:bg-surface-3 sm:h-9"><Printer className="size-4" />Imprimer / PDF</a>} />
      <article className="card p-5 sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border pb-6">
          <div className="flex items-center gap-3"><Image src="/brand/studio-icon-192.png" alt="" width={40} height={40} className="rounded-lg" /><div><p className="text-[16px] font-semibold tracking-tight">icon-flow</p><p className="text-[12px] text-muted">Agence créative · payée aux résultats</p></div></div>
          <div className="sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{INVOICE_TYPE[inv.type]}</p><p className="font-mono text-[18px] font-semibold">{displayNumber(inv)}</p>
            <p className="text-[12.5px] text-muted">{inv.type === "facture" ? "Émise" : "Émis"} le {fmt.dateLong(inv.issue_date)}</p>
            {inv.type === "avoir" ? null : <p className="text-[12.5px] text-muted">{inv.type === "devis" ? "Valable jusqu'au" : "Échéance"} {fmt.dateLong(inv.due_date)}</p>}
            {origin ? <p className="text-[12.5px] text-muted">{inv.type === "avoir" ? "Avoir sur la facture" : "Suite au devis"} <Link href={`/app/factures/${origin.id}`} className="font-medium text-accent-2 underline-offset-4 hover:underline">{displayNumber(origin)}</Link></p> : null}
          </div>
        </header>
        <div className="grid gap-6 py-6 sm:grid-cols-2">
          <div className="min-w-0"><Title>{inv.type === "facture" ? "Facturé à" : "Destinataire"}</Title><p className="mt-1 text-[14px] font-medium">{client?.name}</p>{client?.city ? <p className="text-[13px] text-muted">{client.city}</p> : null}{client?.contact_email ? <p className="break-words text-[13px] text-muted">{client.contact_email}</p> : null}</div>
          {bill && view.state !== "creditee" ? (
            <div className="sm:text-right"><Title>Reste à régler</Title><p className="mt-1 text-[24px] font-semibold tracking-tight tabular">{fmt.eurCents(view.due)}</p>{now ? <p className={now.late ? "text-[13px] text-danger" : "text-[13px] text-muted"}>{now.text}</p> : null}{pay ? <a href={pay} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex h-11 items-center rounded-md bg-accent px-5 text-[14px] font-semibold text-accent-fg transition hover:brightness-110">Payer en ligne</a> : null}</div>
          ) : <div className="sm:text-right"><Title>État</Title><p className="mt-1.5"><InvoiceState state={state} /></p>{now ? <p className="mt-1 text-[13px] text-muted">{now.text}</p> : null}</div>}
        </div>
        <table className="w-full text-[13.5px]">
          <thead><tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted"><th className="py-2">Désignation</th><th className={`${CELL} py-2`}>Qté</th><th className={`${CELL} py-2`}>PU HT</th><th className={`${CELL} py-2`}>TVA</th><th className="py-2 pl-3 text-right">Total HT</th></tr></thead>
          <tbody>{inv.lines.map((l) => (
            <tr key={l.id} className="border-b border-border align-top">
              <td className="py-3 pr-3">{l.label}<span className="mt-0.5 block text-[12.5px] text-muted tabular sm:hidden">{fmt.num(l.qty)} × {fmt.eurCents(l.unit_price)} · TVA {fmt.num(l.vat_pct)} %</span></td>
              <td className={CELL}>{fmt.num(l.qty)}</td><td className={CELL}>{fmt.eurCents(l.unit_price)}</td><td className={CELL}>{fmt.num(l.vat_pct)} %</td>
              <td className="whitespace-nowrap py-3 pl-3 text-right font-medium tabular">{fmt.eurCents(lineHt(l))}</td>
            </tr>
          ))}</tbody>
        </table>
        <dl className="ml-auto mt-6 w-full max-w-sm space-y-1.5 text-[13.5px]">
          <Row label="Total HT" value={view.ht} />
          {groups.map((g) => <Row key={g.pct} label={`TVA ${fmt.num(g.pct)} %`} value={g.tva} />)}
          <Row label="Total TTC" value={view.ttc} strong />
          {bill && minus.length ? <>{minus.map((m) => <Row key={m.id} label={m.href ? <Link href={m.href} className="underline-offset-4 hover:underline">{m.label}</Link> : m.label} value={m.value} />)}<Row label={view.refund ? "À vous rembourser" : "Reste à régler"} value={view.refund || view.due} strong /></> : null}
        </dl>
        {note.text ? <p className="mt-8 whitespace-pre-line rounded-lg bg-surface-2 px-4 py-3 text-[13px] text-fg-2">{note.text}</p> : null}
        <p className="mt-8 text-[12px] text-muted">Merci pour votre confiance. Une question ? Écrivez-nous dans la messagerie de votre espace.</p>
      </article>
    </div>
  );
}

/** Colonnes de détail : sur téléphone elles passent sous la désignation. */
const CELL = "hidden whitespace-nowrap py-3 pl-3 text-right tabular sm:table-cell";
const Title = ({ children }: { children: React.ReactNode }) => <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{children}</p>;
const Row = ({ label, value, strong }: { label: React.ReactNode; value: number; strong?: boolean }) => <div className={strong ? "flex justify-between gap-4 border-t border-border pt-2 text-[16px] font-semibold" : "flex justify-between gap-4"}><dt className={strong ? undefined : "text-muted"}>{label}</dt><dd className="whitespace-nowrap tabular">{fmt.eurCents(value)}</dd></div>;
