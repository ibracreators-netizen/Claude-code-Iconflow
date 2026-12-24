"use server";
import { revalidatePath } from "next/cache";
import { getStoreFor } from "@/lib/auth/session";
import { run } from "@/lib/actions/result";
import { isProvisional } from "@/lib/finance/rules";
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
export async function deleteInvoice(id: string) {
  return run(async () => { const s = await getStoreFor("factures"); await s.deleteInvoice(id); refresh(); });
}
/** Pièces numérotées d'un client, qui disparaîtraient avec lui (suppression définitive d'un client). */
export async function issuedPiecesOf(clientId: string) {
  return run(async () => {
    const list = (await (await getStoreFor("factures")).invoices({ clientId })).filter((i) => i.status !== "brouillon" && !isProvisional(i.number));
    const count = (type: Invoice["type"]) => list.filter((i) => i.type === type).length;
    return { factures: count("facture"), avoirs: count("avoir"), devis: count("devis") };
  });
}
