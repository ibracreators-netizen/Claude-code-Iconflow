"use client";
import * as React from "react";
import { WalletCards } from "lucide-react";
import { AmountField, DateField } from "@/app/(finance)/finance/_components/fields";
import { FormSheet } from "@/app/(finance)/finance/_components/sheet";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { amountText, readAmount } from "@/app/(finance)/finance/_lib/amount";
import { BTN } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { saveBalances } from "@/lib/actions/cockpit";
import { ACCOUNT_KINDS, type AccountKind, type Wealth } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { shortDay, valueText } from "./format";

export type AccountRow = Wealth["accounts"][number];
/** Nom court d'un type de compte : « Placements », sans sa parenthèse. */
export const kindName = (k: AccountKind) => ACCOUNT_KINDS[k].replace(/ \(.*\)$/, "");

/** « Mettre à jour mes soldes » : tous les comptes d'un coup, déjà remplis avec le dernier solde connu. */
export function BalancesButton({ today, accounts, className }: { today: string; accounts: AccountRow[]; className?: string }) {
  const [open, setOpen] = React.useState(false), rows = accounts.filter((r) => !r.account.closed_on && !r.replaced);
  if (!rows.length) return null;
  return (
    <>
      <Button type="button" className={cn(BTN, "h-11 max-sm:w-full lg:h-10", className)} onClick={() => setOpen(true)}><WalletCards />Mettre à jour mes soldes</Button>
      {open ? <Balances today={today} rows={rows} close={() => setOpen(false)} /> : null}
    </>
  );
}
function Balances({ today, rows, close }: { today: string; rows: AccountRow[]; close: () => void }) {
  const a = useFinanceAction(), [day, setDay] = React.useState(today), [text, setText] = React.useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.account.id, amountText(r.amount)])));
  const filled = rows.filter((r) => text[r.account.id]?.trim()), read = (r: AccountRow) => readAmount(text[r.account.id] ?? ""), broken = filled.some((r) => read(r) === null);
  // Aperçu seulement : le vrai calcul (dates, comptes fermés) reste celui de la page.
  const total = rows.filter((r) => r.account.kind !== "pro").reduce((sum, r) => sum + (r.account.kind === "dette" ? -1 : 1) * (read(r) ?? 0), 0);
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) close(); }} title="Mettre à jour mes soldes" description="Regarde chaque compte dans ton appli de banque et corrige ce qui a bougé." action={a} submitLabel="Enregistrer" disabled={!filled.length}
      onSubmit={() => { if (broken) { a.fail("Un montant n'est pas lisible : écris par exemple 1500 ou 1 500,50."); return; } a.run(() => saveBalances({ day, items: filled.map((r) => ({ account_id: r.account.id, amount: text[r.account.id] })) }), { success: "Soldes enregistrés", refresh: true, onDone: close }); }}>
      <ul className="-mt-1 divide-y divide-mk-line">
        {rows.map((r) => (
          <li key={r.account.id} className="grid grid-cols-[minmax(0,1fr)_148px] items-center gap-3 py-2.5">
            <span className="min-w-0"><span className="block text-[15px] font-medium leading-5 text-mk-strong [overflow-wrap:anywhere]">{r.account.name}</span><span className="block text-[13px] leading-[18px] text-mk-sub">{r.account.kind === "dette" ? "Reste à rembourser" : kindName(r.account.kind)}</span></span>
            <AmountField label={`Solde de ${r.account.name}`} hideLabel value={text[r.account.id]} onChange={(v) => setText((t) => ({ ...t, [r.account.id]: v }))} />
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between gap-3 rounded-xl bg-mk-chip px-4 py-3 text-[14px] text-mk-text"><span>Fortune nette</span><span className="text-[19px] font-semibold text-mk-strong tabular-nums">{broken ? "—" : valueText(total, "eur")}</span></p>
      <DateField label="Soldes du" value={day} max={today} onChange={setDay} />
    </FormSheet>
  );
}

/** Rappel de la date du dernier solde, sous un compte. */
export const since = (day: string | null) => (day ? `Solde du ${shortDay(day)}` : "Aucun solde");
