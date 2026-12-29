/**
 * Vérification hors ligne d'IconFlow Finance : montants, états, encaissements, TVA, ventes, droits, identifiants, règles
 * d'émission et d'avoir, puis des parcours complets sur la démo (les mêmes opérations que celles des actions).
 * Lancer : pnpm dlx tsx scripts/finance-selfcheck.ts
 */
import { kpiReport, type ApiContext } from "../src/lib/api/resources";
import { DEMO_IDS } from "../src/lib/data/demo-data";
import { demoFinanceTables, demoSession, DemoStore, resetDemoDb } from "../src/lib/data/demo-store";
import { invoiceLedger } from "../src/lib/data/invoices";
import { amounts, cents, round2, splitAmount } from "../src/lib/data/money";
import type { Session } from "../src/lib/data/store";
import { financeHome, nextFinancePage } from "../src/lib/finance/access";
import { addDays, addMonths, aging, buildLedger, clientTotals, collected, csv, dayOf, draftsToIssue, fromHt, fromTtc, instalments, invoiced, invoiceView, outstanding, paymentCheck, period, quoteState, recurringDue, retainerDay, retainersToInvoice, salesByCloser, salesTotals, saleView, shiftPeriod, spent, vatReport, cashResult, compareDeclared, declaredGap, monthlySeries, salesToInvoice, tally, pieceTotals, retainersTotal, ALWAYS, expensesDue, fromTtcAnd, rateOf, sumClientTotals, nextDue, NO_TOTALS } from "../src/lib/finance/calc";
import { readDeclared } from "../src/lib/finance/declared";
import { samplePdf } from "../src/lib/finance/demo-seed";
import { DemoFinance } from "../src/lib/finance/demo-store";
import { FINANCE_ERRORS, financeError } from "../src/lib/finance/errors";
import { canExport, exportFile, EXPORTS, expensesTable, invoicesTable, isExportKey, receiptNames, receiptsTable, vatTable, type ExportKey, type Table } from "../src/lib/finance/exports";
import { checkBic, checkCompany, checkIban, checkSiren, checkSiret, checkVat, formatCompany, formatIban, frenchVat, type Check } from "../src/lib/finance/identifiers";
import * as op from "../src/lib/finance/operations";
import { cleanReceiptName, isReceiptPath, receiptExt, receiptProblem, sniffReceipt } from "../src/lib/finance/receipts";
import { creditError, creditLines, creditRoom, datesError, definitiveNumber, deleteError, displayNumber, editError, holeError, issueError, issueWarnings, lastNumber, numberFor, paidPatch, reopenError } from "../src/lib/finance/rules";
import * as S from "../src/lib/finance/schemas";
import { DEFAULT_PREFS, type Expense, type FinanceClient, type FinanceInvoice, type Payment, type Sale } from "../src/lib/finance/types";
import { crc32, safeName, uniqueName, zip } from "../src/lib/finance/zip";
import { MemoryDb } from "../src/lib/marketing/db";
import type { Member } from "../src/lib/marketing/types";
import { canAccess, canAccessSpace, canManageAccount, FINANCE_ASSIGNABLE_MODULES, homeFor, normalizePermissions, sanitizeFinancePermissions } from "../src/lib/permissions";
import { fmt } from "../src/lib/utils";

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

/* Avoir qui ne touche qu'un taux : la TVA encaissée est celle qui reste due, sans changer les mois déjà déclarés */
const rated = I("2t", { issue_date: "2026-11-01", lines: [line(1000), line(1000, 0)] }), noTraining = I("2a", { type: "avoir", origin_id: "2t", lines: [line(1000, 0)], issue_date: "2026-12-10", created_at: "2026-12-10T09:00:00Z" });
const cashVat = (list: Payment[], credits = [noTraining]) => { const l = buildLedger([rated, ...credits], list, today); return [collected(l, period("2026-11")!).tva, collected(l, period("2026-12")!).tva, collected(l, period("2026")!).ttc]; };
eq("avoir à 0 % puis paiement du reste : 200 € de TVA", cashVat([P("2t", 1200, "2026-12-15")]), [0, 200, 1200]);
eq("acompte avant l'avoir : novembre ne bouge pas, décembre porte l'écart", cashVat([P("2t", 600, "2026-11-20"), P("2t", 600, "2026-12-15")]), [54.55, 145.45, 1200]);
eq("tout payé avant l'avoir : le remboursement ne reprend aucune TVA", [cashVat([P("2t", 2200, "2026-11-20")]), cashVat([P("2t", 2200, "2026-11-20"), P("2t", -1000, "2026-12-15")])], [[200, 0, 2200], [200, 0, 1200]]);
eq("l'écart est dans les exports, à la date de l'avoir", (() => { const l = buildLedger([rated, noTraining], [P("2t", 600, "2026-11-20")], today), d = period("2026-12")!, none = { clients: [], billing: [] }, t = receiptsTable(l, none, d), x = vatTable(l, [], none, d, DEFAULT_PREFS); return [collected(l, d).tva, t.length, t[1]?.[0], t[1]?.[5], t[1]?.[7], x.slice(1).reduce((a, r) => a + cents(r[6] as number), 0) / 100]; })(), [45.45, 2, "10/12/2026", 0, 45.45, 45.45]);
{
  // Factures, avoirs et versements au hasard (toujours le même tirage) : soldée, la TVA encaissée est celle de la facture moins celle des avoirs.
  let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n; let wrong = 0, split = 0;
  for (let n = 0; n < 400; n++) {
    const f = I("r", { issue_date: "2026-01-01", lines: [line(1 + rnd(200000) / 100), line(1 + rnd(200000) / 100, [0, 5.5, 10][rnd(3)])] }), list: FinanceInvoice[] = [], money: Payment[] = []; let net = cents(amounts(f.lines).ttc), got = 0;
    for (let k = 0; k < 4; k++) {
      const day = addDays("2026-01-02", k * 20 + rnd(20));
      if (rnd(2) && list.length < 2) { const g = creditRoom(f, list).groups[rnd(2)]; if (g && g.ht > 1) { const c = I(`c${k}`, { type: "avoir", origin_id: "r", issue_date: day, lines: [line(round2(g.ht / (1 + rnd(3))), g.pct)] }); list.push(c); net -= cents(amounts(c.lines).ttc); } }
      else { const a = 1 + rnd(Math.max(1, net - got)); money.push(P("r", a / 100, day, `p${k}`)); got += a; }
    }
    if (net !== got) money.push(P("r", (net - got) / 100, "2026-12-01", "solde"));
    const l = buildLedger([f, ...list], money, today), all = collected(l, period("2026")!), due = round2(amounts(f.lines).tva - list.reduce((a, c) => a + amounts(c.lines).tva, 0));
    if (cents(all.tva) !== cents(due) || cents(all.ht) + cents(all.tva) !== net) wrong++;
    if (l.receipts.some((x) => cents(x.ht) + cents(x.tva) !== cents(x.amount))) split++;
  }
  eq("400 factures soldées, avoirs compris : TVA et HT encaissés exacts", [wrong, split], [0, 0]);
}

/* Marquée payée dans Studio, puis avoir le même jour : l'argent reçu ne disparaît pas */
const paidByHand = I("1", { status: "payee", paid_at: "2026-12-10T09:00:00Z" }), at = (hour: string, day = "2026-12-10") => ({ ...credit("a", 1000, day), created_at: `2026-12-10T${hour}:00:00.123456+00:00` });
const sameDay = v(paidByHand, [], [at("14")]);
eq("avoir fait après, le même jour ou antidaté : tout est à rembourser", [[sameDay.paid, sameDay.refund, sameDay.due], v(paidByHand, [], [at("14", "2026-12-02")]).refund, paymentCheck(sameDay, -1200)], [[1200, 1200, 0], 1200, { error: null, confirm: null }]);
eq("avoir fait avant : seul le reste a été reçu", v(paidByHand, [], [{ ...at("08"), lines: [line(250)] }]).undetailed, 900);
/* … et la détailler en deux versements garde tout l'encaissé, en base comme à l'écran */
{
  const c = { ...at("14"), lines: [line(600)] }, one = [P("1", 500, "2026-12-09")], both = [...one, P("1", 700, "2026-12-10")], seen = v(paidByHand, one, [c]);
  eq("premier versement détaillé : rien ne se perd, le second passe sans question", [paidPatch(paidByHand, one, [c]), seen.paid, seen.undetailed, seen.refund, paymentCheck(seen, 700).confirm], [null, 1200, 700, 720, null]);
  eq("tout est détaillé : les versements font foi", [paidPatch(paidByHand, both, [c])?.paid_from_payments, v(paidByHand, both, [c]).paid], [true, 1200]);
}
/* Plusieurs avoirs arrondissent chacun leur TVA : la facture entièrement annulée ne garde pas un centime dû */
{
  const f = I("1", { due_date: "2026-12-10", lines: [line(541.36, 20, 1.5), line(1058.89, 20, 1.5), line(100)] }), a = I("a", { type: "avoir", origin_id: "1", lines: [line(882.91)] }), b = I("b", { type: "avoir", origin_id: "1", lines: creditLines(f, [a], null, (n) => `z${n}`) }), x = v(f, [], [a, b]);
  eq("annulée par deux avoirs : zéro dû, jamais en retard", [cents(x.ttc) - cents(x.credited) !== 0, x.state, x.due, v(f, [P("1", 100, "2026-12-05")], [a, b]).refund], [true, "creditee", 0, 100]);
}

/* Période */
const ledger = buildLedger([
  I("1", { status: "payee", paid_from_payments: true, paid_at: "2026-12-05T11:00:00Z" }), I("2", { issue_date: "2026-11-20", due_date: "2026-12-10" }), I("3", { status: "brouillon", issue_date: "2026-12-15" }),
  I("4", { type: "devis" }), I("5", { type: "avoir", lines: [line(100)], origin_id: "2", issue_date: "2026-12-12" }), I("6", { status: "annulee" }),
], [P("1", 1200, "2026-12-05"), P("2", 600, "2026-11-25")], today);
const dec = period("2026-12")!;
eq("facturé en décembre : factures émises moins avoirs", [invoiced(ledger, dec).ht, invoiced(ledger, dec).ttc], [900, 1080]);
eq("encaissé en décembre", [collected(ledger, dec).ttc, collected(ledger, dec).ht, collected(ledger, dec).tva], [1200, 1000, 200]);
eq("à encaisser et en retard", [outstanding(ledger).due, outstanding(ledger).late, outstanding(ledger).lateCount], [480, 480, 1]);
const shownTotals = pieceTotals(ledger.views.filter((x) => x.invoice.type === "facture"));
eq("totaux d'une liste : factures émises, brouillons et annulées à part", [shownTotals.count, shownTotals.ht, shownTotals.tva, shownTotals.ttc, shownTotals.paid, shownTotals.credited, shownTotals.due, shownTotals.late, shownTotals.lateCount, shownTotals.drafts, shownTotals.draftTtc, shownTotals.cancelled], [2, 2000, 400, 2400, 1800, 120, 480, 480, 1, 1, 1200, 1]);
eq("total des forfaits au centime", retainersTotal([{ retainer: 0.1 }, { retainer: 0.2 }]), 0.3);
eq("brouillon dont la date est arrivée", draftsToIssue(ledger).map((x) => x.invoice.id), ["3"]);
const costs = [E("a"), E("b", { status: "a_payer", paid_on: null, amount_ht: 50, vat_amount: 10, amount_ttc: 60 }), E("c", { reverse_charge: true, vat_amount: 0, amount_ttc: 300, amount_ht: 300, category: "publicite" }), E("d", { expense_date: "2026-11-30", paid_on: "2026-12-02" })];
eq("dépenses du mois", [spent(costs, dec, DEFAULT_PREFS).cost, spent(costs, dec, DEFAULT_PREFS).paidCost, spent(costs, dec, DEFAULT_PREFS).toPay], [450, 500, 60]);
const twelve = monthlySeries(buildLedger([I("1")], [P("1", 1200, "2026-12-04")], today), costs, { vat_exempt: false }, "2026-12", 1)[0], once12 = cashResult(buildLedger([I("1")], [P("1", 1200, "2026-12-04")], today), costs, dec, { vat_exempt: false });
eq("résultat d'une période = colonne du graphique", [once12.collectedHt, once12.paidCost, once12.result], [twelve.collected, twelve.spent, twelve.result]);
eq("nombre et total", tally([{ n: 0.1 }, { n: 0.2 }], (x) => x.n), { count: 2, amount: 0.3 });
eq("en franchise, une dépense coûte son TTC", spent([E("a")], dec, { vat_exempt: true }).cost, 120);
eq("à payer, dont en retard", expensesDue([...costs.filter((e) => e.status === "payee"), E("du", { status: "a_payer", paid_on: null, due_date: "2026-12-30" }), E("tard", { status: "a_payer", paid_on: null, due_date: "2026-12-01" })], "2026-12-24"), { due: 240, count: 2, late: 120, lateCount: 1 });
ok("toutes les dates : rien n'est laissé de côté", spent(costs, ALWAYS, DEFAULT_PREFS).ttc === round2(costs.reduce((t, e) => t + e.amount_ttc, 0)));
{
  const abroad = [E("c", { reverse_charge: true, vat_amount: 0, amount_ttc: 1000, amount_ht: 1000 }), E("a")], free = { ...DEFAULT_PREFS, vat_exempt: true }, empty = buildLedger([], [], today), x = vatReport(empty, abroad, dec, free), t = vatTable(empty, abroad, { clients: [] }, dec, free);
  const away = { ...free, outside: true }, y = vatReport(empty, abroad, dec, away);
  ok("société hors de France : aucune TVA à payer sur ses achats à l'étranger, coût sans TVA ajoutée", y.outside && y.net === 0 && y.reverseVat === 0 && y.reverseHt === 0 && spent(abroad, dec, away).cost === 1120 && vatTable(empty, abroad, { clients: [] }, dec, away).length === 1);
  eq("en franchise, la TVA autoliquidée est à payer et entre dans le coût", [x.reverseVat, x.net, spent(abroad, dec, free).cost, spent(abroad, dec, DEFAULT_PREFS).cost, vatReport(empty, abroad, dec, DEFAULT_PREFS).net], [200, 200, 1320, 1100, -20]);
  eq("en franchise, l'export la montre à payer", t.slice(1).map((r) => [r[0], r[4], r[5], r[6]]), [["Autoliquidée : à payer", "20 %", 1000, 200]]);
}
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
eq("vente facturée au-delà de son montant : l'écart se voit", [s1.overHt, s2.overHt, saleView(sale, buildLedger([inSale("1", { lines: [line(3000)] }), inSale("2", { status: "brouillon", lines: [line(200.5)] })], [], today)).overHt, saleView({ ...sale, amount_ht: null }, buildLedger([inSale("1")], [], today)).overHt], [0, 0, 200.5, 0]);
eq("montant absent", saleView({ ...sale, amount_ht: null }, buildLedger([], [], today)).state, "sans_montant");
eq("un avoir rouvre la vente", saleView(sale, buildLedger([inSale("1", { lines: [line(3000)] }), I("a", { type: "avoir", origin_id: "1", lines: [line(3000)] })], [], today)).leftHt, 3000);

/* À faire */
const C = (id: string, o: Partial<FinanceClient> = {}): FinanceClient => ({ id, name: id, status: "active", contact_email: null, retainer: 1500, contract_end: null, created_at: "2026-01-01T00:00:00Z", ...o });
eq("forfaits à facturer", retainersToInvoice([C("c1"), C("c2"), C("c3", { status: "paused" }), C("c4", { contract_end: "2026-11-30" }), C("c5", { retainer: 0 })], [I("1", { lines: [line(1500)] })], "2026-12").map((c) => c.id), ["c2"]);
{
  const small = I("1", { lines: [line(80)] }), full = I("2", { lines: [line(1500)] }), left = (list: FinanceInvoice[], month = "2026-12") => retainersToInvoice([C("c1")], list, month);
  eq("une petite facture libre ne cache pas le forfait, elle est rendue avec ; une facture du montant du forfait vaut forfait", [left([small]).map((c) => c.others.map((i) => i.id)), left([small, full]).length, left([]).map((c) => c.others.length)], [["1"].map((x) => [x]), 0, [0]]);
}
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

/* Dates d'émission et suite des numéros */
const draft = (o: Partial<FinanceInvoice> = {}) => I("9", { number: "Brouillon-ab12cd34", status: "brouillon", ...o });
eq("dates", [datesError(draft(), "2026-12-24", "2026-12-24"), datesError(draft(), "2026-02-30", "2026-03-30"), datesError(draft(), "2026-12-24", "2026-12-23"), datesError(draft({ number: "F-2026-0007" }), "2027-01-02", "2027-02-01")], [null, "invoice_bad_date", "invoice_bad_due", "invoice_year_locked"]);
const issued = [I("a", { number: "F-2026-0041", issue_date: "2026-12-10" }), I("b", { number: "F-2026-0042", issue_date: "2026-12-20" }), I("c", { number: "D-2026-0009", type: "devis", issue_date: "2026-12-23" })];
eq("date dans l'ordre : rien à confirmer", issueWarnings(draft(), "2026-12-20", issued, today), []);
ok("date avant la dernière facture émise : à confirmer", issueWarnings(draft(), "2026-12-19", issued, today)[0]?.includes("F-2026-0042") === true, issueWarnings(draft(), "2026-12-19", issued, today));
ok("date à venir : à confirmer", issueWarnings(draft(), "2026-12-26", issued, today).length === 1);
eq("pièce reprise : comparée à ses voisines", [issueWarnings(draft({ number: "F-2026-0040" }), "2026-12-15", issued, today).length, issueWarnings(draft({ number: "F-2026-0040" }), "2026-12-05", issued, today).length], [1, 0]);
eq("supprimer un brouillon numéroté : seulement le dernier de sa série", [holeError(draft({ number: "F-2026-0041" }), issued.map((x) => x.number)), holeError(draft({ number: "F-2026-0043" }), issued.map((x) => x.number)), holeError(draft(), issued.map((x) => x.number))], ["invoice_number_kept", null, null]);
eq("dernier numéro d'une série", [lastNumber("facture", "2026", issued.map((x) => x.number)), lastNumber("avoir", "2026", issued.map((x) => x.number)), lastNumber("facture", "2025", issued.map((x) => x.number))], [42, 0, 0]);

/* Avoirs */
const twoRates = I("1", { lines: [line(33.33, 20, 3), line(10.01, 5.5)] }), partial = I("p", { type: "avoir", origin_id: "1", lines: creditLines(twoRates, [], 50, (n) => `x${n}`) });
eq("avoir total : les lignes de la facture", creditLines(twoRates, [], null, (n) => `x${n}`).map((l) => [l.id, l.qty, l.unit_price, l.vat_pct]), [["x0", 3, 33.33, 20], ["x1", 1, 10.01, 5.5]]);
eq("avoir partiel : réparti entre les taux, au centime", [amounts(partial.lines).ht, partial.lines.length], [50, 2]);
const rest = I("r", { type: "avoir", origin_id: "1", lines: creditLines(twoRates, [partial], null, (n) => `y${n}`) });
eq("avoir du solde : la facture ne vaut plus rien HT", creditRoom(twoRates, [partial, rest]).ht, 0);
eq("avoir du solde accepté, un de plus refusé", [creditError(rest, twoRates, [partial]), creditError(I("z", { type: "avoir", lines: [line(1)] }), twoRates, [partial, rest])], [null, "credit_too_big"]);
eq("avoir refusé", [creditError(partial, I("1", { status: "brouillon" }), []), creditError(I("p", { type: "avoir", client_id: "c2" }), twoRates, []), creditError(partial, null, []), issueError(draft({ type: "avoir", lines: [line(-10)] })), issueError(draft({ lines: [line(-10)] }))], ["credit_needs_invoice", "credit_wrong_client", "credit_needs_invoice", "credit_negative", "invoice_negative"]);

/* Échéances, saisie d'un paiement ou d'une dépense */
eq("échéances mensuelles à partir du 31", instalments(1000, 3, "2026-12-31"), [{ rank: 1, amount: 333.34, day: "2026-12-31" }, { rank: 2, amount: 333.33, day: "2027-01-31" }, { rank: 3, amount: 333.33, day: "2027-02-28" }]);
const check = (view: ReturnType<typeof v>, amount: number) => { const r = paymentCheck(view, amount); return r.error ? "refusé" : r.confirm ? "à confirmer" : "oui"; };
eq("paiement : reste exact, trop-perçu, remboursements", [check(v(I("1")), 1200), check(v(I("1")), 1200.01), check(v(I("1")), 0), check(v(I("1")), -10), check(over, -300), check(over, -301), check(over, -1201)], ["oui", "à confirmer", "refusé", "refusé", "oui", "à confirmer", "refusé"]);
eq("marquée payée à la main : ses paiements la détaillent sans question", [check(hand, 1200), check(hand, 1201)], ["oui", "à confirmer"]);
eq("TTC vers HT, HT vers TTC", [fromTtc(100, 20), fromHt(83.33, 20), fromTtc(-12, 20)], [{ ht: 83.33, tva: 16.67, ttc: 100 }, { ht: 83.33, tva: 16.67, ttc: 100 }, { ht: -10, tva: -2, ttc: -12 }]);
eq("HT ou TVA corrigés à la main, le TTC ne bouge pas", [fromTtcAnd(120.1, { tva: 18.35 }), fromTtcAnd(120.1, { ht: 101.75 }), fromTtcAnd(-12, { tva: -2 })], [{ ht: 101.75, tva: 18.35, ttc: 120.1 }, { ht: 101.75, tva: 18.35, ttc: 120.1 }, { ht: -10, tva: -2, ttc: -12 }]);
eq("taux retrouvé d'après les montants", [rateOf(83.33, 16.67), rateOf(84.55, 8.45), rateOf(54.99, 11), rateOf(100, 0), rateOf(-60, -12), rateOf(100, 15)], [20, 10, 20, 0, 20, null]);
eq("date d'un forfait", [retainerDay("2026-12", today), retainerDay("2027-01", today), retainerDay("2026-11", today)], [today, "2027-01-01", "2026-11-30"]);

/* Totaux par client, par closer, par ancienneté : les mêmes sommes que l'ensemble */
const all26 = period("2026")!, byClient = clientTotals(ledger, all26), total26 = [...byClient.values()];
eq("total de plusieurs clients", [sumClientTotals(total26).invoicedHt, sumClientTotals(total26).due, sumClientTotals([]).late], [invoiced(ledger, all26).ht, outstanding(ledger).due, 0]);
eq("par client : la somme fait le total", [round2(total26.reduce((a, c) => a + c.invoicedHt, 0)), round2(total26.reduce((a, c) => a + c.collectedTtc, 0)), round2(total26.reduce((a, c) => a + c.due, 0)), round2(total26.reduce((a, c) => a + c.late, 0))], [invoiced(ledger, all26).ht, collected(ledger, all26).ttc, outstanding(ledger).due, outstanding(ledger).late]);
const ages = aging(ledger);
eq("par ancienneté : la somme fait le reste à encaisser", [round2(ages.reduce((a, x) => a + x.due, 0)), ages.reduce((a, x) => a + x.views.length, 0)], [outstanding(ledger).due, outstanding(ledger).dueCount]);
const lateBy = (days: number) => buildLedger([I("L", { issue_date: "2026-01-01", due_date: addDays(today, -days) })], [], today);
eq("tranches de retard", [0, 1, 30, 31, 60, 61, 90, 91].map((d) => aging(lateBy(d)).find((x) => x.views.length)!.key), ["a_venir", "30", "30", "60", "60", "90", "90", "plus"]);
const signedBy = [{ ...sale, prospect_id: "p1", closer_id: "k1", closer_name: "Ana", amount_ht: 1000, signed_at: "2026-12-05T10:00:00Z" }, { ...sale, prospect_id: "p2", closer_id: "k1", closer_name: "Ana", amount_ht: null, signed_at: "2026-12-06T10:00:00Z" }, { ...sale, prospect_id: "p3", closer_id: null, closer_name: null, amount_ht: 500, signed_at: "2026-11-05T10:00:00Z" }];
const closerLedger = buildLedger([I("a", { prospect_id: "p1", issue_date: "2026-12-06" }), I("b", { prospect_id: "p3", issue_date: "2026-11-06", lines: [line(500)] }), I("c", { type: "avoir", origin_id: "a", issue_date: "2026-12-20", lines: [line(200)] })], [P("a", 600, "2026-12-10"), P("b", 600, "2026-12-11")], today);
eq("par closer : signé, facturé et encaissé à leurs dates", salesByCloser(signedBy, closerLedger, period("2026-12")!).map((c) => [c.name, c.count, c.signedHt, c.withoutAmount, c.invoicedHt, c.collectedHt, c.collectedTtc]), [["Ana", 2, 1000, 1, 800, 500, 600], [null, 0, 0, 0, 0, 500, 600]]);
const declaredBy = [{ who: "m:k1", profile_id: "k1", name: "Ana", cash: 700, days: 2 }, { who: "l:z", profile_id: null, name: "Zoé", cash: 300, days: 1 }, { who: "m:k9", profile_id: "k9", name: "Sans saisie", cash: 0, days: 0 }], byDec = salesByCloser(signedBy, closerLedger, period("2026-12")!);
eq("déclaré face au reçu : chacun sa ligne, personne ne disparaît", compareDeclared(byDec, declaredBy).map((r) => [r.key, r.name, r.declared, r.gap]), [["k1", "Ana", 700, -100], ["sans", null, null, null], ["l:z", "Zoé", 300, -300]]);
eq("déclaré illisible : jamais 0", compareDeclared(byDec, null).map((r) => [r.declared, r.gap]), [[null, null], [null, null]]);
eq("écart total", declaredGap(byDec, 1000), { received: 1200, gap: 200 });
eq("ventes qui ont encore une part à facturer", salesToInvoice(signedBy.map((x) => saleView(x, closerLedger))).map((v) => [v.sale.prospect_id, v.leftHt]), [["p1", 200]].concat(signedBy.length > 2 && signedBy[2].amount_ht! > 500 ? [["p3", signedBy[2].amount_ht! - 500]] : []));
const shownSales = salesTotals(signedBy.map((x) => saleView(x, closerLedger)));
eq("total des ventes affichées", [shownSales.count, shownSales.withoutAmount, shownSales.amountHt, shownSales.invoicedHt, shownSales.leftHt, shownSales.collectedTtc], [3, 1, 1500, 1300, 200, 1200]);

/* Identifiants d'entreprise : seuls des numéros publics ou d'exemple */
const value = (c: Check) => (c.ok ? c.value : null);
eq("SIREN", [value(checkSiren("732 829 320")), value(checkSiren("732829321")), value(checkSiren("73282932")), value(checkSiren(""))], ["732829320", null, null, ""]);
eq("SIRET", [value(checkSiret("732 829 320 00074")), value(checkSiret("73282932000075"))], ["73282932000074", null]);
eq("SIRET de La Poste : siège (Luhn) et bureau (somme multiple de 5)", [value(checkSiret("35600000000048")), value(checkSiret("35600000049837")), value(checkSiret("35600000049838"))], ["35600000000048", "35600000049837", null]);
eq("numéro d'un client : SIREN ou SIRET", [value(checkCompany("732829320")), value(checkCompany("73282932000074")), value(checkCompany("7328293200")), value(checkCompany("CHE-123"))], ["732829320", "73282932000074", null, null]);
eq("TVA française : clé et SIREN", [frenchVat("732829320"), value(checkVat("FR 44 732829320")), value(checkVat("FR45732829320")), value(checkVat("44732829320"))], ["FR44732829320", "FR44732829320", null, null]);
eq("TVA : cohérente avec le SIREN ou le SIRET", [value(checkVat("FR44732829320", "73282932000074")), value(checkVat("FR44732829320", "123456782"))], ["FR44732829320", null]);
eq("TVA étrangère : acceptée sans contrôle de clé", [value(checkVat("DE 123456789", "732829320")), value(checkVat("BE0123456789")), value(checkVat("DE"))], ["DE123456789", "BE0123456789", null]);
eq("IBAN (exemples publics de la norme)", [value(checkIban("FR14 2004 1010 0505 0001 3M02 606")), value(checkIban("FR1420041010050500013M02607")), value(checkIban("DE89 3704 0044 0532 0130 00")), value(checkIban("FR14 2004"))], ["FR1420041010050500013M02606", null, "DE89370400440532013000", null]);
eq("BIC", [value(checkBic("abcdfrpp")), value(checkBic("ABCDFRPPXXX")), value(checkBic("ABCDFRP"))], ["ABCDFRPP", "ABCDFRPPXXX", null]);
eq("affichage", [formatCompany("73282932000074"), formatCompany("732829320"), formatIban("FR1420041010050500013M02606")], ["732 829 320 00074", "732 829 320", "FR14 2004 1010 0505 0001 3M02 606"]);

/* Justificatifs */
const pdf = samplePdf("Essai (été)");
eq("type lu dans le fichier", [sniffReceipt(pdf), sniffReceipt(new TextEncoder().encode("<html>%PDF")), sniffReceipt(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), sniffReceipt(new Uint8Array(3))], ["pdf", null, "jpg", null]);
eq("type annoncé", [receiptExt({ name: "a.HEIC", type: "" }), receiptExt({ name: "a.pdf", type: "text/html" }), receiptExt({ name: "photo.jpeg", type: "image/jpeg" })], ["heic", null, "jpg"]);
ok("taille et format refusés", receiptProblem({ name: "a.pdf", type: "application/pdf", size: 0 }) !== null && receiptProblem({ name: "a.pdf", type: "application/pdf", size: 16 * 1024 * 1024 }) !== null && receiptProblem({ name: "a.zip", type: "application/zip", size: 10 }) !== null && receiptProblem({ name: "a.pdf", type: "application/pdf", size: 10 }) === null);
eq("nom d'origine nettoyé", [cleanReceiptName("../../etc/Reçu : été\u202E 2026.PDF", "pdf"), cleanReceiptName("C:\\Temp\\ticket.jpeg", "jpg"), cleanReceiptName(".pdf", "pdf")], ["Reçu été 2026.pdf", "ticket.jpg", "justificatif.pdf"]);
eq("chemin : un seul endroit possible", [isReceiptPath("receipts/2026/00000000-0000-4000-8000-000000000001.pdf"), isReceiptPath("receipts/2026/../../x.pdf"), isReceiptPath("autre/2026/00000000-0000-4000-8000-000000000001.pdf")], [true, false, false]);

/* Saisie */
eq("montants écrits à la main", ["1 500,50", "1\u202F500,50 €", "1500.5", "1.500,50", "−12", "1.500", "abc", ""].map(S.parseAmount), [1500.5, 1500.5, 1500.5, 1500.5, -12, null, null, null]);
const says = (f: () => unknown): string => { try { f(); return "accepté"; } catch (e) { return (e as Error).message; } };
const pay0 = { id: "7f3b2d1c-1c1d-4e5f-8a9b-0c1d2e3f4a5b", invoice_id: "i-1", amount: "10", paid_on: "2026-12-24", method: "carte" };
eq("messages de saisie", [says(() => S.parse(S.paymentSchema, pay0)), says(() => S.parse(S.paymentSchema, { ...pay0, amount: "" })), says(() => S.parse(S.paymentSchema, { ...pay0, paid_on: "2026-02-30" })), says(() => S.parse(S.paymentSchema, { ...pay0, method: "constructor" })), says(() => S.parse(S.paymentSchema, null))],
  ["accepté", "Saisis le montant reçu.", "Cette date n'est pas valide.", "Choisis un moyen de paiement.", "La saisie n'est pas complète : vérifie les champs, puis recommence."]);
ok("la ligne en cause est nommée", says(() => S.parse(S.draftSchema, { id: pay0.id, type: "facture", client_id: "c", lines: [{ label: "A", qty: 1, unit_price: 1, vat_pct: 20 }, { label: "B", qty: 1, unit_price: "x", vat_pct: 20 }] })).startsWith("Ligne 2 : "));
ok("un message technique n'arrive jamais à l'écran", String((financeError({ message: 'new row violates row-level security policy for table "invoices"', code: "42501" }) as Error).message) === "Ton compte n'a pas le droit de faire cette modification.");
ok("chaque code a son message", ["changed", "invoice_locked", "forbidden_module", "sale_not_found", "credit_too_big"].every((c) => FINANCE_ERRORS[c]?.length > 10));

/* Chiffres déclarés dans Marketing : la même agrégation que KPI › Closers */
async function declaredChecks() {
  const day = (n: number) => addDays(today, -n), e = (who: string, n: number, metrics: Record<string, number>) => ({ id: `${who}${n}`, profile_id: who, person_id: who, day: day(n), metrics, created_at: "", updated_at: "" });
  const member = (id: string, name: string, marketing_role: Member["marketing_role"], admin = false): Member => ({ id, name, email: null, marketing_role, admin, sales: !admin });
  const team = [member("k1", "Ana", "closer"), member("k2", "Zoé", "closer"), member("s1", "Sam", "setter"), member("a1", "Admin", null, true)];
  const tables = {
    marketing_kpi_entries: [
      e("k1", 0, { closes: 2, cash: 1500, ca_signe: 6000 }), e("k1", 29, { closes: 1, cash: 100, ca_signe: 1000 }), e("k1", 30, { closes: 9, cash: 999, ca_signe: 9999 }), // le 30e jour est hors période
      e("s1", 1, { appels: 40 }), e("s1", 2, { appels: 5, cash: 70 }), e("a1", 3, { cash: 30, ca_signe: 300 }), e("parti", 4, { closes: 1, cash: 10 }), e("parti2", 40, { cash: 5 }), e("k2", 45, { cash: 1 }),
      e("k1", 5, { cash: -50, ca_signe: Number.NaN }), // valeurs illisibles : ignorées
    ],
    marketing_kpi_person_entries: [e("l1", 0, { closes: 1, cash: 200, ca_signe: 2000 }), e("l2", 6, { closes: 1, cash: 20 }), e("efface", 7, { cash: 7 })],
    marketing_kpi_people: [{ id: "l1", name: "Lou", role: "closer", active: true, token: "secret", created_at: "2026-01-01" }, { id: "l2", name: "Max", role: "closer", active: false, token: "secret", created_at: "2026-01-02" }, { id: "l3", name: "Eva", role: "closer", active: false, token: "secret", created_at: "2026-01-03" }, { id: "l4", name: "Noa", role: "setter", active: true, token: "secret", created_at: "2026-01-04" }],
  };
  const db = new MemoryDb(tables), range = { from: day(29), to: today }, mine = await readDeclared(db, team, range);
  eq("déclaré : totaux", mine.total, { closes: 6, cash: 1937, signed: 9300, days: 9 });
  eq("déclaré : par closer, dans l'ordre de Marketing", mine.closers.map((c) => [c.name, c.profile_id, c.via_link, c.closes, c.cash, c.signed]), [["Ana", "k1", false, 3, 1600, 7000], ["Lou", null, true, 1, 200, 2000], ["Max", null, true, 1, 20, 0], ["Ancien membre", "parti", false, 1, 10, 0], ["Sam", "s1", false, 0, 70, 0], ["Admin", "a1", false, 0, 30, 300], ["Personne supprimée", null, true, 0, 7, 0], ["Zoé", "k2", false, 0, 0, 0]]);
  ok("déclaré : aucun jeton de lien ne sort", !JSON.stringify(mine).includes("secret"));
  // L'API du cockpit rend le rapport de KPI › Closers : mêmes personnes, mêmes totaux.
  const report = await kpiReport({ db, members: async () => team, timezone: async () => "Europe/Paris", now: () => new Date(`${today}T10:00:00Z`) } as unknown as ApiContext, 30);
  const theirs = report.closers as unknown as { total: Record<string, number>; par_closer: Record<string, number | string>[] };
  eq("déclaré : total identique à KPI › Closers", [mine.total.closes, mine.total.cash, mine.total.signed, mine.total.days], [theirs.total.closes, theirs.total.cash_collecte, theirs.total.ca_signe, theirs.total.jours_saisis]);
  const key = (l: (string | number)[][]) => l.map((x) => x.join("|")).sort();
  eq("déclaré : chaque closer identique à KPI › Closers", key(mine.closers.map((c) => [c.name, c.closes, c.cash, c.signed, c.days])), key(theirs.par_closer.map((c) => [c.nom, c.closes, c.cash_collecte, c.ca_signe, c.jours_saisis])));
  const noLinks = new MemoryDb({ marketing_kpi_entries: tables.marketing_kpi_entries }); // liens pas encore en place
  noLinks.list = (async (table: string, opts: never) => { if (table !== "marketing_kpi_entries") throw Object.assign(new Error("absente"), { code: "42P01" }); return new MemoryDb(tables).list(table, opts); }) as typeof noLinks.list;
  const partial = await readDeclared(noLinks, team, range);
  ok("déclaré : ce qui manque est dit", partial.warning !== null && partial.total.cash === 1710, partial.total);
  const broken = new MemoryDb({}); broken.list = async () => { throw Object.assign(new Error("panne"), { code: "57014" }); };
  eq("déclaré : une panne n'est pas un zéro", await readDeclared(broken, team, range).then(() => "lu", (x: Error) => x.message), "panne");
}

/* Archives ZIP : relues octet par octet, sans se fier à ce qui les a écrites */
const utf8 = (b: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(b);
/** Lecteur indépendant : part de la fin du fichier, comme le font les logiciels, et vérifie chaque en-tête. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = bytes.length - 22, out = new Map<string, Uint8Array>(), must = (c: boolean, why: string) => { if (!c) throw new Error(`ZIP illisible : ${why}`); };
  must(v.getUint32(end, true) === 0x06054b50, "fin"); const count = v.getUint16(end + 10, true); let at = v.getUint32(end + 16, true);
  must(at + v.getUint32(end + 12, true) === end, "table des fichiers");
  for (let i = 0; i < count; i++) {
    must(v.getUint32(at, true) === 0x02014b50, "table"); const crc = v.getUint32(at + 16, true), size = v.getUint32(at + 24, true), n = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true), name = utf8(bytes.subarray(at + 46, at + 46 + n));
    must(v.getUint32(local, true) === 0x04034b50 && v.getUint32(local + 14, true) === crc && v.getUint32(local + 22, true) === size && v.getUint16(local + 8, true) === 0, "en-tête"); must(utf8(bytes.subarray(local + 30, local + 30 + n)) === name, "nom");
    const data = bytes.subarray(local + 30 + n, local + 30 + n + size); must(crc32(data) === crc, "contrôle"); must(!out.has(name), "doublon"); out.set(name, data); at += 46 + n;
  }
  return out;
}
const bodyBytes = async (body: string | ReadableStream<Uint8Array>) => new Uint8Array(await new Response(body).arrayBuffer());
/** Relit un CSV comme Excel en français : « ; », guillemets, virgule décimale. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]; let cell = "", quoted = false;
  for (let i = text.startsWith("\uFEFF") ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true; else if (c === ";") { rows.at(-1)!.push(cell); cell = ""; } else if (c === "\r" && text[i + 1] === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]); i++; } else cell += c;
  }
  return rows.slice(0, -1);
}
/** Total d'une colonne, lu dans les cellules du fichier. */
const column = (rows: readonly (readonly (string | number | null)[])[], head: string, where: (r: readonly (string | number | null)[]) => boolean = () => true): number => { const n = rows[0].indexOf(head); if (n < 0) throw new Error(`colonne absente : ${head}`); return round2(rows.slice(1).filter(where).reduce((a, r) => a + Number(String(r[n] ?? "0").replace(",", ".") || 0), 0)); };
const everyRow = (t: Table) => t.every((r) => r.length === t[0].length);

async function zipChecks() {
  eq("CRC32 (valeur de référence)", [crc32(new TextEncoder().encode("123456789")).toString(16), crc32(new Uint8Array())], ["cbf43926", 0]);
  eq("noms sûrs", ["Café & Cie / Été.pdf", "../../etc/passwd", "C:\\x\\y.pdf", "nul.txt", "...", "œuvre\u202Efdp.exe", "a".repeat(300)].map((x) => safeName(x)), ["Cafe-Cie-Ete.pdf", "etc-passwd", "C-x-y.pdf", "_nul.txt", "fichier", "oeuvre-fdp.exe", "a".repeat(100)]);
  const taken = new Set<string>(); eq("noms uniques, sans tenir compte des majuscules", ["a.pdf", "A.pdf", "a.pdf", "a-2.pdf", "b"].map((x) => uniqueName(x, taken)), ["a.pdf", "A-2.pdf", "a-3.pdf", "a-2-2.pdf", "b"]);
  const text = new TextEncoder().encode("bonjour é"), files = unzip(await zip([{ name: "Été.txt", data: text, day: "2026-12-24" }, { name: "ete.txt", data: new Uint8Array() }, { name: "../ete.txt", data: text }]));
  eq("ZIP relu", [[...files.keys()], [...files.values()].map(utf8)], [["Ete.txt", "ete-2.txt", "ete-3.txt"], ["bonjour é", "", "bonjour é"]]);
  eq("ZIP vide", unzip(await zip([])).size, 0);
}

/** Les exports, sur la démo comme sur les cas du haut de ce fichier : chaque total est celui de l'écran. */
async function exportChecks() {
  resetDemoDb();
  const today = dayOf(new Date()), store = new DemoFinance(account(null, "agency", DEMO_IDS.ibra)), year = period(today.slice(0, 4))!, read = async (key: ExportKey, p = year, from = store) => { const f = await exportFile(from, key, p, today); return { ...f, rows: typeof f.body === "string" ? readCsv(f.body) : [] }; };
  const [invoices, payments, expenses, clients, billing, { prefs }] = await Promise.all([store.invoices(), store.payments(), store.expenses(), store.clients(), store.billing(), store.settings()]), books = buildLedger(invoices, payments, today), names = { clients, billing };
  // Toutes les périodes de l'année : chaque mois, chaque trimestre, l'année.
  const spans = [year, ...[1, 2, 3, 4].map((q) => period(`${year.key}-T${q}`)!), ...Array.from({ length: 12 }, (_, m) => period(`${year.key}-${String(m + 1).padStart(2, "0")}`)!)];
  ok("factures : totaux de chaque période", spans.every((p) => { const t = invoicesTable(books, names, p), x = invoiced(books, p); return everyRow(t) && column(t, "Total HT") === x.ht && column(t, "TVA") === x.tva && column(t, "Total TTC") === x.ttc && x.groups.every((g) => column(t, `Base HT ${String(g.pct).replace(".", ",")} %`) === g.ht && column(t, `TVA ${String(g.pct).replace(".", ",")} %`) === g.tva); }));
  ok("encaissements : totaux de chaque période", spans.every((p) => { const t = receiptsTable(books, names, p), x = collected(books, p); return everyRow(t) && t.slice(1).filter((l) => l[5] !== 0).length === x.count && column(t, "Montant TTC") === x.ttc && column(t, "Dont HT") === x.ht && column(t, "Dont TVA") === x.tva; }));
  ok("dépenses : totaux de chaque période", spans.every((p) => { const t = expensesTable(expenses, { clients }, p); return everyRow(t) && column(t, "Montant TTC") === spent(expenses, p, { vat_exempt: false }).ttc && column(t, "Montant HT") === spent(expenses, p, { vat_exempt: false }).cost; }));
  ok("détail de la TVA : le calcul de l'écran", spans.every((p) => ([["encaissements", false], ["debits", false], ["encaissements", true]] as const).every(([vat_basis, vat_exempt]) => { const o = { ...prefs, vat_basis, vat_exempt }, t = vatTable(books, expenses, { clients }, p, o), x = vatReport(books, expenses, p, o), is = (word: string) => (r: readonly (string | number | null)[]) => String(r[0]).startsWith(word); return everyRow(t) && column(t, "TVA", is("Collectée")) === x.salesVat && column(t, "TVA", is("Récupérable")) === x.purchasesVat && (vat_exempt || round2(column(t, "Base HT", is("Récupérable")) + column(t, "Base HT", is("Achat sans TVA"))) === x.purchasesHt) && column(t, "Base HT", is("Autoliquidée")) === x.reverseHt && column(t, "TVA", is("Autoliquidée")) === (vat_exempt ? x.reverseVat : 0) && round2(column(t, "TVA", is("Collectée")) - column(t, "TVA", is("Récupérable")) + column(t, "TVA", is("Autoliquidée"))) === x.net; })));
  const ventes = await read("ventes"), sold = salesTotals((await store.sales()).map((x) => saleView(x, books)));
  eq("ventes : fichier relu", [ventes.filename, ventes.rows.length - 1, column(ventes.rows, "Montant HT"), column(ventes.rows, "Facturé HT"), column(ventes.rows, "Encaissé TTC"), column(ventes.rows, "Reste à encaisser TTC")], [`ventes-${year.key}.csv`, sold.count, sold.amountHt, sold.invoicedHt, sold.collectedTtc, sold.due]);
  ok("vente sans montant : vide, jamais 0", ventes.rows.some((r) => r[ventes.rows[0].indexOf("Montant HT")] === "" && r[ventes.rows[0].indexOf("Reste à facturer HT")] === ""));
  const people = await read("clients");
  eq("clients : tous, avec les totaux", [people.rows.length - 1, column(people.rows, "Facturé HT"), column(people.rows, "Encaissé TTC"), column(people.rows, "À encaisser TTC à ce jour"), column(people.rows, "Dont en retard")], [clients.length, invoiced(books, year).ht, collected(books, year).ttc, outstanding(books).due, outstanding(books).late]);
  const back = I("B", { number: "F-2026-0050", status: "brouillon", client_id: "c1", issue_date: "2026-12-20" }), cancelled = I("X", { number: "F-2026-0051", status: "annulee", issue_date: "2026-12-21" }), plain = I("Y", { number: "Brouillon-aaaa1111", status: "brouillon", issue_date: "2026-12-21" });
  const holes = invoicesTable(buildLedger([back, cancelled, plain], [], today), { clients: [], billing: [] }, period("2026-12")!);
  eq("numéro sans pièce qui compte : listé sans montant ; brouillon ordinaire : absent", holes.slice(1).map((r) => [r[2], r[9], r.at(-1)]), [["F-2026-0050", null, "Reprise en brouillon : le numéro est gardé"], ["F-2026-0051", null, "Annulée"]]);
  const nasty = expensesTable([E("n1", { supplier: '=HYPERLINK("http://x")', label: 'Dit "le grand" ; suite\nligne 2', expense_date: "2026-12-02", amount_ttc: -12.5, amount_ht: -12.5, vat_amount: 0 })], { clients: [] }, period("2026-12")!), again = readCsv(csv(nasty));
  eq("CSV : formule neutralisée, texte et négatif relus tels quels", [again[1][1], again[1][2], again[1][6]], ['\'=HYPERLINK("http://x")', 'Dit "le grand" ; suite\nligne 2', "-12,5"]);

  /* Justificatifs */
  const month = period(today.slice(0, 7))!, wide = receiptNames(expenses, year).size ? year : month, archive = await exportFile(store, "justificatifs", wide, today), files = unzip(await bodyBytes(archive.body)), wanted = [...receiptNames(expenses, wide).values()];
  eq("justificatifs : la liste puis chaque fichier, sous le nom écrit dans la liste", [archive.type, [...files.keys()]], ["application/zip", [`depenses-${wide.key}.csv`, ...wanted]]);
  const listed = readCsv(utf8(files.get(`depenses-${wide.key}.csv`)!)), col = listed[0].indexOf("Justificatif");
  eq("justificatifs : noms de la liste", listed.slice(1).map((r) => r[col]).filter(Boolean), wanted);
  ok("justificatifs : contenus intacts", expenses.filter((e) => e.receipt_path && receiptNames(expenses, wide).has(e.id)).length === wanted.length && [...files].slice(1).every(([, data]) => sniffReceipt(data) !== null));
  const lost = expenses.find((e) => e.receipt_path && receiptNames(expenses, wide).has(e.id))!;
  await store.removeReceipt(lost.receipt_path!).catch(() => {});
  const broken = new DemoFinance(account(null, "agency", DEMO_IDS.ibra)); broken.receiptBytes = async (path) => { if (path === lost.receipt_path) throw Object.assign(new Error("Object not found"), { code: "404" }); return store.receiptBytes(path); };
  const holed = unzip(await bodyBytes((await exportFile(broken, "justificatifs", wide, today)).body)), note = holed.get("A-LIRE-justificatifs-manquants.txt");
  ok("justificatif introuvable : nommé dans l'archive", !!note && utf8(note).includes(lost.supplier) && holed.size === files.size, [...holed.keys()]);
  ok("aucun justificatif : refus clair, pas une archive vide", (await refusal(() => exportFile(store, "justificatifs", period("2001-01")!, today))).startsWith("Aucun justificatif"));

  /* Droits */
  const only = (...m: string[]) => new DemoFinance(account(m)), exporter = only("finance_exports");
  eq("exports seuls : tout sauf les ventes", (Object.keys(EXPORTS) as ExportKey[]).filter((k) => !canExport(exporter.session.profile, k)), ["ventes"]);
  eq("exports seuls : le serveur suit", await Promise.all((Object.keys(EXPORTS) as ExportKey[]).map((k) => refusal(() => exportFile(exporter, k, wide, today)).then((x) => x === "accepté"))), [true, true, true, false, true, true, true]);
  ok("sans le droit d'export : aucun fichier", (await Promise.all((Object.keys(EXPORTS) as ExportKey[]).map((k) => refusal(() => exportFile(only("finance_accueil", "finance_factures", "finance_depenses"), k, wide, today))))).every((x) => x === FINANCE_ERRORS.forbidden_module));
  eq("clé d'export", [isExportKey("factures"), isExportKey("constructor"), isExportKey("")], [true, false, false]);
}

/* Un compte limité à une page n'est jamais renvoyé en boucle */
const oneProfile = (...m: string[]) => ({ role: "finance" as const, permissions: m });
eq("page refusée : première page permise", [nextFinancePage(oneProfile("finance_ventes"), "finance_accueil"), nextFinancePage(oneProfile("finance_exports"), "finance_factures"), nextFinancePage(oneProfile("finance_ventes"), "finance_ventes")], ["/finance/ventes", "/finance/exports", "/finance/reglages/compte"]);
ok("aucune page refusée ne renvoie vers elle-même, ni vers une page refusée", FINANCE_ASSIGNABLE_MODULES.every((mine) => FINANCE_ASSIGNABLE_MODULES.filter((m) => m !== mine).every((asked) => nextFinancePage(oneProfile(mine), asked) === financeHome(mine))));

/* ─── Parcours complets sur la démo ─── */
const now = dayOf(new Date()), uuid = () => globalThis.crypto.randomUUID();
const account = (permissions: string[] | null, role: "agency" | "finance" = "finance", id = "comptable"): Session => ({ user: { id, email: `${id}@demo.invalid` }, demo: true, profile: { id, role, client_id: null, display_name: "Compte d'essai", email: null, avatar_url: null, title: null, permissions, disabled_at: null, invited_by: null, created_at: "2026-01-01T00:00:00Z" } });
/** Ce que l'opération refuse : le message montré à l'écran, ou « accepté ». */
const refusal = async (f: () => Promise<unknown>): Promise<string> => { try { await f(); return "accepté"; } catch (e) { return ((e as Error).message in FINANCE_ERRORS ? (e as Error).message : (financeError(e) as Error).message); } };

async function flows() {
  resetDemoDb();
  const admin = new DemoFinance(account(null, "agency", DEMO_IDS.ibra)), log: string[] = [], ctx: op.Ctx = { today: now, journal: async (kind, i) => { log.push(`${kind} ${i.number}`); } };
  const state = async (id: string) => { const view = invoiceView((await admin.invoice(id))!, await admin.payments({ invoiceId: id }), await admin.invoices({ originId: id }), now); return [view.state, view.paid, view.due]; };

  /* Données d'essai : cohérentes entre elles et avec Studio */
  const [seedInvoices, seedPayments, seedSales, seedExpenses, seedClients] = await Promise.all([admin.invoices(), admin.payments(), admin.sales(), admin.expenses(), admin.clients()]);
  const seed = buildLedger(seedInvoices, seedPayments, now), names = seedInvoices.map((i) => i.number);
  eq("démo : numéros uniques", new Set(names).size, names.length);
  ok("démo : chaque paiement a sa facture, chaque facture son client", seedPayments.every((p) => seed.byId.has(p.invoice_id)) && seedInvoices.every((i) => seedClients.some((c) => c.id === i.client_id)));
  ok("démo : aucun trop-perçu, chaque « payée » l'est vraiment", seed.views.every((x) => x.refund === 0 && (x.invoice.type !== "facture" || x.invoice.status !== "payee" || x.due === 0)), seed.views.filter((x) => x.refund).map((x) => x.invoice.number));
  const states = new Set(seed.views.filter((x) => x.invoice.type === "facture").map((x) => x.state)), sales = seedSales.map((x) => saleView(x, seed).state);
  ok("démo : une facture dans chaque état utile", (["brouillon", "envoyee", "partielle", "en_retard", "payee"] as const).every((x) => states.has(x)), [...states]);
  ok("démo : une vente dans chaque état", (["sans_montant", "a_facturer", "en_cours", "encaissee"] as const).every((x) => sales.includes(x)), sales);
  ok("démo : une dépense régulière à ressaisir, une autoliquidée, une à payer", recurringDue(seedExpenses, now).length > 0 && seedExpenses.some((e) => e.reverse_charge && e.vat_amount === 0) && seedExpenses.some((e) => e.status === "a_payer"));
  const { issuer } = await admin.settings();
  ok("démo : émetteur en partie rempli, sans IBAN ni SIRET", issuer.legal_name !== "" && issuer.iban === "" && issuer.siret === "");
  eq("émetteur (IBAN) : vide sans page qui montre les factures ni Réglages", [(await new DemoFinance(account(["finance_depenses"])).settings()).issuer.legal_name, (await new DemoFinance(account(["finance_encaissements"])).settings()).issuer.legal_name === issuer.legal_name], ["", true]);
  ok("démo : Studio voit les mêmes factures", demoFinanceTables().invoices.length === seedInvoices.length);

  /* Brouillon → émission → acompte → solde → paiement retiré → avoir */
  const id = uuid(), create = { id, type: "facture" as const, client_id: DEMO_IDS.lashea, prospect_id: undefined, notes: undefined };
  const made = await op.createDraft(admin, create, ctx), again = await op.createDraft(admin, create, ctx);
  eq("brouillon : numéro provisoire, délai du client (15 jours)", [made.piece.number, made.piece.status, made.piece.due_date, made.existing], ["Brouillon", "brouillon", addDays(now, 15), false]);
  eq("double clic : le même brouillon", [again.piece.id, again.existing, (await admin.invoices()).length], [id, true, seedInvoices.length + 1]);
  eq("vide : pas d'émission", await refusal(() => op.issueInvoice(admin, { id, updated_at: made.piece.updated_at, issue_date: now, due_date: now }, ctx)), "invoice_no_line");
  const saved = await op.saveDraft(admin, S.parse(S.saveDraftSchema, { id, updated_at: made.piece.updated_at, lines: [{ label: "Sprint", qty: 2, unit_price: "500", vat_pct: 20 }], notes: " Merci. " }), ctx);
  eq("brouillon enregistré", [(await admin.invoice(id))!.lines.length, (await admin.invoice(id))!.notes], [1, "Merci."]);
  eq("fiche périmée : rien n'est écrit", [await refusal(() => op.saveDraft(admin, S.parse(S.saveDraftSchema, { id, updated_at: made.piece.updated_at, notes: "x" }), ctx)), (await admin.invoice(id))!.notes], ["changed", "Merci."]);
  const late = await op.issueInvoice(admin, { id, updated_at: saved.piece.updated_at, issue_date: addDays(now, -60), due_date: now }, ctx);
  ok("date plus ancienne que la dernière émise : question, rien n'est fait", !late.done && late.confirm.length === 1 && (await admin.invoice(id))!.status === "brouillon", late);
  const sent = await op.issueInvoice(admin, { id, updated_at: saved.piece.updated_at, issue_date: now, due_date: addDays(now, 10) }, ctx);
  if (!sent.done) throw new Error("émission non faite");
  eq("émise : numéro à la suite, journal de Studio", [sent.piece.number, sent.piece.status, log.at(-1)], [definitiveNumber("facture", now, names), "envoyee", `invoice.sent ${sent.piece.number}`]);
  eq("émise deux fois : la même", [(await op.issueInvoice(admin, { id, updated_at: saved.piece.updated_at, issue_date: now, due_date: addDays(now, 10) }, ctx)).done, log.length], [true, 1]);
  eq("émise : contenu figé", [await refusal(() => op.saveDraft(admin, S.parse(S.saveDraftSchema, { id, updated_at: sent.piece.updated_at, notes: "x" }), ctx)), await refusal(() => op.deleteDraft(admin, { id }))], ["invoice_locked", "invoice_locked"]);
  const terms = await op.saveIssued(admin, S.parse(S.saveIssuedSchema, { id, updated_at: sent.piece.updated_at, due_date: addDays(now, 40), notes: "Échéance repoussée" })), postponed = (await admin.invoice(id))!;
  eq("émise : l'échéance et la note se changent, le numéro et les lignes non", [terms.piece.due_date, postponed.notes, postponed.number, amounts(postponed.lines).ht], [addDays(now, 40), "Échéance repoussée", sent.piece.number, 1000]);
  eq("mais pas avant l'émission, ni depuis une fiche périmée, ni sur un brouillon", [await refusal(() => op.saveIssued(admin, { id, updated_at: terms.piece.updated_at, due_date: addDays(now, -1), notes: undefined })), await refusal(() => op.saveIssued(admin, { id, updated_at: sent.piece.updated_at, notes: "x" })), await refusal(async () => { const d = seedInvoices.find((i) => i.status === "brouillon")!; return op.saveIssued(admin, { id: d.id, updated_at: d.updated_at, notes: "x" }); })], ["invoice_bad_due", "changed", "changed"]);
  eq("rien de modifié : ni erreur, ni écriture", (await op.saveIssued(admin, { id, updated_at: terms.piece.updated_at, notes: undefined })).piece.updated_at, terms.piece.updated_at);
  const pay = (amount: number, over: Record<string, unknown> = {}) => op.addPayment(admin, S.parse(S.paymentSchema, { id: uuid(), invoice_id: id, amount, paid_on: now, method: "virement", ...over }), ctx);
  const first = await pay(400); if (!first.done) throw new Error("acompte non saisi");
  eq("acompte", [first.invoice.state, first.invoice.paid, first.invoice.due, (await admin.invoice(id))!.status], ["partielle", 400, 800, "envoyee"]);
  const tooMuch = await pay(900);
  ok("au-delà du reste dû : question, rien n'est écrit", !tooMuch.done && (await admin.payments({ invoiceId: id })).length === 1, tooMuch);
  const twin = await pay(400, { reference: "VIR 9" });
  ok("même montant, même jour, autre saisie : question, rien n'est écrit", !twin.done && /déjà saisi/.test(twin.confirm.join()) && (await admin.payments({ invoiceId: id })).length === 1, twin);
  const sure2 = await pay(400, { confirm: true }); if (!sure2.done) throw new Error("second paiement confirmé non saisi"); await op.removePayment(admin, { id: sure2.payment_id }, ctx);
  const race = await Promise.allSettled([pay(300), pay(300)]), kept = await admin.payments({ invoiceId: id });
  ok("deux personnes saisissent le même acompte au même instant : jamais compté deux fois", kept.filter((p) => p.amount === 300).length <= 1 && race.some((x) => x.status === "rejected" || !x.value.done), race);
  for (const p of kept.filter((x) => x.amount === 300)) await op.removePayment(admin, { id: p.id }, ctx);
  const twice = uuid(), balance = await pay(800, { id: twice }), same = await pay(800, { id: twice });
  if (!balance.done || !same.done) throw new Error("solde non saisi");
  eq("solde : payée, journal, double clic sans doublon", [balance.invoice.state, balance.invoice.due, (await admin.invoice(id))!.status, (await admin.payments({ invoiceId: id })).length, log.at(-1), log.length], ["payee", 0, "payee", 2, `invoice.paid ${sent.piece.number}`, 2]);
  ok("même identifiant, autre montant : refusé", (await refusal(() => pay(1, { id: twice }))).startsWith("Ce formulaire a déjà servi"));
  ok("paiement à venir : refusé", (await refusal(() => pay(1, { paid_on: addDays(now, 3) }))).includes("à venir"));
  eq("payée : ni brouillon, ni suppression", [await refusal(() => op.reopenInvoice(admin, { id })), await refusal(() => op.undoManualPaid(admin, { id }, ctx))].map((x) => x.slice(0, 14)), ["invoice_locked", "Cette facture "]);
  const removed = await op.removePayment(admin, { id: twice }, ctx), gone = await op.removePayment(admin, { id: twice }, ctx);
  eq("paiement retiré : la facture se rouvre", [removed.invoice?.state, removed.invoice?.due, (await admin.invoice(id))!.status, (await admin.invoice(id))!.paid_at, gone.invoice], ["partielle", 800, "envoyee", null, null]);
  eq("avec un paiement : pas de retour en brouillon", await refusal(() => op.reopenInvoice(admin, { id })), "invoice_has_payments");
  const edited = await op.updatePayment(admin, S.parse(S.updatePaymentSchema, { id: first.payment_id, seen: { amount: 400, paid_on: now }, amount: 500, reference: "VIR 1" }), ctx);
  eq("paiement corrigé", edited.done ? [edited.invoice.paid, edited.invoice.due] : edited, [500, 700]);
  eq("paiement corrigé depuis une fiche périmée", await refusal(() => op.updatePayment(admin, S.parse(S.updatePaymentSchema, { id: first.payment_id, seen: { amount: 400, paid_on: now }, amount: 300 }), ctx)), "changed");
  const credited = await op.createCreditNote(admin, { invoice_id: id, amount_ht: 100, notes: undefined }, ctx), second = await op.createCreditNote(admin, { invoice_id: id, amount_ht: null, notes: undefined }, ctx);
  eq("avoir partiel en brouillon, un seul à la fois, sans effet", [credited.existing, second.existing, second.piece.id === credited.piece.id, await state(id)], [false, true, true, ["partielle", 500, 700]]);
  const creditSent = await op.issueInvoice(admin, { id: credited.piece.id, updated_at: credited.piece.updated_at, issue_date: now, due_date: now }, ctx);
  eq("avoir émis : il compte en moins", [creditSent.done && creditSent.piece.number.startsWith("A-"), await state(id)], [true, ["partielle", 500, 580]]);
  ok("avoir trop grand : refusé", (await refusal(() => op.createCreditNote(admin, { invoice_id: id, amount_ht: 901, notes: undefined }, ctx))).includes("900,00"));
  const total = await op.createCreditNote(admin, { invoice_id: id, notes: undefined }, ctx), totalSent = await op.issueInvoice(admin, { id: total.piece.id, updated_at: total.piece.updated_at, issue_date: now, due_date: now }, ctx);
  const after = invoiceView((await admin.invoice(id))!, await admin.payments({ invoiceId: id }), await admin.invoices({ originId: id }), now);
  eq("avoir du solde : annulée par avoir, reçu à rembourser", [totalSent.done, after.state, after.due, after.refund], [true, "creditee", 0, 500]);
  eq("remboursement : tout est soldé", await (async () => { const r = await pay(-500); return r.done ? [r.invoice.state, r.invoice.paid, r.invoice.refund] : r; })(), ["creditee", 0, 0]);
  ok("un paiement remboursé ne se retire pas, ni ne se baisse, avant le remboursement", (await refusal(() => op.removePayment(admin, { id: first.payment_id }, ctx))).includes("dépasserait de 500,00") && (await refusal(() => op.updatePayment(admin, S.parse(S.updatePaymentSchema, { id: first.payment_id, seen: { amount: 500, paid_on: now }, amount: 450 }), ctx))).includes("dépasserait de 50,00"));
  const refund = (await admin.payments({ invoiceId: id })).find((p) => p.amount < 0)!;
  eq("remboursement retiré, puis le paiement : dans cet ordre, tout passe", [(await op.removePayment(admin, { id: refund.id }, ctx)).invoice?.refund, (await op.removePayment(admin, { id: first.payment_id }, ctx)).invoice?.paid, (await admin.payments({ invoiceId: id })).length], [500, 0, 0]);
  ok("plus rien à annuler", (await refusal(() => op.createCreditNote(admin, { invoice_id: id, notes: undefined }, ctx))).includes("entièrement annulée"));

  /* Retour en brouillon, suppression, copie */
  const copyId = uuid(), copied = await op.duplicateInvoice(admin, { id, new_id: copyId }, ctx);
  eq("copie : brouillon du jour, sans la vente ni les paiements", [copied.piece.status, copied.piece.issue_date, (await admin.invoice(copyId))!.prospect_id, (await op.duplicateInvoice(admin, { id, new_id: copyId }, ctx)).existing], ["brouillon", now, null, true]);
  const c1 = await op.issueInvoice(admin, { id: copyId, updated_at: copied.piece.updated_at, issue_date: now, due_date: now }, ctx); if (!c1.done) throw new Error("copie non émise");
  const back = await op.reopenInvoice(admin, { id: copyId });
  eq("repassée en brouillon : elle garde son numéro", [back.piece.status, back.piece.number], ["brouillon", c1.piece.number]);
  const other = uuid(); await op.createDraft(admin, { ...create, id: other, lines: [{ id: "x", label: "Autre", qty: 1, unit_price: 10, vat_pct: 20 }] }, ctx);
  const o1 = await op.issueInvoice(admin, { id: other, updated_at: (await admin.invoice(other))!.updated_at, issue_date: now, due_date: now }, ctx);
  eq("un numéro suivant existe : supprimer laisserait un trou", [o1.done && o1.piece.number > c1.piece.number, await refusal(() => op.deleteDraft(admin, { id: copyId }))], [true, "invoice_number_kept"]);
  await op.reopenInvoice(admin, { id: other }); await op.deleteDraft(admin, { id: other });
  eq("dernier numéro : la suppression passe, deux fois aussi", [await admin.invoice(other), await op.deleteDraft(admin, { id: other })], [null, { id: other }]);

  /* Vente signée en trois parts */
  const target = seedSales.find((x) => x.client_id && saleView(x, seed).state === "a_facturer")!, form = uuid(), left = target.amount_ht!;
  const bill = (o: Record<string, unknown> = {}) => op.createSaleInvoices(admin, S.parse(S.saleInvoicesSchema, { id: form, prospect_id: target.prospect_id, parts: 3, first_date: "2026-12-31", label: "Creative Sprint", seen_left: left, ...o }), ctx);
  const before = (await admin.invoices()).length, three = await bill(), repeat = await bill();
  const threePieces = await Promise.all(three.pieces.map(async (x) => (await admin.invoice(x.id))!));
  eq("trois brouillons datés, au centime, reliés à la vente", [threePieces.map((i) => i.issue_date), round2(threePieces.reduce((a, i) => a + amounts(i.lines).ht, 0)), threePieces.every((i) => i.status === "brouillon" && i.prospect_id === target.prospect_id && i.client_id === target.client_id), threePieces[1].lines[0].label], [["2026-12-31", "2027-01-31", "2027-02-28"], left, true, "Creative Sprint · échéance 2/3"]);
  eq("double clic : les mêmes trois factures", [repeat.existing, repeat.pieces.map((x) => x.id), (await admin.invoices()).length], [true, three.pieces.map((x) => x.id), before + 3]);
  ok("autre personne, même vente : refusé", (await refusal(() => bill({ id: uuid() }))).includes("déjà préparé ou facturé"));
  await op.deleteDraft(admin, { id: three.pieces[2].id });
  const third = round2(amounts(threePieces[2].lines).ht);
  ok("page périmée : refusé, avec le vrai reste", (await refusal(() => bill({ id: uuid() }))).includes("a changé"));
  ok("au-delà du reste : refusé", (await refusal(() => bill({ id: uuid(), seen_left: third, total_ht: third + 0.01, parts: 1 }))).includes("le dépasse"));
  eq("le reste se facture", (await bill({ id: uuid(), seen_left: third, parts: 1 })).total_ht, third);
  const twoAtOnce = async () => { // deux personnes au même instant, sur une vente encore vierge
    resetDemoDb(); const r = await Promise.allSettled([bill({ id: uuid() }), bill({ id: uuid(), parts: 2 })]);
    return [r.filter((x) => x.status === "fulfilled").length, saleView(target, buildLedger(await admin.invoices(), [], now)).leftHt];
  };
  eq("deux personnes en même temps : une seule passe", await twoAtOnce(), [1, 0]);
  resetDemoDb();
  const noClient = seedSales.find((x) => x.client_id === null && x.amount_ht)!, noAmount = seedSales.find((x) => x.amount_ht === null)!;
  eq("vente sans client, sans montant", [(await refusal(() => bill({ prospect_id: noClient.prospect_id, seen_left: noClient.amount_ht }))).includes("choisis le client"), (await refusal(() => bill({ prospect_id: noAmount.prospect_id, seen_left: 0 }))).includes("dans Marketing")], [true, true]);
  eq("le client choisi suffit", (await bill({ prospect_id: noClient.prospect_id, seen_left: noClient.amount_ht, client_id: DEMO_IDS.vexa, parts: 1 })).pieces.length, 1);
  const linked = await op.linkSale(admin, { invoice_id: "i-8", prospect_id: target.prospect_id }, ctx);
  ok("relier une facture existante : avertit si la vente est dépassée", linked.warning !== null && (await op.linkSale(admin, { invoice_id: "i-8", prospect_id: null }, ctx)).warning === null, linked);
  ok("relier au client d'une autre vente : refusé", (await refusal(() => op.linkSale(admin, { invoice_id: "i-1", prospect_id: target.prospect_id }, ctx))).includes("au nom de ce client"));
  eq("relier une vente à son client de Studio", [(await op.linkSaleClient(admin, { prospect_id: noAmount.prospect_id, client_id: DEMO_IDS.vexa })).client_id, (await admin.sales()).find((x) => x.prospect_id === noAmount.prospect_id)!.client_id], [DEMO_IDS.vexa, DEMO_IDS.vexa]);
  ok("sauf si ses factures sont au nom d'un autre", (await refusal(() => op.linkSaleClient(admin, { prospect_id: noClient.prospect_id, client_id: DEMO_IDS.nova }))).includes("autre client"));

  /* Devis → facture */
  eq("devis : refusé, remis en attente, accepté", [(await op.refuseQuote(admin, { id: "i-6" }, ctx)).piece.status, (await op.reopenQuote(admin, { id: "i-6" }, ctx)).piece.status, (await op.acceptQuote(admin, { id: "i-6" }, ctx)).piece.status], ["annulee", "envoyee", "payee"]);
  const born = await op.quoteToInvoice(admin, { id: "i-6" }, ctx), bornAgain = await op.quoteToInvoice(admin, { id: "i-6" }, ctx), fromQuote = (await admin.invoice(born.piece.id))!, q = (await admin.invoice("i-6"))!;
  eq("devis → facture : mêmes montants, une seule fois", [fromQuote.type, fromQuote.status, fromQuote.origin_id, amounts(fromQuote.lines).ttc === amounts(q.lines).ttc, bornAgain.existing, bornAgain.piece.id === born.piece.id, quoteState(q, [fromQuote], now)], ["facture", "brouillon", "i-6", true, true, true, "facture"]);
  ok("devis facturé : il ne se refuse plus", (await refusal(() => op.refuseQuote(admin, { id: "i-6" }, ctx))).includes("déjà sa facture"));
  await op.deleteDraft(admin, { id: born.piece.id });
  eq("facture supprimée : le devis se facture de nouveau", (await op.quoteToInvoice(admin, { id: "i-6" }, ctx)).existing, false);

  /* Vente facturée au-delà de son montant signé : permis, mais dit à chaque fois */
  resetDemoDb();
  const [part] = (await bill({ id: uuid(), parts: 1 })).pieces, bigger = (unit_price: number) => async () => op.saveDraft(admin, S.parse(S.saveDraftSchema, { id: part.id, updated_at: (await admin.invoice(part.id))!.updated_at, lines: [{ label: "Sprint", qty: 1, unit_price, vat_pct: 20 }] }), ctx);
  const exact = await bigger(left)(), above = await bigger(left + 250)();
  ok("brouillon d'une vente gonflé : une phrase, avec les deux montants", exact.warnings.length === 0 && above.warnings.length === 1 && above.warnings[0].includes(fmt.eurCents(left)) && above.warnings[0].includes(fmt.eurCents(left + 250)), [exact.warnings, above.warnings]);
  const quoteId = uuid(), drafted = await op.createDraft(admin, S.parse(S.draftSchema, { id: quoteId, type: "devis", client_id: target.client_id, prospect_id: target.prospect_id, lines: [{ label: "Option", qty: 1, unit_price: 100, vat_pct: 20 }] }), ctx);
  eq("devis relié à la vente : il ne compte pas", (await op.issueInvoice(admin, { id: quoteId, updated_at: drafted.piece.updated_at, issue_date: now, due_date: now }, ctx)).done && saleView(target, buildLedger(await admin.invoices(), [], now)).overHt, 250);
  const extra = await op.quoteToInvoice(admin, { id: quoteId }, ctx);
  ok("transformé en facture : la vente est dépassée de 350", !!extra.warning?.includes(fmt.eurCents(left + 350)) && saleView(target, buildLedger(await admin.invoices(), [], now)).overHt === 350, extra);

  /* Forfait mensuel */
  const month = addMonths(`${now.slice(0, 7)}-01`, 1).slice(0, 7), retainer = { id: uuid(), client_id: DEMO_IDS.nova, month }, r1 = await op.createRetainerInvoice(admin, retainer, ctx), r2 = await op.createRetainerInvoice(admin, retainer, ctx);
  if (!r1.done || !r2.done) throw new Error("forfait non créé");
  eq("forfait : brouillon du mois demandé, une seule fois", [r1.piece.issue_date, amounts((await admin.invoice(r1.piece.id))!.lines).ht, r2.existing, r2.piece.id === r1.piece.id], [`${month}-01`, seedClients.find((c) => c.id === DEMO_IDS.nova)!.retainer, true, true]);
  const asked = await op.createRetainerInvoice(admin, { ...retainer, id: uuid() }, ctx), sure = { ...retainer, id: uuid(), confirm: true }, s1b = await op.createRetainerInvoice(admin, sure, ctx), s2b = await op.createRetainerInvoice(admin, sure, ctx);
  eq("déjà une facture ce mois-ci : question, puis une seule de plus même en cliquant deux fois", [asked.done, s1b.done && !s1b.existing, s2b.done && s2b.existing, (await admin.invoices()).filter((i) => i.client_id === DEMO_IDS.nova && i.issue_date.startsWith(month)).length], [false, true, true, 2]);
  {
    // Forfait d'un mois émis le mois d'après : il compte pour son mois, pas pour celui de sa date.
    const past = addMonths(`${now.slice(0, 7)}-01`, -3).slice(0, 7), next = addMonths(`${past}-01`, 1).slice(0, 7), made3 = await op.createRetainerInvoice(admin, { id: uuid(), client_id: DEMO_IDS.nova, month: past }, ctx); if (!made3.done) throw new Error("forfait passé non créé");
    const own = (await admin.clients()).filter((c) => c.id === DEMO_IDS.nova).map((c) => ({ ...c, created_at: "2020-01-01T00:00:00Z", contract_end: null })), moved = { ...(await admin.invoice(made3.piece.id))!, issue_date: `${next}-04` };
    eq("forfait émis le mois suivant : son mois est fait, le mois suivant reste proposé", [retainersToInvoice(own, [moved], past).length, retainersToInvoice(own, [moved], next).length], [0, 1]);
    await op.deleteDraft(admin, { id: made3.piece.id });
  }
  ok("client sans forfait actif", !(await op.createRetainerInvoice(admin, { id: uuid(), client_id: DEMO_IDS.bloom }, ctx)).done && (await refusal(() => op.createRetainerInvoice(admin, { id: uuid(), client_id: DEMO_IDS.vexa }, ctx))).includes("archivé"));

  /* Marquée payée à la main dans Studio */
  eq("« payée » posé à la main se retire", await (async () => { const was = await state("i-8"), r = await op.undoManualPaid(admin, { id: "i-8" }, ctx); return [was[0], r.state, r.paid]; })(), ["payee", "en_retard", 0]);

  /* Dépenses et justificatifs */
  const cost = { id: uuid(), supplier: "Outil (essai)", category: "logiciels", expense_date: now, amount_ht: "49,90", vat_amount: "9,98", status: "payee", paid_on: now, method: "carte", recurrence: "mensuelle" };
  const file = new File([pdf], "Facture été.pdf", { type: "application/pdf" }), up = await admin.uploadReceipt(file);
  const spend = (o: Record<string, unknown> = {}) => op.createExpense(admin, S.parse(S.expenseSchema, { ...cost, ...o }), ctx), e1 = await spend({ receipt: up }), e2 = await spend({ receipt: up });
  eq("dépense : TTC calculé, justificatif, double clic", [e1.expense.amount_ttc, e1.expense.receipt_name, e2.existing, e2.expense.id === e1.expense.id], [59.88, "Facture été.pdf", true, true]);
  eq("dépenses refusées", await Promise.all([refusal(() => spend({ id: uuid(), paid_on: "" })), refusal(() => spend({ id: uuid(), reverse_charge: true })), refusal(() => spend({ id: uuid(), amount_ht: -10 })), refusal(() => spend({ id: uuid(), amount_ht: 0, vat_amount: 0 })), refusal(() => spend({ id: uuid(), receipt: up }))]).then((l) => l.map((x) => x.split(" ").slice(0, 2).join(" "))), ["Choisis la", "Un achat", "Le montant", "Saisis le", "Ce justificatif"]);
  const wrong = await admin.uploadReceipt(new File([pdf], "x.pdf", { type: "application/pdf" }));
  eq("fichier déguisé : refusé au dépôt", await refusal(() => admin.uploadReceipt(new File(["<script>"], "x.pdf", { type: "application/pdf" }))), "Ce fichier n'est pas accepté : dépose un PDF ou une photo (JPEG, PNG, WebP, HEIC).");
  const swapped = await op.attachReceipt(admin, { expense_id: e1.expense.id, path: wrong.path, name: "Nouveau.pdf" });
  eq("justificatif remplacé : l'ancien fichier est supprimé", [swapped.expense.receipt_path, await refusal(() => admin.receiptBytes(up.path))], [wrong.path, "receipt_not_found"]);
  ok("justificatif ouvert", (await op.openReceipt(admin, { id: e1.expense.id })).url.startsWith("data:application/pdf;base64,"));
  eq("un fichier rattaché ne se jette pas", [await op.discardReceipt(admin, { path: wrong.path }), (await op.discardReceipt(admin, { path: up.path })).removed], [{ removed: false }, true]);
  const owed = await spend({ id: uuid(), supplier: "Monteur (essai)", status: "a_payer", paid_on: "", recurrence: "aucune" }), paid = await op.payExpense(admin, { id: owed.expense.id, paid_on: now }, ctx);
  eq("marquée payée", [owed.expense.paid_on, paid.expense.status, paid.expense.paid_on], [null, "payee", now]);
  const due = recurringDue(await admin.expenses(), now)[0], next1 = await op.repeatExpense(admin, { id: due.last.id }, ctx), next2 = await op.repeatExpense(admin, { id: due.last.id }, ctx);
  eq("dépense régulière ressaisie une seule fois, à payer, sans justificatif", [next1.expense.expense_date, next1.expense.status, next1.expense.receipt_path, next1.existing, next2.existing, next2.expense.id === next1.expense.id], [due.next, "a_payer", null, false, true, true]);
  await op.deleteExpense(admin, { id: e1.expense.id });
  eq("dépense supprimée avec son fichier", [await admin.expense(e1.expense.id), await refusal(() => admin.receiptBytes(wrong.path)), await op.deleteExpense(admin, { id: e1.expense.id })], [null, "receipt_not_found", { id: e1.expense.id }]);

  /* Coordonnées, émetteur, numérotation */
  eq("coordonnées : TVA d'une autre entreprise refusée", (await refusal(() => op.saveClientBilling(admin, S.parse(S.billingSchema, { client_id: DEMO_IDS.lashea, vat_number: "FR44732829320" })))).includes("ne correspond pas au SIREN"), true);
  const contact = await op.saveClientBilling(admin, S.parse(S.billingSchema, { client_id: DEMO_IDS.nova, address: "3 rue de l'Essai", siren: "732 829 320", vat_number: "" }));
  eq("coordonnées : seuls les champs envoyés changent", [contact.legal_name, contact.address, contact.siren, contact.vat_number], ["NovaSkin SARL (exemple)", "3 rue de l'Essai", "732829320", null]);
  eq("émetteur : seuls les champs envoyés changent", await (async () => { const x = await op.saveIssuer(admin, S.parse(S.issuerSchema, { siret: "73282932000074", phone: "" })); return [x.legal_name, x.siret, x.phone]; })(), ["IconFlow (exemple)", "73282932000074", ""]);
  const year = now.slice(0, 4), top = lastNumber("facture", year, (await admin.invoices()).map((i) => i.number)), numbering = (nextNumber: number | null, confirm = false) => op.saveNumbering(admin, { type: "facture", year, next: nextNumber, confirm });
  ok("numérotation : jamais en dessous du dernier donné", (await refusal(() => numbering(top))).includes(`au moins le ${top + 1}`));
  eq("numérotation : un saut se confirme, puis s'applique", [(await numbering(top + 10)).done, (await numbering(top + 10, true)).done, await (async () => { const n = uuid(), p = await op.createDraft(admin, { ...create, id: n, lines: [{ id: "x", label: "Y", qty: 1, unit_price: 5, vat_pct: 20 }] }, ctx), r = await op.issueInvoice(admin, { id: n, updated_at: p.piece.updated_at, issue_date: now, due_date: now }, ctx); return r.done && r.piece.number; })()], [false, true, `F-${year}-${String(top + 10).padStart(4, "0")}`]);

  /* Droits : un compte limité à une page n'a que ce que sa page demande */
  resetDemoDb();
  const only = (...m: string[]) => new DemoFinance(account(m)), cash = only("finance_encaissements"), sell = only("finance_ventes"), out = only("finance_exports"), member = new DemoFinance(account(["factures", "finance_factures"], "agency", DEMO_IDS.sarah));
  const got = await op.addPayment(cash, S.parse(S.paymentSchema, { ...pay0, id: uuid(), invoice_id: "i-4", amount: 3600, paid_on: now }), ctx);
  eq("encaissements seuls : le paiement passe et la facture devient payée", got.done ? [got.invoice.state, (await admin.invoice("i-4"))!.status] : got, ["payee", "payee"]);
  eq("encaissements seuls : ni dépenses, ni nouvelle facture", [await refusal(() => cash.expenses()), await refusal(() => op.createDraft(cash, { ...create, id: uuid() }, ctx)), await refusal(() => cash.sales())], ["forbidden_module", "forbidden_module", "forbidden_module"]);
  eq("ventes seules : lit les ventes, ne facture pas", [(await sell.sales()).length > 0, await refusal(() => sell.createInvoice({ type: "facture", client_id: DEMO_IDS.lashea })), await refusal(() => op.linkSaleClient(sell, { prospect_id: "vente-oree", client_id: DEMO_IDS.vexa }))], [true, "forbidden_module", "admin_only"]);
  eq("exports seuls : lit les dépenses et les justificatifs, n'écrit rien", [(await out.expenses()).length > 0, await refusal(() => out.deleteExpense("fd-1")), await refusal(() => out.saveSettings("prefs", DEFAULT_PREFS)), await refusal(() => out.removeReceipt("receipts/2026/00000000-0000-4000-8000-000000000001.pdf"))], [true, "forbidden_module", "forbidden_module", "forbidden_module"]);
  eq("membre limité de Studio : rien, même avec la clé", await Promise.all([refusal(() => member.invoices()), refusal(() => member.clients()), refusal(() => member.settings()), refusal(() => member.expenses())]), ["forbidden_module", "forbidden_module", "forbidden_module", "forbidden_module"]);
}

/** Studio et Finance lisent les mêmes pièces : mêmes chiffres, au centime, au total et client par client. */
async function sameFigures() {
  resetDemoDb();
  const studio = new DemoStore(demoSession("agency")!), books = new DemoFinance(demoSession("agency")!), day = dayOf(new Date()), all = { from: "0000-01-01", to: "9999-12-31" }, year = period(day.slice(0, 4))!;
  const ours = buildLedger(await books.invoices(), await books.payments(), day), theirs = await invoiceLedger(studio);
  const totals = (l: Parameters<typeof collected>[0]) => [collected(l, all).ttc, collected(l, year).ttc, invoiced(l, all).ht, outstanding(l)];
  ok("démo : assez de cas pour comparer (acompte, retard, avoir)", outstanding(ours).late > 0 && ours.views.some((v) => v.state === "partielle") && ours.views.some((v) => v.credited > 0));
  eq("Studio › Facturation et Finance : mêmes totaux au centime", totals(theirs), totals(ours));
  eq("chaque pièce : même état, même reste dû", theirs.views.map((v) => [v.invoice.id, v.state, v.ttc, v.paid, v.credited, v.due]).sort(), ours.views.map((v) => [v.invoice.id, v.state, v.ttc, v.paid, v.credited, v.due]).sort());
  const by = clientTotals(ours, all);
  for (const c of await studio.clients({ includeArchived: true })) {
    const mine = await invoiceLedger(studio, { clientId: c.id }), t = by.get(c.id) ?? NO_TOTALS, o = outstanding(mine);
    eq(`fiche client ${c.name} : mêmes chiffres dans Studio et dans Finance`, [collected(mine, all).ttc, o.due, o.late], [t.collectedTtc, t.due, t.late]);
  }
  // Prochaine échéance d'une vente (fiche prospect de Marketing).
  const sale = { prospect_id: "p", amount_ht: 3000 } as Sale, of = (...list: FinanceInvoice[]) => nextDue(saleView(sale, buildLedger(list.map((i) => ({ ...i, prospect_id: "p" })), [P("a", 1200, today)], today)));
  const paid = I("a"), late = I("b", { due_date: "2026-12-20" }), next = I("c", { due_date: "2027-01-10" }), draft = I("d", { status: "brouillon", number: "Brouillon-1", issue_date: "2027-01-05" });
  eq("prochaine échéance : la facture due la plus ancienne d'abord", of(paid, next, late, draft), { kind: "late", day: "2026-12-20", amount: 1200 });
  eq("prochaine échéance : une facture due passe avant un brouillon", of(paid, next, draft), { kind: "due", day: "2027-01-10", amount: 1200 });
  eq("prochaine échéance : tout est payé, reste un brouillon", of(paid, draft), { kind: "draft", day: "2027-01-05", amount: 1200 });
  eq("prochaine échéance : rien à attendre", [of(paid), of()], [null, null]);
  resetDemoDb();
}

declaredChecks().then(sameFigures).then(zipChecks).then(exportChecks).then(flows).catch((e) => { fail++; console.log("ÉCHEC parcours interrompu", e); }).then(() => {
  console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
  if (fail) process.exit(1);
});
