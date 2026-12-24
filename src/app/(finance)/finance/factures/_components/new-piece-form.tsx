"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { createDraft } from "@/lib/actions/finance";
import { MkHeaderTitle } from "@/components/marketing/chrome";
import { CARD } from "@/components/marketing/kit";
import { cn } from "@/lib/utils";
import { ActionForm } from "../../_components/action-form";
import { ClientField, SaleField, SegmentField, SwitchField, type PickableSale } from "../../_components/fields";
import { useFinanceAction } from "../../_components/use-action";
import { euros } from "../../_lib/format";

/** Le strict nécessaire : quoi, pour qui, et la vente si elle existe. Le reste se remplit sur la fiche du brouillon. */
export function NewPieceForm({ type: first, clients, client: firstClient, sales, sale: firstSale, left, rates }: {
  type: "facture" | "devis"; clients: { id: string; name: string; contact_email: string | null }[]; client: string | null; sales: PickableSale[]; sale: string | null;
  /** Reste à facturer HT de chaque vente ; taux de TVA proposé (celui du client, sinon des réglages). */
  left: Record<string, number>; rates: { base: number; byClient: Record<string, number> } | null;
}) {
  const router = useRouter(), a = useFinanceAction();
  const [type, setType] = React.useState(first), [client, setClient] = React.useState(firstClient), [sale, setSale] = React.useState(firstSale), [fill, setFill] = React.useState(true);
  const rest = sale ? left[sale] ?? 0 : 0, vat = rates && client ? rates.byClient[client] ?? rates.base : null, offer = type === "facture" && rest > 0 && vat !== null;
  const pickSale = (id: string | null) => { setSale(id); const of = sales.find((s) => s.prospect_id === id)?.client_id; if (of) setClient(of); };
  const send = () => {
    if (!client) return a.fail("Choisis le client.");
    a.run(() => createDraft({ id: a.id, type, client_id: client, prospect_id: sale, ...(offer && fill ? { lines: [{ label: "Prestation", qty: 1, unit_price: rest, vat_pct: vat }] } : {}) }), { success: "Brouillon créé", onDone: (d) => router.replace(`/finance/factures/${d.piece.id}`) });
  };
  return (
    <>
      <MkHeaderTitle title={type === "devis" ? "Nouveau devis" : "Nouvelle facture"} />
      <ActionForm action={a} submitLabel="Créer le brouillon" onSubmit={send} className={cn(CARD, "p-4 sm:p-5")}>
        <SegmentField label="Type de pièce" hideLabel value={type} onChange={setType} options={[{ value: "facture", label: "Facture" }, { value: "devis", label: "Devis" }]} />
        <ClientField clients={clients} value={client} onChange={setClient} />
        {sales.length ? <SaleField sales={sales} clientId={client} value={sale} onChange={pickSale} none="Aucune vente" optional /> : null}
        {offer ? <SwitchField label="Reprendre le reste à facturer" hint={`${euros(rest)} HT, que tu pourras modifier`} value={fill} onChange={setFill} /> : null}
      </ActionForm>
    </>
  );
}
