/**
 * DemoFinance — magasin en mémoire (sans base reliée). Il travaille sur la MÊME base de démonstration que Studio : une facture
 * émise ici se voit dans Studio › Facturation et sur le portail du client, et inversement. Il refuse ce que la base refuse
 * (droits, contraintes, identifiant déjà pris, ligne changée) pour qu'un écran qui marche en démo marche en production.
 */
import { StoreError, type Session } from "@/lib/data/store";
import { demoFinanceTables, demoPatchInvoice, demoSyncInvoice } from "@/lib/data/demo-store";
import { cents, round2 } from "@/lib/data/money";
import type { Client, Invoice } from "@/lib/data/types";
import { isSigned } from "@/lib/marketing/crm";
import type { Prospect, Stage } from "@/lib/marketing/types";
import { assertAdmin, assertFinance, assertRead, assertWrite, canRead, canWrite } from "./access";
import { toMovement } from "./bank";
import { isWhop, refOf, whopBank, type WhopBank, type WhopRead } from "./whop-bank";
import { decideWhop, matchWhop, unlinkWhop } from "./whop-store";
import type { Bank, Filed, MovementMatch } from "./bank-types";
import { addDays, dayOf } from "./calc";
import { financeSeed, type DemoBank, type FinanceSeed } from "./demo-seed";
import { refuse } from "./errors";
import { cleanReceiptName, isReceiptPath, pathExt, RECEIPT_REFUSED, RECEIPT_TYPES, receiptExt, receiptPath, receiptProblem, sniffReceipt } from "./receipts";
import type { FinanceStore, InvoiceGuard, MatchInput } from "./store";
import {
  DEFAULT_WHOP, EMPTY_ISSUER, EXPENSE_CATEGORIES, FINANCE_SCHEMA, PAYMENT_METHODS, type ClientBilling, type ClientBillingInput, type Expense, type ExpenseInput, type FinanceClient, type FinanceInvoice,
  type FinancePrefs, type FinanceSettings, type InvoiceInput, type InvoicePatch, type Issuer, type Numbering, type Payment, type PaymentInput, type PaymentPatch, type Sale, type WhopPrefs, withCountry,
} from "./types";

type Rows = Record<string, unknown>[];
/** Tables de la démo de Marketing, passées par session.ts : ce module reste utilisable hors du serveur (vérifications). */
export type DemoMarketing = () => Record<string, Rows>;

interface FinanceDemo { marker: Numbering; sales: Sale[]; expenses: Expense[]; billing: ClientBilling[]; issuer: Issuer; prefs: FinancePrefs; receipts: Map<string, Uint8Array>; bank: DemoBank; whop: WhopRead; whopPrefs: WhopPrefs }
const g = globalThis as unknown as { __iconflowFinanceDemo?: FinanceDemo };

/** Données de Finance, posées au premier accès, puis de nouveau si la démo de Studio a été remise à zéro (repère : son objet « numbering »). */
function demo(): FinanceDemo {
  const t = demoFinanceTables();
  if (g.__iconflowFinanceDemo?.marker !== t.numbering) {
    const s = financeSeed(dayOf(new Date()));
    seedInvoices(s);
    g.__iconflowFinanceDemo = { marker: t.numbering, sales: s.sales, expenses: s.expenses, billing: s.billing, issuer: s.issuer, prefs: s.prefs, receipts: new Map(s.receipts.map((r) => [r.path, r.bytes])), bank: s.bank, whop: s.whop, whopPrefs: structuredClone(DEFAULT_WHOP) };
  }
  return g.__iconflowFinanceDemo!;
}
/** En-tête d'une pièce imprimée en démo : émetteur, choix de TVA et coordonnées du client. */
export function demoLetterhead(clientId: string): { issuer: Issuer; prefs: FinancePrefs; billing: ClientBilling | null } {
  const d = demo();
  return structuredClone({ issuer: d.issuer, prefs: d.prefs, billing: d.billing.find((b) => b.client_id === clientId) ?? null });
}
function seedInvoices(s: FinanceSeed): void {
  const t = demoFinanceTables(), by = t.profiles.find((p) => p.role === "agency" && p.permissions === null)?.id ?? null;
  for (const x of s.invoices) {
    const stamp = `${x.issue_date < dayOf(new Date()) ? x.issue_date : dayOf(new Date())}T09:00:00.000Z`, { status, ...rest } = x;
    // Ajoutée comme brouillon puis passée à son statut : le numéro vient alors de la même règle que partout ailleurs.
    const i = { notes: null, paid_at: null, created_by: by, created_at: stamp, updated_at: stamp, ...rest, status: "brouillon" } as Invoice;
    t.invoices.push(i); demoPatchInvoice(i, { status, paid_at: x.paid_at ?? null });
  }
  for (const p of s.payments) t.payments.push({ ...p, created_by: by, created_at: `${p.paid_on}T10:00:00.000Z` });
  for (const id of new Set(s.payments.map((p) => p.invoice_id))) demoSyncInvoice(id);
}

const uuid = () => globalThis.crypto.randomUUID();
const copy = <T,>(v: T): T => structuredClone(v);
const broken = (what: string): StoreError => new StoreError(`Valeur refusée : ${what}.`, "23514");
const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
/** Chaque écriture change `updated_at`, même deux écritures dans la même milliseconde : c'est lui qui dit « changé entre-temps ». */
const stamp = (previous?: string): string => { const now = new Date().toISOString(); return previous && now <= previous ? new Date(Date.parse(previous) + 1).toISOString() : now; };
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const toInvoice = (i: Invoice): FinanceInvoice => copy({ ...i, prospect_id: i.prospect_id ?? null, origin_id: i.origin_id ?? null });

export class DemoFinance implements FinanceStore {
  constructor(readonly session: Session, private marketing: DemoMarketing = () => ({})) {}
  private get me() { return this.session.profile; }
  private get t() { demo(); return demoFinanceTables(); }

  async schemaVersion() { return FINANCE_SCHEMA; }

  /* ─── Studio et Marketing ─── */
  async clients(): Promise<FinanceClient[]> {
    assertFinance(this.me);
    return this.t.clients.map((c) => ({ id: c.id, name: c.name, status: c.status, contact_email: c.contact_email ?? null, retainer: c.retainer, contract_end: c.contract_end ?? null, created_at: c.created_at })).sort((a, b) => a.name.localeCompare(b.name, "fr") || a.id.localeCompare(b.id));
  }
  async members() {
    assertFinance(this.me);
    const list = this.t.profiles.filter((p) => p.role === "agency" || p.role === "finance").map((p) => ({ id: p.id, display_name: p.display_name?.trim() || "Membre" }));
    return list.some((m) => m.id === this.session.user.id) ? list : [...list, { id: this.session.user.id, display_name: this.me.display_name?.trim() || "Membre" }];
  }
  /** Même règle que finance_sales() : prospects signés (isSigned) de la démo de Marketing, puis les ventes d'exemple de Finance. */
  async sales(): Promise<Sale[]> {
    assertRead(this.me, "ventes");
    const m = this.marketing(), clients = this.t.clients, rows = (name: string) => m[name] ?? [];
    const find = (name: string, key: string, value: unknown) => (value ? rows(name).find((r) => r[key] === value) : undefined);
    const person = (id: unknown) => (typeof id === "string" ? (this.t.profiles.find((p) => p.id === id)?.display_name ?? ({ "demo-closer": "Closer (essai)", "demo-setter": "Setter (essai)" } as Record<string, string>)[id] ?? null) : null);
    const signed = rows("marketing_prospects").flatMap((p): Sale[] => {
      const stage = find("marketing_pipeline_stages", "id", p.stage_id), won = stage?.kind === "gagne";
      if (!isSigned(p as Pick<Prospect, "outcome" | "stage_id">, rows("marketing_pipeline_stages") as unknown as Stage[])) return [];
      const contact = find("marketing_contacts", "id", p.contact_id), run = find("marketing_automation_runs", "dedupe_key", `signed:${String(p.id)}`), link = find("marketing_client_proposals", "prospect_id", p.id);
      const client = clients.find((c) => c.id === link?.client_id) ?? null, amount = Number(p.signed_amount);
      return [{
        prospect_id: String(p.id), contact_name: text(contact?.name) ?? text(p.name), company: text(contact?.company), email: text(contact?.email) ?? text(p.email), amount_ht: p.signed_amount == null || !Number.isFinite(amount) ? null : amount,
        signed_at: String((won ? p.stage_changed_at : null) ?? run?.created_at ?? link?.created_at ?? p.updated_at ?? p.created_at), closer_id: text(p.closer_id), closer_name: person(p.closer_id), setter_name: person(p.setter_id),
        client_id: client?.id ?? null, client_name: client?.name ?? null, client_status: client?.status ?? null,
      }];
    });
    const samples = demo().sales.map((s) => ({ ...s, ...named(clients.find((c) => c.id === s.client_id)) }));
    return copy([...signed, ...samples]).sort((a, b) => b.signed_at.localeCompare(a.signed_at) || a.prospect_id.localeCompare(b.prospect_id));
  }
  async linkSaleClient(prospectId: string, clientId: string): Promise<void> {
    assertAdmin(this.me);
    const sample = demo().sales.find((s) => s.prospect_id === prospectId);
    if (sample) { sample.client_id = clientId; return; }
    const m = this.marketing(), links = (m.marketing_client_proposals ??= []), link = links.find((r) => r.prospect_id === prospectId), patch = { client_id: clientId, status: "cree", decided_by: this.session.user.id, decided_at: new Date().toISOString() };
    if (link) Object.assign(link, patch); else links.push({ id: uuid(), prospect_id: prospectId, created_at: new Date().toISOString(), ...patch });
  }

  /* ─── Factures, devis, avoirs ─── */
  private find(id: string): Invoice | undefined { return this.t.invoices.find((i) => i.id === id); }
  async invoices(opts?: { originId?: string }): Promise<FinanceInvoice[]> {
    assertRead(this.me, "factures");
    return this.t.invoices.filter((i) => !opts?.originId || i.origin_id === opts.originId).map(toInvoice).sort((a, b) => b.issue_date.localeCompare(a.issue_date) || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  }
  async invoice(id: string) { assertRead(this.me, "factures"); const i = this.find(id); return i ? toInvoice(i) : null; }
  async createInvoice(input: InvoiceInput) { return (await this.createInvoices([input]))[0]; }
  async createInvoices(inputs: readonly InvoiceInput[]): Promise<FinanceInvoice[]> {
    assertWrite(this.me, "factures");
    const t = this.t, today = dayOf(new Date()), ids = inputs.map((i) => i.id ?? uuid());
    // Tout est vérifié avant d'écrire : toutes les pièces, ou aucune.
    if (new Set(ids).size !== ids.length || ids.some((id) => this.find(id))) throw new StoreError("already_exists", "23505");
    for (const i of inputs) {
      if (!t.clients.some((c) => c.id === i.client_id)) throw new StoreError("client_not_found", "23503");
      if ((i.issue_date !== undefined && !isDay(i.issue_date)) || (i.due_date !== undefined && !isDay(i.due_date))) throw broken("date");
    }
    return inputs.map((input, n) => {
      const now = stamp(), i: Invoice = {
        id: ids[n], number: "", type: input.type, client_id: input.client_id, status: "brouillon", issue_date: input.issue_date ?? today, due_date: input.due_date ?? addDays(today, 30), lines: copy(input.lines ?? []), notes: input.notes ?? null,
        paid_at: null, created_by: this.session.user.id, created_at: now, updated_at: now, prospect_id: input.prospect_id ?? null, origin_id: input.origin_id ?? null, paid_from_payments: false,
      };
      t.invoices.unshift(i); demoPatchInvoice(i, {});
      return toInvoice(i);
    });
  }
  async updateInvoice(id: string, patch: InvoicePatch, guard: InvoiceGuard = {}): Promise<FinanceInvoice> {
    assertWrite(this.me, "factures");
    const i = this.find(id);
    if (!i) throw new StoreError("invoice_not_found", "DB");
    if ((guard.status && !guard.status.includes(i.status)) || (guard.updated_at && guard.updated_at !== i.updated_at)) throw new StoreError("changed", "DB");
    if (patch.client_id && !this.t.clients.some((c) => c.id === patch.client_id)) throw new StoreError("client_not_found", "23503");
    const before = i.updated_at;
    demoPatchInvoice(i, copy(patch)); if (i.updated_at <= before) i.updated_at = stamp(before);
    return toInvoice(i);
  }
  async deleteInvoice(id: string): Promise<void> {
    assertWrite(this.me, "factures");
    const t = this.t, at = t.invoices.findIndex((i) => i.id === id);
    if (at < 0) throw new StoreError("invoice_not_found", "DB");
    if (t.invoices[at].status !== "brouillon") throw new StoreError("invoice_locked", "DB");
    t.invoices.splice(at, 1);
    for (let n = t.payments.length - 1; n >= 0; n--) if (t.payments[n].invoice_id === id) t.payments.splice(n, 1); // on delete cascade
    for (const i of t.invoices) if (i.origin_id === id) i.origin_id = null;                                      // on delete set null
  }

  /* ─── Paiements ─── */
  private checkPayment(p: Pick<Payment, "amount" | "paid_on" | "method">): void {
    if (!Number.isFinite(p.amount) || cents(p.amount) === 0 || Math.abs(p.amount) >= 1e10) throw broken("montant du paiement");
    if (!isDay(p.paid_on) || p.paid_on > addDays(new Date().toISOString().slice(0, 10), 1)) throw broken("date du paiement");
    if (!(p.method in PAYMENT_METHODS)) throw broken("moyen de paiement");
  }
  async payments(opts?: { invoiceId?: string }): Promise<Payment[]> {
    assertRead(this.me, "paiements");
    return copy(this.t.payments.filter((p) => !opts?.invoiceId || p.invoice_id === opts.invoiceId)).sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  }
  async payment(id: string) { assertRead(this.me, "paiements"); const p = this.t.payments.find((x) => x.id === id); return p ? copy(p) : null; }
  async addPayment(input: PaymentInput): Promise<Payment> { return this.insertPayment(input, this.session.user.id); }
  /** D'un seul tenant, sans attente : rien ne peut se glisser entre le paiement et le lien vers son virement. */
  private insertPayment(input: PaymentInput, by: string | null): Payment {
    assertWrite(this.me, "paiements");
    const t = this.t, id = input.id ?? uuid(), i = this.find(input.invoice_id);
    if (!i || i.type !== "facture" || i.status === "brouillon" || i.status === "annulee") throw new StoreError("payment_needs_issued_invoice", "P0001");
    if (t.payments.some((p) => p.id === id)) throw new StoreError("already_exists", "23505");
    this.checkPayment(input);
    const p: Payment = { id, invoice_id: input.invoice_id, amount: round2(input.amount), paid_on: input.paid_on, method: input.method, reference: input.reference ?? null, note: input.note ?? null, created_by: by, created_at: stamp(t.payments[0]?.created_at) };
    t.payments.unshift(p); demoSyncInvoice(p.invoice_id);
    return copy(p);
  }
  async updatePayment(id: string, patch: PaymentPatch, seen?: Pick<Payment, "amount" | "paid_on">): Promise<Payment> {
    assertWrite(this.me, "paiements");
    const p = this.t.payments.find((x) => x.id === id);
    if (!p) throw new StoreError("payment_not_found", "DB");
    if (seen && (cents(seen.amount) !== cents(p.amount) || seen.paid_on !== p.paid_on)) throw new StoreError("changed", "DB");
    const next = { ...p, ...patch }; this.checkPayment(next);
    if (cents(next.amount) !== cents(p.amount) && this.bankRows.matches.some((x) => x.payment_id === id)) throw new StoreError("payment_from_bank", "P0001");
    Object.assign(p, next, { amount: round2(next.amount) }); demoSyncInvoice(p.invoice_id);
    return copy(p);
  }
  async deletePayment(id: string): Promise<void> {
    assertWrite(this.me, "paiements");
    const t = this.t, at = t.payments.findIndex((p) => p.id === id);
    if (at < 0) throw new StoreError("payment_not_found", "DB");
    const [gone] = t.payments.splice(at, 1); demoSyncInvoice(gone.invoice_id);
  }

  /* ─── Dépenses ─── */
  private checkExpense(e: ExpenseInput): void {
    if (!e.supplier.trim() || e.supplier.length > 160) throw broken("fournisseur");
    if (!(e.category in EXPENSE_CATEGORIES)) throw broken("catégorie");
    if (!isDay(e.expense_date) || (e.due_date !== null && !isDay(e.due_date)) || (e.paid_on !== null && !isDay(e.paid_on))) throw broken("date");
    if ((e.status === "payee") !== (e.paid_on !== null)) throw broken("dépense payée sans date, ou l'inverse");
    if (!Number.isFinite(e.amount_ht) || !Number.isFinite(e.vat_amount) || !((e.amount_ht >= 0 && e.vat_amount >= 0) || (e.amount_ht <= 0 && e.vat_amount <= 0))) throw broken("montants");
    if (e.client_id && !this.t.clients.some((c) => c.id === e.client_id)) throw new StoreError("client_not_found", "23503");
  }
  async expenses(): Promise<Expense[]> { assertRead(this.me, "depenses"); return copy(demo().expenses).sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)); }
  async expense(id: string) { assertRead(this.me, "depenses"); const e = demo().expenses.find((x) => x.id === id); return e ? copy(e) : null; }
  async createExpense(input: ExpenseInput & { id?: string }): Promise<Expense> {
    assertWrite(this.me, "depenses");
    const list = demo().expenses, id = input.id ?? uuid(); this.checkExpense(input);
    if (list.some((e) => e.id === id)) throw new StoreError("already_exists", "23505");
    const now = stamp(), e: Expense = { ...copy(input), id, amount_ht: round2(input.amount_ht), vat_amount: round2(input.vat_amount), amount_ttc: round2(round2(input.amount_ht) + round2(input.vat_amount)), created_by: this.session.user.id, created_at: now, updated_at: now };
    list.unshift(e); return copy(e);
  }
  async updateExpense(id: string, patch: Partial<ExpenseInput>, guard: { updated_at?: string } = {}): Promise<Expense> {
    assertWrite(this.me, "depenses");
    const e = demo().expenses.find((x) => x.id === id);
    if (!e) throw new StoreError("expense_not_found", "DB");
    if (guard.updated_at && guard.updated_at !== e.updated_at) throw new StoreError("changed", "DB");
    const next = { ...e, ...copy(patch) }; this.checkExpense(next);
    Object.assign(e, next, { amount_ht: round2(next.amount_ht), vat_amount: round2(next.vat_amount), amount_ttc: round2(round2(next.amount_ht) + round2(next.vat_amount)), updated_at: stamp(e.updated_at) });
    return copy(e);
  }
  async deleteExpense(id: string): Promise<void> {
    assertWrite(this.me, "depenses");
    const list = demo().expenses, at = list.findIndex((e) => e.id === id);
    if (at < 0) throw new StoreError("expense_not_found", "DB");
    list.splice(at, 1);
  }

  /* ─── Justificatifs ─── */
  private path(path: string): string { if (!isReceiptPath(path) || !demo().receipts.has(path)) throw new StoreError("receipt_not_found", "DB"); return path; }
  async uploadReceipt(file: File): Promise<{ path: string; name: string }> {
    assertWrite(this.me, "depenses");
    const problem = receiptProblem(file); if (problem) throw refuse(problem);
    const bytes = new Uint8Array(await file.arrayBuffer()), ext = sniffReceipt(bytes); if (!ext) throw refuse(RECEIPT_REFUSED);
    const path = receiptPath(new Date().getFullYear(), uuid(), ext); demo().receipts.set(path, bytes);
    return { path, name: cleanReceiptName(file.name, ext) };
  }
  /** Pas de stockage en démo : aucun jeton, le navigateur envoie alors le fichier par uploadReceipt. */
  async prepareReceipt(file: { name: string; type: string; size: number }) {
    assertWrite(this.me, "depenses");
    const problem = receiptProblem(file), ext = receiptExt(file); if (problem || !ext) throw refuse(problem ?? RECEIPT_REFUSED);
    return { path: receiptPath(new Date().getFullYear(), uuid(), ext), name: cleanReceiptName(file.name, ext), type: RECEIPT_TYPES[ext], token: null };
  }
  async removeReceipt(path: string): Promise<void> { assertWrite(this.me, "depenses"); demo().receipts.delete(this.path(path)); }
  /** En démo, le fichier est rendu dans l'adresse elle-même. */
  async receiptUrl(path: string): Promise<string> { assertRead(this.me, "justificatifs"); const bytes = demo().receipts.get(this.path(path))!; return `data:${RECEIPT_TYPES[pathExt(path)]};base64,${base64(bytes)}`; }
  async receiptBytes(path: string): Promise<Uint8Array> { assertRead(this.me, "justificatifs"); return demo().receipts.get(this.path(path))!.slice(); }

  /* ─── Banque : les mêmes règles que finance_bank_match et finance_bank_decide (0032), dans le même ordre ─── */
  /** Un paiement disparu (retiré ici, ou parti avec son client) libère son virement, comme le déclencheur de la base. */
  private get bankRows(): DemoBank {
    const b = demo().bank, alive = new Set(this.t.payments.map((p) => p.id));
    for (const x of b.matches) if (!alive.has(x.payment_id)) { const m = b.movements.find((y) => y.id === x.movement_id); if (m) m.hands_off = true; }
    b.matches = b.matches.filter((x) => alive.has(x.payment_id));
    return b;
  }
  private matchesOf(movementId: string) { return this.bankRows.matches.filter((x) => x.movement_id === movementId).map((x): MovementMatch => { const p = this.t.payments.find((y) => y.id === x.payment_id)!; return { payment_id: p.id, invoice_id: p.invoice_id, amount: p.amount, auto: x.auto, linked: x.linked }; }); }
  private movement(id: string) { const m = this.bankRows.movements.find((x) => x.id === id); if (!m) throw new StoreError("movement_not_found", "P0001"); return m; }
  async bank(): Promise<Bank | null> {
    if (!canRead(this.me, "banque")) return null;
    const b = this.bankRows, solde = canRead(this.me, "solde");
    return copy({ state: solde ? b.state : null, balances: solde ? [...b.balances].reverse() : [], movements: b.movements.map((m) => toMovement(m, this.matchesOf(m.id))).sort((x, y) => y.received_on.localeCompare(x.received_on) || x.id.localeCompare(y.id)) });
  }
  async whop(): Promise<WhopBank | null> {
    if (!canRead(this.me, "banque")) return null;
    const d = demo(); return copy(whopBank(d.whop, this.t.payments, d.whopPrefs));
  }
  async matchMovement(v: MatchInput): Promise<void> {
    assertWrite(this.me, "paiements");
    if (isWhop(v.movement_id)) return matchWhop(this, v);
    const no = (code: string) => new StoreError(code, "P0001"), person = this.session.user.id !== "";
    if (v.auto && person) throw no("forbidden_module");
    if (!(v.amount > 0) || cents(v.amount) / 100 !== v.amount) throw no("movement_amount");
    const m = this.movement(v.movement_id), b = this.bankRows, had = b.matches.find((x) => x.payment_id === v.payment_id), p = this.t.payments.find((x) => x.id === v.payment_id);
    if (had) { if (had.movement_id === m.id) return; throw no("payment_already_matched"); }
    if (m.status !== "recu") throw no("movement_not_received");
    if (m.reason) throw no("movement_not_income");
    if (m.currency !== "EUR") throw no("movement_currency");
    const mine = this.matchesOf(m.id);
    if (v.auto && (m.hands_off || m.own || mine.length)) throw no("movement_hands_off");
    if (mine.reduce((a, x) => a + cents(x.amount), 0) + cents(v.amount) > cents(m.amount)) throw no("movement_amount");
    if (p) { if (p.invoice_id !== v.invoice_id || cents(p.amount) !== cents(v.amount)) throw no("payment_mismatch"); }
    else {
      const paid = this.t.payments.reduce((a, x) => a + (x.invoice_id === v.invoice_id ? cents(x.amount) : 0), 0);
      if (v.seen_paid !== undefined && cents(v.seen_paid) !== paid) throw no("changed");
      this.insertPayment({ id: v.payment_id, invoice_id: v.invoice_id, amount: v.amount, paid_on: m.received_on, method: "virement", reference: null, note: "Virement reçu sur Airwallex" }, person ? this.session.user.id : null);
    }
    b.matches.push({ payment_id: v.payment_id, movement_id: m.id, auto: v.auto === true, linked: !!p });
  }
  async unlinkMovement(paymentId: string): Promise<void> {
    assertWrite(this.me, "paiements");
    const q = this.t.payments.find((x) => x.id === paymentId); if (q && refOf(q.reference)) return unlinkWhop(this, q);
    const b = this.bankRows, x = b.matches.find((y) => y.payment_id === paymentId); if (!x) return;
    if (!x.linked) throw new StoreError("payment_from_bank", "P0001");
    b.matches = b.matches.filter((y) => y !== x); this.movement(x.movement_id).hands_off = true;
  }
  async decideMovement(id: string, reason: Filed | null): Promise<void> {
    assertWrite(this.me, "paiements");
    if (isWhop(id)) return decideWhop(this, id, reason);
    const m = this.movement(id);
    if (reason && this.matchesOf(id).length) throw new StoreError("movement_matched", "P0001");
    if (!reason && m.reason) m.hands_off = true;
    m.reason = reason; m.decided_at = reason ? new Date().toISOString() : null;
  }

  /* ─── Coordonnées de facturation, réglages ─── */
  async billing(): Promise<ClientBilling[]> { assertRead(this.me, "coordonnees"); return copy(demo().billing); }
  async saveBilling(clientId: string, patch: ClientBillingInput): Promise<ClientBilling> {
    assertWrite(this.me, "coordonnees");
    if (!this.t.clients.some((c) => c.id === clientId)) throw new StoreError("client_not_found", "23503");
    const list = demo().billing; let b = list.find((x) => x.client_id === clientId);
    if (!b) { b = { client_id: clientId, legal_name: null, address: null, postal_code: null, city: null, country: null, siren: null, vat_number: null, email: null, default_vat_pct: null, vat_note: null, payment_terms_days: null, note: null }; list.push(b); }
    return copy(Object.assign(b, patch));
  }
  async settings(): Promise<FinanceSettings> { assertFinance(this.me); const d = demo(), full = canRead(this.me, "factures") || canWrite(this.me, "reglages"); return copy({ issuer: full ? d.issuer : EMPTY_ISSUER, prefs: withCountry(d.prefs, d.issuer), numbering: this.t.numbering, whop: d.whopPrefs }); }
  async saveSettings<K extends keyof FinanceSettings>(key: K, value: FinanceSettings[K]): Promise<void> {
    assertWrite(this.me, "reglages");
    const d = demo(), v = copy(value);
    if (key === "issuer") d.issuer = v as Issuer;
    else if (key === "prefs") d.prefs = v as FinancePrefs;
    else if (key === "whop") d.whopPrefs = v as WhopPrefs;
    else { const n = this.t.numbering; for (const k of Object.keys(n)) delete n[k as keyof Numbering]; Object.assign(n, v); } // l'objet reste le même : c'est celui que lit la numérotation
  }
}

const named = (c: Client | undefined) => ({ client_id: c?.id ?? null, client_name: c?.name ?? null, client_status: c?.status ?? null });
function base64(bytes: Uint8Array): string { let s = ""; for (let n = 0; n < bytes.length; n += 0x8000) s += String.fromCharCode(...bytes.subarray(n, n + 0x8000)); return btoa(s); }
