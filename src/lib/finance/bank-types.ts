/**
 * La banque de Finance (0032) : ce qui arrive sur le compte de l'agence, lu en lecture seule. Un virement reçu se rattache à une
 * facture : c'est alors un paiement comme un autre. Aucune coordonnée bancaire n'est gardée ni affichée.
 */
export const BANK_MIGRATION = "0032_finance_banque.sql";
export const BANK_PROVIDERS = { airwallex: "Airwallex" } as const;
export type BankProvider = keyof typeof BANK_PROVIDERS;

/** `en_attente` : arrivé, pas encore crédité par la banque. `annule` : refusé, ou repris par la banque après coup. */
export type MovementStatus = "en_attente" | "recu" | "annule";
/** « Ce n'est pas un revenu » : pourquoi. */
export const NOT_INCOME = { moi: "Virement de toi à toi", remboursement: "Remboursement", pret: "Prêt ou avance", autre: "Autre raison" } as const;
export type NotIncome = keyof typeof NOT_INCOME;

export interface MovementMatch { payment_id: string; invoice_id: string; amount: number; auto: boolean }
export interface Movement {
  id: string; provider: BankProvider; external_id: string; status: MovementStatus;
  amount: number; currency: string; received_on: string;
  /** Nom du payeur et libellé, tels que la banque les donne (parfois absents). */
  payer: string | null; reference: string | null;
  reason: NotIncome | null; decided_at: string | null;
  /** Une personne est revenue sur ce virement (rattachement défait, « pas un revenu » annulé) : la règle automatique n'y touche plus. */
  hands_off: boolean;
  /** Tiré par l'agence elle-même d'un autre compte à elle. */
  own?: boolean;
  matches: MovementMatch[];
  /** Ce qui reste à expliquer, en devise du virement. 0 : tout est rattaché, ou ce n'est pas un revenu. */
  left: number;
}
/** Dernier solde lu d'un jour, dans sa devise. Peut être négatif. */
export interface BankBalance { provider: BankProvider; currency: string; day: string; amount: number; read_at: string }
export interface BankState { provider: BankProvider; last_sync_at: string | null; last_try_at: string | null; last_error: string | null; /** Les virements sont lus depuis ce jour. */ read_from: string | null }
export interface Bank { state: BankState | null; balances: BankBalance[]; movements: Movement[] }

/** Ce que l'application propose pour un virement, avec sa raison en une phrase courte. */
export type Suggestion =
  /** Le numéro d'une seule facture ouverte est dans le libellé, et le montant est exactement ce qui reste dû. */
  | { kind: "certain"; invoice_id: string; amount: number; why: string }
  | { kind: "probable"; invoice_id: string; amount: number; why: string }
  | { kind: "choix"; invoice_ids: string[]; why: string }
  /** Un paiement du même montant est déjà saisi à la main, sans virement : à relier, pas à compter deux fois. */
  | { kind: "deja_saisi"; payment_id: string; invoice_id: string; amount: number; why: string }
  | { kind: "moi"; why: string }
  | { kind: "aucune"; why: string };

/** Résumé pour les pages et le cockpit. En euros ; les autres devises restent à part, jamais converties. */
export interface BankSummary {
  provider: BankProvider; label: string;
  balance: { amount: number; day: string } | null;
  others: { currency: string; amount: number }[];
  /** Virements reçus en euros qui n'ont pas encore leur facture (ni « pas un revenu »). */
  waiting: { count: number; amount: number; oldest: string | null };
  /** Virements repris par la banque alors qu'ils paient une facture : un paiement à retirer. */
  taken: number;
  readAt: string | null; error: string | null;
}
