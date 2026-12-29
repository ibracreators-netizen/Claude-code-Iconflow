import Link from "next/link";
import { Wallet } from "lucide-react";
import { requireClient } from "@/lib/auth/session";
import { invoiceLedger, pieceState } from "@/lib/data/invoices";
import { INVOICE_TYPE } from "@/lib/data/types";
import { collected, outstanding } from "@/lib/finance/calc";
import { displayNumber } from "@/lib/finance/rules";
import { fmt } from "@/lib/utils";
import { PageHeader, EmptyState, Table, Th, Td, Tr, Stat } from "@/components/ui/misc";
import { InvoiceState } from "@/components/shared/invoice-state";

export const metadata = { title: "Factures" };

const day = (d: string) => fmt.date(d, { day: "numeric", month: "short", year: "numeric" });

export default async function InvoicesPage() {
  const store = await requireClient();
  const ledger = await invoiceLedger(store, { clientId: store.clientId });
  const open = outstanding(ledger), year = ledger.today.slice(0, 4), paidYear = collected(ledger, { from: `${year}-01-01`, to: `${year}-12-31` }).ttc;
  const next = ledger.views.filter((v) => v.due > 0 && v.state !== "en_retard").map((v) => v.invoice.due_date).sort()[0];
  const rows = ledger.views.map((v) => {
    const i = v.invoice, due = v.due > 0 ? fmt.eurCents(v.due) : null;
    return { i, due, part: due && v.due !== v.ttc ? due : null, state: pieceState(v, ledger, true), ttc: fmt.eurCents(i.type === "avoir" ? -v.ttc : v.ttc) };
  });
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espace" title="Factures & devis" description="Vos documents de facturation, téléchargeables à tout moment." />
      {rows.length ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Reste à régler" value={fmt.eurCents(open.due)} tone={open.lateCount ? "danger" : open.due ? "warning" : "neutral"} hint={open.lateCount ? `dont ${fmt.eurCents(open.late)} en retard` : next ? `Prochaine échéance le ${day(next)}` : "Tout est à jour, merci !"} />
            <Stat label={`Réglé en ${year}`} value={fmt.eurCents(paidYear)} tone="accent" info="Paiements reçus depuis le 1er janvier, TTC." />
          </div>
          {/* Téléphone : une ligne par pièce, sans défilement de côté. */}
          <ul className="card divide-y divide-border md:hidden">
            {rows.map(({ i, due, part, state, ttc }) => (
              <li key={i.id}>
                <Link href={`/app/factures/${i.id}`} className="block px-4 py-3">
                  <span className="flex items-baseline justify-between gap-3 text-[14px] font-medium"><span className="truncate">{displayNumber(i)}</span><span className="shrink-0 tabular">{ttc}</span></span>
                  <span className="mt-2 flex items-center justify-between gap-3 text-[12.5px] text-muted"><span className="flex min-w-0 items-center gap-2"><InvoiceState state={state} />{i.type !== "facture" ? INVOICE_TYPE[i.type] : due ? <span className="truncate">Échéance {day(i.due_date)}</span> : null}</span></span>
                  {part ? <span className="mt-1.5 block text-[13px]">Reste à régler : <span className="font-medium tabular">{part}</span></span> : null}
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table>
              <thead><tr><Th>Numéro</Th><Th>Type</Th><Th>État</Th><Th>Émise le</Th><Th>Échéance</Th><Th className="text-right">Montant TTC</Th><Th className="text-right">Reste à régler</Th></tr></thead>
              <tbody>{rows.map(({ i, due, state, ttc }) => (
                <Tr key={i.id}><Td className="whitespace-nowrap"><Link href={`/app/factures/${i.id}`} className="font-mono text-[13px] font-medium hover:underline underline-offset-4">{displayNumber(i)}</Link></Td><Td>{INVOICE_TYPE[i.type]}</Td><Td><InvoiceState state={state} /></Td><Td className="whitespace-nowrap text-muted">{day(i.issue_date)}</Td><Td className="whitespace-nowrap text-muted">{i.type === "avoir" ? "—" : day(i.due_date)}</Td><Td className="whitespace-nowrap text-right font-medium tabular">{ttc}</Td><Td className="whitespace-nowrap text-right tabular">{due ?? <span className="text-muted-2">—</span>}</Td></Tr>
              ))}</tbody>
            </Table>
          </div>
        </>
      ) : <div className="card"><EmptyState icon={Wallet} title="Aucune facture" description="Vos factures et devis apparaîtront ici dès leur émission." /></div>}
    </div>
  );
}
