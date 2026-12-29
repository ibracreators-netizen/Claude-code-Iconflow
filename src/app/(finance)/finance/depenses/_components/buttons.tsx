"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { deleteExpense, payExpense, repeatExpense } from "@/lib/actions/finance";
import type { PaymentMethod } from "@/lib/finance/types";
import { cn } from "@/lib/utils";
import { ActionButton } from "../../_components/action-button";
import { DateField, MethodField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";

/** « Marquer payée » : la date et le moyen, puis c'est fait. `what` : fournisseur et montant, rappelés en haut de la fenêtre. */
export function PayExpense({ expense, what, today, primary }: { expense: { id: string; method: PaymentMethod | null }; what: string; today: string; primary?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button type="button" variant={primary ? "primary" : "outline"} className={primary ? BTN : BTN_LIGHT} onClick={() => setOpen(true)}>Marquer payée</Button>
      {open ? <PayForm expense={expense} what={what} today={today} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
function PayForm({ expense, what, today, onClose }: { expense: { id: string; method: PaymentMethod | null }; what: string; today: string; onClose: () => void }) {
  const a = useFinanceAction(), [day, setDay] = React.useState(today), [method, setMethod] = React.useState<PaymentMethod | "">(expense.method ?? "virement");
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Marquer payée" description={what} action={a} submitLabel="Enregistrer" onSubmit={() => a.run(() => payExpense({ id: expense.id, paid_on: day, method: method || null }), { success: "Dépense payée", onDone: onClose })}>
      <div className="grid grid-cols-2 gap-3"><DateField label="Payée le" value={day} max={today} onChange={setDay} /><MethodField label="Moyen" optional value={method} onChange={setMethod} /></div>
    </FormSheet>
  );
}

/** Une dépense régulière dont la date est arrivée : un appui la ressaisit, déjà prélevée à cette date, ou encore à payer. */
export function RepeatExpense({ id, day, className }: { id: string; day: string; className?: string }) {
  return (
    <div className={cn("flex gap-2", className)}>
      <ActionButton className="flex-1 lg:flex-none" run={() => repeatExpense({ id, paid_on: day })} success="Dépense ressaisie, payée">Déjà payée</ActionButton>
      <ActionButton className="flex-1 lg:flex-none" run={() => repeatExpense({ id })} success="Dépense ressaisie, à payer">À payer</ActionButton>
    </div>
  );
}

export function DeleteExpense({ id, receipt }: { id: string; receipt: boolean }) {
  const router = useRouter();
  return <ActionButton variant="ghost" className="text-mk-logout hover:text-mk-logout" danger run={() => deleteExpense({ id })} success="Dépense supprimée" onDone={() => router.replace("/finance/depenses")}
    ask={{ title: "Supprimer cette dépense ?", description: receipt ? "Elle disparaît des totaux et de la TVA, et son justificatif est effacé." : "Elle disparaît des totaux et de la TVA.", confirmLabel: "Supprimer" }}>Supprimer</ActionButton>;
}
