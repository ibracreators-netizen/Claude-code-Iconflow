/**
 * Vérification hors ligne des factures partagées : règles de statut et de modification, mots de chaque type de pièce, champs que
 * Studio a le droit d'écrire, document imprimé, et le magasin de démonstration de bout en bout (Studio, portail client, comptable).
 * Lancer : pnpm dlx tsx scripts/invoices-selfcheck.ts
 */
import { payable } from "../src/app/(finance)/finance/_lib/payable";
import { pieceMail } from "../src/app/(finance)/finance/factures/_lib/mail";
import { DEFAULT_TERMS, LINK_TERMS, companyId, ibanText, pieceDocument, type DocInput } from "../src/app/(print)/print/factures/[id]/document";
import { invoiceChange, invoiceLedger, lateInvoices, leavesIssued, pieceActions, pieceLinks, pieceName, pieceState, statusEvent, statusLabel, studioFields } from "../src/lib/data/invoices";
import { DemoStore, demoFinanceTables, demoPatchInvoice, demoSession, demoSyncInvoice } from "../src/lib/data/demo-store";
import { humanError, StoreError } from "../src/lib/data/store";
import type { Invoice, InvoicePayment } from "../src/lib/data/types";
import { addDays, buildLedger, dayOf, outstanding } from "../src/lib/finance/calc";
import { joinNote, linkError, shortLink, splitNote } from "../src/lib/finance/paylink";
import { INVOICE_ERRORS, changedFields, displayNumber, patchError, statusError } from "../src/lib/finance/rules";
import { DEFAULT_PREFS, EMPTY_ISSUER, issuerMissing, withCountry, type ClientBilling, type Issuer } from "../src/lib/finance/types";
import type { Profile } from "../src/lib/data/types";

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
eq("payée ou annulée : pareil", [patch(I({ status: "payee" }), { notes: "x" }), patch(I({ status: "annulee" }), { due_date: today }), patch(I({ status: "payee" }), { lines: [line(5)] }), patch(I({ status: "annulee" }), { client_id: "c2" })], [null, null, "invoice_locked", "invoice_locked"]);
eq("émettre avec le contenu envoyé : c'est lui qui est vérifié", [patch(draft({ lines: [] }), { status: "envoyee", lines: [line(10)] }), patch(draft(), { status: "envoyee", lines: [] })], [null, "invoice_no_line"]);
ok("chaque refus a son message en français", ["invoice_locked", "invoice_has_payments", "invoice_has_credits", "invoice_no_line", "invoice_zero", "payment_needs_issued_invoice", "invoice_not_found", "stale_revision"].every((c) => humanError(new StoreError(c)) !== c) && humanError(new StoreError("invoice_locked")) === INVOICE_ERRORS.invoice_locked);

/* Ce que Studio écrit : jamais le numéro, ni les colonnes de la migration 0030 (elles peuvent manquer en base) */
eq("champs de Studio seulement", studioFields({ number: "X", prospect_id: "p", origin_id: "o", paid_from_payments: true, paid_at: "z", created_by: "u", notes: null, status: "envoyee", due_date: undefined }), { status: "envoyee", notes: null });
const none = { payments: false, credits: false };
eq("rien ne change : rien à écrire", [invoiceChange(I(), { status: "envoyee", notes: null, lines: [line(1000)] }, none), invoiceChange(I(), { number: "X", origin_id: "o" }, none)], [null, null]);
ok("payée : datée ; plus payée : sans date", !!invoiceChange(I(), { status: "payee" }, none)?.paid_at && invoiceChange(I({ status: "payee", paid_at: "x" }), { status: "envoyee" }, none)?.paid_at === null);
eq("sans la migration 0030, un brouillon garde ses anciennes règles : son numéro n'arrête rien", (() => { const old = draft({ number: "F-2026-0009" }), ledger = buildLedger([old, I({ id: "z", number: "F-2026-0010" })], [], today); return [invoiceChange(old, { issue_date: "2027-01-05", due_date: "2027-02-05", status: "envoyee" }, none)?.issue_date, pieceActions(ledger.byId.get("i1")!, ledger).remove]; })(), ["2027-01-05", true]);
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

/* Gestes proposés à l'écran : seulement ceux que le serveur accepte */
const ledgerOf = (i: Invoice, others: Invoice[] = [], payments: InvoicePayment[] = []) => buildLedger([i, ...others], payments, today);
const paid = (amount: number, invoice_id = "i1", paid_on = today): InvoicePayment => ({ id: `p-${amount}`, invoice_id, amount, paid_on });
const gestures = (i: Invoice, others: Invoice[] = [], payments: InvoicePayment[] = []) => { const l = ledgerOf(i, others, payments), a = pieceActions(l.byId.get(i.id)!, l); return [...(["edit", "settle", "reopen", "cancel", "remove"] as const).filter((k) => a[k]), ...(a.back ? [`retour:${a.back}`] : [])].join(" "); };
eq("gestes : brouillon, émise, avec paiement, avec avoir", [gestures(draft()), gestures(I()), gestures(I(), [], [paid(200)]), gestures(I(), [I({ ...avoir("envoyee"), id: "a", origin_id: "i1", lines: [line(100)] })])], ["edit remove", "settle reopen cancel", "settle", "settle"]);
eq("gestes : payée à la main, payée par des paiements, annulée, brouillon abandonné", [gestures(I({ status: "payee", paid_at: today })), gestures(I({ status: "payee", paid_from_payments: true, paid_at: today }), [], [paid(1200)]), gestures(I({ status: "annulee" })), gestures(draft({ status: "annulee" }))], ["retour:envoyee", "", "", "retour:brouillon"]);
eq("gestes : devis envoyé, accepté, refusé", [gestures(devis("envoyee")), gestures(devis("payee")), gestures(devis("annulee"))], ["settle reopen cancel", "retour:envoyee", "retour:envoyee"]);
{
  const f = I(), credit = I({ ...avoir("envoyee"), id: "a", origin_id: "i1", lines: [line(100)] }), late = I({ id: "l", due_date: addDays(today, -3), lines: [line(50)] }), l = ledgerOf(f, [credit, late], [paid(200)]);
  eq("pièces liées, dans les deux sens", [pieceLinks(l.byId.get("i1")!, l).credits.map((c) => c.invoice.id), pieceLinks(l.byId.get("a")!, l).origin?.id], [["a"], "i1"]);
  const o = outstanding(l);
  eq("à encaisser = en attente + en retard, paiements et avoirs déduits", [o.due, o.waiting, o.late, o.lateCount], [940, 880, 60, 1]);
}

/* Le document imprimé */
const full: Issuer = { ...EMPTY_ISSUER, legal_name: "Exemple SASU", legal_form: "SASU", capital: "1 000", address: "1 rue de l'Exemple", postal_code: "75000", city: "Paris", siret: "12345678200010", rcs: "Paris 123 456 782", vat_number: "FR32123456782", iban: "fr7600000000000000000000000", bic: "EXEMFRPP", terms: "Paiement à 30 jours." };
const buyer: ClientBilling = { client_id: "c1", legal_name: "Client SAS", address: "2 rue de l'Exemple", postal_code: "69000", city: "Lyon", country: "France", siren: "123456782", vat_number: null, email: null, default_vat_pct: null, vat_note: null, payment_terms_days: null, note: "NOTE INTERNE" };
const doc = (i: Invoice, over: Partial<DocInput> = {}, others: Invoice[] = [], payments: InvoicePayment[] = []) => { const ledger = ledgerOf(i, others, payments); return pieceDocument({ view: ledger.byId.get(i.id)!, ledger, issuer: full, prefs: DEFAULT_PREFS, billing: buyer, client: { name: "Client", city: "Lyon", email: "c@exemple.fr" }, hints: true, ...over }); };
const says = (x: unknown, word: string) => JSON.stringify(x).includes(word);
const complete = doc(I());
eq("émetteur complet, dans l'ordre", complete.issuer.lines.map((l) => l.text).slice(0, 6), ["SASU au capital de 1 000 €", "1 rue de l'Exemple", "75000 Paris", "SIRET 123 456 782 00010", "RCS Paris 123 456 782", "N° TVA FR32123456782"]);
ok("tout est rempli : rien à compléter ; la note interne du client ne sort jamais", !complete.incomplete && !says(complete, "compléter") && !says(complete, "NOTE INTERNE"));
const bare = { issuer: EMPTY_ISSUER, billing: null };
ok("champs vides : signalés à l'équipe, jamais à un client", doc(I(), bare).incomplete && says(doc(I(), bare), "SIRET à compléter") && !doc(I(), { ...bare, hints: false }).incomplete && !says(doc(I(), { ...bare, hints: false }), "compléter"));
eq("sans Finance : la page d'avant", (({ issuer, client, bank, terms, mentions }) => [issuer.name, issuer.lines, client.name, bank!.rows, terms, mentions])(doc(I(), { ...bare, hints: false })), ["icon-flow", [{ text: "contact@icon-flow.fr" }], "Client", [], [{ text: DEFAULT_TERMS }], ["Prestation de services"]]);
eq("numéros par groupes ; une autre forme reste telle quelle", [companyId("123 456782"), companyId("12-AB"), ibanText("FR76 0000000000")], ["123 456 782", "12-AB", "FR76 0000 0000 00"]);
{
  const credit = I({ ...avoir("envoyee"), id: "a", number: "A-2026-0007", origin_id: "i1", lines: [line(100)] }), d = doc(I(), {}, [credit, I({ ...avoir("brouillon"), id: "b", number: "Brouillon-2", origin_id: "i1" })], [paid(200)]);
  eq("déjà payé, avoir émis et reste dû", [d.settled.map((r) => r.label.split(" le ")[0]), d.rest?.label, d.rest?.value.replace(/\s/g, " ")], [["Avoir A-2026-0007", "Payé"], "Reste dû", "880,00 €"]);
  const a = doc(credit, {}, [I()]);
  ok("avoir : la facture citée, ni échéance, ni RIB, ni conditions", a.subtitle[0].text === "Avoir sur la facture" && a.subtitle[0].piece === "F-2026-0001" && a.facts.length === 1 && !a.bank && !a.terms.length);
}
const rough = doc(draft());
ok("brouillon : filigrane, aucun numéro provisoire, rien de dû", rough.watermark === "Brouillon" && rough.name === "Brouillon de facture" && !says(rough, "1a2b3c4d") && !rough.rest && !rough.bank!.rows.some((r) => r.label === "Référence"));
ok("annulée : filigrane, pas de RIB", doc(I({ status: "annulee" })).watermark === "Annulée" && !doc(I({ status: "annulee" })).bank);
const free = { ...line(500), vat_pct: 0 }, exempt = { prefs: { vat_exempt: true, vat_basis: "debits" as const } }, noVat = doc(I({ lines: [free] }), { ...exempt, issuer: { ...full, vat_number: "" } });
ok("franchise : mention légale, un seul total, pas de n° de TVA réclamé", noVat.mentions.join().includes("article 293 B du CGI") && !noVat.totals.length && noVat.total.label === "Total" && !noVat.incomplete && !says(noVat, "débits"));
ok("franchise, mais une facture avec de la TVA ne porte pas la mention", !says(doc(I(), exempt), "293 B") && doc(I(), exempt).totals.length === 2);
{
  // Société établie hors de France (exemple inventé) : ni SIRET, ni article 293 B, et la bonne mention selon le client.
  const abroad: Issuer = { ...EMPTY_ISSUER, legal_name: "Exemple LLC", legal_form: "Limited Liability Company", address: "1 Example Street", postal_code: "TX 73301", city: "Austin", country: "États-Unis", rcs: "Texas 123", iban: full.iban, terms: "30 jours" };
  const sale = I({ lines: [free] }), us = (billing: Partial<ClientBilling> = {}, over: Partial<Issuer> = {}) => doc(sale, { ...exempt, issuer: { ...abroad, ...over }, billing: { ...buyer, ...billing } }), pro = us({ vat_number: "FR32123456782" });
  eq("hors de France : l'émetteur, dans l'ordre", pro.issuer.lines.map((l) => l.text).slice(0, 5), ["Limited Liability Company", "1 Example Street", "Austin, TX 73301", "États-Unis", "N° d'enregistrement : Texas 123"]);
  ok("hors de France : ni SIRET, ni RCS, ni 293 B, ni ligne de TVA, et rien à compléter", !pro.incomplete && !["SIRET", "RCS", "293 B", "Total HT", "TTC"].some((w) => says(pro, w)) && !pro.totals.length);
  eq("hors de France : la mention suit le client", [pro, us(), us({ country: "Suisse", vat_number: "CHE-123" }), us({ country: "Belgique", vat_number: "BE0123456789" }), us({ vat_note: "Mention choisie" })].map((d) => d.mentions[1]),
    ["Auto-liquidation : TVA due par le client", "Sans TVA : prestataire établi hors de France", "Sans TVA : prestataire établi hors de France", "Auto-liquidation : TVA due par le client", "Mention choisie"]);
  ok("hors de France : le n° de TVA du client est réclamé à l'équipe, jamais montré au client", us().incomplete && says(us(), "N° de TVA à compléter") && !says(doc(sale, { ...exempt, issuer: abroad, billing: buyer, hints: false }), "compléter"));
  ok("hors de France : l'identifiant fiscal s'imprime une fois obtenu", !says(pro, "Identifiant fiscal") && says(us({}, { tax_id: "00-0000000" }), "Identifiant fiscal : 00-0000000"));
  const oneLine = { legal_form: "", postal_code: "", city: "", rcs: "", address: "1 Example Street, Austin TX 73301" }, short = us({ vat_number: "FR32123456782" }, oneLine);
  eq("ce qui manque aux réglages", [issuerMissing(abroad), issuerMissing({ ...abroad, ...oneLine }), issuerMissing({ ...abroad, address: "" }), issuerMissing({ ...full, siret: "" }), issuerMissing({ ...full, city: "" })], [[], [], ["Adresse"], ["SIRET"], ["Ville"]]);
  ok("hors de France : une adresse sur une ligne, sans numéro, ne réclame rien", !short.incomplete && !says(short, "compléter") && says(short, "1 Example Street, Austin TX 73301"));
  eq("le pays ne compte que sans TVA", [withCountry(DEFAULT_PREFS, abroad).outside, withCountry({ ...DEFAULT_PREFS, vat_exempt: true }, abroad).outside, withCountry({ ...DEFAULT_PREFS, vat_exempt: true }, full).outside], [undefined, true, undefined]);
}
{
  // Paiement par lien (adresses inventées) : le lien remplace l'IBAN partout, et ne s'invente jamais.
  const url = "https://pay.exemple.fr/checkout/abc", note = joinNote("Merci.", url), byLink: Issuer = { ...full, pay_by: "lien", terms: "" }, linked = I({ notes: note });
  eq("le lien tient dans la note, sur sa ligne", [note, joinNote("", url), joinNote("Merci.", null)], [`Merci.\n\nPayer en ligne : ${url}`, `Payer en ligne : ${url}`, "Merci."]);
  eq("lien et note se séparent", [splitNote(note), splitNote(`Avant\nPayer en ligne : ${url}\nAprès`), splitNote("Merci."), splitNote(null)], [{ link: url, text: "Merci." }, { link: url, text: "Avant\n\nAprès" }, { link: null, text: "Merci." }, { link: null, text: "" }]);
  ok("relu puis réécrit : la note ne bouge pas", joinNote(splitNote(note).text, splitNote(note).link) === note);
  ok("lien douteux : refusé à la saisie, jamais rendu cliquable", ["http://pay.exemple.fr/a", "javascript:alert(1)", "https://localhost/x", "https://a:b@exemple.fr/x", "pay.exemple.fr"].every((v) => !!linkError(v) && splitNote(`Payer en ligne : ${v}`).link === null && joinNote("", v) === ""));
  ok("vide ou bon : rien à corriger ; affiché sans https", !linkError("") && !linkError(url) && shortLink("https://www.exemple.fr/a/") === "exemple.fr/a");
  const d = doc(linked, { issuer: byLink });
  ok("facture : « Payer en ligne », pas d'IBAN, conditions adaptées, rien à compléter", d.online?.url === url && !d.bank && d.notes === "Merci." && d.terms[0].text === LINK_TERMS && !says(d, "virement") && !says(d, "IBAN") && !d.incomplete);
  const none = doc(I(), { issuer: byLink });
  ok("lien oublié : signalé à l'équipe, jamais au client", none.incomplete && says(none, "Lien de paiement à compléter") && !says(doc(I(), { issuer: byLink, hints: false }), "compléter") && !none.bank);
  ok("réglée, annulée, devis : plus rien à payer en ligne", [doc(linked, { issuer: byLink }, [], [paid(1200)]), doc(I({ notes: note, status: "annulee" }), { issuer: byLink }), doc(I({ type: "devis", number: "D-2026-0001" }), { issuer: byLink })].every((x) => !x.online && !x.bank));
  ok("brouillon : le lien se voit déjà", doc(draft({ notes: note }), { issuer: byLink }).online?.url === url);
  ok("payé par virement d'habitude : une facture avec un lien se paie par son lien, les autres gardent l'IBAN", !!doc(linked).online && !doc(linked).bank && !doc(I()).online && !!doc(I()).bank);
  eq("payé par lien : l'IBAN ne manque pas", [issuerMissing({ ...byLink, iban: "" }), issuerMissing({ ...full, iban: "" })], [[], ["IBAN"]]);
  const mail = (i: Invoice, e: Issuer, payments: InvoicePayment[] = []) => decodeURIComponent(JSON.stringify(pieceMail(ledgerOf(i, [], payments).byId.get(i.id)! as Parameters<typeof pieceMail>[0], { name: "Client", email: "c@exemple.fr" }, e)));
  ok("e-mail : le lien, jamais l'IBAN à côté", mail(linked, byLink).includes(url) && !mail(linked, full).includes("IBAN") && mail(I(), full).includes("IBAN") && !mail(I(), byLink).includes("IBAN") && !mail(linked, byLink, [paid(1200)]).includes(url));
  eq("encaissement : la carte se propose quand la facture a un lien", [linked, I()].map((i) => payable(ledgerOf(i, [], []).byId.get(i.id)! as Parameters<typeof payable>[0], "Client").online), [true, false]);
}
const debits = { prefs: { vat_exempt: false, vat_basis: "debits" as const } };
eq("option sur les débits : factures et avoirs avec TVA, jamais un devis", [doc(I(), debits), doc(avoir("envoyee"), debits), doc(devis("envoyee"), debits), doc(I({ lines: [free] }), debits), doc(I())].map((x) => says(x, "d'après les débits")), [true, true, false, false, false]);
eq("deux taux : la base de chacun est donnée", doc(I({ lines: [line(100), { ...line(50), vat_pct: 10 }] })).totals.map((t) => t.label.replace(/\s/g, " ")), ["Total HT", "TVA 20 % sur 100,00 €", "TVA 10 % sur 50,00 €"]);
ok("mention de TVA du client", says(doc(I(), { billing: { ...buyer, vat_note: "Autoliquidation" } }), "Autoliquidation"));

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
  {
    // Mêmes refus que Finance : pas de trou dans les numéros, pas de F-AAAA datée d'une autre année.
    const next = await agency.createInvoice({ type: "facture", client_id: cid, lines: [line(10)], issue_date: f.issue_date }), n2 = (await agency.updateInvoice(next.id, { status: "envoyee" })).number, other = `${Number(f.issue_date.slice(0, 4)) + 1}-01-05`;
    await agency.updateInvoice(f.id, { status: "brouillon" });
    const l = await invoiceLedger(agency);
    eq("supprimer un brouillon numéroté qui n'est pas le dernier : refusé, et pas proposé", [await refused(agency.deleteInvoice(f.id)), pieceActions(l.byId.get(f.id)!, l).remove], ["invoice_number_kept", false]);
    eq("brouillon déjà numéroté : il garde son année", [await refused(agency.updateInvoice(f.id, { issue_date: other, due_date: other })), await refused(agency.updateInvoice(f.id, { status: "envoyee", issue_date: other, due_date: other }))], ["invoice_year_locked", "invoice_year_locked"]);
    await agency.updateInvoice(f.id, { status: "envoyee" }); await agency.updateInvoice(next.id, { status: "brouillon" }); await agency.deleteInvoice(next.id);
    const again = await agency.createInvoice({ type: "facture", client_id: cid, lines: [line(10)], issue_date: f.issue_date });
    eq("le dernier se supprime, son numéro sert à la suivante", (await agency.updateInvoice(again.id, { status: "envoyee" })).number, n2);
    await agency.updateInvoice(again.id, { status: "brouillon" }); await agency.deleteInvoice(again.id);
  }
  demoFinanceTables().payments.push({ id: "p1", invoice_id: f.id, amount: 200, paid_on: addDays(today, -5), method: "virement", reference: null, note: "note interne", created_by: null, created_at: `${today}T10:00:00Z` }); demoSyncInvoice(f.id);
  const mine = await client.invoicePayments();
  ok("le client lit la date et le montant de ses paiements, rien d'autre", mine.length === 1 && Object.keys(mine[0]).sort().join() === "amount,invoice_id,paid_on");
  const [a, c] = await Promise.all([invoiceLedger(agency), invoiceLedger(client)]);
  eq("reste dû identique pour l'agence et le client", [a.byId.get(f.id)!.due, c.byId.get(f.id)!.due, c.byId.get(f.id)!.paid], [1000, 1000, 200]);
  // Un comptable lit toutes les pièces, brouillons compris, et le détail des paiements ; sans page de Finance qui en montre, rien.
  const books = (permissions: string[]) => new DemoStore({ user: { id: "x", email: "x@demo.invalid" }, demo: true, profile: { ...session.profile, id: "x", role: "finance", client_id: null, permissions } as Profile });
  const rough = await agency.createInvoice({ type: "facture", client_id: cid, lines: [line(10)] }), yes = books(["finance_encaissements"]), no = books(["finance_depenses"]);
  ok("comptable : brouillons et paiements lus", (await yes.invoice(rough.id))?.id === rough.id && (await yes.invoicePayments({ invoiceIds: [f.id] }))[0]?.method === "virement" && (await yes.invoices()).length === (await agency.invoices()).length);
  eq("comptable sans page qui en montre : rien", [await no.invoice(f.id), (await no.invoices()).length, (await no.invoicePayments()).length], [null, 0, 0]);
  const other = (await agency.invoices()).find((i) => i.client_id !== cid)!;
  eq("la pièce d'un autre client est introuvable, comme un brouillon", [await client.invoice(other.id), await client.invoice(rough.id)], [null, null]);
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
  // Client supprimé définitivement : ses numéros ont pu être envoyés, ils ne resservent pas (comme en base).
  const last = await agency.createInvoice({ type: "facture", client_id: cid, lines: [line(10)] }), sent = (await agency.updateInvoice(last.id, { status: "envoyee" })).number;
  await agency.deleteClient(cid);
  const next = await agency.createInvoice({ type: "facture", client_id: other.client_id, lines: [line(10)] });
  eq("le numéro d'un client supprimé ne ressert pas", Number((await agency.updateInvoice(next.id, { status: "envoyee" })).number.slice(7)), Number(sent.slice(7)) + 1);
}
demo().then(() => { console.log(`${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`); if (fail) process.exit(1); }).catch((e) => { console.error(e); process.exit(1); });
