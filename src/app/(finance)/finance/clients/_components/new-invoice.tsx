"use client";
import { useRouter } from "next/navigation";
import { createDraft } from "@/lib/actions/finance";
import { ActionButton } from "../../_components/action-button";

/** Ouvre un brouillon pour ce client, à compléter sur la fiche de la facture. */
export function NewInvoice({ clientId }: { clientId: string }) {
  const router = useRouter();
  return <ActionButton variant="primary" run={(_, id) => createDraft({ id, type: "facture", client_id: clientId })} success="Brouillon créé" onDone={(d) => router.push(`/finance/factures/${d.piece.id}`)}>Nouvelle facture</ActionButton>;
}
