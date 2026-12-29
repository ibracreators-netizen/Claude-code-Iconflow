/**
 * La banque de Finance (0032) : ce qui arrive sur le compte de l'agence, lu en lecture seule. Un virement reçu se rattache à une
 * facture : c'est alors un paiement comme un autre. Aucune coordonnée bancaire n'est gardée ni affichée.
 */
export const BANK_MIGRATION = "0032_finance_banque.sql";
export const BANK_PROVIDERS = { airwallex: "Airwallex", whop: "Whop" } as const;
export type BankProvider = keyof typeof BANK_PROVIDERS;

/** `en_attente` : arrivé, pas encore crédité par la banque. `annule` : refusé, ou repris par la banque après coup. */
export type MovementStatus = "en_attente" | "recu" | "annule";
/** « Ce n'est pas un revenu » : pourquoi. */
export const NOT_INCOME = { moi: "Virement de toi à toi", remboursement: "Remboursement", pret: "Prêt ou avance", autre: "Autre raison" } as const;
export type NotIncome = keyof typeof NOT_INCOME;
/** Pourquoi un virement est rangé sans facture. `saisi` : autre devise, son paiement a été saisi en euros à la main ; c'est bien un revenu. */
export const FILED = { ...NOT_INCOME, saisi: "Saisi en euros" } as const;
export type Filed = keyof typeof FILED;

export interface MovementMatch {
  payment_id: string; invoice_id: string; amount: number; auto: boolean;
  /** Le paiement avait été saisi à la main avant le virement : « Défaire » le garde. */
  linked: boolean;
}
export interface Movement {
  id: string; provider: BankProvider; external_id: string; status: MovementStatus;
  amount: number; currency: string; received_on: string;
  /** Le jour où il est arrivé, quand la banque l'a d'abord gardé en contrôle. */
  arrived_on?: string | null;
  /** Nom du payeur et libellé, tels que la banque les donne (parfois absents). */
  payer: string | null; reference: string | null;
  reason: Filed | null; decided_at: string | null;
  /** Une personne est revenue sur ce virement (rattachement défait, « pas un revenu » annulé) : la règle automatique n'y touche plus. */
  hands_off: boolean;
  /** Tiré par l'agence elle-même d'un autre compte à elle. */
  own?: boolean;
  /** Whop seulement : l'e-mail du client, ce que Whop a gardé (null : inconnu), ce qui a déjà été remboursé, et si le client conteste. */
  email?: string | null; fee?: number | null; refunded?: number; dispute?: boolean;
  /** Whop seulement : remboursée en partie depuis qu'on l'a saisie en euros à la main. */
  lowered?: boolean;
  matches: MovementMatch[];
  /** Ce qui reste à expliquer, en devise du virement. 0 : tout est rattaché, ou ce n'est pas un revenu. */
  left: number;
}
/** Dernier solde lu d'un jour, dans sa devise. Peut être négatif. */
export interface BankBalance { provider: BankProvider; currency: string; day: string; amount: number; read_at: string }
export interface BankState { provider: BankProvider; last_sync_at: string | null; last_try_at: string | null; last_error: string | null; /** Les virements sont lus depuis ce jour. */ read_from: string | null; /** Virements que l'application n'a pas su lire ces 30 derniers jours : ils ne sont dans aucune liste. */ unread: number }
export interface Bank { state: BankState | null; balances: BankBalance[]; movements: Movement[] }

/** Ce que l'application propose pour un virement, avec sa raison en une phrase courte. */
export type Suggestion =
  /** Le numéro d'une seule facture ouverte est dans le libellé, et le montant est exactement ce qui reste dû. */
  | { kind: "certain"; invoice_id: string; amount: number; why: string }
  | { kind: "probable"; invoice_id: string; amount: number; why: string }
  /** `pair` : les deux premières font exactement ce montant, un seul appui suffit. */
  | { kind: "choix"; invoice_ids: string[]; why: string; pair: boolean }
  /** Un paiement du même montant est déjà saisi à la main, sans virement : à relier, pas à compter deux fois. */
  /** `sure` : à quelques jours près, et rien ne dit le contraire. Sinon c'est une vraie question. `cited` : le libellé cite cette facture. */
  | { kind: "deja_saisi"; payment_id: string; invoice_id: string; amount: number; why: string; sure: boolean; cited: boolean }
  /** Le libellé cite une facture où il ne reste rien à payer : le client a sans doute payé deux fois. */
  | { kind: "trop_percu"; invoice_id: string; amount: number; why: string }
  /** `payout` : un versement de Whop vers la banque. */
  | { kind: "moi"; why: string; payout?: boolean }
  /** `create` : aucune facture ne peut être celle-là, il faut la créer, pour `client_id` s'il est reconnu. `draft_id` : elle existe, en brouillon. */
  | { kind: "aucune"; why: string; create?: boolean; client_id?: string; draft_id?: string };

/** Résumé pour les pages et le cockpit. En euros ; les autres devises restent à part, jamais converties. */
export interface BankSummary {
  provider: BankProvider; label: string;
  balance: { amount: number; day: string } | null;
  others: { currency: string; amount: number }[];
  /** Virements reçus en euros qui n'ont pas encore leur facture (ni « pas un revenu », ni de l'agence à elle-même). */
  waiting: { count: number; amount: number; oldest: string | null };
  /** Virements que l'agence semble s'être faits à elle-même : à ranger, jamais à facturer. */
  own: { count: number; amount: number };
  /** Virements dans une autre devise, à saisir en euros. */
  foreign: number;
  /** Virements repris par la banque alors qu'un paiement les compte : il est à retirer. */
  taken: number;
  /** Virements dont la banque a baissé le montant après coup : leur paiement compte trop. */
  changed: number;
  /** Virements que l'application n'a pas su lire. */
  unread: number;
  readAt: string | null; error: string | null;
}
