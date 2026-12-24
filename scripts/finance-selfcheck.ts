/**
 * Vérification hors ligne d'IconFlow Finance (montants, états, encaissements, TVA, ventes, droits, exports).
 * Lancer : pnpm dlx tsx scripts/finance-selfcheck.ts
 */
import { amounts, cents, round2, splitAmount } from "../src/lib/data/money";
import { addDays, addMonths, buildLedger, collected, csv, dayOf, draftsToIssue, invoiced, invoiceView, outstanding, period, quoteState, recurringDue, retainersToInvoice, saleView, shiftPeriod, spent, vatReport } from "../src/lib/finance/calc";
import { definitiveNumber, deleteError, displayNumber, editError, issueError, numberFor, paidPatch, reopenError } from "../src/lib/finance/rules";
import { DEFAULT_PREFS, type Expense, type FinanceClient, type FinanceInvoice, type Payment, type Sale } from "../src/lib/finance/types";
import { canAccess, canAccessSpace, canManageAccount, homeFor, normalizePermissions, sanitizeFinancePermissions } from "../src/lib/permissions";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);

const today = "2026-12-24";
const line = (unit_price: number, vat_pct = 20, qty = 1) => ({ id: "l", label: "Ligne", qty, unit_price, vat_pct });
const I = (id: string, over: Partial<FinanceInvoice> = {}): FinanceInvoice => ({ id, number: `F-2026-${id}`, type: "facture", client_id: "c1", status: "envoyee", issue_date: "2026-12-01", due_date: "2026-12-31", lines: [line(1000)], notes: null, paid_at: null, created_by: null, created_at: "2026-12-01T09:00:00Z", updated_at: "2026-12-01T09:00:00Z", prospect_id: null, origin_id: null, ...over });
const P = (invoice_id: string, amount: number, paid_on: string, id = `${invoice_id}-${paid_on}-${amount}`): Payment => ({ id, invoice_id, amount, paid_on, method: "virement", reference: null, note: null, created_by: null, created_at: `${paid_on}T10:00:00Z` });
const E = (id: string, over: Partial<Expense> = {}): Expense => ({ id, supplier: "Outil", label: null, category: "logiciels", expense_date: "2026-12-03", due_date: null, amount_ht: 100, vat_amount: 20, amount_ttc: 120, reverse_charge: false, status: "payee", paid_on: "2026-12-03", method: "carte", recurrence: "aucune", receipt_path: null, receipt_name: null, client_id: null, note: null, created_by: null, created_at: "2026-12-03T10:00:00Z", updated_at: "2026-12-03T10:00:00Z", ...over });

/* Montants */
eq("1,005 € s'arrondit à 1,01", round2(1.005), 1.01);
eq("arrondi négatif symétrique", round2(-1.005), -1.01);
eq("valeur illisible", cents(Number.NaN), 0);
eq("TVA par taux (même résultat que la base)", amounts([line(33.33, 20, 3), line(10.01, 5.5)]).ttc, 130.55);
eq("0,1 + 0,2", amounts([line(0.1, 0), line(0.2, 0)]).ttc, 0.3);
eq("partage en 3", splitAmount(1000, 3), [333.34, 333.33, 333.33]);
ok("partage : la somme est exacte", splitAmount(4999.99, 7).reduce((a, n) => a + cents(n), 0) === 499999);
eq("partage d'un avoir", splitAmount(-10, 3), [-3.34, -3.33, -3.33]);

/* Périodes */
eq("trimestre", [period("2026-T4")?.from, period("2026-T4")?.to], ["2026-10-01", "2026-12-31"]);
eq("février bissextile", period("2028-02")?.to, "2028-02-29");
eq("clé illisible", [period("2026-13"), period("2026-T5"), period("x"), period(null)], [null, null, null, null]);
eq("mois précédent de janvier", shiftPeriod(period("2026-01")!, -1).key, "2025-12");
eq("trimestre suivant du T4", shiftPeriod(period("2026-T4")!, 1).key, "2027-T1");
eq("31 janvier + 1 mois", addMonths("2026-01-31", 1), "2026-02-28");
eq("mois en arrière", addMonths("2026-01-15", -1), "2025-12-15");
eq("jour suivant du 31 décembre", addDays("2026-12-31", 1), "2027-01-01");
eq("minuit passé à Paris", dayOf("2026-12-10T23:30:00Z"), "2026-12-11");

/* États */
const v = (i: FinanceInvoice, p: Payment[] = [], c: FinanceInvoice[] = [], d = today) => invoiceView(i, p, c, d);
eq("envoyée", [v(I("1")).state, v(I("1")).due], ["envoyee", 1200]);
eq("acompte", [v(I("1"), [P("1", 200, "2026-12-05")]).state, v(I("1"), [P("1", 200, "2026-12-05")]).due], ["partielle", 1000]);
eq("échéance dépassée", [v(I("1", { due_date: "2026-12-20" })).state, v(I("1", { due_date: "2026-12-20" })).lateDays], ["en_retard", 4]);
eq("le jour de l'échéance n'est pas un retard", v(I("1", { due_date: today })).state, "envoyee");
eq("retard même avec un acompte", v(I("1", { due_date: "2026-12-20" }), [P("1", 200, "2026-12-05")]).state, "en_retard");
eq("soldée par paiements, statut pas encore à jour", v(I("1"), [P("1", 1200, "2026-12-05")]).state, "payee");
const hand = v(I("1", { status: "payee", paid_at: "2026-12-10T09:00:00Z" }));
eq("marquée payée à la main", [hand.state, hand.paid, hand.undetailed, hand.receipts[0].paid_on], ["payee", 1200, 1200, "2026-12-10"]);
eq("marquée payée puis en partie détaillée", v(I("1", { status: "payee", paid_at: "2026-12-10T09:00:00Z" }), [P("1", 500, "2026-12-05")]).undetailed, 700);
const credit = (id: string, ttcHt: number, day: string, status: FinanceInvoice["status"] = "envoyee") => I(id, { type: "avoir", origin_id: "1", lines: [line(ttcHt)], issue_date: day, status });
eq("annulée par avoir", [v(I("1"), [], [credit("a", 1000, "2026-12-10")]).state, v(I("1"), [], [credit("a", 1000, "2026-12-10")]).due], ["creditee", 0]);
eq("avoir en brouillon : aucun effet", v(I("1"), [], [credit("a", 1000, "2026-12-10", "brouillon")]).due, 1200);
const over = v(I("1", { status: "payee", paid_from_payments: true, paid_at: "2026-12-05T11:00:00Z" }), [P("1", 1200, "2026-12-05")], [credit("a", 250, "2026-12-15")]);
eq("avoir après paiement : trop-perçu à rembourser", [over.refund, over.due, over.undetailed], [300, 0, 0]);
const settled = v(I("1", { status: "payee", paid_from_payments: true, paid_at: "2026-12-05T11:00:00Z" }), [P("1", 900, "2026-12-05")], [credit("a", 250, "2026-12-15")]);
eq("payée en partie, soldée par avoir : rien d'inventé", [settled.state, settled.paid, settled.undetailed, settled.due], ["payee", 900, 0, 0]);
const refunded = v(I("1", { status: "payee", paid_at: "2026-12-05T09:00:00Z" }), [P("1", -300, "2026-12-16")], [credit("a", 250, "2026-12-15")]);
eq("marquée payée, avoir puis remboursement", [refunded.paid, refunded.refund, refunded.due], [900, 0, 0]);
eq("brouillon et annulée ne doivent rien", [v(I("1", { status: "brouillon" })).due, v(I("1", { status: "annulee" })).due], [0, 0]);
eq("devis", [quoteState(I("d", { type: "devis" }), [], today), quoteState(I("d", { type: "devis", due_date: "2026-12-10" }), [], today), quoteState(I("d", { type: "devis", status: "payee" }), [], today), quoteState(I("d", { type: "devis" }), [I("f", { origin_id: "d" })], today), quoteState(I("d", { type: "devis", status: "annulee" }), [], today)], ["envoye", "expire", "accepte", "facture", "refuse"]);

/* TVA au centime près : trois acomptes sur une facture à deux taux */
const mixed = I("m", { lines: [line(33.33, 20, 3), line(10.01, 5.5)] });
const parts = v(mixed, [P("m", 43.51, "2026-10-01"), P("m", 43.52, "2026-11-01"), P("m", 43.52, "2026-12-01")]);
eq("acomptes : la TVA encaissée est celle de la facture", round2(parts.receipts.reduce((a, r) => a + r.tva, 0)), parts.tva);
ok("acomptes : HT + TVA = montant reçu", parts.receipts.every((r) => cents(r.ht) + cents(r.tva) === cents(r.amount)));

/* Période */
const ledger = buildLedger([
  I("1", { status: "payee", paid_from_payments: true, paid_at: "2026-12-05T11:00:00Z" }), I("2", { issue_date: "2026-11-20", due_date: "2026-12-10" }), I("3", { status: "brouillon", issue_date: "2026-12-15" }),
  I("4", { type: "devis" }), I("5", { type: "avoir", lines: [line(100)], origin_id: "2", issue_date: "2026-12-12" }), I("6", { status: "annulee" }),
], [P("1", 1200, "2026-12-05"), P("2", 600, "2026-11-25")], today);
const dec = period("2026-12")!;
eq("facturé en décembre : factures émises moins avoirs", [invoiced(ledger, dec).ht, invoiced(ledger, dec).ttc], [900, 1080]);
eq("encaissé en décembre", [collected(ledger, dec).ttc, collected(ledger, dec).ht, collected(ledger, dec).tva], [1200, 1000, 200]);
eq("à encaisser et en retard", [outstanding(ledger).due, outstanding(ledger).late, outstanding(ledger).lateCount], [480, 480, 1]);
eq("brouillon dont la date est arrivée", draftsToIssue(ledger).map((x) => x.invoice.id), ["3"]);
const costs = [E("a"), E("b", { status: "a_payer", paid_on: null, amount_ht: 50, vat_amount: 10, amount_ttc: 60 }), E("c", { reverse_charge: true, vat_amount: 0, amount_ttc: 300, amount_ht: 300, category: "publicite" }), E("d", { expense_date: "2026-11-30", paid_on: "2026-12-02" })];
eq("dépenses du mois", [spent(costs, dec, DEFAULT_PREFS).cost, spent(costs, dec, DEFAULT_PREFS).paidCost, spent(costs, dec, DEFAULT_PREFS).toPay], [450, 500, 60]);
eq("en franchise, une dépense coûte son TTC", spent([E("a")], dec, { vat_exempt: true }).cost, 120);
const vat = vatReport(ledger, costs, dec, DEFAULT_PREFS);
eq("TVA sur encaissements", [vat.salesVat, vat.purchasesVat, vat.net, vat.reverseHt, vat.reverseVat], [200, 40, 160, 300, 60]);
eq("TVA sur les débits : facturé moins avoirs", vatReport(ledger, costs, dec, { ...DEFAULT_PREFS, vat_basis: "debits" }).salesVat, 180);

/* Ventes */
const sale: Sale = { prospect_id: "p1", contact_name: "Camille", company: null, email: null, amount_ht: 3000, signed_at: "2026-12-01T10:00:00Z", closer_id: null, closer_name: null, setter_name: null, client_id: "c1", client_name: "Marque", client_status: "onboarding" };
const inSale = (id: string, o: Partial<FinanceInvoice> = {}) => I(id, { prospect_id: "p1", ...o });
eq("vente à facturer", saleView(sale, buildLedger([], [], today)).state, "a_facturer");
const s1 = saleView(sale, buildLedger([inSale("1"), inSale("2", { status: "brouillon" })], [P("1", 600, "2026-12-03")], today));
eq("vente en cours", [s1.state, s1.invoicedHt, s1.draftHt, s1.leftHt, s1.collectedHt, s1.due], ["en_cours", 1000, 1000, 1000, 500, 600]);
const s2 = saleView(sale, buildLedger([inSale("1", { lines: [line(3000)], status: "payee", paid_at: "2026-12-10T10:00:00Z" })], [], today));
eq("vente encaissée", [s2.state, s2.leftHt, s2.due], ["encaissee", 0, 0]);
eq("montant absent", saleView({ ...sale, amount_ht: null }, buildLedger([], [], today)).state, "sans_montant");
eq("un avoir rouvre la vente", saleView(sale, buildLedger([inSale("1", { lines: [line(3000)] }), I("a", { type: "avoir", origin_id: "1", lines: [line(3000)] })], [], today)).leftHt, 3000);

/* À faire */
const C = (id: string, o: Partial<FinanceClient> = {}): FinanceClient => ({ id, name: id, status: "active", contact_email: null, retainer: 1500, contract_end: null, created_at: "2026-01-01T00:00:00Z", ...o });
eq("forfaits à facturer", retainersToInvoice([C("c1"), C("c2"), C("c3", { status: "paused" }), C("c4", { contract_end: "2026-11-30" }), C("c5", { retainer: 0 })], [I("1")], "2026-12").map((c) => c.id), ["c2"]);
eq("une facture de vente ne vaut pas forfait", retainersToInvoice([C("c1")], [inSale("1")], "2026-12").length, 1);
eq("dépenses régulières à ressaisir", recurringDue([E("a", { recurrence: "mensuelle", expense_date: "2026-11-15" }), E("b", { supplier: "Loyer", recurrence: "mensuelle", expense_date: "2026-12-01" }), E("c", { supplier: "Arrêté", recurrence: "mensuelle", expense_date: "2026-09-01" }), E("d", { supplier: "Arrêté", expense_date: "2026-10-01" })], today).map((r) => r.next), ["2026-12-15"]);

/* Règles */
eq("contenu figé une fois émis", [editError(I("1")), editError(I("1", { status: "brouillon" }))], ["invoice_locked", null]);
eq("suppression", [deleteError(I("1"), false), deleteError(I("1", { status: "brouillon" }), false), deleteError(I("1", { status: "brouillon" }), true)], ["invoice_locked", null, "invoice_has_payments"]);
eq("retour en brouillon", [reopenError(I("1"), false, false), reopenError(I("1"), true, false), reopenError(I("1", { status: "payee" }), false, false), reopenError(I("1"), false, true)], [null, "invoice_has_payments", "invoice_locked", "invoice_has_credits"]);
eq("émission", [issueError(I("1", { status: "brouillon", lines: [] })), issueError(I("1", { status: "brouillon", lines: [line(0)] })), issueError(I("1", { status: "brouillon" }))], ["invoice_no_line", "invoice_zero", null]);
eq("numéro provisoire masqué", [displayNumber({ number: "Brouillon-ab12cd34" }), displayNumber({ number: "F-2026-0001" })], ["Brouillon", "F-2026-0001"]);

/* Ce que la base fait seule : même résultat ici (supabase/tests/finance.sql) */
eq("numéro à la suite, par type et par an", [definitiveNumber("facture", "2026-12-10", ["F-2026-0041", "D-2026-0099", "F-2025-0200", "Brouillon-ab"]), definitiveNumber("devis", "2026-12-10", ["F-2026-0041"]), definitiveNumber("facture", "2027-01-02", ["F-2026-0041"], { facture: { "2027": 58 } }), definitiveNumber("facture", "2026-12-30", ["F-2026-0044"], { facture: { "2026": 10 } })], ["F-2026-0042", "D-2026-0001", "F-2027-0058", "F-2026-0045"]);
ok("un brouillon garde un numéro provisoire", numberFor(I("1", { number: "" }), "brouillon", []).startsWith("Brouillon-") && numberFor(I("1", { number: "Brouillon-ab" }), "annulee", []) === "Brouillon-ab");
eq("un numéro définitif ne change jamais", numberFor(I("1", { number: "F-2026-0007" }), "envoyee", ["F-2026-0041"]), "F-2026-0007");
eq("paiements complets", paidPatch(I("1"), [P("1", 1000, "2026-12-05"), P("1", 200, "2026-12-08")], [])?.paid_at?.slice(0, 10), "2026-12-08");
eq("acompte : rien ne change", paidPatch(I("1"), [P("1", 1000, "2026-12-05")], []), null);
eq("paiement retiré : la facture se rouvre", paidPatch(I("1", { status: "payee", paid_from_payments: true }), [], [])?.status, "envoyee");
eq("marquée payée à la main : elle le reste", paidPatch(I("1", { status: "payee" }), [P("1", 40, "2026-12-05")], []), null);
eq("soldée par un avoir émis", paidPatch(I("1"), [P("1", 900, "2026-12-05")], [credit("a", 250, "2026-12-15")])?.status, "payee");

/* Droits */
const fin = { role: "finance" as const, permissions: ["finance_factures", "finance_equipe", "clients"] };
eq("comptable : ses pages seulement", [canAccess(fin, "finance_factures"), canAccess(fin, "finance_equipe"), canAccess(fin, "clients"), canAccess(fin, "dashboard"), canAccess(fin, "marketing_prospects")], [true, false, false, false, false]);
eq("comptable : un seul espace", [canAccessSpace(fin, "finance"), canAccessSpace(fin, "studio"), canAccessSpace(fin, "marketing"), homeFor(fin)], [true, false, false, "/finance"]);
const limited = { role: "agency" as const, permissions: ["factures", "finance_factures"] };
eq("membre limité de Studio : pas de Finance, même avec la clé", [canAccess(limited, "finance_factures"), canAccessSpace(limited, "finance")], [false, false]);
eq("administrateur : tout", [canAccess({ role: "agency", permissions: null }, "finance_reglages"), canAccessSpace({ role: "agency", permissions: null }, "finance")], [true, true]);
ok("une clé Finance ne s'enregistre pas sur un membre de Studio", !normalizePermissions(["finance_factures"])!.includes("finance_factures"));
eq("droits lus en base nettoyés", [sanitizeFinancePermissions(["finance_factures", "finance_equipe", "clients", 4]), sanitizeFinancePermissions(null), sanitizeFinancePermissions("finance_factures")], [["finance_factures"], [], []]);
eq("seul l'administrateur gère un comptable", [canManageAccount({ id: "a", role: "agency", permissions: null }, { id: "f", ...fin }), canManageAccount({ id: "b", role: "agency", permissions: ["equipe"] }, { id: "f", ...fin })], [true, false]);

/* Export */
eq("CSV", csv([["Libellé", "Montant"], ["=SOMME(A1)", -1234.5], ["Dupont ; fils", 0.1], ['Dit "le"', null]]), '\uFEFFLibellé;Montant\r\n\'=SOMME(A1);-1234,5\r\n"Dupont ; fils";0,1\r\n"Dit ""le""";\r\n');

console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
if (fail) process.exit(1);
