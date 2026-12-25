/** Rattacher les virements : fonctions pures (aucun import serveur), les mêmes pour la page, la lecture automatique et les vérifications. */
import type { Ledger } from "./calc";
import type { Bank, BankSummary, Movement, Suggestion } from "./bank-types";

export interface MatchInput { bank: Bank; ledger: Ledger; today: string; /** Noms qui désignent l'agence ou son propriétaire (émetteur, titulaire). */ owners: readonly string[]; clientName: (id: string) => string | null }
/** La meilleure proposition pour un virement reçu qui a encore un reste. */
export function suggest(m: Movement, input: MatchInput): Suggestion { void m; void input; return { kind: "aucune", why: "" }; }
/** Ce que la règle automatique a le droit de faire seule : les propositions « certain », un virement jamais touché. */
export function certain(input: MatchInput): { movement: Movement; invoice_id: string; amount: number }[] { void input; return []; }
export function bankSummary(bank: Bank, today: string): BankSummary | null { void bank; void today; return null; }
/** Solde en euros connu ce jour-là (le dernier lu ce jour ou avant). null : rien de lu encore. */
export function balanceOn(bank: Bank, day: string): number | null { void bank; void day; return null; }
