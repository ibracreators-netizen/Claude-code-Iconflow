import { Pill, type Tone } from "@/components/marketing/kit";
import type { PieceState } from "@/lib/data/invoices";
import { SALE_STATE, type SaleState } from "@/lib/finance/calc";
import type { Expense } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

/**
 * Où en est une pièce, une vente ou une dépense. Une seule lecture des couleurs dans toute l'app :
 * vert = réglé ou acquis, orange = de l'argent ou une réponse attendus, rouge = en retard, gris = brouillon, annulé ou sans suite.
 */
type ExpenseState = "a_payer" | "a_payer_retard" | "payee";
export type AnyState = PieceState | SaleState | ExpenseState;
export interface StateLabel { key: AnyState; label: string }

const TONE: Record<AnyState, "success" | "warn" | "danger" | "neutral"> = {
  brouillon: "neutral", envoyee: "warn", partielle: "warn", en_retard: "danger", payee: "success", creditee: "neutral", annulee: "neutral", // factures
  envoye: "warn", accepte: "success", facture: "success", expire: "neutral", refuse: "neutral", // devis
  emis: "success", regle: "success", // avoirs
  sans_montant: "warn", a_facturer: "warn", en_cours: "warn", facturee: "warn", encaissee: "success", // ventes
  a_payer: "warn", a_payer_retard: "danger", // dépenses (« payee » : comme une facture)
};
/** Textes foncés : ceux du kit n'atteignent pas 4,5:1 sur leur fond clair, et une pastille s'écrit en 12 px. */
const INK: Record<"success" | "warn" | "danger" | "neutral", string> = { success: "text-accent-2", warn: "text-mk-warn-strong", danger: "text-mk-logout", neutral: "" };

/**
 *   <StatePill state={pieceState(v, ledger)} />       facture, devis, avoir (src/lib/data/invoices.ts)
 *   <StatePill state={saleStateOf(view)} />           vente (saleView)
 *   <StatePill state={expenseState(e, today)} />      dépense
 */
export function StatePill({ state, className }: { state: StateLabel; className?: string }) {
  const tone: Tone = TONE[state.key];
  return <Pill tone={tone} className={cn(INK[TONE[state.key]], className)}>{state.label}</Pill>;
}
export const saleStateOf = (view: { state: SaleState }): StateLabel => ({ key: view.state, label: SALE_STATE[view.state] });
/** Une dépense « à payer » dont l'échéance est passée est en retard, comme une facture. */
export function expenseState(e: Pick<Expense, "status" | "due_date">, today: string): StateLabel {
  if (e.status === "payee") return { key: "payee", label: "Payée" };
  return e.due_date && e.due_date < today ? { key: "a_payer_retard", label: "En retard" } : { key: "a_payer", label: "À payer" };
}
