/**
 * Vérification hors ligne : Marketing, Studio, Finance et le portail du client se tiennent à jour, de bout en bout, sur la démo
 * (les vrais magasins et les mêmes opérations que les actions). Un prospect signé devient un client puis une vente ; sa facture
 * passe de Finance à Studio et au portail ; un paiement change l'état partout ; un client archivé ou supprimé ne casse rien.
 * Lancer : pnpm dlx tsx scripts/finance-sync-selfcheck.ts
 */
import { existsSync } from "node:fs";
import { searchFinance } from "../src/app/(finance)/finance/_lib/search";
import { DEMO_IDS } from "../src/lib/data/demo-data";
import { DemoStore, demoSession, resetDemoDb } from "../src/lib/data/demo-store";
import { invoiceLedger, pieceState } from "../src/lib/data/invoices";
import type { Session } from "../src/lib/data/store";
import type { Invoice } from "../src/lib/data/types";
import { aging, addDays, buildLedger, clientTotals, collected, dayOf, draftsToIssue, invoiced, nextDue, outstanding, period, retainersToInvoice, salesByCloser, salesTotals, saleView } from "../src/lib/finance/calc";
import { DemoFinance } from "../src/lib/finance/demo-store";
import { exportFile, type ExportKey } from "../src/lib/finance/exports";
import * as op from "../src/lib/finance/operations";
import { issueWarnings } from "../src/lib/finance/rules";
import * as S from "../src/lib/finance/schemas";
import { ensureStages, updateProspect, upsertLead } from "../src/lib/marketing/crm";
import { MemoryDb, type MemoryTables } from "../src/lib/marketing/db";
import { ensureStudioClient, viaMarketing } from "../src/lib/marketing/studio-client";
import { studioPort } from "../src/lib/marketing/studio-port";
import { canAccess, type ModuleKey } from "../src/lib/permissions";
import { fmt } from "../src/lib/utils";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const refused = async (run: () => Promise<unknown>) => { try { await run(); return null; } catch (e) { return (e as Error).message; } };
const uuid = () => crypto.randomUUID(), today = dayOf(new Date()), ctx: op.Ctx = { today };

async function main() {
  resetDemoDb();
  const agency = demoSession("agency")!, studio = new DemoStore(agency), tables: MemoryTables = {}, db = new MemoryDb(tables, null);
  const stages = await ensureStages(db).then(() => db.list<{ id: string; key: string }>("marketing_pipeline_stages")), stage = (key: string) => stages.find((s) => s.key === key)!.id;
  const finance = new DemoFinance(agency, () => tables), accountant = new DemoFinance(demoSession("finance")!, () => tables), can = (m: ModuleKey) => canAccess(agency.profile, m);
  const view = async (store = finance) => { const [sales, invoices, payments] = await Promise.all([store.sales(), store.invoices(), store.payments()]); return { sales, ledger: buildLedger(invoices, payments, today) }; };

  /* 1. Marketing → Studio et Finance */
  const p = (await upsertLead(db, { name: "Zoé Martin", company: "Atelier Zoé", email: "zoe@atelier.fr", phone: "0633333333" }, { kind: "cree", label: "essai" })).prospect;
  ok("pas encore signé : absent des ventes", !(await finance.sales()).some((s) => s.prospect_id === p.id));
  await updateProspect(db, p.id, { stage_id: stage("gagne"), signed_amount: 3000 }, {});
  const sent = await ensureStudioClient(db, studioPort(async () => new DemoStore(agency, { via: viaMarketing("Cléo Closer") })), p.id, { by: "auto" }), clientId = sent.clientId!;
  const [client, follow] = [await studio.client(clientId), (await studio.management()).find((m) => m.client_id === clientId)];
  eq("signé : client de Studio, en Onboarding", [client?.name, client?.status, follow?.stage], ["Atelier Zoé", "onboarding", "onboarding"]);
  const sale = async (store = finance) => { const { sales, ledger } = await view(store); return saleView(sales.find((s) => s.prospect_id === p.id)!, ledger); };
  let v = await sale();
  eq("signé : vente « À facturer » dans Finance, reliée au même client", [v.state, v.leftHt, v.sale.client_id, v.sale.client_name, nextDue(v)], ["a_facturer", 3000, clientId, "Atelier Zoé", null]);
  eq("le comptable voit la même vente", (await sale(accountant)).sale, v.sale);
  eq("un closer n'a aucun accès aux comptes", [await refused(() => new DemoFinance(demoSession("marketing:closer")!, () => tables).sales()), await refused(() => new DemoFinance(demoSession("marketing:closer")!, () => tables).invoices())], ["forbidden_module", "forbidden_module"]);

  /* 2. Finance → Studio et portail */
  const zoe: Session = { ...demoSession("client")!, profile: { ...demoSession("client")!.profile, id: "zoe", client_id: clientId } }, portal = new DemoStore(zoe);
  const made = await op.createSaleInvoices(accountant, S.parse(S.saleInvoicesSchema, { id: uuid(), prospect_id: p.id, parts: 2, first_date: today, seen_left: 3000 }), ctx), [first, second] = made.pieces;
  const inStudio = async (id: string) => { const ledger = await invoiceLedger(studio, { clientId }), x = ledger.byId.get(id); return x ? { state: pieceState(x, ledger).key, due: x.due, paid: x.paid, ttc: x.ttc } : null; };
  const inPortal = async (id: string) => { const ledger = await invoiceLedger(portal), x = ledger.byId.get(id); return x ? { state: pieceState(x, ledger, true).key, due: x.due, paid: x.paid, ttc: x.ttc } : null; };
  const inFinance = async (id: string) => { const x = (await view()).ledger.byId.get(id)!; return { state: x.state, due: x.due, paid: x.paid, ttc: x.ttc }; };
  eq("brouillon créé dans Finance : visible dans Studio, caché au client", [(await inStudio(first.id))?.state, await inPortal(first.id), await portal.invoice(first.id)], ["brouillon", null, null]);
  v = await sale(); eq("deux échéances préparées : prochaine étape, émettre la première", [v.state, v.draftHt, v.leftHt, nextDue(v)], ["en_cours", 3000, 0, { kind: "draft", day: today, amount: 1800 }]);
  const issue = (ref: op.PieceRef, day = today) => op.issueInvoice(accountant, S.parse(S.issueSchema, { id: ref.id, updated_at: ref.updated_at, issue_date: day, due_date: addDays(day, 30), confirm: true }), ctx);
  const issued = await issue(first), number = issued.done ? issued.piece.number : "";
  ok("émise dans Finance : numéro définitif", /^F-\d{4}-\d{4}$/.test(number), issued);
  eq("émise : le client la voit, même numéro, même montant partout", [(await portal.invoice(first.id))?.number, (await studio.invoice(first.id))?.number, await inPortal(first.id), await inStudio(first.id)], [number, number, await inFinance(first.id), await inFinance(first.id)]);
  v = await sale(); eq("vente : facturé, reste dû, échéance", [v.invoicedHt, v.due, nextDue(v)], [1500, 1800, { kind: "due", day: addDays(today, 30), amount: 1800 }]);

  /* 3. Un paiement change l'état partout */
  const pay = (amount: number) => op.addPayment(accountant, S.parse(S.paymentSchema, { id: uuid(), invoice_id: first.id, amount, paid_on: today, method: "virement" }), ctx);
  await pay(800.5);
  for (const [who, read] of [["Finance", inFinance], ["Studio", inStudio], ["portail", inPortal]] as const) eq(`acompte : « payée en partie » dans ${who}`, await read(first.id), { state: "partielle", due: 999.5, paid: 800.5, ttc: 1800 });
  const rest = await pay(999.5);
  for (const [who, read] of [["Finance", inFinance], ["Studio", inStudio], ["portail", inPortal]] as const) eq(`solde : « payée » dans ${who}`, await read(first.id), { state: "payee", due: 0, paid: 1800, ttc: 1800 });
  eq("le statut enregistré suit", (await studio.invoice(first.id))?.status, "payee");
  if (rest.done) await op.removePayment(accountant, { id: rest.payment_id }, ctx);
  eq("paiement retiré : rouverte partout", [(await inStudio(first.id))?.state, (await inPortal(first.id))?.due], ["partielle", 999.5]);
  await pay(999.5); v = await sale();
  eq("vente : encaissé, et la suite à émettre", [v.collectedTtc, v.due, nextDue(v)?.kind, nextDue(v)?.amount], [1800, 0, "draft", 1800]);

  /* 4. Studio → Finance, et l'avertissement de date commun */
  const made2 = await studio.createInvoice({ type: "facture", client_id: clientId, issue_date: addDays(today, -400), due_date: addDays(today, -370), lines: [{ id: "l", label: "Extra", qty: 1, unit_price: 100, vat_pct: 20 }] } as Partial<Invoice> & Pick<Invoice, "client_id" | "type">);
  ok("facture faite dans Studio : la même dans Finance", (await finance.invoice(made2.id))?.client_id === clientId);
  const asStudio = issueWarnings(made2, made2.issue_date, await studio.invoices(), today), asked = await op.issueInvoice(finance, S.parse(S.issueSchema, { id: made2.id, updated_at: made2.updated_at, issue_date: made2.issue_date, due_date: made2.due_date }), ctx);
  ok("date plus ancienne que la dernière émise : même phrase dans Studio et dans Finance", asStudio.length === 1 && !asked.done && JSON.stringify(asked.confirm) === JSON.stringify(asStudio), [asStudio, asked]);
  eq("à la date du jour : aucune question", issueWarnings(made2, today, await studio.invoices(), today), []);
  await studio.updateInvoice(made2.id, { status: "envoyee" });
  ok("envoyée depuis Studio : en retard dans Finance aussi", (await inFinance(made2.id)).state === "en_retard");

  /* 5. Recherche : par nom, par numéro, par montant ; chaque adresse a sa page */
  const find = async (q: string) => (await searchFinance(finance, q, can)).flatMap((s) => s.hits.map((h) => ({ ...h, key: s.key }))), ids = async (q: string) => (await find(q)).map((h) => h.id);
  ok("recherche : le nom trouve le client, la vente et les factures", (await Promise.all([clientId, p.id, first.id].map(async (id) => (await ids("atelier zoe")).includes(id)))).every(Boolean));
  ok("recherche : le numéro", (await ids(number)).includes(first.id));
  for (const q of ["1 800", "1800", "1800,00", "1 800,00 €", "1\u202f800,00\u00a0€", "zoé 1 800"]) ok(`recherche : « ${q} » trouve la facture`, (await ids(q)).includes(first.id), await ids(q));
  ok("recherche : le montant HT trouve aussi, et se dit", (await find("1 500")).some((h) => h.id === first.id && h.sub.startsWith(`${fmt.eurCents(1500)} HT`)));
  ok("recherche : les centimes tapés comptent", !(await ids("1800,50")).includes(first.id) && !(await ids("1 80")).includes(first.id));
  ok("recherche : un montant de vente", (await ids("3 000")).includes(p.id));
  ok("recherche : un mois sans rapport ne ramène pas tout", (await find("987 654")).length === 0);
  const pages = new Set((await Promise.all(["atelier", "a", "e", "2026", "exemple"].map(find))).flat().map((h) => h.href.split("/").slice(0, 3).join("/")));
  // Les fiches sont écrites à part : tant que l'une manque, « [...rest] » répond à sa place (l'adresse n'est jamais une erreur).
  const base = "src/app/(finance)/finance", missing = [...pages].filter((h) => !existsSync(`${base}/${h.split("/")[2]}/[id]/page.tsx`));
  eq("recherche : seulement des adresses prévues", [...pages].sort(), ["/finance/clients", "/finance/depenses", "/finance/factures", "/finance/ventes"]);
  ok("recherche : chaque adresse répond", !missing.length || existsSync(`${base}/[...rest]/page.tsx`), missing);
  if (missing.length) console.log(`À savoir : fiches pas encore écrites dans cette copie : ${missing.join(", ")}`);
  const only = new DemoFinance({ ...demoSession("finance")!, profile: { ...demoSession("finance")!.profile, permissions: ["finance_depenses"] } }, () => tables);
  eq("recherche : un comptable limité aux dépenses ne cherche que là", (await searchFinance(only, "1 800", (m) => canAccess(only.session.profile, m))).map((s) => s.key), ["depenses"]);

  /* 6. Client archivé, puis supprimé dans Studio : tout ce que lisent les pages de Finance tient */
  const everything = async () => {
    const { sales, ledger } = await view(), clients = await finance.clients(), p12 = period(today.slice(0, 4))!, views = sales.map((s) => saleView(s, ledger));
    [collected(ledger, p12), invoiced(ledger, p12), outstanding(ledger), aging(ledger), draftsToIssue(ledger), clientTotals(ledger, p12), salesTotals(views), salesByCloser(sales, ledger, p12), retainersToInvoice(clients, await finance.invoices(), today.slice(0, 7)), views.map(nextDue)].forEach((x) => { if (JSON.stringify(x).includes("NaN")) throw new Error("NaN"); });
    for (const q of ["atelier", "martin", "1 800"]) { const s = await searchFinance(finance, q, can); if (s.some((x) => x.failed)) throw new Error("recherche"); }
    for (const key of ["factures", "encaissements", "depenses", "ventes", "clients", "tva"] as ExportKey[]) await exportFile(finance, key, p12, today);
    return { sales, clients, ledger };
  };
  await studio.archiveClient(clientId, true);
  const archived = await refused(everything); eq("client archivé : tout se lit", archived, null);
  ok("client archivé : ses factures et sa vente restent", (await inFinance(first.id)).state === "payee" && (await sale()).sale.client_status === "archived");
  await studio.deleteClient(clientId);
  eq("client supprimé : tout se lit", await refused(everything), null);
  const gone = await everything();
  ok("client supprimé : la vente reste, sans client, à relier", gone.sales.some((s) => s.prospect_id === p.id && s.client_id === null) && !gone.clients.some((c) => c.id === clientId));
  ok("client supprimé : ses factures sont parties avec lui, comme en base", !gone.ledger.views.some((x) => x.invoice.client_id === clientId) && !gone.ledger.receipts.some((r) => r.invoice_id === first.id) && !(await finance.payments()).some((x) => x.invoice_id === first.id));
  eq("client supprimé : sa vente redevient « À facturer »", (await sale()).state, "a_facturer");
  // Un client de la démo qui a des factures, des coordonnées et des dépenses reliées.
  await studio.deleteClient(DEMO_IDS.nova); eq("suppression d'un client avec dépenses et avoir : tout se lit", await refused(everything), null);
  void second; resetDemoDb();
}

main().catch((e) => { fail++; console.log("ÉCHEC parcours interrompu", e); }).then(() => {
  console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
  if (fail) process.exit(1);
});
