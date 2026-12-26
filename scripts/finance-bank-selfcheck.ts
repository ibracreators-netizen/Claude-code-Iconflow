/**
 * Vérification de la banque de Finance (Airwallex) : reconnaître un numéro, proposer la bonne facture, lire un faux Airwallex
 * (petit serveur local, réponses calquées sur sa documentation), et les gestes, joués à l'identique sur la démo et, si elle est
 * donnée, sur une vraie base LOCALE (0030 et 0032 passées, PostgREST devant). Aucun appel ne sort de la machine.
 *
 * Lancer : pnpm dlx tsx scripts/finance-bank-selfcheck.ts
 * Avec la base : BANK_DB_REST (ex. http://127.0.0.1:3641), BANK_DB_JWT_SECRET, BANK_DB_ADMINS (deux administrateurs, séparés par
 * une virgule) et BANK_DB_CLOSER (un compte sans Finance). Elle écrit et efface : toute adresse hors de cette machine est refusée.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEMO_IDS } from "../src/lib/data/demo-data";
import { demoFinanceTables, demoSession, resetDemoDb } from "../src/lib/data/demo-store";
import { cents } from "../src/lib/data/money";
import type { Session } from "../src/lib/data/store";
import { SERVER } from "../src/lib/finance/access";
import { reasonLabel, transferGroups } from "../src/app/(finance)/finance/_lib/transfers";
import { balanceOn, bankSummary, certain, cited, isWaiting, looksOwn, sameName, suggest, toMovement, type MatchInput } from "../src/lib/finance/bank";
import type { Bank, Movement } from "../src/lib/finance/bank-types";
import { addDays, buildLedger, dayOf } from "../src/lib/finance/calc";
import type { DemoBank } from "../src/lib/finance/demo-seed";
import { DemoFinance } from "../src/lib/finance/demo-store";
import { FINANCE_ERRORS, financeError } from "../src/lib/finance/errors";
import * as op from "../src/lib/finance/operations";
import * as S from "../src/lib/finance/schemas";
import type { FinanceStore } from "../src/lib/finance/store";
import type { FinanceInvoice, Payment } from "../src/lib/finance/types";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const said = async (work: Promise<unknown>): Promise<string | null> => { try { await work; return null; } catch (e) { return (financeError(e) as Error).message; } };
const today = dayOf(new Date()), D = (n: number) => addDays(today, n), ctx: op.Ctx = { today };

/* ─── 1. Reconnaître et proposer (fonctions pures) ─────────────────────── */

const line = (ht: number, vat_pct = 20) => ({ id: "l", label: "Ligne", qty: 1, unit_price: ht, vat_pct });
const I = (rank: string, client_id: string, ttc: number, over: Partial<FinanceInvoice> = {}): FinanceInvoice => ({ id: `f${rank}`, number: `F-2026-${rank}`, type: "facture", client_id, status: "envoyee", issue_date: D(-20), due_date: D(10), lines: [line(ttc, 0)], notes: null, paid_at: null, created_by: null, created_at: `${D(-20)}T09:00:00Z`, updated_at: `${D(-20)}T09:00:00Z`, prospect_id: null, origin_id: null, ...over });
const P = (id: string, invoice_id: string, amount: number, day: number, method: Payment["method"] = "virement"): Payment => ({ id, invoice_id, amount, paid_on: D(day), method, reference: null, note: null, created_by: null, created_at: `${D(day)}T10:00:00Z` });
const M = (over: Partial<Movement> = {}): Movement => toMovement({ id: "m", provider: "airwallex", external_id: "x", status: "recu", amount: 1200, currency: "EUR", received_on: today, payer: null, reference: null, reason: null, decided_at: null, hands_off: false, own: false, ...over }, over.matches ?? []);
const names: Record<string, string> = { a: "Atelier Lune", b: "Brume", c: "Cap Vert Formation" };
const input = (movements: Movement[], invoices: FinanceInvoice[], payments: Payment[] = []): MatchInput => ({ bank: { state: null, balances: [], movements }, ledger: buildLedger(invoices, payments, today), today, owners: ["Agence Exemple", "Jeanne Exemple"], clientName: (id) => names[id] ?? null, legalName: (id) => (id === "b" ? "Holding Marée SAS" : null) });
const kind = (m: Movement, invoices: FinanceInvoice[], payments: Payment[] = []) => { const s = suggest(m, input([m], invoices, payments)); return `${s.kind}${"invoice_id" in s ? `:${s.invoice_id}:${s.amount}` : "invoice_ids" in s ? `:${s.invoice_ids.join("+")}` : ""}`; };

function pure() {
  const books = [I("0001", "a", 1200), I("0010", "a", 800), I("0012", "b", 1200), I("0013", "c", 500)];
  const sure = (ref: string) => { const r = cited(ref, buildLedger([...books, I("0011", "a", 99, { type: "devis", number: "D-2026-0011" }), I("0009", "a", 99, { type: "avoir", number: "A-2026-0009" })], [], today)); return `${r.sure ? "sûr" : "pas sûr"} ${r.views.map((v) => v.invoice.number.slice(-4)).join("+")}`.trim(); };
  for (const ref of ["F-2026-0012", "f 2026 0012", "F20260012", "FACT.F-2026-0012", "FACTURE N° F-2026-0012", "Règlement facture 2026-0012", "FACTUREF20260012", "VIR INST F/2026/0012 MERCI", "f–2026–0012", "F-2026-0012 du 25/12/2026", "F-2026-0012 / F 2026 0012", "Paiement décembre 2026 F-2026-0012", "F.2026.0012, 1200 EUR", "REF F2026-0012", "F-2026-0012 20261225"]) eq(`« ${ref} » : F-2026-0012, sans doute possible`, sure(ref), "sûr 0012");
  for (const [ref, want] of [
    ["F-2026-00012", "pas sûr"], ["F-2026-00120", "pas sûr"], ["F-2026-0012 F-2026-0013", "pas sûr 0012+0013"], ["F-2026-0012 et D-2026-0011", "pas sûr 0012"], ["F-2026-0012 A-2026-0009", "pas sûr 0012"], ["D-2026-0011", "pas sûr"], ["A 2026 0009", "pas sûr"],
    ["F-2026-0012 F-2026-0099", "pas sûr 0012"], ["XF-2026-0012", "pas sûr 0012"], ["REF-2026-0012", "pas sûr 0012"], ["12F20260012", "pas sûr 0012"], ["F-2026-0012-3", "pas sûr 0012"], ["F-2026-0012B", "pas sûr 0012"], ["2026-0012", "pas sûr 0012"], ["F-2026-12", "pas sûr 0012"], ["F-2025-0012", "pas sûr"], ["F-2026-001 2", "pas sûr"], ["F-2026-1", "pas sûr 0001"], ["25/12/2026 1200", "pas sûr"], ["Facture 2026-12-25", "pas sûr"], ["F-2026-0012 et 0013", "pas sûr 0012+0013"], ["F-2026-0012 + 13", "pas sûr 0012+0013"], ["Factures F-2026-0012,0013", "pas sûr 0012+0013"], ["F-2026-0012 0013", "pas sûr 0012+0013"], ["F-2026-0012 à 0013", "pas sûr 0012+0013"], ["F-2026-0012, 13 et 1", "pas sûr 0012+0013+0001"], ["F-2026-0012 et 0099", "pas sûr 0012"], ["F-2026-0012 (2/3)", "sûr 0012"], ["F-2026-0012 1200,00 EUR", "sûr 0012"], ["F-2026-0012 13/12/2026", "sûr 0012"], ["", "pas sûr"], ["F-2026-0001", "sûr 0001"], ["F-2026-0010", "sûr 0010"],
  ] as const) eq(`« ${ref} »`, sure(ref), want);
  eq("numéro d'une autre forme", [cited("reglement 2025/ab 104", buildLedger([I("x", "a", 10, { number: "2025-AB-104" })], [], today)).sure, cited("2025-AB-1045", buildLedger([I("x", "a", 10, { number: "2025-AB-104" })], [], today)).views.length], [true, 0]);
  eq("brouillon : son numéro provisoire ne compte pas", cited("Brouillon-2026 0012", buildLedger([I("0012", "a", 10, { status: "brouillon", number: "Brouillon-20260012" })], [], today)).views.length, 0);

  eq("mêmes noms", [sameName("ATELIER LUNE SAS", "Atelier Lune"), sameName("M DUPONT JEAN", "Jean Dupont"), sameName("NOVA SKIN", "NovaSkin"), sameName("LUNE", "Atelier Lune"), sameName("FORMATION", "Cap Vert Formation"), sameName("Brume Conseil", "Brume"), sameName(null, "Brume"), sameName("SAS", "SARL")], [true, true, true, false, false, true, false, false]);

  const exact = { reference: "Facture F-2026-0012" };
  eq("certain : numéro et montant exacts", kind(M(exact), books), "certain:f0012:1200");
  eq("déjà touché, tiré par l'agence, ou versé par elle : plus certain", [kind(M({ ...exact, hands_off: true }), books), kind(M({ ...exact, own: true }), books), kind(M({ ...exact, payer: "Mme Jeanne Exemple" }), books), kind(M({ ...exact, amount: 1300, matches: [{ payment_id: "p", invoice_id: "f0013", amount: 100, auto: false, linked: false }] }), books)], Array(4).fill("probable:f0012:1200"));
  eq("acompte : le montant du virement", kind(M({ ...exact, amount: 400 }), books), "probable:f0012:400");
  eq("trop reçu : jamais plus que le dû", kind(M({ ...exact, amount: 1500 }), books), "probable:f0012:1200");
  eq("facture déjà en partie payée : le reste dû", kind(M({ ...exact, amount: 700 }), books, [P("p", "f0012", 500, -30)]), "certain:f0012:700");
  eq("un avoir baisse le reste dû", kind(M({ ...exact, amount: 1000 }), [...books, I("0002", "b", 200, { type: "avoir", number: "A-2026-0002", origin_id: "f0012", issue_date: D(-2) })]), "certain:f0012:1000");
  eq("citée mais annulée ou soldée : pas proposée pour son numéro", [kind(M(exact), [I("0012", "b", 1200, { status: "annulee" })]), kind(M({ ...exact, amount: 77 }), [I("0012", "b", 1200)], [P("p", "f0012", 1200, -40)])], ["aucune", "trop_percu:f0012:77"]);
  eq("marquée payée à la main : le virement l'explique", kind(M(exact), [I("0012", "b", 1200, { status: "payee", paid_at: `${D(-1)}T10:00:00Z` })]), "probable:f0012:1200");
  eq("déjà saisi à la main : passe avant tout le reste", [kind(M(), books, [P("p", "f0010", 1200, -9)]), kind(M(exact), [I("0012", "b", 2400)], [P("p", "f0012", 1200, -3)])], ["deja_saisi:f0010:1200", "deja_saisi:f0012:1200"]);
  eq("trop loin, en espèces, ou d'un autre client : pas le même argent", [kind(M(exact), books, [P("p", "f0013", 1200, -3)]), kind(M(), [books[2]], [P("p", "f0012", 0.01, -3)]).split(":")[0], kind(M(), [I("0012", "b", 2400)], [P("p", "f0012", 1200, -11)]).split(":")[0], kind(M(), [I("0012", "b", 2400)], [P("p", "f0012", 1200, -1, "especes")]).split(":")[0]], ["certain:f0012:1200", "choix", "probable", "probable"]);
  const linked = M({ id: "m0", matches: [{ payment_id: "p", invoice_id: "f0012", amount: 1200, auto: false, linked: false }] }), other = M({ reference: "F-2026-0012" });
  eq("paiement déjà relié à un autre virement : pas proposé", suggest(other, input([linked, other], [I("0012", "b", 2400)], [P("p", "f0012", 1200, -3)])).kind, "certain");
  eq("montant : une seule facture, ou plusieurs", [kind(M({ amount: 500 }), books), kind(M(), books)], ["probable:f0013:500", "choix:f0001+f0012"]);
  eq("payeur reconnu : sa seule facture, celle du bon montant, sa raison sociale", [kind(M({ payer: "CAP VERT FORMATION SARL", amount: 300 }), books), kind(M({ payer: "Atelier Lune" }), books), kind(M({ payer: "HOLDING MAREE", amount: 50 }), books)], ["probable:f0013:300", "probable:f0001:1200", "probable:f0012:50"]);
  eq("deux factures du même client font le montant", [kind(M({ amount: 2000 }), books), kind(M({ payer: "Atelier Lune", amount: 2000 }), books), kind(M({ amount: 1700 }), books), kind(M({ payer: "Atelier Lune", amount: 60 }), books)], ["choix:f0001+f0010", "choix:f0001+f0010", "aucune", "choix:f0001+f0010"]);
  const five = Array.from({ length: 8 }, (_, n) => I(`02${n}0`, `z${n}`, 1200, { due_date: D(-n) })), many = suggest(M(), input([], five));
  eq("cinq choix au plus, les plus anciennes d'abord", many.kind === "choix" ? [many.invoice_ids.length, many.invoice_ids[0]] : many, [5, "f0270"]);
  eq("de toi à toi", [kind(M({ payer: "AGENCE EXEMPLE" }), books), kind(M({ own: true }), books)], ["moi", "moi"]);
  eq("un client qui porte le prénom d'un administrateur n'est pas lui", suggest(M({ payer: "JEANNE MARTIN", amount: 500 }), { ...input([], books), owners: ["Jeanne"] }).kind, "probable");
  eq("autre devise, en attente, repris, rien", [kind(M({ currency: "USD" }), books), kind(M({ status: "en_attente", ...exact }), books), kind(M({ status: "annule", ...exact }), books), kind(M({ amount: 33 }), books)], Array(4).fill("aucune"));
  ok("aucune : dit quoi faire", /^Aucune facture de 33\s€\. Crée-la, puis reviens ici\.$/.test((suggest(M({ amount: 33 }), input([], books)) as { why: string }).why));
  // Le même argent saisi à la main longtemps avant le crédit : jamais tout seul, toujours une question.
  const soldée0 = I("0012", "b", 1200), half = [I("0012", "b", 2400)], again = suggest(M(exact), input([], half, [P("p", "f0012", 1200, -14)]));
  eq("acompte saisi il y a 14 jours, même reste dû : rien d'automatique", [certain(input([M(exact)], half, [P("p", "f0012", 1200, -14)])).length, again.kind, again.kind === "deja_saisi" && again.sure], [0, "deja_saisi", false]);
  const card = (over: Partial<Movement>) => { const s = suggest(M(over), input([], [soldée0], [P("p", "f0012", 1200, -3, "carte")])); return s.kind === "deja_saisi" && [s.sure, s.why.replace(/\s/g, " ").split(" est déjà ")[1]]; };
  eq("paiement noté « carte » : le montant seul est une question, le libellé répond", [card({}), card(exact)], [[false, "saisi (carte) sur F-2026-0012. Est-ce ce virement ?"], [true, "saisi (carte) sur F-2026-0012. Relie-le : il ne comptera qu'une fois."]]);
  eq("en espèces ou par chèque, ce n'est pas ce virement", (["especes", "cheque"] as const).map((x) => certain(input([M(exact)], half, [P("p", "f0012", 1200, -14, x)])).length), [1, 1]);
  const held = M({ arrived_on: D(-14) }); eq("gardé 14 jours en contrôle, sans numéro : le paiement saisi le jour de l'arrivée est reconnu", [suggest(held, input([held], half, [P("p", "f0012", 1200, -15)])).kind, suggest(M(), input([], half, [P("p", "f0012", 1200, -15)])).kind], ["deja_saisi", "probable"]);

  // Le libellé ou le payeur dit le contraire : une question, jamais un bouton vert vers la facture d'un autre.
  const lune = I("0020", "a", 1200), soldée = I("0012", "b", 1200), paidBy = M({ id: "m9", matches: [{ payment_id: "p", invoice_id: "f0012", amount: 1200, auto: true, linked: false }] });
  const by = (m: Movement, invoices: FinanceInvoice[], payments: Payment[] = []) => { const s = suggest(m, input([paidBy, m], invoices, payments)); return [s.kind, "invoice_ids" in s ? s.invoice_ids.join("+") : "invoice_id" in s ? s.invoice_id : null, s.why.replace(/\s/g, " ")]; };
  eq("cite une facture déjà payée par un autre virement : trop-perçu, pas la facture d'un autre", [by(M({ ...exact, payer: "BRUME" }), [soldée, lune], [P("p", "f0012", 1200, -30)]), by(M(exact), [soldée], [P("p", "f0012", 1200, -30)])], Array(2).fill(["trop_percu", "f0012", "Le libellé cite F-2026-0012, déjà payée. Si ce client a payé deux fois, c'est un trop-perçu à lui rendre."]));
  eq("le virement vient de payer la facture citée : son reste va sur l'autre, sans parler de trop-perçu", by(M({ ...exact, payer: "BRUME", amount: 1500, matches: [{ payment_id: "p", invoice_id: "f0012", amount: 1200, auto: false, linked: false }] }), [soldée, I("0021", "b", 300)], [P("p", "f0012", 1200, 0)]), ["probable", "f0021", "BRUME doit exactement ce montant sur F-2026-0021."]);
  eq("cite l'ancienne facture, mais en doit une autre du même montant : à vérifier", by(M({ ...exact, payer: "BRUME" }), [soldée, I("0021", "b", 1200)], [P("p", "f0012", 1200, -30)]), ["choix", "f0021", "Le libellé cite F-2026-0012, déjà payée. F-2026-0021 pourrait correspondre : à toi de vérifier."]);
  eq("numéro inconnu, facture annulée, client à jour", [by(M({ reference: "F-2026-0099" }), [lune]), by(M(exact), [I("0012", "b", 1200, { status: "annulee" }), lune]), by(M({ payer: "BRUME SAS" }), [I("0012", "b", 300), lune], [P("q", "f0012", 300, -30)])].map((x) => x.slice(0, 2)), Array(3).fill(["choix", "f0020"]));
  const known = (invoices: FinanceInvoice[]) => suggest(M({ payer: "BRUME" }), { ...input([], invoices), clients: ["a", "b", "c"] });
  eq("client de Studio encore sans facture : la sienne à créer, jamais celle d'un autre", [known([]), known([lune]).kind], [{ kind: "aucune", why: "BRUME n'a aucune facture à payer. Crée la sienne, puis reviens ici.", create: true, client_id: "b" }, "choix"]);
  eq("payeur et montant exacts, numéro mal recopié : proposé, et dit", by(M({ payer: "Atelier Lune", reference: "F-2026-0099" }), [lune]), ["probable", "f0020", "Atelier Lune doit exactement ce montant sur F-2026-0020. Le libellé cite F-2026-0099, un numéro que Finance ne connaît pas."]);
  eq("cite le devis : sa facture", by(M({ reference: "Devis D-2026-0011", amount: 400 }), [I("0011", "b", 1200, { id: "d11", type: "devis", number: "D-2026-0011" }), I("0022", "b", 1200, { origin_id: "d11" }), I("0023", "a", 400)]).slice(0, 2), ["probable", "f0022"]);
  eq("cite un devis pas encore facturé : à facturer", suggest(M({ reference: "D-2026-0011", amount: 360 }), input([], [I("0011", "b", 1200, { type: "devis", number: "D-2026-0011" })])), { kind: "aucune", why: "Le libellé cite le devis D-2026-0011, pas encore facturé. Crée la facture, puis reviens ici.", create: true, client_id: "b" });
  ok("« Facture 2026 1200 EUR » ne cite pas une facture inconnue", !cited("Facture 2026 1200 EUR", buildLedger([lune], [], today)).stray && !cited("Acompte du 1/12 a 2026", buildLedger([lune], [], today)).stray);

  // Ne jamais pousser à facturer deux fois.
  const marked = I("0012", "b", 1200, { status: "payee", paid_at: `${D(-1)}T10:00:00Z` }), nobody = M({ payer: "HOLDING X" });
  eq("marquée payée sans détail : c'est elle, pas une facture à créer", [by(nobody, [marked]), by(M({ payer: "BRUME" }), [marked, I("0013", "b", 500)])], [["probable", "f0012", "F-2026-0012 est déjà marquée payée, sans détail : c'est sans doute ce virement."], ["probable", "f0012", "F-2026-0012, de BRUME, est marquée payée sans détail : ce virement l'explique."]]);
  const advice = (invoices: FinanceInvoice[], payments: Payment[] = []) => { const s = suggest(nobody, input([paidBy, nobody], invoices, payments)); return s.kind === "aucune" ? [!!s.create, s.draft_id ?? null, s.why.replace(/\s/g, " ")] : s; };
  eq("créer la facture : seulement s'il n'y en a aucune", [advice([]), advice([I("0012", "b", 1200, { status: "brouillon" })]), advice([soldée], [P("p", "f0012", 1200, -30)])], [[true, null, "Aucune facture de 1 200 €. Crée-la, puis reviens ici."], [false, "f0012", "Une facture de 1 200 € est encore en brouillon. Émets-la, puis reviens ici."], [false, null, "Aucune facture à payer de 1 200 €. F-2026-0012 fait ce montant, mais elle est déjà payée."]]);
  eq("le virement dépasse ce qui est dû : le reste se dit", by(M({ payer: "BRUME", amount: 5000 }), [I("0012", "b", 200)])[2], "F-2026-0012 est la seule facture à payer de BRUME. Le reste du virement sera encore à rattacher.");
  eq("deux factures citées qui font le montant : un seul appui", [M({ reference: "F-2026-0012 F-2026-0013", amount: 1700 }), M({ reference: "F-2026-0012 F-2026-0013", amount: 900 })].map((m) => { const s = suggest(m, input([], [I("0012", "b", 1200), I("0013", "b", 500)])); return s.kind === "choix" && s.pair; }), [true, false]);

  const twice = [M({ id: "m1", ...exact, received_on: D(-1) }), M({ id: "m2", ...exact })];
  eq("deux virements pour la même facture : le plus ancien seulement", certain(input(twice, books)).map((x) => [x.movement.id, x.invoice_id, x.amount]), [["m1", "f0012", 1200]]);

  const B = (currency: string, day: number, amount: number) => ({ provider: "airwallex" as const, currency, day: D(day), amount, read_at: "" });
  const bank: Bank = { state: { provider: "airwallex", last_sync_at: "2026-12-25T10:00:00Z", last_try_at: "2026-12-25T10:00:00Z", last_error: null, read_from: null, unread: 0 }, balances: [B("EUR", -1, 90), B("EUR", -5, -10), B("USD", -1, 0), B("USD", -5, 40), B("GBP", -2, 7)], movements: [M({ received_on: D(-3), amount: 10.1 }), M({ amount: 0.2 }), M({ currency: "USD" }), M({ reason: "moi" }), M({ status: "en_attente" }), M({ status: "annule", matches: [{ payment_id: "p", invoice_id: "f", amount: 1200, auto: true, linked: false }] })] };
  const s = bankSummary(bank, today)!;
  eq("résumé", [s.label, s.balance, s.others, s.waiting, s.taken], ["Airwallex", { amount: 90, day: D(-1) }, [{ currency: "GBP", amount: 7 }], { count: 2, amount: 10.3, oldest: D(-3) }, 1]);
  const one = (over: Partial<Movement>) => bankSummary({ ...bank, movements: [M(over)] }, today, (m) => looksOwn(m, input([], []))), left = (over: Partial<Movement>) => { const g = transferGroups({ movements: [M(over)] }), b = one(over)!; return [g.taken.length, g.filed.length, b.taken, b.changed, b.foreign, b.own.count, b.waiting.count]; };
  eq("de l'agence à elle-même : rien n'attend de facture", [left({ own: true }), left({ payer: "AGENCE EXEMPLE" }).slice(5)], [[0, 0, 0, 0, 0, 1, 0], [1, 0]]);
  eq("autre devise : à saisir, saisi, puis repris par la banque", [left({ currency: "USD" }), left({ currency: "USD", reason: "saisi" }), left({ currency: "USD", reason: "saisi", status: "annule" })], [[0, 0, 0, 0, 1, 0, 0], [0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0, 0]]);
  eq("montant baissé après rattachement : signalé", left({ amount: 1185, matches: [{ payment_id: "p", invoice_id: "f", amount: 1200, auto: true, linked: false }] }), [1, 0, 0, 1, 0, 0, 0]);
  eq("« Autre raison » ne se lit pas « Saisi en euros »", [reasonLabel(M({ currency: "USD", reason: "autre" })), reasonLabel(M({ currency: "USD", reason: "saisi" }))], ["Autre raison", "Saisi en euros"]);
  eq("solde un jour donné", [balanceOn(bank, today), balanceOn(bank, D(-2)), balanceOn(bank, D(-6))], [90, -10, null]);
  eq("rien de relié : pas de résumé", [bankSummary({ state: null, balances: [], movements: [] }, today), bankSummary({ state: { ...bank.state!, last_try_at: null, last_sync_at: null }, balances: [], movements: [] }, today)], [null, null]);
}

/* ─── 2. Les gestes, sur la démo et sur la base ────────────────────────── */

interface Kit {
  name: string; me: FinanceStore; other: FinanceStore; server: FinanceStore; outsider: FinanceStore;
  /** Une facture émise, sans TVA. */
  bill(amount: number): Promise<{ id: string; number: string }>;
  transfer(over?: Partial<Movement>): Promise<string>;
  status(id: string, status: Movement["status"]): Promise<void>;
}
async function gestures(k: Kit) {
  const t = (name: string) => `[${k.name}] ${name}`, uuid = () => randomUUID();
  const match = (store: FinanceStore, id: string, movement_id: string, invoice_id: string, amount: number, confirm = false) => op.matchTransfer(store, S.parse(S.matchTransferSchema, { id, movement_id, invoice_id, amount, confirm }), ctx);
  const m = async (id: string) => (await k.me.bank())!.movements.find((x) => x.id === id)!, paid = async (invoiceId: string) => (await k.me.payments({ invoiceId })).map((p) => p.amount), state = async (id: string) => (await k.me.invoice(id))!.status;
  const both = async (a: Promise<unknown>, b: Promise<unknown>) => (await Promise.allSettled([a, b])).map((r) => (r.status === "fulfilled" ? "fait" : (financeError(r.reason) as Error).message));

  // Un virement paie une facture, une seule fois.
  const f1 = await k.bill(1200), m1 = await k.transfer({ reference: "Merci" }), id1 = uuid();
  const [first, again] = await Promise.all([match(k.me, id1, m1, f1.id, 1200), match(k.me, id1, m1, f1.id, 1200)]);
  eq(t("double clic : un seul paiement"), [first.done, again.done, await paid(f1.id), await state(f1.id)], [true, true, [1200], "payee"]);
  const p1 = (await k.me.payments({ invoiceId: f1.id }))[0];
  eq(t("le paiement dit d'où il vient, sans recopier ce que le payeur a écrit"), [p1.id, p1.method, p1.reference, p1.note, p1.paid_on, (await m(m1)).left, (await m(m1)).matches[0]?.auto], [id1, "virement", null, "Virement reçu sur Airwallex", today, 0, false]);
  eq(t("même identifiant pour autre chose : refusé"), await said(match(k.me, id1, await k.transfer(), f1.id, 1200)), "Ce formulaire a déjà servi pour autre chose : recharge la page avant de recommencer.");

  // Deux onglets, puis deux personnes.
  const f2 = await k.bill(5000), m2 = await k.transfer({ amount: 700 });
  eq(t("deux onglets, un virement : un seul passe"), (await both(match(k.me, uuid(), m2, f2.id, 700), match(k.other, uuid(), m2, f2.id, 700))).filter((x) => x === "fait").length, 1);
  eq(t("… et la facture ne compte qu'un paiement"), await paid(f2.id), [700]);
  const f3 = await k.bill(900), [m3, m4] = [await k.transfer({ amount: 900 }), await k.transfer({ amount: 900 })];
  const race = await both(match(k.me, uuid(), m3, f3.id, 900), match(k.other, uuid(), m4, f3.id, 900));
  eq(t("deux personnes, deux virements, une facture : payée une fois"), [race.filter((x) => x === "fait").length >= 1, await paid(f3.id)], [true, [900]]);

  // Trop-perçu, acompte, reste.
  const free = (await m(m3)).left ? m3 : m4, ask = await match(k.me, uuid(), free, f3.id, 900);
  ok(t("facture soldée : on demande avant"), !ask.done && /déjà soldée/.test(ask.confirm[0]), ask);
  const over = await match(k.me, uuid(), free, f3.id, 900, true); eq(t("trop-perçu confirmé"), over.done && [over.state, over.refund], ["payee", 900]);
  const f4 = await k.bill(300), f5 = await k.bill(1000), m5 = await k.transfer({ amount: 800 });
  await match(k.me, uuid(), m5, f4.id, 300); const part = await match(k.me, uuid(), m5, f5.id, 500);
  eq(t("un virement, deux factures : le solde de l'une, un acompte sur l'autre"), [part.done && part.state, part.done && part.due, (await m(m5)).left], ["partielle", 500, 0]);
  eq(t("jamais plus que le virement"), await said(match(k.me, uuid(), m5, f5.id, 0.01)), FINANCE_ERRORS.movement_amount);

  // Déjà saisi à la main : relier, sans compter deux fois.
  const f6 = await k.bill(2000), byHand = uuid(), m6 = await k.transfer({ amount: 1000 });
  await op.addPayment(k.me, S.parse(S.paymentSchema, { id: byHand, invoice_id: f6.id, amount: 1000, paid_on: D(-4), method: "virement" }), ctx);
  const twin = await match(k.me, uuid(), m6, f6.id, 1000); ok(t("même montant déjà saisi : on demande"), !twin.done && /déjà saisi à la main/.test(twin.confirm[0]), twin);
  await op.linkTransfer(k.me, { movement_id: m6, payment_id: byHand }); await op.linkTransfer(k.me, { movement_id: m6, payment_id: byHand });
  eq(t("relié : un seul paiement, à sa date"), [(await k.me.payments({ invoiceId: f6.id })).map((p) => [p.amount, p.paid_on]), (await m(m6)).left], [[[1000, D(-4)]], 0]);
  eq(t("un paiement ne vient que d'un virement"), await said(op.linkTransfer(k.me, { movement_id: await k.transfer({ amount: 1000 }), payment_id: byHand })), FINANCE_ERRORS.payment_already_matched);

  // Défaire ce lien garde le paiement saisi à la main ; défaire un paiement né d'un virement le retire.
  eq(t("défaire un lien : le paiement d'origine reste, le virement est libre"), [(await op.undoMatch(k.me, { payment_id: byHand }, ctx)).kept, (await k.me.payment(byHand))?.amount, (await k.me.payment(byHand))?.paid_on, (await m(m6)).left, (await m(m6)).hands_off, await state(f6.id)], [true, 1000, D(-4), 1000, true, "envoyee"]);
  eq(t("défaire deux fois, ou séparer un paiement né d'un virement"), [(await op.undoMatch(k.me, { payment_id: byHand }, ctx)).kept, await said(k.me.unlinkMovement(id1))], [false, FINANCE_ERRORS.payment_from_bank]);
  await op.linkTransfer(k.me, { movement_id: m6, payment_id: byHand });

  // La même somme saisie à la main après le virement, à un jour d'écart : une question, dans ce sens aussi.
  const f7 = await k.bill(2400), m8 = await k.transfer({ received_on: D(-1) }), type = (confirm: boolean, paid_on = today) => op.addPayment(k.me, S.parse(S.paymentSchema, { id: uuid(), invoice_id: f7.id, amount: 1200, paid_on, method: "virement", confirm }), ctx);
  await match(k.me, uuid(), m8, f7.id, 1200); const late = await type(false);
  ok(t("virement rattaché hier, même somme saisie aujourd'hui : on demande"), !late.done && /Un virement de 1.200,00\s€ du .* paie déjà cette facture/.test(late.confirm[0]), late);
  eq(t("… rien n'est écrit ; trois semaines plus tôt, c'est un autre versement"), [await paid(f7.id), (await type(false, D(-22))).done, await paid(f7.id)], [[1200], true, [1200, 1200]]);

  // Le montant d'un virement ne se réécrit pas ; défaire le libère.
  const edit = (v: object) => op.updatePayment(k.me, S.parse(S.updatePaymentSchema, { id: id1, seen: { amount: 1200, paid_on: today }, ...v }), ctx);
  eq(t("montant gardé, note modifiable"), [await said(edit({ amount: 1100 })), await said(edit({ note: "relu", amount: 1200 }))], [FINANCE_ERRORS.payment_from_bank, null]);
  eq(t("défaire un paiement né du virement : il est retiré"), (await op.undoMatch(k.me, { payment_id: id1 }, ctx)).kept, false); const freed = await m(m1);
  eq(t("défaire : facture rouverte, virement libre, plus rien d'automatique"), [await state(f1.id), freed.left, freed.matches.length, freed.hands_off], ["envoyee", 1200, 0, true]);

  // « Ce n'est pas un revenu ».
  const m7 = await k.transfer({ amount: 50 }); await op.setNotIncome(k.me, { movement_id: m7, reason: "moi" });
  eq(t("pas un revenu : ne paie plus rien"), [(await m(m7)).reason, (await m(m7)).left, await said(match(k.me, uuid(), m7, f5.id, 50))], ["moi", 0, FINANCE_ERRORS.movement_not_income]);
  await op.setNotIncome(k.me, { movement_id: m7, reason: null });
  eq(t("revenir dessus ; déjà rattaché : refusé"), [(await m(m7)).left, (await m(m7)).hands_off, await said(op.setNotIncome(k.me, { movement_id: m5, reason: "autre" }))], [50, true, FINANCE_ERRORS.movement_matched]);
  eq(t("en attente, autre devise, facture inconnue"), [await said(match(k.me, uuid(), await k.transfer({ status: "en_attente" }), f5.id, 10)), await said(match(k.me, uuid(), await k.transfer({ currency: "USD" }), f5.id, 10)), await said(match(k.me, uuid(), m7, uuid(), 10))], [FINANCE_ERRORS.movement_not_received, FINANCE_ERRORS.movement_currency, FINANCE_ERRORS.invoice_not_found]);

  const usd = await k.transfer({ currency: "USD" }); await op.setNotIncome(k.me, { movement_id: usd, reason: "saisi" });
  eq(t("« saisi en euros » : seulement une autre devise"), [(await m(usd)).reason, await said(op.setNotIncome(k.me, { movement_id: m7, reason: "saisi" }))], ["saisi", "Ce virement est déjà en euros : rattache-le à sa facture."]);

  // La règle automatique.
  const f20 = await k.bill(2400), byCard = uuid(), slow = await k.transfer({ reference: `Acompte ${f20.number}` });
  await op.addPayment(k.me, S.parse(S.paymentSchema, { id: byCard, invoice_id: f20.id, amount: 1200, paid_on: D(-14), method: "virement" }), ctx);
  eq(t("acompte déjà saisi 14 jours avant : la règle ne le paie pas une seconde fois"), [await op.matchCertain(k.server, ctx), await paid(f20.id), (await m(slow)).matches.length], [0, [1200], 0]);
  const f8 = await k.bill(640), f9 = await k.bill(641), auto = await k.transfer({ amount: 640, reference: `FACT ${f8.number.replaceAll("-", " ")}` }), second = await k.transfer({ amount: 640, reference: f8.number });
  const vague = await k.transfer({ amount: 641, reference: `${f9.number} ${f8.number}` }), mine = await k.transfer({ amount: 641, reference: f9.number, own: true });
  eq(t("une personne ne se sert pas de la règle automatique"), await said(k.me.matchMovement({ movement_id: auto, invoice_id: f8.id, amount: 640, payment_id: uuid(), auto: true })), FINANCE_ERRORS.forbidden_module);
  const told: string[] = [], tell: op.Ctx = { today, journal: async (what, i) => { told.push(`${what} ${i.number}`); } };
  const sums = await Promise.all([op.matchCertain(k.server, tell), op.matchCertain(k.server, tell)]);
  const got = await Promise.all([auto, second, vague, mine].map(m));
  eq(t("rattaché tout seul, une seule fois, même lancé deux fois"), [await paid(f8.id), await state(f8.id), got.reduce((a, x) => a + x.matches.length, 0), got.flatMap((x) => x.matches)[0]?.auto], [[640], "payee", 1, true]);
  ok(t("le journal le dit"), sums[0] + sums[1] >= 1 && told.includes(`invoice.paid ${f8.number}`), [sums, told]);
  eq(t("sans personne derrière"), (await k.me.payments({ invoiceId: f8.id }))[0].created_by, null);
  eq(t("libellé douteux, ou virement de l'agence : rien"), await paid(f9.id), []);
  const did = got.flatMap((x) => x.matches)[0].payment_id, from = got.find((x) => x.matches.length)!.id;
  await op.removePayment(k.me, { id: did }, ctx); await k.status(from === auto ? second : auto, "annule");
  eq(t("défait à la main : la règle n'y revient pas"), [await op.matchCertain(k.server, ctx), await paid(f8.id), (await m(from)).hands_off], [0, [], true]);

  // Repris par la banque après avoir payé une facture.
  const f10 = await k.bill(77), m10 = await k.transfer({ amount: 77 }); await match(k.me, uuid(), m10, f10.id, 77); await k.status(m10, "annule");
  const bank = (await k.me.bank())!; eq(t("repris par la banque : signalé, le paiement est toujours là"), [bankSummary({ ...bank, movements: bank.movements.filter((x) => x.id === m10) }, today)?.taken, await paid(f10.id)], [1, [77]]);
  eq(t("un compte sans Finance ne lit rien et ne fait rien"), [await k.outsider.bank(), await said(match(k.outsider, uuid(), m1, f1.id, 1))], [null, FINANCE_ERRORS.forbidden_module]);
}

async function demo() {
  resetDemoDb(); const me = new DemoFinance(demoSession("agency")!), rows = (await me.bank(), (globalThis as unknown as { __iconflowFinanceDemo: { bank: DemoBank } }).__iconflowFinanceDemo.bank);
  // Ce que la démo montre, avant d'y toucher.
  const [bank, invoices, payments, clients, { issuer }] = await Promise.all([me.bank(), me.invoices(), me.payments(), me.clients(), me.settings()]), ledger = buildLedger(invoices, payments, today);
  const shown = bank!.movements.filter((m) => isWaiting(m) || m.currency !== "EUR" || m.status === "en_attente").map((m) => suggest(m, { bank: bank!, ledger, today, owners: [issuer.legal_name], clientName: (id) => clients.find((c) => c.id === id)?.name ?? null }).kind).sort();
  eq("démo : un virement de chaque sorte", shown, ["aucune", "aucune", "aucune", "choix", "deja_saisi", "moi", "probable"]);
  ok("démo : un virement rattaché tout seul, un solde sur six mois", bank!.movements.some((m) => m.matches.some((x) => x.auto)) && bank!.balances.filter((b) => b.currency === "EUR").length === 181 && bank!.balances.every((b) => b.amount > 0), bank!.balances.filter((b) => b.amount <= 0));
  ok("démo : chaque rattachement a son paiement, jamais plus que le virement", bank!.movements.every((m) => m.matches.every((x) => payments.some((p) => p.id === x.payment_id && p.invoice_id === x.invoice_id)) && m.matches.reduce((a, x) => a + cents(x.amount), 0) <= cents(m.amount)));
  const accountant = (...permissions: string[]): FinanceStore => { const s = demoSession("finance")!; return new DemoFinance({ ...s, profile: { ...s.profile, permissions } } as Session); };
  eq("démo : page Factures seule, les virements sans le solde ; page Dépenses seule, rien", [(await accountant("finance_factures").bank())?.balances.length, (await accountant("finance_factures").bank())?.state, (await accountant("finance_depenses").bank())], [0, null, null]);
  eq("démo : un tableau de bord seul lit, sans rattacher", [!!(await accountant("finance_accueil").bank())?.balances.length, await said(op.setNotIncome(accountant("finance_accueil"), { movement_id: "fv-5", reason: "autre" }))], [true, FINANCE_ERRORS.forbidden_module]);
  let n = 100;
  await gestures({
    name: "démo", me, other: new DemoFinance(demoSession("finance")!), server: new DemoFinance(SERVER), outsider: new DemoFinance(demoSession("marketing:closer")!),
    async bill(amount) { const i = await me.createInvoice({ type: "facture", client_id: DEMO_IDS.vexa, issue_date: today, due_date: today, lines: [line(amount, 0)] }); const out = await me.updateInvoice(i.id, { status: "envoyee" }); return { id: out.id, number: out.number }; },
    async transfer(over = {}) { const id = `fv-${++n}`; rows.movements.push({ id, provider: "airwallex", external_id: id, status: "recu", amount: 1200, currency: "EUR", received_on: today, payer: null, reference: null, own: false, reason: null, decided_at: null, hands_off: false, ...over }); return id; },
    async status(id, status) { rows.movements.find((m) => m.id === id)!.status = status; },
  });
  const t = demoFinanceTables(); t.payments.splice(0, t.payments.length);
  ok("démo : un client supprimé libère ses virements", (await me.bank())!.movements.every((m) => !m.matches.length));
}

/* ─── 3. Un faux Airwallex ─────────────────────────────────────────────── */

const DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "+0000");
/** Mêmes chemins, mêmes refus que le vrai : 31 jours au plus, pages à partir de 0, jeton de 30 minutes. `next` : ce qu'il répondra d'abord. */
async function fakeAirwallex() {
  const f = {
    items: [] as Record<string, unknown>[], balances: [] as Record<string, unknown>[], key: "clé-d-essai", valid: new Set<string>(), life: 30 * 60_000, scopes: new Set(["balances", "deposits"]), cap: 100,
    next: [] as (number | "coupe" | "illisible" | "énorme" | "ailleurs")[], calls: [] as string[], windows: [] as number[], headers: [] as Record<string, unknown>[], slow: 0, sent: 0, url: "", close: () => undefined as void,
  };
  let tokens = 0;
  const server = createServer((req, res) => void (async () => {
    const u = new URL(req.url!, "http://x"), send = (status: number, body: unknown, more: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", ...more }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
    f.calls.push(`${req.method} ${u.pathname}`); f.headers.push(req.headers); if (f.slow) await new Promise((r) => setTimeout(r, f.slow));
    const first = f.next.shift();
    if (first === "coupe") { res.writeHead(200, { "content-type": "application/json", "content-length": "500" }); res.write('{"items":[{"id":'); return void setTimeout(() => res.destroy(), 20); }
    if (first === "illisible") return send(200, '{"items":[{"id":"');
    if (first === "ailleurs") return send(302, "", { location: "http://127.0.0.1:9/vol" });
    if (first === "énorme") { const block = Buffer.alloc(1 << 20, "a"); f.sent = 0; res.writeHead(200, { "content-type": "application/json" }); const go = (): void => { while (f.sent < 200 && !res.destroyed) { f.sent++; if (!res.write(block)) return void res.once("drain", go); } res.end(); }; return go(); }
    if (first) return send(first, { code: first === 401 ? "unauthorized" : "erreur", message: "secret-interne" }, first === 429 ? { "retry-after": "1" } : {});
    if (req.method === "POST" && u.pathname === "/api/v1/authentication/login") {
      if (req.headers["x-api-key"] !== encodeURI(f.key) || !req.headers["x-client-id"]) return send(401, { code: "credentials_invalid", message: "secret-interne" });
      const token = `jeton-${++tokens}`; f.valid.add(token); return send(201, { token, expires_at: iso(Date.now() + f.life) });
    }
    if (req.method !== "GET") return send(405, {});
    if (!f.valid.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return send(401, { code: "unauthorized" });
    if (u.pathname === "/api/v1/balances/current") return f.scopes.has("balances") ? send(200, f.balances) : send(403, { code: "forbidden" });
    if (u.pathname !== "/api/v1/deposits") return send(404, {});
    if (!f.scopes.has("deposits")) return send(403, { code: "forbidden" });
    const from = Date.parse(u.searchParams.get("from_created_at")!), to = Date.parse(u.searchParams.get("to_created_at")!), page = Number(u.searchParams.get("page_num")), size = Math.min(f.cap, Number(u.searchParams.get("page_size")));
    f.windows.push((to - from) / DAY);
    if (!(to - from <= 31 * DAY)) return send(400, { code: "time_range_exceed" });
    const list = f.items.filter((i) => { const at = Date.parse(String(i.created_at).replace(/(\d{2})(\d{2})$/, "$1:$2")); return !Number.isFinite(at) || (at >= from && at <= to); });
    send(200, { has_more: list.length > (page + 1) * size, items: list.slice(page * size, (page + 1) * size) });
  })().catch(() => res.destroy()));
  await new Promise<void>((done) => server.listen(Number(process.env.FAKE_AIRWALLEX_PORT ?? 0), "127.0.0.1", done));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; f.close = () => { server.closeAllConnections(); server.close(); };
  return f;
}
type Fake = Awaited<ReturnType<typeof fakeAirwallex>>;
const deposit = (id: string, days: number, over: Record<string, unknown> = {}) => ({ id, type: "BANK_TRANSFER", status: "SETTLED", created_at: iso(Date.now() + days * DAY - 3_600_000), currency: "EUR", amount: 100, payer: { name: "Client Exemple", bank_account: { name: "Compte Exemple", iban: "FR7630006000011234567890189" } }, reference: "Merci", ...over });
const forget = () => { delete (globalThis as Record<string, unknown>).__iconflowAirwallex; };
/** « server-only » ne se charge que dans Next : ici, c'est un module vide. */
async function serverModules() {
  const at = require.resolve("server-only"); require.cache[at] ??= { id: at, filename: at, loaded: true, exports: {}, children: [], paths: [] } as unknown as NodeJS.Module;
  return { air: await import("../src/lib/finance/airwallex"), bank: await import("../src/lib/finance/bank-server"), store: await import("../src/lib/finance/supabase-store") };
}

async function reading(f: Fake, air: Awaited<ReturnType<typeof serverModules>>["air"]) {
  const soon = () => Date.now() + 20_000, logins = () => f.calls.filter((c) => c.startsWith("POST")).length, message = async (work: Promise<unknown>) => { try { await work; return "aucune erreur"; } catch (e) { return (e as Error).message; } };
  eq("dates d'Airwallex", ["2026-12-25T10:00:00+0800", "2026-12-25T10:00:00+0000", "2026-12-25T10:00:00.123Z", "2026-12-25T02:00:00-05:00", "2026-12-25", "2026-12-25 10:00", "2026-13-25T10:00:00Z", "hier", null, 12].map((d) => { const ms = air.instant(d); return ms === null ? null : new Date(ms).toISOString().slice(0, 16); }), ["2026-12-25T02:00", "2026-12-25T10:00", "2026-12-25T10:00", "2026-12-25T07:00", "2026-12-25T00:00", "2026-12-25T10:00", null, null, null, null]);
  const read = (over: Record<string, unknown>) => air.toDeposit({ ...deposit("d", 0), created_at: "2026-01-10T12:00:00+0000", ...over }, "2026-06-01");
  eq("jour de Paris du crédit, sinon de l'arrivée, jamais à venir", [read({ settled_at: "2026-01-11T07:30:00+0800" })?.received_on, read({ settled_at: "2026-01-12T07:30:00+0800" })?.received_on, read({})?.received_on, read({ settled_at: "illisible" })?.received_on, read({ settled_at: "2026-07-01T00:00:00Z" })?.received_on], ["2026-01-11", "2026-01-12", "2026-01-10", "2026-01-10", "2026-01-10"]);
  eq("statuts", ["PENDING", "SETTLED", "REJECTED", "REVERSED", "NOUVEAU"].map((status) => read({ status })?.status), ["en_attente", "recu", "annule", "annule", "en_attente"]);
  eq("lignes illisibles : laissées de côté", [{ amount: 0 }, { amount: -5 }, { amount: "x" }, { currency: "euros" }, { currency: null }, { created_at: "?" }, { id: "" }, { status: null }].map((o) => read(o)), Array(8).fill(null));
  eq("montant au centime, payeur, compte à soi", [read({ amount: "1200.005" })?.amount, read({ payer: { bank_account: { name: "Titulaire" } } })?.payer, read({ payer: { digital_wallet: { account_name: "Portefeuille" } } })?.payer, read({ payer: undefined })?.payer, read({ type: "DIRECT_DEBIT" })?.own], [1200.01, "Titulaire", "Portefeuille", null, true]);
  eq("aucun IBAN gardé, aucun numéro de facture abîmé", [read({ reference: "VIR FR76 3000 6000 0112 3456 7890 189 F-2026-0012" })?.reference, read({ reference: "/FR7630006000011234567890189/x" })?.reference, read({ reference: "FA20260012 1200 EUR 25 12 2026" })?.reference, JSON.stringify(read({})).includes("FR76")], ["VIR [compte] F-2026-0012", "/[compte]/x", "FA20260012 1200 EUR 25 12 2026", false]);

  const iban = "FR7630006000011234567890189", dotted = iban.match(/.{1,4}/g)!;
  eq("un IBAN collé à un mot, ou coupé par des tirets, des points, des barres : jamais gardé", [`IBAN${iban}`, dotted.join("-"), dotted.join("."), dotted.join(" / "), `compte_${iban}`, `x ${iban.toLowerCase()} F-2026-0012`, `DE89370400440532013000 et ${iban}`].map((reference) => read({ reference })?.reference), ["IBAN[compte]", "[compte]", "[compte]", "[compte]", "compte_[compte]", "x [compte] F-2026-0012", "[compte] et [compte]"]);
  eq("… ni dans un nom ; un IBAN faux reste un texte", [read({ payer: { name: `DUPONT${iban}` } })?.payer, read({ reference: `${iban.slice(0, -1)}0` })?.reference], ["DUPONT[compte]", `${iban.slice(0, -1)}0`]);
  eq("jamais un demi-caractère", [read({ payer: { name: `${"x".repeat(159)}😀 fin` } })?.payer, read({ reference: "Merci \ud83d" })?.reference, read({ reference: "Merci 😀" })?.reference], [`${"x".repeat(159)}😀`, "Merci", "Merci 😀"]);
  eq("jour d'arrivée gardé à part du crédit", [read({ settled_at: "2026-01-24T09:00:00Z" })?.received_on, read({ settled_at: "2026-01-24T09:00:00Z" })?.arrived_on], ["2026-01-24", "2026-01-10"]);

  const base = (raw: string, production: boolean) => { try { return air.airwallexBase(raw, production); } catch { return "refusée"; } };
  eq("la clé ne part que chez Airwallex", [base("", true), base("https://api.sandbox.airwallex.com", true), base("https://api.sandbox.airwallex.com/", true), base("http://127.0.0.1:3401", false), base("http://127.0.0.1:3401", true), base("http://api.airwallex.com", true), base("https://airwallex.com.exemple.invalid", true), base("https://exemple.invalid/airwallex.com", false), base("https://x@api.airwallex.com", true), base("https://fauxairwallex.com", true), base("https://api.airwallex.com:8443", true), base("n'importe quoi", false)], ["https://api.airwallex.com", "https://api.sandbox.airwallex.com", "https://api.sandbox.airwallex.com", "http://127.0.0.1:3401", ...Array(8).fill("refusée")]);

  f.balances = [{ currency: "EUR", available_amount: 0, total_amount: 0 }, { currency: "USD", available_amount: 12.5 }, { currency: "GBP", available_amount: 0 }, { currency: "CHF", available_amount: -3 }];
  const [a, b] = await Promise.all([air.readBalances(soon()), air.readBalances(soon())]);
  eq("soldes : les devises non nulles, l'euro toujours", a, [{ currency: "EUR", amount: 0 }, { currency: "USD", amount: 12.5 }, { currency: "CHF", amount: -3 }]); eq("deux lectures ensemble : un seul jeton", [logins(), b.length], [1, 3]);
  f.balances = []; eq("aucun solde : zéro euro", await air.readBalances(soon()), [{ currency: "EUR", amount: 0 }]); eq("jeton réutilisé", logins(), 1);
  f.balances = [{ currency: "EUR", available_amount: 10 }, { currency: "EUR", available_amount: 5.5 }, { currency: "IDR", available_amount: 2e12 }]; eq("une devise en double s'additionne, un montant démesuré est laissé", await air.readBalances(soon()), [{ currency: "EUR", amount: 15.5 }]); f.balances = [];
  f.items = Array.from({ length: 5 }, (_, n) => deposit(`p${n}`, -n)).concat([deposit("p0", 0), { ...deposit("nul", -1), amount: 0 }] as never[]); f.cap = 2;
  const all = await air.readDeposits(Date.now() - 30 * DAY, Date.now(), today, soon()); f.cap = 100;
  eq("toutes les pages, chaque virement une fois, ligne nulle comptée à part", [all.rows.map((r) => r.external_id).sort().join(), all.skipped], ["p0,p1,p2,p3,p4", ["nul"]]);
  f.valid.clear(); eq("jeton périmé avant l'heure : un nouveau, sans erreur", [(await air.readBalances(soon())).length, logins()], [1, 2]);
  forget(); f.life = 30_000; await air.readBalances(soon()); await air.readBalances(soon()); f.life = 30 * 60_000; eq("jeton presque fini : redemandé", logins(), 4);
  forget(); f.next = [500]; eq("500 puis tout va bien", (await air.readBalances(soon())).length, 1);
  f.next = [429]; const slow = Date.now(); eq("429 : attend, puis réussit", [(await air.readBalances(soon())).length, Date.now() - slow >= 900], [1, true]);
  f.next = ["coupe"]; eq("réponse coupée : second essai", (await air.readBalances(soon())).length, 1);
  f.next = ["illisible", "illisible"]; ok("réponse illisible", /illisible/.test(await message(air.readBalances(soon()))));
  f.next = [503, 503]; ok("panne", /ne répond pas/.test(await message(air.readBalances(soon()))));
  f.next = [429, 429]; ok("trop d'appels", /ralentir/.test(await message(air.readBalances(soon()))));
  f.next = ["énorme", "énorme"]; const from = Date.now(); ok("réponse démesurée : on arrête de lire", /illisible/.test(await message(air.readBalances(soon()))) && f.sent < 60 && Date.now() - from < 5000, f.sent);
  f.next = ["ailleurs", "ailleurs"]; const before = f.calls.length; ok("une redirection n'est pas suivie", /ne répond pas/.test(await message(air.readBalances(soon()))) && f.calls.length === before + 2);
  f.slow = 1500; ok("trop lent : arrêté à temps", /ne répond pas/.test(await message(air.readBalances(Date.now() + 700)))); f.slow = 0;
  f.scopes.delete("deposits"); const lack = await message(air.readDeposits(Date.now() - DAY, Date.now(), today, soon())); ok("permission manquante : laquelle", lack.includes("« Deposits : Read »"), lack); f.scopes.add("deposits");
  f.next = [401, 401]; f.key = "autre"; const refused = await message(air.readBalances(soon())); ok("clé refusée", /refuse la clé/.test(refused), refused);
  forget(); const bad = await message(air.readBalances(soon())); ok("jamais la clé, un jeton ni la réponse dans un message", /refuse la clé/.test(bad) && !/clé-d-essai|jeton|secret/.test(refused + bad + lack), bad); f.key = "clé-d-essai";
  const key = process.env.AIRWALLEX_API_KEY, quiet = f.calls.length; const wrong: string[] = []; for (const k of ["cle…abcd", "“cle”", "cle\u200b", "deux mots"]) { forget(); process.env.AIRWALLEX_API_KEY = k; wrong.push(await message(air.readBalances(soon()))); } process.env.AIRWALLEX_API_KEY = key; forget();
  ok("clé mal recopiée : dite comme telle, sans la citer ni rien envoyer", f.calls.length === quiet && wrong.every((w) => /^AIRWALLEX_API_KEY est mal recopiée/.test(w) && !/cle|abcd|deux/.test(w)), wrong);
  process.env.AIRWALLEX_ACCOUNT_ID = "compte-essai"; await air.readBalances(soon()); ok("compte précisé seulement s'il est donné", f.headers.some((h) => h["x-login-as"] === "compte-essai") && f.headers.some((h) => h["x-api-key"] && !h["x-login-as"])); delete process.env.AIRWALLEX_ACCOUNT_ID;
  ok("rien d'autre que le jeton et deux lectures", f.calls.every((c) => ["POST /api/v1/authentication/login", "GET /api/v1/balances/current", "GET /api/v1/deposits"].includes(c)), f.calls);
  forget();
}

/* ─── 4. De bout en bout, sur une base locale ──────────────────────────── */

const { BANK_DB_REST: REST = "", BANK_DB_JWT_SECRET: SECRET = "", BANK_DB_ADMINS = "", BANK_DB_CLOSER = "" } = process.env;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: object) => { const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`; return `${h}.${createHmac("sha256", SECRET).update(h).digest("base64url")}`; };

async function database(f: Fake, mods: Awaited<ReturnType<typeof serverModules>>) {
  const { syncBank, bankConfigured } = mods.bank, client = (claims: object): SupabaseClient => createClient(REST, jwt(claims), { auth: { persistSession: false, autoRefreshToken: false } });
  const sb = client({ role: "service_role" }), must = async <T,>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> => { const { data, error } = await q; if (error) throw new Error(error.message); return data as NonNullable<T>; };
  const [A, B] = BANK_DB_ADMINS.split(",");
  const as = (id: string, role: "agency" | "marketing") => new mods.store.SupabaseFinance(client({ role: "authenticated", sub: id }), { ...SERVER, user: { id, email: "" }, profile: { ...SERVER.profile, id, role, permissions: role === "agency" ? null : ["marketing_espace"] } } as Session);
  const me = as(A, "agency"), server = new mods.store.SupabaseFinance(sb, SERVER), wipe = async () => { await must(sb.from("finance_payments").delete().not("id", "is", null).select("id")); for (const t of ["finance_bank_movements", "finance_bank_balances", "finance_bank_state"]) await must(sb.from(t).delete().eq("provider", "airwallex").select("provider")); };
  await wipe();
  const { id: clientId } = await must(sb.from("clients").insert({ name: "Client Exemple", slug: `banque-${randomUUID().slice(0, 8)}` }).select("id").single());
  const bill = async (amount: number) => { const i = await me.createInvoice({ type: "facture", client_id: clientId, issue_date: today, due_date: today, lines: [line(amount, 0)] }), out = await me.updateInvoice(i.id, { status: "envoyee" }); return { id: out.id, number: out.number }; };
  await gestures({
    name: "base", me, other: as(B, "agency"), server, outsider: as(BANK_DB_CLOSER, "marketing"), bill,
    async transfer(over = {}) { return (await must(sb.from("finance_bank_movements").insert({ provider: "airwallex", external_id: randomUUID(), status: "recu", amount: 1200, currency: "EUR", received_on: today, ...over }).select("id").single())).id; },
    async status(id, status) { await must(sb.from("finance_bank_movements").update({ status }).eq("id", id).select("id")); },
  });
  ok("[base] sans les droits, la base refuse aussi", !!(await client({ role: "authenticated", sub: BANK_DB_CLOSER }).rpc("finance_bank_decide", { p_movement: randomUUID(), p_reason: "moi" })).error);

  // Le journal du serveur pendant toutes les lectures : ni nom, ni montant, ni clé.
  const logs: string[] = [], real = { error: console.error, warn: console.warn }; for (const k of ["error", "warn"] as const) console[k] = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); };
  const move = async (id: string) => (await me.bank())!.movements.find((m) => m.external_id === id), state = async () => (await must(sb.from("finance_bank_state").select("*").eq("provider", "airwallex").single())) as Record<string, string | null>;
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString(), rewind = (minutes: number, more: object = {}) => must(sb.from("finance_bank_state").update({ last_sync_at: ago(minutes), last_try_at: ago(minutes), ...more }).eq("provider", "airwallex").select("provider"));
  await wipe(); f.calls = []; f.windows = []; f.items = []; f.balances = [];
  const keys = { id: process.env.AIRWALLEX_CLIENT_ID, key: process.env.AIRWALLEX_API_KEY }; delete process.env.AIRWALLEX_API_KEY;
  eq("sans clé : rien ne part, le bouton le dit", [bankConfigured(), (await syncBank()).ran, (await syncBank()).message, (await syncBank({ force: true })).ok, f.calls.length, (await must(sb.from("finance_bank_state").select("provider"))).length], [false, false, null, false, 0, 0]);
  process.env.AIRWALLEX_API_KEY = keys.key; ok("clé posée", bankConfigured());

  let r = await syncBank(); eq("premier jour : clair et vide", [r, (await me.bank())!.movements.length, bankSummary((await me.bank())!, today)?.balance, (await state()).last_error], [{ ran: true, ok: true, fresh: 0, matched: 0, message: null }, 0, { amount: 0, day: today }, null]);
  ok("un an lu, jamais plus de 31 jours à la fois", f.windows.length >= 12 && f.windows.every((w) => w <= 31) && (await state()).read_from! <= D(-364), [f.windows, (await state()).read_from]);
  const calls = f.calls.length; r = await syncBank(); eq("moins de dix minutes après : rien", [r.ran, f.calls.length - calls], [false, 0]);

  await wipe(); const paidAlone = await bill(1500), later = await bill(420), old = await bill(60);
  f.items = [deposit("seul", -2, { amount: 1500, reference: `Facture n° ${paidAlone.number.toLowerCase()}` }), deposit("vieux", -200, { amount: 60, reference: old.number }), deposit("attente", -1, { status: "PENDING", amount: 420, reference: later.number }), deposit("dollars", -3, { currency: "USD", amount: 10 }), { ...deposit("nul", -3), amount: 0 }, deposit("moi", -4, { type: "DIRECT_DEBIT", amount: 5 })];
  f.balances = [{ currency: "EUR", available_amount: 1505.1 }, { currency: "USD", available_amount: 10 }];
  r = await syncBank(); eq("premier passage : tout l'historique, et deux factures payées toutes seules", [r.ok, r.fresh, r.matched, (await me.invoice(paidAlone.id))!.status, (await me.invoice(old.id))!.status, (await move("vieux"))!.received_on], [true, 5, 2, "payee", "payee", D(-200)]);
  ok("une ligne illisible est comptée, sans rien arrêter", /illisible/.test(r.message ?? ""), r); eq("de toi à toi, retenu", [(await move("moi"))!.own, (await move("dollars"))!.currency], [true, "USD"]);
  eq("journal de Studio : payée, sans auteur", (await must(sb.from("activity_log").select("kind,actor_id").eq("entity_id", paidAlone.id))), [{ kind: "invoice.paid", actor_id: null }]);
  eq("aucun IBAN en base", JSON.stringify(await must(sb.from("finance_bank_movements").select("*"))).includes("FR76"), false);
  r = await syncBank({ force: true }); eq("relu tout de suite : rien de neuf, rien de compté deux fois", [r.ran, r.fresh, r.matched, (await me.payments({ invoiceId: paidAlone.id })).length], [true, 0, 0, 1]);
  const stamp = (await must(sb.from("finance_bank_movements").select("updated_at").eq("external_id", "seul").single())).updated_at; await syncBank({ force: true });
  eq("une ligne inchangée n'est pas réécrite", (await must(sb.from("finance_bank_movements").select("updated_at").eq("external_id", "seul").single())).updated_at, stamp);

  // En attente, puis crédité, puis repris.
  f.windows = []; f.items[2] = deposit("attente", -1, { status: "SETTLED", settled_at: iso(Date.now()), amount: 420, reference: later.number }); await rewind(11); r = await syncBank();
  eq("dix minutes plus tard : crédité, facture payée", [r.matched, (await move("attente"))!.status, (await move("attente"))!.received_on, (await me.invoice(later.id))!.status, f.windows.length <= 3], [1, "recu", today, "payee", true]);
  const seen = (await move("attente"))!; f.items[2] = { ...f.items[2], status: "REVERSED", payer: undefined }; r = await syncBank({ force: true });
  eq("repris par la banque : signalé, le nom connu reste, le paiement attend une décision", [(await move("attente"))!.status, (await move("attente"))!.payer, bankSummary((await me.bank())!, today)!.taken, (await me.invoice(later.id))!.status], ["annule", seen.payer, 1, "payee"]);
  await op.removePayment(me, { id: seen.matches[0].payment_id }, ctx); eq("paiement retiré : facture rouverte", [(await me.invoice(later.id))!.status, bankSummary((await me.bank())!, today)!.taken], ["envoyee", 0]);

  // Ce qu'une personne a décidé n'est jamais touché.
  await op.setNotIncome(me, { movement_id: (await move("moi"))!.id, reason: "moi" }); f.items[5] = { ...f.items[5], reference: "Nouveau libellé" }; await syncBank({ force: true });
  eq("la relecture garde la décision", [(await move("moi"))!.reason, (await move("moi"))!.reference], ["moi", "Nouveau libellé"]);
  await op.removePayment(me, { id: (await move("seul"))!.matches[0].payment_id }, ctx); r = await syncBank({ force: true });
  eq("rattachement défait : la lecture ne le refait pas", [r.matched, (await move("seul"))!.matches.length, (await me.invoice(paidAlone.id))!.status], [0, 0, "envoyee"]);
  f.balances = [{ currency: "EUR", available_amount: -1.2 }]; await syncBank({ force: true });
  eq("solde négatif montré, devise vidée remise à zéro", [bankSummary((await me.bank())!, today)!.balance?.amount, bankSummary((await me.bank())!, today)!.others], [-1.2, []]);

  // Une seule lecture à la fois.
  await rewind(11); f.slow = 60; f.calls = []; const runs = await Promise.all([syncBank(), syncBank(), syncBank({ force: true })]); f.slow = 0;
  eq("trois demandes ensemble : une seule lecture", [runs.filter((x) => x.ran).length, runs.every((x) => x.ok), f.calls.filter((c) => c.includes("balances")).length], [1, true, 1]);
  await rewind(30, { busy_until: new Date(Date.now() + 60_000).toISOString() }); eq("place prise : rien, et le bouton le dit", [(await syncBank()).ran, (await syncBank({ force: true })).message], [false, "Une lecture est déjà en cours."]);
  await rewind(30, { busy_until: ago(1) }); eq("essai coupé : la place se libère", (await syncBank()).ran, true); eq("place rendue après coup", (await state()).busy_until, null);

  // Pannes : notées, sans rien perdre, et sans insister.
  const last = (await state()).last_sync_at; await rewind(11); const mark = (await state()).last_sync_at; f.next = [500, 500]; r = await syncBank();
  eq("panne : notée, l'heure du dernier relevé ne bouge pas", [r.ok, /ne répond pas/.test(r.message ?? ""), (await state()).last_sync_at === mark && mark !== last, (await me.bank())!.movements.length > 0], [false, true, true, true]);
  eq("panne : pas de nouvel essai avant dix minutes, sauf au bouton", [(await syncBank()).ran, (await syncBank({ force: true })).ok, (await state()).last_error], [false, true, null]);
  f.scopes.clear(); r = await syncBank({ force: true }); ok("deux permissions manquantes : les deux sont dites", r.message?.includes("« Balances : Read » et « Deposits : Read »") === true, r.message);
  f.scopes = new Set(["deposits"]); f.items.push(deposit("nouveau", 0, { amount: 9 })); r = await syncBank({ force: true }); eq("une seule manque : l'autre lecture continue", [r.ok, r.fresh, !!(await move("nouveau"))], [false, 1, true]); f.scopes.add("balances");
  forget(); f.key = "autre"; r = await syncBank({ force: true }); ok("clé refusée : phrase utile, rien d'autre", /refuse la clé/.test(r.message ?? "") && /refuse la clé/.test((await state()).last_error ?? "") && !/essai|secret/.test(r.message ?? ""), r); f.key = "clé-d-essai";
  process.env.AIRWALLEX_API_URL = "https://exemple.invalid"; ok("mauvaise adresse : refusée avant tout appel", /AIRWALLEX_API_URL/.test((await syncBank({ force: true })).message ?? "")); process.env.AIRWALLEX_API_URL = f.url;
  forget(); f.valid.clear(); r = await syncBank({ force: true }); eq("tout revient : l'erreur s'efface", [r.ok, (await state()).last_error], [true, null]);

  // Un caractère que la base refuse, une ligne impossible : elle seule est laissée de côté, et ça se voit.
  f.items = f.items.filter((i) => i.id !== "nul"); await must(sb.from("finance_bank_state").update({ unread: {} }).eq("provider", "airwallex").select("provider"));
  f.items.push(deposit("emoji", -1, { amount: 3, payer: { name: `${"x".repeat(159)}😀` } }), deposit("démesuré", -1, { amount: 4 }), { ...deposit("illisible", -1), amount: "1 200,00" }); await rewind(11); r = await syncBank();
  eq("un nom coupé dans un emoji n'arrête rien ; l'illisible est compté et reste signalé", [r.ok, !!(await move("emoji")), (await me.bank())!.state!.unread, bankSummary((await me.bank())!, today)!.unread], [true, true, 2, 2]);
  f.items = f.items.filter((i) => !["démesuré", "illisible"].includes(String(i.id))); f.items.push(deposit("illisible", -1, { amount: 1200 })); await must(sb.from("finance_bank_state").update({ unread: { illisible: today, ancien: D(-31) } }).eq("provider", "airwallex").select("provider")); await syncBank({ force: true });
  eq("devenu lisible, ou vieux d'un mois : plus signalé", (await me.bank())!.state!.unread, 0);
  const real1 = globalThis.fetch; globalThis.fetch = (to, init) => { const list = init?.method === "POST" && String(to).includes("finance_bank_movements") ? JSON.parse(String(init.body)) as { external_id: string }[] : []; return list.some((x) => x.external_id === "refuse") ? Promise.resolve(new Response('{"code":"22P05","message":"x"}', { status: 400, headers: { "content-type": "application/json" } })) : real1(to, init); };
  f.items.push(deposit("refuse", -1), deposit("voisin", -1)); f.balances = [{ currency: "EUR", available_amount: 77 }]; r = await syncBank({ force: true }); globalThis.fetch = real1;
  eq("la base refuse une ligne : ses voisines entrent, le solde aussi", [r.ok, r.fresh, !!(await move("voisin")), !!(await move("refuse")), bankSummary((await me.bank())!, today)!.balance?.amount, (await me.bank())!.state!.unread], [true, 1, true, false, 77, 1]); f.items = f.items.filter((i) => i.id !== "refuse");

  // Airwallex lent et un vieux virement encore en contrôle : le solde et l'heure du relevé avancent quand même.
  f.items.push(deposit("bloque", -150, { status: "EN_REVUE" })); await must(sb.from("finance_bank_movements").insert({ provider: "airwallex", external_id: "bloque", status: "en_attente", amount: 100, currency: "EUR", received_on: D(-150), payer: "Client Exemple", reference: "Merci" }).select("id"));
  await rewind(11, { deposits_at: ago(11), deep_on: D(-1) }); f.balances = [{ currency: "EUR", available_amount: 7777 }]; f.slow = 800; f.calls = []; r = await syncBank({ budgetMs: 4_000 }); f.slow = 0;
  eq("banque lente, vieux virement en contrôle : le solde et les virements récents d'abord", [r.ok, bankSummary((await me.bank())!, today)!.balance?.amount, Date.now() - Date.parse((await state()).last_sync_at!) < 10_000, (await state()).deep_on], [true, 7777, true, D(-1)]);
  await syncBank({ force: true }); eq("… et l'ancien dès qu'il y a le temps", (await state()).deep_on, today); f.windows = []; await syncBank({ force: true }); ok("… une fois par jour seulement au-delà de soixante jours", f.windows.reduce((a, b) => a + b, 0) <= 62, f.windows);

  // La permission des soldes manque depuis le premier jour, puis plus aucune lecture pendant soixante jours : rien ne tombe entre deux.
  await wipe(); forget(); f.scopes.delete("balances"); await syncBank({ force: true }); ok("virements lus, solde refusé : le point de départ est retenu", !!(await state()).deposits_at && !(await state()).last_sync_at);
  f.scopes.add("balances"); f.items.push(deposit("trou", -45, { amount: 777 })); await must(sb.from("finance_bank_state").update({ deposits_at: new Date(Date.now() - 60 * DAY).toISOString(), deep_on: today }).eq("provider", "airwallex").select("provider")); await syncBank({ force: true }); ok("coupure de soixante jours : aucun trou", !!(await move("trou")));

  // Un virement repris six semaines plus tard, vu par la relecture du jour ; et une première lecture trop courte, finie ensuite.
  await rewind(26 * 60, { deposits_at: ago(26 * 60), deep_on: D(-1) }); f.windows = []; await syncBank(); ok("une fois par jour : soixante jours relus", f.windows.reduce((a, b) => a + b, 0) >= 60, f.windows);
  await wipe(); forget(); f.slow = 400; r = await syncBank({ budgetMs: 13_500 }); const half = (await state()).read_from!; f.slow = 0;
  ok("peu de temps : le récent d'abord, sans erreur", r.ok && half > D(-364) && !!(await move("nouveau")) && !(await move("vieux")), [r, half]);
  await syncBank({ force: true }); ok("la suite au passage suivant", (await state()).read_from! <= D(-364) && !!(await move("vieux")), await state());
  Object.assign(console, real);
  ok("journaux : ni nom, ni montant, ni clé, ni jeton", !/exemple|1500|clé-d-essai|jeton|secret-interne|FR76/i.test(logs.join("\n")), logs);
  await wipe(); await must(sb.from("invoices").update({ status: "annulee" }).eq("client_id", clientId).select("id")); await must(sb.from("clients").update({ archived_at: new Date().toISOString() }).eq("id", clientId).select("id"));
}

async function main() {
  if (REST && (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(REST) || !SECRET || BANK_DB_ADMINS.split(",").length !== 2 || !BANK_DB_CLOSER)) { console.error("Base locale seulement : renseigne BANK_DB_REST, BANK_DB_JWT_SECRET, BANK_DB_ADMINS et BANK_DB_CLOSER."); process.exit(2); }
  // Lus au chargement des modules : posés avant de les charger. Le faux Airwallex remplace le vrai, quoi que dise l'environnement.
  const f = await fakeAirwallex(); Object.assign(process.env, { AIRWALLEX_CLIENT_ID: "client-essai", AIRWALLEX_API_KEY: encodeURI("clé-d-essai"), AIRWALLEX_API_URL: f.url });
  delete process.env.AIRWALLEX_ACCOUNT_ID;
  // L'application n'accepte qu'une adresse Supabase : celle-ci n'existe pas, et chaque appel est ramené vers la base locale.
  const away = "https://essai.supabase.co", real = globalThis.fetch;
  if (REST) globalThis.fetch = (to, init) => real(String(to).startsWith(away) ? REST + String(to).slice(away.length) : to, init);
  if (REST) Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: away, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt({ role: "anon" }), SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role" }) });
  else for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
  try {
    pure(); await demo();
    const mods = await serverModules(); await reading(f, mods.air);
    if (REST) await database(f, mods); else eq("sans base : la lecture ne fait rien", await mods.bank.syncBank({ force: true }), { ran: false, ok: true, fresh: 0, matched: 0, message: null });
  } finally { f.close(); }
  console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.${REST ? "" : " (sans base : BANK_DB_REST pour jouer aussi la lecture de bout en bout)"}`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.log(e); process.exit(1); });
