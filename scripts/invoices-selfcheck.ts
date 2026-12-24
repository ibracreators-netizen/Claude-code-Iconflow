/**
 * Vérification hors ligne des factures partagées : règles de statut et de modification, mots de chaque type de pièce, champs que
 * Studio a le droit d'écrire, et le magasin de démonstration de bout en bout (Studio, portail client, compteurs).
 * Lancer : pnpm dlx tsx scripts/invoices-selfcheck.ts
 */
import { invoiceChange, invoiceLedger, lateInvoices, leavesIssued, pieceName, pieceState, statusEvent, statusLabel, studioFields } from "../src/lib/data/invoices";
import { DemoStore, demoFinanceTables, demoPatchInvoice, demoSession, demoSyncInvoice } from "../src/lib/data/demo-store";
import { humanError, StoreError } from "../src/lib/data/store";
import type { Invoice } from "../src/lib/data/types";
import { addDays, buildLedger, dayOf } from "../src/lib/finance/calc";
import { INVOICE_ERRORS, changedFields, displayNumber, patchError, statusError } from "../src/lib/finance/rules";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const refused = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as Error).message; } };

const today = dayOf(new Date()), line = (unit_price: number, label = "Sprint") => ({ id: label, label, qty: 1, unit_price, vat_pct: 20 });
const I = (over: Partial<Invoice> = {}): Invoice => ({ id: "i1", number: "F-2026-0001", type: "facture", client_id: "c1", status: "envoyee", issue_date: today, due_date: addDays(today, 30), lines: [line(1000)], notes: null, paid_at: null, created_by: null, created_at: `${today}T09:00:00Z`, updated_at: `${today}T09:00:00Z`, ...over });
const draft = (over: Partial<Invoice> = {}) => I({ status: "brouillon", number: "Brouillon-1a2b3c4d", ...over });

/* Statuts */
const to = (i: Invoice, s: Invoice["status"], payments = false, credits = false) => statusError(i, s, payments, credits);
eq("brouillon : s'émet, s'abandonne", [to(draft(), "envoyee"), to(draft(), "annulee")], [null, null]);
eq("brouillon incomplet : ne s'émet pas, même en « payée »", [to(draft({ lines: [] }), "envoyee"), to(draft({ lines: [line(0)] }), "payee"), to(draft({ lines: [line(5, " ")] }), "envoyee")], ["invoice_no_line", "invoice_zero", "invoice_no_line"]);
eq("envoyée : payée, annulée, brouillon", [to(I(), "payee"), to(I(), "annulee"), to(I(), "brouillon")], [null, null, null]);
eq("envoyée avec un paiement : ni brouillon ni annulation ; se marque payée", [to(I(), "brouillon", true), to(I(), "annulee", true), to(I(), "payee", true)], ["invoice_has_payments", "invoice_has_payments", null]);
eq("envoyée avec un avoir : ni brouillon ni annulation", [to(I(), "brouillon", false, true), to(I(), "annulee", false, true)], ["invoice_has_credits", "invoice_has_credits"]);
eq("payée à la main : se retire, ne s'annule pas, ne repasse pas en brouillon", [to(I({ status: "payee" }), "envoyee"), to(I({ status: "payee" }), "annulee"), to(I({ status: "payee" }), "brouillon")], [null, "invoice_locked", "invoice_locked"]);
eq("payée par des paiements : se corrige dans les paiements", to(I({ status: "payee", paid_from_payments: true }), "envoyee", true), "invoice_has_payments");
eq("annulée : c'est fini", [to(I({ status: "annulee" }), "envoyee"), to(I({ status: "annulee" }), "brouillon")], ["invoice_locked", "invoice_locked"]);
eq("brouillon abandonné : se reprend, ne s'émet pas directement", [to(draft({ status: "annulee" }), "brouillon"), to(draft({ status: "annulee" }), "envoyee")], [null, "invoice_locked"]);
const devis = (status: Invoice["status"]) => I({ type: "devis", number: "D-2026-0001", status });
eq("devis : accepté, refusé, puis le client change d'avis", [to(devis("envoyee"), "payee"), to(devis("envoyee"), "annulee"), to(devis("annulee"), "envoyee"), to(devis("payee"), "annulee"), to(devis("payee"), "envoyee")], [null, null, null, null, null]);

/* Contenu */
const patch = (i: Invoice, p: Partial<Invoice>) => patchError(i, p, false, false);
eq("brouillon : tout se modifie", patch(draft(), { lines: [line(5)], client_id: "c2", type: "devis", issue_date: today, notes: "x" }), null);
eq("émise : contenu figé", [patch(I(), { lines: [line(5)] }), patch(I(), { client_id: "c2" }), patch(I(), { issue_date: addDays(today, -1) }), patch(I(), { type: "devis" })], Array(4).fill("invoice_locked"));
eq("émise : notes et échéance restent modifiables", patch(I(), { notes: "x", due_date: addDays(today, 40) }), null);
eq("émise : renvoyer les mêmes lignes n'est pas une modification", [patch(I(), { lines: [{ ...line(1000), id: "autre" }], notes: "x" }), changedFields(I(), { lines: [{ ...line(1000), id: "autre" }], notes: "x" })], [null, ["notes"]]);
eq("payée ou annulée : plus rien, notes comprises", [patch(I({ status: "payee" }), { notes: "x" }), patch(I({ status: "annulee" }), { due_date: today })], ["invoice_locked", "invoice_locked"]);
eq("émettre avec le contenu envoyé : c'est lui qui est vérifié", [patch(draft({ lines: [] }), { status: "envoyee", lines: [line(10)] }), patch(draft(), { status: "envoyee", lines: [] })], [null, "invoice_no_line"]);
ok("chaque refus a son message en français", ["invoice_locked", "invoice_has_payments", "invoice_has_credits", "invoice_no_line", "invoice_zero", "payment_needs_issued_invoice", "invoice_not_found", "stale_revision"].every((c) => humanError(new StoreError(c)) !== c) && humanError(new StoreError("invoice_locked")) === INVOICE_ERRORS.invoice_locked);

/* Ce que Studio écrit : jamais le numéro, ni les colonnes de la migration 0030 (elles peuvent manquer en base) */
eq("champs de Studio seulement", studioFields({ number: "X", prospect_id: "p", origin_id: "o", paid_from_payments: true, paid_at: "z", created_by: "u", notes: null, status: "envoyee", due_date: undefined }), { status: "envoyee", notes: null });
const none = { payments: false, credits: false };
eq("rien ne change : rien à écrire", [invoiceChange(I(), { status: "envoyee", notes: null, lines: [line(1000)] }, none), invoiceChange(I(), { number: "X", origin_id: "o" }, none)], [null, null]);
ok("payée : datée ; plus payée : sans date", !!invoiceChange(I(), { status: "payee" }, none)?.paid_at && invoiceChange(I({ status: "payee", paid_at: "x" }), { status: "envoyee" }, none)?.paid_at === null);
eq("liens lus seulement quand ils comptent", [leavesIssued(I(), { status: "brouillon" }), leavesIssued(I(), { status: "annulee" }), leavesIssued(I(), { status: "payee" }), leavesIssued(draft(), { status: "annulee" }), leavesIssued(I(), { notes: "x" })], [true, true, false, false, false]);

/* Mots */
const label = (i: Invoice, others: Invoice[] = [], client = false) => { const l = buildLedger([i, ...others], [], today); return pieceState(l.byId.get(i.id)!, l, client).label; };
eq("facture", [label(I()), label(I(), [], true), label(I({ due_date: addDays(today, -1) })), label(I({ status: "payee" })), label(draft()), label(I({ status: "annulee" }))], ["À encaisser", "À régler", "En retard", "Payée", "Brouillon", "Annulée"]);
eq("devis : jamais « Payée »", [label(devis("envoyee")), label(devis("payee")), label(devis("annulee")), label(I({ ...devis("envoyee"), due_date: addDays(today, -1) })), label(devis("payee"), [I({ id: "f", origin_id: "i1" })])], ["Envoyé", "Accepté", "Refusé", "Expiré", "Facturé"]);
const avoir = (status: Invoice["status"]) => I({ type: "avoir", number: "A-2026-0001", status });
eq("avoir", [label(avoir("envoyee")), label(avoir("payee")), label(avoir("annulee")), label({ ...avoir("brouillon"), number: "Brouillon-1" })], ["Émis", "Réglé", "Annulé", "Brouillon"]);
eq("statut enregistré, avec les mots du type", [statusLabel(I()), statusLabel(devis("payee")), statusLabel(avoir("envoyee")), statusLabel(devis("brouillon"))], ["Envoyée", "Accepté", "Émis", "Brouillon"]);
eq("nom d'une pièce", [pieceName(I()), pieceName(draft()), pieceName(draft({ type: "devis" })), displayNumber(draft())], ["F-2026-0001", "Brouillon de facture", "Brouillon de devis", "Brouillon"]);
const event = (from: Invoice["status"], i: Invoice) => { const e = statusEvent({ status: from }, i); return e && `${e.kind}|${e.summary}`; };
eq("journal", [event("brouillon", I()), event("envoyee", I({ status: "payee" })), event("payee", I()), event("envoyee", I({ status: "brouillon" })), event("brouillon", draft({ status: "annulee" })), event("envoyee", I({ status: "en_retard" })), event("envoyee", devis("payee")), event("envoyee", devis("annulee")), event("brouillon", avoir("envoyee"))],
  ["invoice.sent|F-2026-0001 envoyée", "invoice.paid|F-2026-0001 payée", "note|F-2026-0001 remise à encaisser", "note|F-2026-0001 repassée en brouillon", "note|Brouillon de facture abandonné", null, "invoice.paid|D-2026-0001 accepté", "note|D-2026-0001 refusé", "invoice.sent|A-2026-0001 émis"]);

/* Le magasin de démonstration, de bout en bout */
async function demo() {
  const agency = new DemoStore(demoSession("agency")!), session = demoSession("client")!, client = new DemoStore(session), cid = session.profile.client_id!;
  const seen = async () => (await client.invoices()).map((i) => i.id);
  const f = await agency.createInvoice({ type: "facture", client_id: cid, lines: [line(1000)], issue_date: addDays(today, -40), due_date: addDays(today, -10) });
  ok("créée en brouillon, numéro provisoire, invisible du client", f.number.startsWith("Brouillon-") && !(await seen()).includes(f.id));
  const before = (await agency.shellCounts()).factures;
  const number = (await agency.updateInvoice(f.id, { status: "envoyee" })).number;
  ok("émise : numéro définitif, visible du client, comptée en retard sans statut posé à la main", /^F-\d{4}-\d{4}$/.test(number) && (await seen()).includes(f.id) && (await agency.shellCounts()).factures === before + 1);
  eq("contenu figé, suppression refusée", [await refused(agency.updateInvoice(f.id, { lines: [line(1)] })), await refused(agency.deleteInvoice(f.id))], ["invoice_locked", "invoice_locked"]);
  ok("repassée en brouillon puis réémise : même numéro", (await agency.updateInvoice(f.id, { status: "brouillon" })).number === number && !(await seen()).includes(f.id) && (await agency.updateInvoice(f.id, { status: "envoyee" })).number === number);
  demoFinanceTables().payments.push({ id: "p1", invoice_id: f.id, amount: 200, paid_on: addDays(today, -5), method: "virement", reference: null, note: "note interne", created_by: null, created_at: `${today}T10:00:00Z` }); demoSyncInvoice(f.id);
  const mine = await client.invoicePayments();
  ok("le client lit la date et le montant de ses paiements, rien d'autre", mine.length === 1 && Object.keys(mine[0]).sort().join() === "amount,invoice_id,paid_on");
  const [a, c] = await Promise.all([invoiceLedger(agency), invoiceLedger(client)]);
  eq("reste dû identique pour l'agence et le client", [a.byId.get(f.id)!.due, c.byId.get(f.id)!.due, c.byId.get(f.id)!.paid], [1000, 1000, 200]);
  ok("en retard : la liste, le compteur et la page disent pareil", lateInvoices(a).length === (await agency.shellCounts()).factures);
  eq("un paiement bloque le retour en brouillon", await refused(agency.updateInvoice(f.id, { status: "brouillon" })), "invoice_has_payments");
  const credit = await agency.createInvoice({ type: "avoir", client_id: cid, lines: [line(1000)] });
  demoPatchInvoice(credit, { origin_id: f.id });
  eq("un avoir, même en brouillon, bloque l'annulation", (demoFinanceTables().payments.splice(0), await refused(agency.updateInvoice(f.id, { status: "annulee" }))), "invoice_has_credits");
  await agency.updateInvoice(credit.id, { status: "envoyee" });
  const v = (await invoiceLedger(agency, { clientId: cid })).byId.get(f.id)!;
  eq("avoir du montant total : plus rien à payer", [v.state, v.due, v.credited], ["creditee", 0, 1200]);
  const log = (await agency.activity({ limit: 20 })).map((x) => x.summary);
  ok("journal : aucun numéro provisoire", log.some((s) => s === `${number} envoyée`) && log.every((s) => !s.includes("Brouillon-")), log);
  ok("journal du client : ni retour en brouillon ni note interne", (await client.activity({ limit: 50 })).every((x) => !/repassée|remise/.test(x.summary)));
}
demo().then(() => { console.log(`${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`); if (fail) process.exit(1); }).catch((e) => { console.error(e); process.exit(1); });
