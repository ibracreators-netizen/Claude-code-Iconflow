"use client";
import { useRouter } from "next/navigation";
import { createRetainerInvoice } from "@/lib/actions/finance";
import { ActionButton } from "../../_components/action-button";

/** Brouillon du forfait d'un client pour ce mois. On reste sur la liste : il y en a souvent plusieurs à préparer d'affilée. */
export function RetainerButton({ client, month }: { client: { id: string; name: string }; month: string }) {
  const router = useRouter();
  return (
    <ActionButton run={(confirm, id) => createRetainerInvoice({ id, client_id: client.id, month, confirm })} className="shrink-0" aria-label={`Créer le brouillon de ${client.name}`}
      success={(d) => (d.existing ? `Le brouillon de ${client.name} existait déjà` : `Brouillon créé pour ${client.name}`)} onDone={(d) => { if (d.existing) router.push(`/finance/factures/${d.piece.id}`); }}>Créer le brouillon</ActionButton>
  );
}
