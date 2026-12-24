import type { Session } from "@/lib/data/store";
import type {
  ClientBilling, ClientBillingInput, Expense, ExpenseInput, FinanceClient, FinanceInvoice, FinanceSettings, InvoiceInput, InvoicePatch, Payment, PaymentInput, Sale,
} from "./types";

/**
 * Magasin d'IconFlow Finance. Deux implémentations : SupabaseFinance (RLS, session du compte) et DemoFinance (mémoire).
 *
 * Règles communes, à tenir dans les deux :
 *  - les factures sont celles de Studio : ce qui est créé ici apparaît dans Studio › Facturation et sur le portail du client, et inversement ;
 *  - ventes, clients et membres sont lus par les fonctions SQL réduites finance_sales(), finance_clients(), finance_members() ;
 *  - une lecture refusée par la base ou une table absente lève StoreError (code Postgres gardé) : jamais une liste vide qui ferait croire à zéro ;
 *  - le statut « payée » suit les paiements : c'est la base qui le met à jour (déclencheur finance_payments_sync), la démo fait pareil.
 */
export interface FinanceStore {
  readonly session: Session;
  /** Version de la base de Finance ; 0 tant que la migration 0030 n'est pas appliquée. */
  schemaVersion(): Promise<number>;

  clients(): Promise<FinanceClient[]>;
  sales(): Promise<Sale[]>;
  members(): Promise<{ id: string; display_name: string }[]>;

  invoices(): Promise<FinanceInvoice[]>;
  invoice(id: string): Promise<FinanceInvoice | null>;
  /** Toujours créée en brouillon, avec un numéro provisoire : le numéro définitif vient à l'émission. */
  createInvoice(input: InvoiceInput): Promise<FinanceInvoice>;
  updateInvoice(id: string, patch: InvoicePatch): Promise<FinanceInvoice>;
  deleteInvoice(id: string): Promise<void>;

  payments(): Promise<Payment[]>;
  addPayment(input: PaymentInput): Promise<Payment>;
  updatePayment(id: string, patch: Partial<Omit<PaymentInput, "invoice_id">>): Promise<Payment>;
  deletePayment(id: string): Promise<void>;

  expenses(): Promise<Expense[]>;
  expense(id: string): Promise<Expense | null>;
  createExpense(input: ExpenseInput): Promise<Expense>;
  updateExpense(id: string, patch: Partial<ExpenseInput>): Promise<Expense>;
  deleteExpense(id: string): Promise<void>;
  /** Dépose un justificatif dans le stockage privé et rend son chemin. */
  uploadReceipt(file: File): Promise<{ path: string; name: string }>;
  removeReceipt(path: string): Promise<void>;
  /** Adresse temporaire (10 minutes) pour ouvrir un justificatif. */
  receiptUrl(path: string): Promise<string>;
  /** Contenu d'un justificatif, pour l'export groupé. */
  receiptBytes(path: string): Promise<Uint8Array>;

  billing(): Promise<ClientBilling[]>;
  saveBilling(clientId: string, patch: ClientBillingInput): Promise<ClientBilling>;

  settings(): Promise<FinanceSettings>;
  saveSettings<K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]): Promise<void>;
}
