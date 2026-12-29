/**
 * SupabaseFinance — magasin de production d'IconFlow Finance, sur le client de session : la RLS (migration 0030) est l'autorité.
 * Les droits sont aussi vérifiés ici avant de lire, parce qu'une lecture refusée par la RLS rend zéro ligne sans erreur (voir access.ts).
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { StoreError, type Session } from "@/lib/data/store";
import { allPages } from "@/lib/data/pages";
import type { Invoice, InvoiceLine } from "@/lib/data/types";
import { assertAdmin, assertFinance, assertRead, assertWrite, canRead } from "./access";
import { toMovement } from "./bank";
import type { Bank, BankBalance, BankState, MovementMatch, Filed } from "./bank-types";
import { cleanReceiptName, isReceiptPath, RECEIPT_BUCKET, RECEIPT_REFUSED, RECEIPT_TYPES, receiptExt, receiptPath, receiptProblem, sniffReceipt } from "./receipts";
import { refuse } from "./errors";
import type { FinanceStore, InvoiceGuard, MatchInput } from "./store";
import { isWhop, refOf, whopBank, type WhopBank } from "./whop-bank";
import { whopRead } from "./whop-server";
import { decideWhop, matchWhop, unlinkWhop } from "./whop-store";
import {
  DEFAULT_PREFS, EMPTY_ISSUER, readWhopPrefs, type ClientBilling, type ClientBillingInput, type Expense, type ExpenseInput, type FinanceClient, type FinanceInvoice, type FinancePrefs,
  type FinanceSettings, type InvoiceInput, type InvoicePatch, type Issuer, type Numbering, type Payment, type PaymentInput, type PaymentPatch, type Sale, withCountry,
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;
type Reply = { data: Row; error: { message: string; code?: string } | null };

const fail = (error: { message: string; code?: string }): StoreError => new StoreError(error.message, error.code || "DB");
/** Une seule ligne attendue ou aucune : l'erreur remonte, l'absence se lit. */
const one = ({ data, error }: Reply): Row | null => { if (error) throw error.code === "23505" ? new StoreError("already_exists", "23505") : fail(error); return data ?? null; };
/** Table ou fonction absente : la migration n'est pas passée. */
const isMissing = (e: { code?: string }): boolean => ["42P01", "PGRST205", "42883", "PGRST202"].includes(e.code ?? "");
const MOVEMENT = "id,provider,external_id,status,amount,currency,received_on,arrived_on,payer,reference,own,reason,decided_at,hands_off,created_at";
/** Les montants (numeric) arrivent en nombre ou en texte selon la version de PostgREST. */
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));

const toLine = (l: Row): InvoiceLine => ({ id: String(l?.id ?? ""), label: String(l?.label ?? ""), qty: num(l?.qty), unit_price: num(l?.unit_price), vat_pct: num(l?.vat_pct) });
const toInvoice = (r: Row): FinanceInvoice => ({ ...r, lines: Array.isArray(r.lines) ? r.lines.map(toLine) : [], prospect_id: r.prospect_id ?? null, origin_id: r.origin_id ?? null, paid_from_payments: r.paid_from_payments === true });
const toPayment = (r: Row): Payment => ({ ...r, amount: num(r.amount) });
const toExpense = (r: Row): Expense => ({ ...r, amount_ht: num(r.amount_ht), vat_amount: num(r.vat_amount), amount_ttc: num(r.amount_ttc) });
const toBilling = (r: Row): ClientBilling => ({
  client_id: r.client_id, legal_name: r.legal_name, address: r.address, postal_code: r.postal_code, city: r.city, country: r.country, siren: r.siren, vat_number: r.vat_number,
  email: r.email, default_vat_pct: numOrNull(r.default_vat_pct), vat_note: r.vat_note, payment_terms_days: numOrNull(r.payment_terms_days), note: r.note,
});
const toClient = (r: Row): FinanceClient => ({ id: r.id, name: r.name, status: r.status, contact_email: r.contact_email ?? null, retainer: num(r.retainer), contract_end: r.contract_end ?? null, created_at: r.created_at });
const toSale = (r: Row): Sale => ({ ...r, amount_ht: numOrNull(r.amount_ht) });
/** Objet JSON lu en base : une valeur d'une autre forme vaut « rien ». */
const object = (v: unknown): Row => (typeof v === "object" && v !== null && !Array.isArray(v) ? v : {});

export class SupabaseFinance implements FinanceStore {
  constructor(private sb: SupabaseClient, readonly session: Session) {}
  private get me() { return this.session.profile; }

  /** Lignes d'une table, page par page (PostgREST s'arrête à 1 000 lignes sans le dire). L'ordre doit départager toutes les lignes. */
  private rows<T>(query: () => { range(from: number, to: number): PromiseLike<Reply> }, map: (r: Row) => T): Promise<T[]> {
    return allPages<Row>((from, to) => query().range(from, to)).then((list) => list.map(map));
  }

  async schemaVersion(): Promise<number> {
    const { data, error } = await this.sb.from("finance_settings").select("value").eq("key", "schema").maybeSingle();
    // Table absente : la migration n'est pas passée. Toute autre erreur (réseau, accès) remonte : ce n'est pas « 0 ».
    if (error) { if (error.code === "42P01" || error.code === "PGRST205") return 0; throw fail(error); }
    if (!data) throw new StoreError("forbidden_module"); // la ligne existe toujours : ne pas la voir, c'est ne pas y avoir droit
    return num(object(data.value).version);
  }

  /* ─── Studio et Marketing, par les fonctions réduites ─── */
  async clients(): Promise<FinanceClient[]> { assertFinance(this.me); return this.rows(() => this.sb.rpc("finance_clients").order("name").order("id"), toClient); }
  async sales(): Promise<Sale[]> { assertRead(this.me, "ventes"); return this.rows(() => this.sb.rpc("finance_sales").order("signed_at", { ascending: false }).order("prospect_id"), toSale); }
  async members(): Promise<{ id: string; display_name: string }[]> { assertFinance(this.me); return this.rows(() => this.sb.rpc("finance_members").order("display_name").order("id"), (r) => ({ id: r.id, display_name: r.display_name })); }
  async linkSaleClient(prospectId: string, clientId: string): Promise<void> {
    assertAdmin(this.me);
    // Même table que « Créer le client » de Marketing : le lien vaut pour les deux applications.
    one(await this.sb.from("marketing_client_proposals").upsert({ prospect_id: prospectId, client_id: clientId, status: "cree", decided_by: this.session.user.id, decided_at: new Date().toISOString() }, { onConflict: "prospect_id" }).select("id").single());
  }

  /* ─── Factures, devis, avoirs ─── */
  async invoices(opts?: { originId?: string }): Promise<FinanceInvoice[]> {
    assertRead(this.me, "factures");
    return this.rows(() => {
      const q = this.sb.from("invoices").select("*").order("issue_date", { ascending: false }).order("created_at", { ascending: false }).order("id");
      return opts?.originId ? q.eq("origin_id", opts.originId) : q;
    }, toInvoice);
  }
  async invoice(id: string): Promise<FinanceInvoice | null> {
    assertRead(this.me, "factures");
    const r = one(await this.sb.from("invoices").select("*").eq("id", id).maybeSingle());
    return r ? toInvoice(r) : null;
  }
  async createInvoice(input: InvoiceInput): Promise<FinanceInvoice> { return (await this.createInvoices([input]))[0]; }
  async createInvoices(inputs: readonly InvoiceInput[]): Promise<FinanceInvoice[]> {
    assertWrite(this.me, "factures");
    if (!inputs.length) return [];
    // Une seule requête, donc une seule transaction : toutes les pièces, ou aucune. Numéro vide : la base donne le provisoire.
    const values = inputs.map((i) => ({
      ...(i.id ? { id: i.id } : { id: crypto.randomUUID() }), number: "", type: i.type, client_id: i.client_id, status: "brouillon", lines: i.lines ?? [], notes: i.notes ?? null,
      ...(i.issue_date ? { issue_date: i.issue_date } : {}), ...(i.due_date ? { due_date: i.due_date } : {}), prospect_id: i.prospect_id ?? null, origin_id: i.origin_id ?? null, created_by: this.session.user.id,
    }));
    const made = (one(await this.sb.from("invoices").insert(values).select("*")) as Row[] | null) ?? [], byId = new Map(made.map((r) => [r.id, toInvoice(r)]));
    return values.map((v) => { const r = byId.get(v.id); if (!r) throw new StoreError("invoice_not_found", "DB"); return r; });
  }
  async updateInvoice(id: string, patch: InvoicePatch, guard: InvoiceGuard = {}): Promise<FinanceInvoice> {
    assertWrite(this.me, "factures");
    let q = this.sb.from("invoices").update({ ...patch, ...(patch.status && patch.status !== "payee" ? { paid_at: null } : {}) }).eq("id", id);
    if (guard.status) q = q.in("status", [...guard.status]);
    if (guard.updated_at) q = q.eq("updated_at", guard.updated_at);
    const r = one(await q.select("*").maybeSingle());
    if (r) return toInvoice(r);
    throw new StoreError((await this.invoice(id)) ? "changed" : "invoice_not_found", "DB");
  }
  async deleteInvoice(id: string): Promise<void> {
    assertWrite(this.me, "factures");
    const gone = one(await this.sb.from("invoices").delete().eq("id", id).eq("status", "brouillon").select("id").maybeSingle());
    if (!gone) throw new StoreError((await this.invoice(id)) ? "invoice_locked" : "invoice_not_found", "DB");
  }

  /* ─── Paiements ─── */
  async payments(opts?: { invoiceId?: string }): Promise<Payment[]> {
    assertRead(this.me, "paiements");
    return this.rows(() => {
      const q = this.sb.from("finance_payments").select("*").order("paid_on", { ascending: false }).order("created_at", { ascending: false }).order("id");
      return opts?.invoiceId ? q.eq("invoice_id", opts.invoiceId) : q;
    }, toPayment);
  }
  async payment(id: string): Promise<Payment | null> {
    assertRead(this.me, "paiements");
    const r = one(await this.sb.from("finance_payments").select("*").eq("id", id).maybeSingle());
    return r ? toPayment(r) : null;
  }
  async addPayment(input: PaymentInput): Promise<Payment> {
    assertWrite(this.me, "paiements");
    const r = one(await this.sb.from("finance_payments").insert({
      ...(input.id ? { id: input.id } : {}), invoice_id: input.invoice_id, amount: input.amount, paid_on: input.paid_on, method: input.method, reference: input.reference ?? null, note: input.note ?? null, created_by: this.session.user.id,
    }).select("*").single());
    return toPayment(r);
  }
  async updatePayment(id: string, patch: PaymentPatch, seen?: Pick<Payment, "amount" | "paid_on">): Promise<Payment> {
    assertWrite(this.me, "paiements");
    let q = this.sb.from("finance_payments").update(patch).eq("id", id);
    if (seen) q = q.eq("amount", seen.amount).eq("paid_on", seen.paid_on);
    const r = one(await q.select("*").maybeSingle());
    if (r) return toPayment(r);
    throw new StoreError((await this.payment(id)) ? "changed" : "payment_not_found", "DB");
  }
  async deletePayment(id: string): Promise<void> {
    assertWrite(this.me, "paiements");
    if (!one(await this.sb.from("finance_payments").delete().eq("id", id).select("id").maybeSingle())) throw new StoreError("payment_not_found", "DB");
  }

  /* ─── Dépenses ─── */
  async expenses(): Promise<Expense[]> {
    assertRead(this.me, "depenses");
    return this.rows(() => this.sb.from("finance_expenses").select("*").order("expense_date", { ascending: false }).order("created_at", { ascending: false }).order("id"), toExpense);
  }
  async expense(id: string): Promise<Expense | null> {
    assertRead(this.me, "depenses");
    const r = one(await this.sb.from("finance_expenses").select("*").eq("id", id).maybeSingle());
    return r ? toExpense(r) : null;
  }
  async createExpense(input: ExpenseInput & { id?: string }): Promise<Expense> {
    assertWrite(this.me, "depenses");
    return toExpense(one(await this.sb.from("finance_expenses").insert({ ...input, created_by: this.session.user.id }).select("*").single()));
  }
  async updateExpense(id: string, patch: Partial<ExpenseInput>, guard: { updated_at?: string } = {}): Promise<Expense> {
    assertWrite(this.me, "depenses");
    let q = this.sb.from("finance_expenses").update(patch).eq("id", id);
    if (guard.updated_at) q = q.eq("updated_at", guard.updated_at);
    const r = one(await q.select("*").maybeSingle());
    if (r) return toExpense(r);
    // Un compte qui écrit les dépenses les lit aussi : la relecture dit laquelle des deux raisons est la bonne.
    throw new StoreError((await this.expense(id)) ? "changed" : "expense_not_found", "DB");
  }
  async deleteExpense(id: string): Promise<void> {
    assertWrite(this.me, "depenses");
    if (!one(await this.sb.from("finance_expenses").delete().eq("id", id).select("id").maybeSingle())) throw new StoreError("expense_not_found", "DB");
  }

  /* ─── Justificatifs (bucket privé « finance ») ─── */
  private get bucket() { return this.sb.storage.from(RECEIPT_BUCKET); }
  private path(path: string): string { if (!isReceiptPath(path)) throw new StoreError("receipt_not_found", "DB"); return path; }
  async uploadReceipt(file: File): Promise<{ path: string; name: string }> {
    assertWrite(this.me, "depenses");
    const problem = receiptProblem(file); if (problem) throw refuse(problem);
    const bytes = new Uint8Array(await file.arrayBuffer()), ext = sniffReceipt(bytes);
    if (!ext) throw refuse(RECEIPT_REFUSED);
    const path = receiptPath(new Date().getFullYear(), crypto.randomUUID(), ext), { error } = await this.bucket.upload(path, bytes, { contentType: RECEIPT_TYPES[ext], upsert: false });
    if (error) throw storageError(error);
    return { path, name: cleanReceiptName(file.name, ext) };
  }
  async prepareReceipt(file: { name: string; type: string; size: number }): Promise<{ path: string; name: string; type: string; token: string | null }> {
    assertWrite(this.me, "depenses");
    const problem = receiptProblem(file), ext = receiptExt(file); if (problem || !ext) throw refuse(problem ?? RECEIPT_REFUSED);
    const path = receiptPath(new Date().getFullYear(), crypto.randomUUID(), ext), { data, error } = await this.bucket.createSignedUploadUrl(path);
    if (error) throw storageError(error);
    return { path, name: cleanReceiptName(file.name, ext), type: RECEIPT_TYPES[ext], token: data.token };
  }
  async removeReceipt(path: string): Promise<void> {
    assertWrite(this.me, "depenses");
    const { error } = await this.bucket.remove([this.path(path)]);
    if (error) throw storageError(error);
  }
  async receiptUrl(path: string): Promise<string> {
    assertRead(this.me, "justificatifs");
    const { data, error } = await this.bucket.createSignedUrl(this.path(path), 600);
    if (error) throw storageError(error);
    return data.signedUrl;
  }
  async receiptBytes(path: string): Promise<Uint8Array> {
    assertRead(this.me, "justificatifs");
    const { data, error } = await this.bucket.download(this.path(path));
    if (error) throw storageError(error);
    return new Uint8Array(await data.arrayBuffer());
  }

  /* ─── Banque (0032) ─── */
  async bank(): Promise<Bank | null> {
    if (!canRead(this.me, "banque")) return null;
    // Cette première lecture dit si 0032 est là : sans elle, Finance marche comme avant, sans erreur dans les journaux.
    const { data, error } = await this.sb.from("finance_bank_state").select("provider,last_sync_at,last_try_at,last_error,read_from,unread").eq("provider", "airwallex").maybeSingle();
    if (error) { if (isMissing(error)) return null; throw fail(error); }
    const [balances, movements, matches] = await Promise.all([
      this.rows(() => this.sb.from("finance_bank_balances").select("provider,currency,day,amount,read_at").order("day", { ascending: false }).order("currency").order("provider"), (r): BankBalance => ({ ...r, amount: num(r.amount) })),
      this.rows(() => this.sb.from("finance_bank_movements").select(MOVEMENT).order("received_on", { ascending: false }).order("created_at", { ascending: false }).order("id"), (r) => r),
      this.rows(() => this.sb.from("finance_bank_matches").select("payment_id,movement_id,auto,linked,finance_payments(invoice_id,amount)").order("created_at").order("payment_id"), (r) => r),
    ]);
    const by = new Map<string, MovementMatch[]>();
    for (const x of matches) if (x.finance_payments) by.set(x.movement_id, [...(by.get(x.movement_id) ?? []), { payment_id: x.payment_id, invoice_id: x.finance_payments.invoice_id, amount: num(x.finance_payments.amount), auto: x.auto === true, linked: x.linked === true }]);
    return { state: data ? { ...(data as Omit<BankState, "unread">), unread: Object.keys(data.unread ?? {}).length } : null, balances, movements: movements.map((r) => toMovement({ ...r, amount: num(r.amount) }, by.get(r.id) ?? [])) };
  }
  /** Les ventes sont lues chez Whop (gardées en mémoire dix minutes) ; ce qui est déjà rattaché se lit dans les paiements, par leur référence. */
  async whop(): Promise<WhopBank | null> {
    if (!canRead(this.me, "banque")) return null;
    const read = await whopRead(); if (!read) return null;
    const [paid, { whop }] = await Promise.all([this.rows(() => this.sb.from("finance_payments").select("*").like("reference", "%Whop pay\\_%").order("paid_on").order("id"), toPayment), this.settings()]);
    return whopBank(read, paid, whop);
  }
  async matchMovement(m: MatchInput): Promise<void> {
    assertWrite(this.me, "paiements");
    if (isWhop(m.movement_id)) return matchWhop(this, m);
    const { error } = await this.sb.rpc("finance_bank_match", { p_movement: m.movement_id, p_invoice: m.invoice_id, p_amount: m.amount, p_payment: m.payment_id, p_auto: m.auto === true, p_seen_paid: m.seen_paid ?? null });
    if (error) throw isMissing(error) ? new StoreError("bank_not_ready") : fail(error);
  }
  async unlinkMovement(paymentId: string): Promise<void> {
    assertWrite(this.me, "paiements");
    const p = await this.payment(paymentId); if (p && refOf(p.reference)) return unlinkWhop(this, p);
    const { error } = await this.sb.rpc("finance_bank_unlink", { p_payment: paymentId });
    if (error) throw isMissing(error) ? new StoreError("bank_not_ready") : fail(error);
  }
  async decideMovement(id: string, reason: Filed | null): Promise<void> {
    assertWrite(this.me, "paiements");
    if (isWhop(id)) return decideWhop(this, id, reason);
    const { error } = await this.sb.rpc("finance_bank_decide", { p_movement: id, p_reason: reason });
    if (error) throw isMissing(error) ? new StoreError("bank_not_ready") : fail(error);
  }

  /* ─── Coordonnées de facturation, réglages ─── */
  async billing(): Promise<ClientBilling[]> { assertRead(this.me, "coordonnees"); return this.rows(() => this.sb.from("finance_client_billing").select("*").order("client_id"), toBilling); }
  async saveBilling(clientId: string, patch: ClientBillingInput): Promise<ClientBilling> {
    assertWrite(this.me, "coordonnees");
    return toBilling(one(await this.sb.from("finance_client_billing").upsert({ ...patch, client_id: clientId, updated_by: this.session.user.id }, { onConflict: "client_id" }).select("*").single()));
  }
  async settings(): Promise<FinanceSettings> {
    assertFinance(this.me);
    const { data, error } = await this.sb.from("finance_settings").select("key,value");
    if (error) throw fail(error);
    const all = new Map((data ?? []).map((r) => [r.key as string, object(r.value)]));
    if (!all.has("schema")) throw new StoreError("forbidden_module"); // même raison que schemaVersion()
    const issuer = readIssuer(all.get("issuer"));
    return { issuer, prefs: withCountry(readPrefs(all.get("prefs")), issuer), numbering: readNumbering(all.get("numbering")), whop: readWhopPrefs(all.get("whop")) };
  }
  async saveSettings<K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]): Promise<void> {
    assertWrite(this.me, "reglages");
    one(await this.sb.from("finance_settings").upsert({ key, value, updated_by: this.session.user.id }, { onConflict: "key" }).select("key").single());
  }
}

/** Le stockage répond « introuvable » aussi bien pour un fichier absent que pour un accès refusé. */
const storageError = (e: { message: string; status?: number; statusCode?: string }): StoreError =>
  /not found/i.test(e.message) && !/bucket/i.test(e.message) ? new StoreError("receipt_not_found", "DB") : new StoreError(e.message, e.statusCode || String(e.status ?? "") || "STORAGE");

/* Réglages lus en base : chaque champ absent ou d'un mauvais type reprend sa valeur par défaut. */
const readIssuer = (v: Row): Issuer => Object.fromEntries((Object.keys(EMPTY_ISSUER) as (keyof Issuer)[]).map((k) => [k, typeof v?.[k] === "string" ? v[k] : EMPTY_ISSUER[k]])) as unknown as Issuer;
const readPrefs = (v: Row): FinancePrefs => ({
  vat_basis: v?.vat_basis === "debits" ? "debits" : DEFAULT_PREFS.vat_basis, vat_exempt: v?.vat_exempt === true,
  default_vat_pct: typeof v?.default_vat_pct === "number" ? v.default_vat_pct : DEFAULT_PREFS.default_vat_pct,
  payment_terms_days: typeof v?.payment_terms_days === "number" ? v.payment_terms_days : DEFAULT_PREFS.payment_terms_days,
});
const readNumbering = (v: Row): Numbering => {
  const out: Numbering = {};
  for (const type of ["facture", "devis", "avoir"] as Invoice["type"][]) {
    const years = Object.entries(object(v?.[type])).filter((e): e is [string, number] => /^\d{4}$/.test(e[0]) && Number.isInteger(e[1]) && (e[1] as number) > 0);
    if (years.length) out[type] = Object.fromEntries(years);
  }
  return out;
};
