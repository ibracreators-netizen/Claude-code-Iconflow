"use server";
/** Les gestes de la banque dans Finance. Signatures définitives : l'écran s'y branche, le serveur les écrit. */
import type { NotIncome } from "@/lib/finance/bank-types";
import type { BankSync } from "@/lib/finance/bank-server";
import type { Confirmable, PaidState } from "@/lib/finance/operations";
import type { ActionResult } from "./result";

const soon = { ok: false, error: "Pas encore disponible." } as const;
/** Rattache un virement à une facture (`id` : identifiant du formulaire, pour qu'un double clic ne compte pas deux fois). */
export async function matchTransfer(input: { id: string; movement_id: string; invoice_id: string; amount: number | string; confirm?: boolean }): Promise<ActionResult<Confirmable<PaidState>>> { void input; return soon; }
/** Relie un virement à un paiement déjà saisi à la main. */
export async function linkTransfer(input: { movement_id: string; payment_id: string }): Promise<ActionResult<{ payment_id: string }>> { void input; return soon; }
/** « Ce n'est pas un revenu » ; `reason` null pour revenir dessus. */
export async function setNotIncome(input: { movement_id: string; reason: NotIncome | null }): Promise<ActionResult<{ movement_id: string }>> { void input; return soon; }
/** Relit la banque maintenant. */
export async function refreshBank(): Promise<ActionResult<BankSync>> { return soon; }
