"use client";
import * as React from "react";
import { addPayment, removePayment, updatePayment } from "@/lib/actions/finance";
import { BTN, BTN_GHOST, BTN_LIGHT, SHADOW } from "@/components/marketing/kit";
import { Button, type ButtonProps } from "@/components/ui/button";
import { INVOICE_STATE, paymentCheck } from "@/lib/finance/calc";
import type { PaidState } from "@/lib/finance/operations";
import type { PaymentMethod } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { amountText, readAmount, UNREADABLE } from "../_lib/amount";
import { dateFr, euros, plural } from "../_lib/format";
import type { EditablePayment, Payable } from "../_lib/payable";
import { ActionButton } from "./action-button";
import { AmountField, DateField, InvoiceField, MethodField, NoteField, TextField } from "./fields";
import { FormSheet } from "./sheet";
import { useFinanceAction, type FinanceAction } from "./use-action";

interface Common { today: string; onDone?: (state: PaidState) => void }
interface SheetProps extends Common {
  open: boolean; onOpenChange: (open: boolean) => void;
  /** La facture payée. Absente : on la choisit dans `invoices`. */
  invoice?: Payable; invoices?: readonly Payable[];
  /** Le paiement à modifier (`editable(receipt)`). Absent : on en ajoute un. */
  payment?: EditablePayment;
}

/** Ce qu'on propose de saisir : le reste dû, sinon ce qui manque à une facture « payée sans détail », sinon le trop-perçu à rendre. */
function proposed(i: Payable | null): { refund: boolean; amount: string } {
  if (!i) return { refund: false, amount: "" };
  if (i.due > 0 || i.undetailed > 0) return { refund: false, amount: amountText(i.due || i.undetailed) };
  return i.refund > 0 ? { refund: true, amount: amountText(i.refund) } : { refund: false, amount: "" };
}
/** « Paiement enregistré : il reste 600,00 € à recevoir », « … : facture payée ». */
function said(what: string, i: PaidState): string {
  if (i.refund > 0) return `${what} : ${euros(i.refund)} à rembourser au client`;
  return i.due > 0 ? `${what} : il reste ${euros(i.due)} à recevoir` : `${what} : facture ${INVOICE_STATE[i.state].toLowerCase()}`;
}

/**
 * « Enregistrer un paiement » et « Modifier le paiement » : la même fenêtre pour la fiche d'une facture, les encaissements et le
 * tableau de bord. Un remboursement se choisit (le clavier à chiffres d'un téléphone n'a pas de signe moins). Le serveur garde le
 * dernier mot : trop-perçu ou remboursement sans trop-perçu, il demande confirmation ici même.
 *   <PaymentSheet open={open} onOpenChange={setOpen} today={today} invoice={payable(view, client.name)} />
 */
export function PaymentSheet(props: SheetProps) {
  const action = useFinanceAction();
  // La clé remet le formulaire à neuf quand la fiche affichée change (paiement corrigé ailleurs, autre facture) ; rien ne bouge pendant la saisie.
  return props.open ? <PaymentForm key={`${props.invoice?.id ?? ""}:${props.payment?.id ?? ""}`} {...props} action={action} /> : null;
}

function PaymentForm({ open, onOpenChange, invoice, invoices = [], payment, today, onDone, action }: SheetProps & { action: FinanceAction }) {
  const [chosenId, setChosenId] = React.useState<string | null>(invoice?.id ?? null);
  const target = invoice ?? invoices.find((i) => i.id === chosenId) ?? null, start = payment ? { refund: payment.amount < 0, amount: amountText(Math.abs(payment.amount)) } : proposed(target);
  const [refund, setRefund] = React.useState(start.refund), [amount, setAmount] = React.useState(start.amount);
  const [day, setDay] = React.useState(payment?.paid_on ?? today), [method, setMethod] = React.useState<PaymentMethod | "">(payment ? payment.method ?? "" : "virement");
  const [reference, setReference] = React.useState(payment?.reference ?? ""), [note, setNote] = React.useState(payment?.note ?? "");

  const typed = readAmount(amount), signed = typed === null ? null : refund ? -Math.abs(typed) : typed;
  // Averti pendant la saisie d'un nouveau paiement. Pour une correction, seul le serveur connaît la facture sans ce paiement.
  const check = !payment && target && signed ? paymentCheck(target, signed) : null;
  const canRefund = !!payment ? payment.amount < 0 || (target?.paid ?? 0) > 0 : (target?.paid ?? 0) > 0 || (target?.refund ?? 0) > 0;

  const choose = (id: string | null) => { setChosenId(id); const next = proposed(invoices.find((i) => i.id === id) ?? null); setRefund(next.refund); setAmount(next.amount); action.clear(); };
  const send = () => {
    if (!target) return action.fail("Choisis la facture payée.");
    if (!amount.trim()) return action.fail(refund ? "Saisis le montant remboursé." : "Saisis le montant reçu.");
    if (signed === null) return action.fail(UNREADABLE);
    if (!method) return action.fail("Choisis un moyen de paiement.");
    const done = (d: { invoice: PaidState }) => { onOpenChange(false); onDone?.(d.invoice); };
    const values = { amount: signed, paid_on: day, method, reference, note };
    if (payment) action.run((confirm) => updatePayment({ id: payment.id, seen: { amount: payment.amount, paid_on: payment.paid_on }, ...values, confirm }), { success: (d) => said(refund ? "Remboursement modifié" : "Paiement modifié", d.invoice), onDone: done });
    else action.run((confirm) => addPayment({ id: action.id, invoice_id: target.id, ...values, confirm }), { success: (d) => said(refund ? "Remboursement enregistré" : "Paiement enregistré", d.invoice), onDone: done });
  };

  const kind = (on: boolean) => cn("inline-flex h-10 flex-1 items-center justify-center rounded-[8px] px-3 text-[14px] font-medium transition lg:h-8", on ? cn("bg-surface text-mk-strong", SHADOW) : "text-mk-sub hover:text-mk-strong");
  return (
    <FormSheet open={open} onOpenChange={onOpenChange} action={action} onSubmit={send} submitLabel="Enregistrer"
      title={payment ? (payment.amount < 0 ? "Modifier le remboursement" : "Modifier le paiement") : refund ? "Enregistrer un remboursement" : "Enregistrer un paiement"}
      description={invoice ? [invoice.number, invoice.client].filter(Boolean).join(" · ") : undefined}>
      {invoice ? null : <InvoiceField invoices={invoices} value={chosenId} onChange={choose} />}
      {target ? <Summary invoice={target} /> : null}
      {canRefund ? (
        <div role="group" aria-label="Sens" className="flex gap-1 rounded-[10px] bg-mk-chip p-1">
          <button type="button" aria-pressed={!refund} onClick={() => setRefund(false)} className={kind(!refund)}>Paiement reçu</button>
          <button type="button" aria-pressed={refund} onClick={() => setRefund(true)} className={kind(refund)}>Remboursement</button>
        </div>
      ) : null}
      <AmountField label={refund ? "Montant remboursé (TTC)" : "Montant reçu (TTC)"} value={amount} onChange={setAmount} error={check?.error} hint={action.question ? undefined : check?.confirm} />
      <div className="grid grid-cols-2 gap-3">
        <DateField label="Date" value={day} max={today} onChange={setDay} />
        <MethodField label="Moyen" value={method} onChange={setMethod} />
      </div>
      <TextField label="Référence" optional value={reference} onChange={setReference} placeholder="Libellé du virement…" maxLength={120} autoComplete="off" />
      <NoteField value={note} onChange={setNote} />
    </FormSheet>
  );
}

/** Où en est la facture avant ce paiement. */
function Summary({ invoice: i }: { invoice: Payable }) {
  const rest = i.due > 0 ? ["Reste dû", i.due] as const : i.undetailed > 0 ? ["Payée sans détail", i.undetailed] as const : i.refund > 0 ? ["Trop-perçu", i.refund] as const : ["Reste dû", 0] as const;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-[10px] bg-mk-chip px-3.5 py-3 text-[14px]">
      <dt className="text-mk-sub">Total TTC</dt><dd className="text-right font-medium text-mk-strong tabular-nums">{euros(i.ttc)}</dd>
      {i.credited > 0 ? <><dt className="text-mk-sub">Avoir</dt><dd className="text-right font-medium text-mk-strong tabular-nums">{euros(-i.credited)}</dd></> : null}
      <dt className="text-mk-sub">Déjà reçu</dt><dd className="text-right font-medium text-mk-strong tabular-nums">{euros(i.paid)}</dd>
      <dt className="font-medium text-mk-text">{rest[0]}</dt><dd className="text-right font-semibold text-mk-strong tabular-nums">{euros(rest[1])}</dd>
      {i.due > 0 ? <><dt className="text-mk-sub">Échéance</dt><dd className={cn("text-right tabular-nums", i.lateDays > 0 ? "font-medium text-mk-logout" : "text-mk-text")}>{dateFr(i.due_date)}{i.lateDays > 0 ? `, ${plural(i.lateDays, "jour")} de retard` : ""}</dd></> : null}
    </dl>
  );
}

/**
 * Bouton qui ouvre la fenêtre, à poser dans une page serveur :
 *   <PaymentButton invoice={payable(view, client.name)} today={today} />                       « Enregistrer un paiement »
 *   <PaymentButton invoices={awaiting(ledger.views).map(…)} today={today} variant="primary" />  la facture se choisit dans la fenêtre
 *   <PaymentButton invoice={…} payment={editable(receipt)!} today={today} variant="ghost" />    « Modifier »
 * À n'afficher que si canWrite(profile, "paiements").
 */
export function PaymentButton({ invoice, invoices, payment, today, onDone, children, variant = "outline", className, ...button }: Omit<ButtonProps, "onClick"> & Common & Pick<SheetProps, "invoice" | "invoices" | "payment">) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button type="button" variant={variant} className={cn(variant === "outline" ? BTN_LIGHT : variant === "ghost" ? BTN_GHOST : BTN, className)} onClick={() => setOpen(true)} {...button}>{children ?? (payment ? "Modifier" : "Enregistrer un paiement")}</Button>
      <PaymentSheet {...{ open, invoice, invoices, payment, today, onDone }} onOpenChange={setOpen} />
    </>
  );
}

/** « Retirer » un paiement saisi par erreur, après confirmation. Aussi pour une page serveur : <RemovePaymentButton payment={editable(receipt)!} />. */
export function RemovePaymentButton({ payment, onDone, children = "Retirer", ...button }: Omit<ButtonProps, "onClick" | "loading"> & { payment: Pick<EditablePayment, "id" | "amount" | "paid_on">; onDone?: () => void }) {
  const back = payment.amount < 0, what = back ? "remboursement" : "paiement";
  return (
    <ActionButton run={() => removePayment({ id: payment.id })} onDone={onDone} danger success={(d) => (d.invoice ? said(back ? "Remboursement retiré" : "Paiement retiré", d.invoice) : `Ce ${what} était déjà retiré`)}
      ask={{ title: `Retirer ce ${what} ?`, description: `${euros(Math.abs(payment.amount))}, le ${dateFr(payment.paid_on)}. L'état de la facture sera recalculé.`, confirmLabel: "Retirer" }} {...button}>{children}</ActionButton>
  );
}
