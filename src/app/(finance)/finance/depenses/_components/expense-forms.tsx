"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BTN_LIGHT, Panel } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { createExpense, updateExpense } from "@/lib/actions/finance";
import type { Expense } from "@/lib/finance/types";
import { ActionForm } from "../../_components/action-form";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { draftOf, emptyDraft, valuesOf, type ExpenseDraft, type Habit } from "../_lib/draft";
import { ExpenseFields } from "./expense-fields";
import { ReceiptPicker, useReceiptFile } from "./receipt";

interface Shared { today: string; habits: readonly Habit[]; clients: readonly { id: string; name: string; contact_email: string | null }[]; exempt: boolean; outside?: boolean }
/** Enregistré quand même, mais étonnant : on le dit, sans bloquer. */
const warn = (warnings: string[]) => warnings.forEach((w) => toast.warning(w, { duration: 10000 }));

/** Saisie d'une dépense, sur sa propre page : la photo d'abord si on veut, puis de haut en bas comme sur le ticket. */
export function NewExpenseForm({ today, habits, clients, exempt, outside, rate }: Shared & { rate: number }) {
  const router = useRouter(), a = useFinanceAction(), file = useReceiptFile(), [draft, setDraft] = React.useState(() => emptyDraft(today, rate));
  const set = (patch: Partial<ExpenseDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const send = () => {
    const v = valuesOf(draft, today); if ("error" in v) return a.fail(v.error!);
    a.run(async () => {
      const receipt = await file.settle(); if (!receipt.ok) return { ok: false, error: `${receipt.error} Tu peux aussi retirer le fichier et enregistrer sans justificatif.` };
      return createExpense({ id: a.id, ...v.values!, receipt: receipt.data });
    }, { success: "Dépense enregistrée", onDone: ({ expense, warnings }) => { file.keep(); warn(warnings); const month = expense.expense_date.slice(0, 7); router.push(month === today.slice(0, 7) ? "/finance/depenses" : `/finance/depenses?p=${month}`); } });
  };
  return (
    <Panel className="max-w-[680px]">
      <ActionForm action={a} submitLabel="Enregistrer la dépense" onSubmit={send}>
        <ReceiptPicker file={file} />
        <ExpenseFields draft={draft} set={set} habits={habits} clients={clients} today={today} exempt={exempt} outside={outside} />
      </ActionForm>
    </Panel>
  );
}

/** « Modifier » sur la fiche. `updated_at` reste celui de l'ouverture : une fiche changée ailleurs entre-temps est refusée, jamais écrasée. */
export function EditExpense({ expense, ...shared }: Shared & { expense: Expense }) {
  const [open, setOpen] = React.useState(false);
  return <><Button type="button" variant="outline" className={BTN_LIGHT} onClick={() => setOpen(true)}>Modifier</Button>{open ? <EditForm expense={expense} {...shared} onClose={() => setOpen(false)} /> : null}</>;
}
function EditForm({ expense: first, today, habits, clients, exempt, outside, onClose }: Shared & { expense: Expense; onClose: () => void }) {
  const a = useFinanceAction(), [expense] = React.useState(first), [draft, setDraft] = React.useState(() => draftOf(expense));
  const send = () => {
    const v = valuesOf(draft, today); if ("error" in v) return a.fail(v.error!);
    a.run(() => updateExpense({ id: expense.id, updated_at: expense.updated_at, ...v.values! }), { success: "Dépense modifiée", onDone: (d) => { warn(d.warnings); onClose(); } });
  };
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} wide title="Modifier la dépense" action={a} submitLabel="Enregistrer" onSubmit={send}>
      <ExpenseFields draft={draft} set={(patch) => setDraft((d) => ({ ...d, ...patch }))} habits={habits} clients={clients} today={today} exempt={exempt} outside={outside} open={!!(expense.label || expense.client_id || expense.note || expense.recurrence !== "aucune" || expense.amount_ttc < 0)} />
    </FormSheet>
  );
}
