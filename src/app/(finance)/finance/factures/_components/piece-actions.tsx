"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { acceptQuote, createCreditNote, duplicateInvoice, quoteToInvoice, refuseQuote, reopenInvoice, reopenQuote, saveClientBilling, saveIssued, undoManualPaid } from "@/lib/actions/finance";
import { BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import type { InvoiceType } from "@/lib/data/types";
import { joinNote, linkError, splitNote, type SavedLink } from "@/lib/finance/paylink";
import type { ClientBilling } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../_components/action-button";
import { AmountField, DateField, NoteField, SegmentField, TextField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { readAmount, UNREADABLE } from "../../_lib/amount";
import { euros } from "../../_lib/format";
import { PayLinkField } from "./pay-link-field";

const fiche = (id: string) => `/finance/factures/${id}`;
type Look = { className?: string };

export function DuplicateButton({ id, className }: Look & { id: string }) {
  const router = useRouter();
  return <ActionButton className={className} run={(_, new_id) => duplicateInvoice({ id, new_id })} success="Copie créée : tu es dessus" onDone={(d) => router.push(fiche(d.piece.id))}>Dupliquer</ActionButton>;
}
export function ReopenButton({ id, number, className }: Look & { id: string; number: string }) {
  return <ActionButton className={className} run={() => reopenInvoice({ id })} success="De nouveau en brouillon" ask={{ title: "Repasser en brouillon ?", description: `À faire seulement si ton client n'a pas encore reçu ${number}. Tu pourras corriger, puis émettre de nouveau : le numéro reste le même.`, confirmLabel: "Repasser en brouillon" }}>Repasser en brouillon</ActionButton>;
}
/** Facture marquée payée à la main dans Studio, sans paiement saisi. */
export function UndoPaidButton({ id, number, className, children = "Annuler « payée »" }: Look & { id: string; number: string; children?: React.ReactNode }) {
  return <ActionButton className={className} run={() => undoManualPaid({ id })} success={(d) => `${number} : ${euros(d.due)} à encaisser`} ask={{ title: "Annuler « payée » ?", description: `${number} a été marquée payée sans détail. Elle sera de nouveau à encaisser.`, confirmLabel: "Remettre à encaisser" }}>{children}</ActionButton>;
}

export function QuoteToInvoiceButton({ id, className }: Look & { id: string }) {
  const router = useRouter();
  return <ActionButton variant="primary" className={className} run={() => quoteToInvoice({ id })} success={(d) => d.warning ?? (d.existing ? "Ce devis avait déjà sa facture" : "Brouillon de facture créé")} onDone={(d) => router.push(fiche(d.piece.id))}>Transformer en facture</ActionButton>;
}
export function QuoteAnswer({ id, number, waiting, className }: Look & { id: string; number: string; waiting: boolean }) {
  if (!waiting) return <ActionButton className={className} run={() => reopenQuote({ id })} success={`${number} : de nouveau en attente`} ask={{ title: "Remettre en attente ?", description: `La réponse enregistrée pour ${number} sera effacée.`, confirmLabel: "Remettre en attente" }}>Remettre en attente</ActionButton>;
  return (
    <>
      <ActionButton variant="primary" className={className} run={() => acceptQuote({ id })} success={`${number} accepté`}>Accepter</ActionButton>
      <ActionButton className={className} run={() => refuseQuote({ id })} success={`${number} refusé`} ask={{ title: "Le client a refusé ?", description: `${number} sera marqué refusé. Tu pourras le remettre en attente.`, confirmLabel: "Marquer refusé" }}>Refuser</ActionButton>
    </>
  );
}

/** Avoir total ou partiel : il naît en brouillon, sur sa propre fiche, et s'émet comme une facture. */
export function CreditButton({ id, number, room, credited, className }: Look & { id: string; number: string; room: { ht: number; ttc: number }; credited: boolean }) {
  const [open, setOpen] = React.useState(false);
  return <><Button type="button" variant="outline" className={cn(BTN_LIGHT, className)} onClick={() => setOpen(true)}>Faire un avoir</Button>{open ? <CreditForm {...{ id, number, room, credited }} onClose={() => setOpen(false)} /> : null}</>;
}
function CreditForm({ id, number, room, credited, onClose }: { id: string; number: string; room: { ht: number; ttc: number }; credited: boolean; onClose: () => void }) {
  const router = useRouter(), a = useFinanceAction(), [kind, setKind] = React.useState<"total" | "partiel">("total"), [amount, setAmount] = React.useState(""), [notes, setNotes] = React.useState("");
  const send = () => {
    const ht = kind === "partiel" ? readAmount(amount) : null;
    if (kind === "partiel" && ht === null) return a.fail(amount.trim() ? UNREADABLE : "Saisis le montant HT de l'avoir.");
    a.run(() => createCreditNote({ invoice_id: id, amount_ht: ht, notes }), { success: (d) => (d.existing ? "Un avoir était déjà en préparation : le voici" : "Avoir en brouillon : vérifie-le, puis émets-le"), onDone: (d) => { onClose(); router.push(fiche(d.piece.id)); } });
  };
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Faire un avoir" description={`Sur la facture ${number}`} action={a} submitLabel="Préparer l'avoir" onSubmit={send}>
      <SegmentField label="Montant de l'avoir" hideLabel value={kind} onChange={(k) => { setKind(k); a.clear(); }} options={[{ value: "total", label: credited ? "Tout le reste" : "Total" }, { value: "partiel", label: "Partiel" }]} />
      {kind === "total" ? <p className="rounded-[10px] bg-mk-chip px-3.5 py-3 text-[14px] leading-relaxed text-mk-text">L&apos;avoir sera de <b className="font-semibold text-mk-strong">{euros(room.ttc)} TTC</b> ({euros(room.ht)} HT) : il annule {credited ? "ce que la facture vaut encore" : "toute la facture"}.</p>
        : <AmountField label="Montant HT" value={amount} onChange={setAmount} hint={`${euros(room.ht)} HT au plus`} />}
      <NoteField label="Motif, visible par ton client" value={notes} onChange={setNotes} placeholder="Une journée de tournage annulée…" />
    </FormSheet>
  );
}

/** Pièce émise : l'échéance, le lien de paiement et la note se modifient encore, rien d'autre. `pay` : facture qui se paie par lien. */
export function TermsButton({ id, type, updated_at, issue_date, due_date, notes, pay, className }: Look & { id: string; type: InvoiceType; updated_at: string; issue_date: string; due_date: string; notes: string | null; pay?: { links: SavedLink[]; due: number } }) {
  const [open, setOpen] = React.useState(false), props = { id, type, updated_at, issue_date, due_date, notes, pay };
  return <><Button type="button" variant="outline" className={cn(BTN_LIGHT, className)} onClick={() => setOpen(true)}>{type === "avoir" ? "Modifier la note" : type === "devis" ? "Modifier la validité" : pay ? "Échéance et lien" : "Modifier l'échéance"}</Button>{open ? <TermsForm {...props} onClose={() => setOpen(false)} /> : null}</>;
}
function TermsForm({ id, type, updated_at, issue_date, due_date, notes, pay, onClose }: Omit<React.ComponentProps<typeof TermsButton>, "className"> & { onClose: () => void }) {
  const a = useFinanceAction(), [due, setDue] = React.useState(due_date), first = pay ? splitNote(notes) : { link: null, text: notes ?? "" }, [note, setNote] = React.useState(first.text), [link, setLink] = React.useState(first.link ?? "");
  const send = () => { const wrong = pay ? linkError(link) : null; if (wrong) return a.fail(wrong); a.run(() => saveIssued({ id, updated_at, ...(type === "avoir" ? {} : { due_date: due }), notes: pay ? joinNote(note, link) : note }), { success: "Modification enregistrée", onDone: onClose }); };
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title={type === "avoir" ? "Modifier la note" : pay ? "Échéance et lien de paiement" : "Modifier la date et la note"} action={a} submitLabel="Enregistrer" onSubmit={send}>
      {type === "avoir" ? null : <DateField label={type === "devis" ? "Valable jusqu'au" : "À payer avant le"} value={due} min={issue_date} onChange={setDue} />}
      {pay ? <PayLinkField value={link} onChange={setLink} links={pay.links} due={pay.due} /> : null}
      <NoteField label="Note sur le document" value={note} onChange={setNote} rows={4} />
    </FormSheet>
  );
}

const TEXTS = ["legal_name", "address", "postal_code", "city", "country", "siren", "vat_number", "email"] as const;
/** Coordonnées de facturation du client, sans quitter la fiche. Seuls les champs changés partent. */
export function BillingButton({ clientId, clientName, billing, primary }: { clientId: string; clientName: string; billing: ClientBilling | null; primary?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return <><Button type="button" variant="outline" className={BTN_LIGHT} onClick={() => setOpen(true)}>{primary ? "Compléter" : "Modifier"}</Button>{open ? <BillingForm {...{ clientId, clientName, billing }} onClose={() => setOpen(false)} /> : null}</>;
}
function BillingForm({ clientId, clientName, billing, onClose }: { clientId: string; clientName: string; billing: ClientBilling | null; onClose: () => void }) {
  const a = useFinanceAction(), first = React.useMemo(() => Object.fromEntries(TEXTS.map((k) => [k, billing?.[k] ?? ""])) as Record<(typeof TEXTS)[number], string>, [billing]), [v, setV] = React.useState(first);
  const on = (k: keyof typeof v) => ({ value: v[k], onChange: (x: string) => setV((c) => ({ ...c, [k]: x })) });
  const send = () => a.run(() => saveClientBilling({ client_id: clientId, ...Object.fromEntries(TEXTS.filter((k) => v[k] !== first[k]).map((k) => [k, v[k]])) }), { success: "Coordonnées enregistrées", onDone: onClose });
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Coordonnées de facturation" description={clientName} action={a} submitLabel="Enregistrer" onSubmit={send}>
      <TextField label="Raison sociale" {...on("legal_name")} autoComplete="off" />
      <NoteField label="Adresse" optional={false} {...on("address")} rows={2} />
      <div className="grid grid-cols-[116px_minmax(0,1fr)] gap-3"><TextField label="Code postal" {...on("postal_code")} autoComplete="off" /><TextField label="Ville" {...on("city")} autoComplete="off" /></div>
      <TextField label="Pays" optional placeholder="France" {...on("country")} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-3"><TextField label="SIREN ou SIRET" {...on("siren")} inputMode="numeric" autoComplete="off" /><TextField label="N° de TVA" optional {...on("vat_number")} autoCapitalize="characters" autoComplete="off" /></div>
      <TextField label="E-mail de facturation" type="email" inputMode="email" autoCapitalize="none" {...on("email")} autoComplete="off" />
    </FormSheet>
  );
}
