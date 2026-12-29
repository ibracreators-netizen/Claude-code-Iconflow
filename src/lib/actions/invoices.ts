"use server";
import { revalidatePath } from "next/cache";
import { getStoreFor } from "@/lib/auth/session";
import { run } from "@/lib/actions/result";
import { dayOf } from "@/lib/finance/calc";
import { isProvisional, issueWarnings } from "@/lib/finance/rules";
import type { Invoice } from "@/lib/data/types";

type InvoiceEdit = Partial<Pick<Invoice, "lines" | "notes" | "issue_date" | "due_date" | "type" | "client_id">>;
const refresh = (id?: string) => { revalidatePath("/studio/factures"); revalidatePath("/app/factures"); if (id) revalidatePath(`/studio/factures/${id}`); };

export async function createInvoice(input: Pick<Invoice, "client_id" | "type"> & Partial<Pick<Invoice, "lines" | "notes" | "issue_date" | "due_date" | "status">>) {
  return run(async () => { const s = await getStoreFor("factures"); const r = await s.createInvoice(input); refresh(); return r; });
}
/** Refusé par le magasin si la pièce est émise (règles : finance/rules.ts) ; ses notes et son échéance restent modifiables. */
export async function updateInvoice(id: string, patch: InvoiceEdit) {
  return run(async () => { const s = await getStoreFor("factures"); const r = await s.updateInvoice(id, patch); refresh(id); return r; });
}
/** `patch` : enregistré en même temps que le statut (envoyer un brouillon qu'on vient de modifier). Tout passe, ou rien. */
export async function setInvoiceStatus(id: string, status: Invoice["status"], patch: InvoiceEdit = {}) {
  return run(async () => { const s = await getStoreFor("factures"); const r = await s.updateInvoice(id, { ...patch, status }); refresh(id); return r; });
}
/** À confirmer avant d'envoyer un brouillon : les phrases de Finance (date avant la dernière pièce émise du même type, ou à venir). Rien n'est bloqué. */
export async function issueCheck(id: string, issueDate?: string) {
  return run(async () => {
    const list = await (await getStoreFor("factures")).invoices(), i = list.find((x) => x.id === id);
    return i ? issueWarnings(i, issueDate ?? i.issue_date, list, dayOf(new Date())) : [];
  });
}
export async function deleteInvoice(id: string) {
  return run(async () => { const s = await getStoreFor("factures"); await s.deleteInvoice(id); refresh(); });
}
/** Factures et avoirs numérotés d'un client : la suppression définitive du client les efface, paiements compris. */
export async function issuedPiecesOf(clientId: string) {
  return run(async () => {
    const list = (await (await getStoreFor("factures")).invoices({ clientId })).filter((i) => i.status !== "brouillon" && !isProvisional(i.number));
    const count = (type: Invoice["type"]) => list.filter((i) => i.type === type).length;
    return { factures: count("facture"), avoirs: count("avoir") };
  });
}
