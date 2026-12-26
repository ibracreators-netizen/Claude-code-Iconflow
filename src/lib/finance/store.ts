import type { Session } from "@/lib/data/store";
import type { Invoice } from "@/lib/data/types";
import type { Bank, Filed } from "./bank-types";
import type { WhopBank } from "./whop-bank";
import type {
  ClientBilling, ClientBillingInput, Expense, ExpenseInput, FinanceClient, FinanceInvoice, FinanceSettings, InvoiceInput, InvoicePatch, Payment, PaymentInput, PaymentPatch, Sale,
} from "./types";

/**
 * Ce qu'on a lu de la ligne avant de la modifier. Si elle a changé depuis (double clic, autre personne), rien n'est écrit et
 * le magasin lève « changed » : c'est la base qui compare au moment d'écrire, pas l'application un instant avant.
 */
export interface InvoiceGuard { status?: readonly Invoice["status"][]; updated_at?: string }

/**
 * `seen_paid` : total des paiements de la facture quand le reste dû a été vérifié ; s'il a changé au moment d'écrire, rien n'est
 * écrit (« changed »). `auto` : la règle automatique du serveur, refusée à une personne et sur un virement déjà touché.
 */
export interface MatchInput { movement_id: string; invoice_id: string; amount: number; payment_id: string; seen_paid?: number; auto?: boolean }

/**
 * Magasin d'IconFlow Finance. Deux implémentations : SupabaseFinance (RLS, session du compte) et DemoFinance (mémoire).
 *
 * Règles communes, à tenir dans les deux :
 *  - les factures sont celles de Studio : ce qui est créé ici apparaît dans Studio › Facturation et sur le portail du client, et inversement ;
 *  - ventes, clients et membres sont lus par les fonctions SQL réduites finance_sales(), finance_clients(), finance_members() ;
 *  - une lecture refusée par la base ou une table absente lève StoreError (code Postgres gardé) : jamais une liste vide qui ferait croire à zéro ;
 *  - une écriture qui ne touche aucune ligne lève StoreError : « …_not_found » (la ligne n'existe plus) ou « changed » (elle a changé) ;
 *  - créer avec un `id` déjà pris lève StoreError(« already_exists ») sans rien écrire ;
 *  - le statut « payée » suit les paiements : c'est la base qui le met à jour (déclencheur finance_payments_sync), la démo fait pareil.
 *
 * Les pages lisent par ce magasin et n'écrivent jamais directement avec lui : elles appellent les actions de
 * `src/lib/actions/finance.ts`, qui appliquent les règles (operations.ts).
 */
export interface FinanceStore {
  readonly session: Session;
  /** Version de la base de Finance ; 0 tant que la migration 0030 n'est pas appliquée. */
  schemaVersion(): Promise<number>;

  clients(): Promise<FinanceClient[]>;
  sales(): Promise<Sale[]>;
  members(): Promise<{ id: string; display_name: string }[]>;
  /** Relie une vente à son client de Studio (administrateur seulement, comme dans Marketing). */
  linkSaleClient(prospectId: string, clientId: string): Promise<void>;

  /** Toutes les pièces, ou seulement celles nées d'une autre (avoirs d'une facture, factures d'un devis). */
  invoices(opts?: { originId?: string }): Promise<FinanceInvoice[]>;
  invoice(id: string): Promise<FinanceInvoice | null>;
  /** Toujours créée en brouillon, avec un numéro provisoire : le numéro définitif vient à l'émission. */
  createInvoice(input: InvoiceInput): Promise<FinanceInvoice>;
  /** Plusieurs brouillons d'un coup : tous, ou aucun. */
  createInvoices(inputs: readonly InvoiceInput[]): Promise<FinanceInvoice[]>;
  updateInvoice(id: string, patch: InvoicePatch, guard?: InvoiceGuard): Promise<FinanceInvoice>;
  /** Un brouillon seulement. */
  deleteInvoice(id: string): Promise<void>;

  payments(opts?: { invoiceId?: string }): Promise<Payment[]>;
  payment(id: string): Promise<Payment | null>;
  addPayment(input: PaymentInput): Promise<Payment>;
  /** `seen` : montant et date lus avant de modifier (même principe qu'InvoiceGuard). */
  updatePayment(id: string, patch: PaymentPatch, seen?: Pick<Payment, "amount" | "paid_on">): Promise<Payment>;
  deletePayment(id: string): Promise<void>;

  expenses(): Promise<Expense[]>;
  expense(id: string): Promise<Expense | null>;
  createExpense(input: ExpenseInput & { id?: string }): Promise<Expense>;
  updateExpense(id: string, patch: Partial<ExpenseInput>, guard?: { updated_at?: string }): Promise<Expense>;
  deleteExpense(id: string): Promise<void>;
  /** Dépose un justificatif dans le stockage privé et rend son chemin. Type (lu dans le fichier) et taille contrôlés. */
  uploadReceipt(file: File): Promise<{ path: string; name: string }>;
  /**
   * Prépare un dépôt direct du navigateur vers le stockage, sans passer par le serveur (qui refuse les gros envois) :
   * chemin choisi ici et jeton à usage unique. `token` null en démo : le fichier passe alors par uploadReceipt.
   */
  prepareReceipt(file: { name: string; type: string; size: number }): Promise<{ path: string; name: string; type: string; token: string | null }>;
  removeReceipt(path: string): Promise<void>;
  /** Adresse temporaire (10 minutes) pour ouvrir un justificatif. */
  receiptUrl(path: string): Promise<string>;
  /** Contenu d'un justificatif, pour l'export groupé. */
  receiptBytes(path: string): Promise<Uint8Array>;

  /** La banque reliée (0032). null : migration absente, ou compte sans droit de la lire. */
  bank(): Promise<Bank | null>;
  /** Les ventes de Whop, sous la même forme. null : Whop n'est pas relié, ou compte sans droit de les lire. */
  whop(): Promise<WhopBank | null>;
  /** Un virement paie une facture : crée le paiement `payment_id`, ou relie celui-ci s'il est déjà saisi. La base tient les règles. */
  matchMovement(input: MatchInput): Promise<void>;
  /** Sépare un virement d'un paiement saisi à la main avant lui : le paiement reste. */
  unlinkMovement(paymentId: string): Promise<void>;
  /** « Ce n'est pas un revenu » ou « saisi en euros », ou null pour revenir dessus. */
  decideMovement(id: string, reason: Filed | null): Promise<void>;

  billing(): Promise<ClientBilling[]>;
  saveBilling(clientId: string, patch: ClientBillingInput): Promise<ClientBilling>;

  /** `issuer` est vide pour un compte qui ne voit ni les factures ni les Réglages : l'IBAN ne lui est pas donné. */
  settings(): Promise<FinanceSettings>;
  saveSettings<K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]): Promise<void>;
}
