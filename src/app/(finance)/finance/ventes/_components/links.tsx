"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { linkSale, linkSaleClient } from "@/lib/actions/finance";
import { sendToStudioAction } from "@/lib/actions/marketing-studio";
import { ActionButton } from "../../_components/action-button";
import { ActionMessage, FORM_BTN, FORM_BTN_LIGHT } from "../../_components/action-form";
import { ClientField, PickField, type PickItem } from "../../_components/fields";
import { FormSheet, Sheet, SheetFooter } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";

/** Rattache à la vente une facture déjà faite. Le serveur prévient si le montant signé est dépassé. */
export function LinkInvoice({ prospectId, invoices }: { prospectId: string; invoices: PickItem[] }) {
  const [open, setOpen] = React.useState(false);
  return <><Button variant="outline" className={BTN_LIGHT} onClick={() => setOpen(true)}>Relier une facture</Button>{open ? <LinkForm prospectId={prospectId} invoices={invoices} onClose={() => setOpen(false)} /> : null}</>;
}
function LinkForm({ prospectId, invoices, onClose }: { prospectId: string; invoices: PickItem[]; onClose: () => void }) {
  const a = useFinanceAction(), [id, setId] = React.useState<string | null>(null);
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Relier une facture existante" action={a} submitLabel="Relier" disabled={!id} onSubmit={() => { if (id) a.run(() => linkSale({ invoice_id: id, prospect_id: prospectId }), { success: "Facture reliée à la vente", onDone: onClose }); }}>
      <PickField label="Facture" items={invoices} value={id} onChange={setId} search="Numéro, client, montant…" nothing="Aucune facture à relier : elles ont toutes déjà une vente, ou sont au nom d'un autre client." />
    </FormSheet>
  );
}
export function UnlinkInvoice({ id, name }: { id: string; name: string }) {
  return <ActionButton variant="ghost" className="max-lg:border max-lg:border-mk-input" run={() => linkSale({ invoice_id: id, prospect_id: null })} success="Facture détachée" ask={{ title: "Détacher de la vente ?", description: `${name} reste comme avant, mais ne compte plus dans cette vente.`, confirmLabel: "Détacher" }}>Détacher</ActionButton>;
}

type Clients = React.ComponentProps<typeof ClientField>["clients"];
/** Client de Studio de cette vente : relier un client existant, ou le créer comme depuis Marketing. Administrateur seulement. */
export function SaleClientActions({ prospectId, name, clientId, clients }: { prospectId: string; name: string; clientId: string | null; clients: Clients }) {
  const [open, setOpen] = React.useState<"relier" | "creer" | null>(null), close = () => setOpen(null);
  return (
    <div className="flex flex-wrap gap-2">
      {clientId ? null : <Button className={BTN} onClick={() => setOpen("creer")}>Créer le client</Button>}
      <Button variant="outline" className={BTN_LIGHT} onClick={() => setOpen("relier")}>{clientId ? "Changer de client" : "Relier un client"}</Button>
      {open === "relier" ? <ClientForm prospectId={prospectId} clientId={clientId} clients={clients} onClose={close} /> : null}
      {open === "creer" ? <CreateClient prospectId={prospectId} name={name} onClose={close} onLink={() => setOpen("relier")} /> : null}
    </div>
  );
}
function ClientForm({ prospectId, clientId, clients, onClose }: { prospectId: string; clientId: string | null; clients: Clients; onClose: () => void }) {
  const a = useFinanceAction(), [id, setId] = React.useState(clientId);
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Relier un client de Studio" action={a} submitLabel="Relier" disabled={!id || id === clientId} onSubmit={() => { if (id) a.run(() => linkSaleClient({ prospect_id: prospectId, client_id: id }), { success: "Client relié à la vente", onDone: onClose }); }}>
      <ClientField clients={clients} value={id} onChange={setId} />
    </FormSheet>
  );
}
/** La liaison Marketing → Studio décide : elle crée, relie au même e-mail, ou explique pourquoi il faut choisir. Sa phrase reste à l'écran. */
function CreateClient({ prospectId, name, onClose, onLink }: { prospectId: string; name: string; onClose: () => void; onLink: () => void }) {
  const router = useRouter(), a = useFinanceAction(), [said, setSaid] = React.useState<string | null>(null);
  const send = (other: boolean) => a.run(() => sendToStudioAction(prospectId, other ? { kind: "autre" } : null), { refresh: true, onDone: (n) => { if (n.ok) { toast.success(n.text); onClose(); } else setSaid(n.text); } });
  const shut = () => { if (a.pending) return; if (a.error) router.refresh(); onClose(); };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) shut(); }} title="Créer le client dans Studio" description={said ? undefined : `« ${name} » entre en onboarding dans Studio, avec ses premières tâches.`} keep={() => a.pending}>
      {said ? <p role="alert" className="text-[15px] leading-relaxed text-mk-strong">{said}</p> : null}
      <ActionMessage action={a} className={said ? "mt-3" : undefined} />
      <SheetFooter>
        {said ? <Button type="button" variant="outline" className={FORM_BTN_LIGHT} disabled={a.pending} onClick={onLink}>Relier un client</Button> : <Button type="button" variant="outline" className={FORM_BTN_LIGHT} disabled={a.pending} onClick={shut}>Annuler</Button>}
        <Button type="button" className={FORM_BTN} loading={a.pending} disabled={a.resting} onClick={() => send(said !== null)}>{said ? "Créer un autre client" : "Créer le client"}</Button>
      </SheetFooter>
    </Sheet>
  );
}
