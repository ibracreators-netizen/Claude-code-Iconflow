import { notFound } from "next/navigation";
import { requireAgency } from "@/lib/auth/session";
import { invoiceLedger, pieceActions, pieceLinks, pieceName, pieceState } from "@/lib/data/invoices";
import { isIssued } from "@/lib/finance/calc";
import { PAYMENT_METHODS } from "@/lib/finance/types";
import { canAccessSpace } from "@/lib/permissions";
import { InvoiceEditor } from "./editor";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const store = await requireAgency("factures"); const inv = await store.invoice(id);
  return { title: inv ? pieceName(inv) : "Facture" };
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await requireAgency("factures");
  const found = await store.invoice(id);
  if (!found) notFound();
  const [client, ledger] = await Promise.all([store.client(found.client_id), invoiceLedger(store, { clientId: found.client_id })]);
  const view = ledger.byId.get(id);
  if (!view) notFound(); // supprimée entre les deux lectures
  const { invoice } = view, { origin, credits, billed } = pieceLinks(view, ledger);
  const linked = [...(origin ? [ledger.byId.get(origin.id)!] : []), ...credits, ...billed];
  // Paiements et avoirs reliés se saisissent dans Finance : on n'en parle que si la base les connaît (migration 0030) et si ce compte y a accès.
  const finance = invoice.origin_id !== undefined && canAccessSpace(store.session.profile, "finance");
  return (
    <InvoiceEditor key={`${invoice.id}-${invoice.updated_at}`} invoice={invoice} client={client} finance={finance} state={pieceState(view, ledger)} can={pieceActions(view, ledger)}
      money={invoice.type === "facture" && isIssued(invoice) ? {
        ttc: view.ttc, credited: view.credited, due: view.due, refund: view.refund,
        receipts: view.receipts.map((r) => ({ id: r.id, amount: r.amount, paid_on: r.paid_on, label: r.implicit ? "Marquée payée" : r.amount < 0 ? "Remboursement" : r.method ? PAYMENT_METHODS[r.method] : "Paiement" })),
      } : null}
      links={linked.map((v) => ({ id: v.invoice.id, name: pieceName(v.invoice), ttc: v.invoice.type === "avoir" ? -v.ttc : v.ttc, state: pieceState(v, ledger) }))} />
  );
}
