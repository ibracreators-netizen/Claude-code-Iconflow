/**
 * Exports de Finance : les tableaux des fichiers CSV et l'archive des justificatifs, tirés des mêmes calculs que les écrans
 * (calc.ts). Module sans dépendance serveur : il reçoit le magasin, et se vérifie hors ligne (scripts/finance-selfcheck.ts).
 *
 *  - la somme d'une colonne est le total affiché à l'écran pour la même période ;
 *  - ce qui manque est vide, jamais 0 ; un avoir est en négatif ;
 *  - une pièce numérotée qui ne compte pas (annulée, reprise en brouillon) est listée sans montant : la suite des numéros se lit sans trou ;
 *  - un justificatif illisible est nommé dans l'archive, jamais oublié en silence.
 */
import type { VatGroup } from "@/lib/data/money";
import { CLIENT_STATUS, type InvoiceType } from "@/lib/data/types";
import { canAccess } from "@/lib/permissions";
import { fmt } from "@/lib/utils";
import { canRead, FINANCE_READ } from "./access";
import { buildLedger, clientTotals, csv, dayOf, inRange, INVOICE_STATE, isIssued, NO_TOTALS, reverseVat, REVERSE_PCT, SALE_STATE, saleView, vatShifts, type InvoiceView, type Ledger, type Period, type Range, type SaleView } from "./calc";
import { FINANCE_ERRORS, financeError, refuse } from "./errors";
import { formatCompany } from "./identifiers";
import { pathExt } from "./receipts";
import { isProvisional } from "./rules";
import type { FinanceStore } from "./store";
import { categoryLabel, PAYMENT_METHODS, RECURRENCES, saleName, type ClientBilling, type Expense, type FinanceClient, type FinancePrefs } from "./types";
import { safeName, uniqueName, ZIP_MAX_BYTES, zipStream, type ZipEntry } from "./zip";

/** Un tableau : la première ligne porte les intitulés. À passer à `csv()`. */
export type Table = (string | number | null)[][];
/** Ce qu'il faut pour nommer un client : sa fiche de Studio et ses coordonnées de facturation. */
export interface Names { clients: readonly FinanceClient[]; billing: readonly ClientBilling[] }

const fr = (day: string | null): string | null => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : null);
const pct = (n: number): string => `${String(n).replace(".", ",")} %`;
const company = (n: string | null | undefined): string | null => (n ? formatCompany(n) : null);
const TYPE: Record<InvoiceType, string> = { facture: "Facture", avoir: "Avoir", devis: "Devis" };
const index = ({ clients, billing }: Names) => ({ client: new Map(clients.map((c) => [c.id, c])), billing: new Map(billing.map((b) => [b.client_id, b])) });

/** Une base HT et une TVA par taux présent dans le tableau : c'est ce que demande une déclaration de TVA. */
function rates(groups: readonly VatGroup[]) {
  const list = [...new Set(groups.map((g) => g.pct))].sort((a, b) => b - a);
  return { heads: list.flatMap((p) => [`Base HT ${pct(p)}`, `TVA ${pct(p)}`]), cells: (own: readonly VatGroup[], sign = 1) => list.flatMap((p) => { const g = own.find((x) => x.pct === p); return g ? [sign * g.ht, sign * g.tva] : [null, null]; }) };
}

/** Factures et avoirs datés de la période, dans l'ordre des dates puis des numéros. Encaissé et reste : à ce jour. */
export function invoicesTable(ledger: Ledger, names: Names, r: Range): Table {
  const by = index(names), counts = (v: InvoiceView) => isIssued(v.invoice);
  const list = ledger.views.filter((v) => v.invoice.type !== "devis" && inRange(v.invoice.issue_date, r) && (counts(v) || !isProvisional(v.invoice.number)))
    .sort((a, b) => a.invoice.issue_date.localeCompare(b.invoice.issue_date) || a.invoice.number.localeCompare(b.invoice.number, "fr", { numeric: true }));
  const vat = rates(list.filter(counts).flatMap((v) => v.groups));
  return [
    ["Date", "Type", "Numéro", "Échéance", "Client", "Raison sociale", "SIREN ou SIRET", "N° de TVA", "Facture corrigée", "Total HT", "TVA", "Total TTC", ...vat.heads, "Encaissé TTC à ce jour", "Avoirs TTC", "Reste à encaisser TTC", "État"],
    ...list.map((v) => {
      const i = v.invoice, b = by.billing.get(i.client_id), on = counts(v), credit = i.type === "avoir", s = credit ? -1 : 1;
      return [
        fr(i.issue_date), TYPE[i.type], i.number, credit ? null : fr(i.due_date), by.client.get(i.client_id)?.name ?? null, b?.legal_name ?? null, company(b?.siren), b?.vat_number ?? null,
        credit && i.origin_id ? ledger.byId.get(i.origin_id)?.invoice.number ?? null : null, on ? s * v.ht : null, on ? s * v.tva : null, on ? s * v.ttc : null, ...vat.cells(on ? v.groups : [], s),
        on && !credit ? v.paid : null, on && !credit ? v.credited : null, on && !credit ? v.due : null,
        i.status === "brouillon" ? "Reprise en brouillon : le numéro est gardé" : credit && on ? "Émis" : INVOICE_STATE[v.state],
      ];
    }),
  ];
}

/**
 * Encaissements de la période, à la date du paiement, avec la TVA de chaque paiement par taux. Un avoir qui ne corrige pas tous
 * les taux dans la même proportion ajoute une ligne à 0 € : la TVA de l'argent déjà reçu change, à la date de l'avoir.
 */
export function receiptsTable(ledger: Ledger, names: Names, r: Range): Table {
  const by = index(names), list = ledger.receipts.filter((x) => inRange(x.paid_on, r)).map((x) => ({ x, i: ledger.byId.get(x.invoice_id)!.invoice }))
    .sort((a, b) => a.x.paid_on.localeCompare(b.x.paid_on) || a.i.number.localeCompare(b.i.number, "fr", { numeric: true }));
  const moved = vatShifts(ledger, r).sort((a, b) => a.day.localeCompare(b.day)), vat = rates([...list.map(({ x }) => x), ...moved].flatMap((x) => x.groups));
  return [
    ["Date", "Client", "Raison sociale", "Facture", "Date de la facture", "Montant TTC", "Dont HT", "Dont TVA", ...vat.heads, "Moyen de paiement", "Référence", "Note", "Origine"],
    ...list.map(({ x, i }) => [
      fr(x.paid_on), by.client.get(i.client_id)?.name ?? null, by.billing.get(i.client_id)?.legal_name ?? null, i.number, fr(i.issue_date), x.amount, x.ht, x.tva, ...vat.cells(x.groups),
      x.method ? PAYMENT_METHODS[x.method] : null, x.reference, x.note, x.implicit ? "Facture marquée payée, sans paiement saisi" : "Paiement saisi",
    ]),
    ...moved.map((x) => {
      const i = ledger.byId.get(x.invoice_id)!.invoice;
      return [fr(x.day), by.client.get(i.client_id)?.name ?? null, by.billing.get(i.client_id)?.legal_name ?? null, i.number, fr(i.issue_date), 0, x.ht, x.tva, ...vat.cells(x.groups), null, null, null, `Avoir ${ledger.byId.get(x.credit_id)?.invoice.number ?? ""} : TVA de l'argent déjà reçu`];
    }),
  ];
}

const ofPeriod = (expenses: readonly Expense[], r: Range): Expense[] => expenses.filter((e) => inRange(e.expense_date, r)).sort((a, b) => a.expense_date.localeCompare(b.expense_date) || a.supplier.localeCompare(b.supplier, "fr") || a.id.localeCompare(b.id));
/** Nom de chaque justificatif dans l'archive : date, fournisseur, montant TTC. Les mêmes noms figurent dans le tableau des dépenses. */
export function receiptNames(expenses: readonly Expense[], r: Range): Map<string, string> {
  const taken = new Set<string>();
  return new Map(ofPeriod(expenses, r).flatMap((e): [string, string][] => (e.receipt_path ? [[e.id, uniqueName(`${e.expense_date}_${safeName(e.supplier.toLowerCase(), 50)}_${e.amount_ttc.toFixed(2)}.${pathExt(e.receipt_path) ?? "bin"}`, taken)]] : [])));
}
/** Dépenses datées de la période (payées ou non). « Justificatif » : le nom du fichier dans l'archive, vide s'il manque. */
export function expensesTable(expenses: readonly Expense[], names: Pick<Names, "clients">, r: Range): Table {
  const client = new Map(names.clients.map((c) => [c.id, c.name])), files = receiptNames(expenses, r);
  return [
    ["Date", "Fournisseur", "Désignation", "Catégorie", "Montant HT", "TVA", "Montant TTC", "TVA autoliquidée", "État", "Payée le", "Moyen de paiement", "Échéance", "Régulière", "Client", "Justificatif", "Note"],
    ...ofPeriod(expenses, r).map((e) => [
      fr(e.expense_date), e.supplier, e.label, categoryLabel(e.category), e.amount_ht, e.vat_amount, e.amount_ttc, e.reverse_charge ? "oui" : null, e.status === "payee" ? "Payée" : "À payer", fr(e.paid_on),
      e.method ? PAYMENT_METHODS[e.method] : null, fr(e.due_date), e.recurrence === "aucune" ? null : RECURRENCES[e.recurrence], e.client_id ? client.get(e.client_id) ?? null : null, files.get(e.id) ?? null, e.note,
    ]),
  ];
}

/** Ventes signées pendant la période ; facturé, encaissé et reste : à ce jour. Sans montant saisi, le reste à facturer est inconnu, donc vide. */
export function salesTable(sales: readonly SaleView[], r: Range): Table {
  return [
    ["Signée le", "Vente", "Contact", "Closer", "Setter", "Client dans Studio", "Montant HT", "Facturé HT", "En préparation HT", "Reste à facturer HT", "Encaissé HT", "Encaissé TTC", "Reste à encaisser TTC", "État"],
    ...sales.filter((v) => inRange(dayOf(v.sale.signed_at), r)).sort((a, b) => a.sale.signed_at.localeCompare(b.sale.signed_at) || saleName(a.sale).localeCompare(saleName(b.sale), "fr")).map((v) => [
      fr(dayOf(v.sale.signed_at)), saleName(v.sale), v.sale.contact_name, v.sale.closer_name, v.sale.setter_name, v.sale.client_name, v.sale.amount_ht, v.invoicedHt, v.draftHt, v.sale.amount_ht === null ? null : v.leftHt,
      v.collectedHt, v.collectedTtc, v.due, SALE_STATE[v.state],
    ]),
  ];
}

/** Tous les clients de Studio, leurs coordonnées de facturation, leur activité de la période et ce qu'ils doivent à ce jour. */
export function clientsTable(ledger: Ledger, names: Names, r: Range): Table {
  const by = index(names), totals = clientTotals(ledger, r);
  return [
    ["Client", "Statut dans Studio", "Raison sociale", "Adresse", "Code postal et ville", "Pays", "SIREN ou SIRET", "N° de TVA", "E-mail de facturation", "Délai de paiement (jours)", "Facturé HT", "Encaissé HT", "Encaissé TTC", "À encaisser TTC à ce jour", "Dont en retard", "Trop-perçu à rembourser"],
    ...[...names.clients].sort((a, b) => a.name.localeCompare(b.name, "fr") || a.id.localeCompare(b.id)).map((c) => {
      const b = by.billing.get(c.id), t = totals.get(c.id) ?? NO_TOTALS;
      return [
        c.name, CLIENT_STATUS[c.status] ?? c.status, b?.legal_name ?? null, b?.address ?? null, [b?.postal_code, b?.city].filter(Boolean).join(" ") || null, b?.country ?? null, company(b?.siren), b?.vat_number ?? null,
        b?.email ?? c.contact_email, b?.payment_terms_days ?? null, t.invoicedHt, t.collectedHt, t.collectedTtc, t.due, t.late, t.refund,
      ];
    }),
  ];
}

/**
 * Le détail du calcul de TVA de la période (`vatReport`), ligne par ligne : ventes à l'encaissement (ou à la facture avec
 * l'option débits), et dépenses à leur date de paiement, qui n'est pas toujours dans le même mois que leur date.
 */
export function vatTable(ledger: Ledger, expenses: readonly Expense[], names: Pick<Names, "clients">, r: Range, prefs: FinancePrefs): Table {
  const client = new Map(names.clients.map((c) => [c.id, c.name]));
  const sales = prefs.vat_basis === "debits"
    ? ledger.views.filter((v) => v.invoice.type !== "devis" && isIssued(v.invoice) && inRange(v.invoice.issue_date, r)).map((v) => ({ day: v.invoice.issue_date, i: v.invoice, s: v.invoice.type === "avoir" ? -1 : 1, groups: v.groups }))
    : ledger.receipts.filter((x) => inRange(x.paid_on, r)).map((x) => ({ day: x.paid_on, i: ledger.byId.get(x.invoice_id)!.invoice, s: 1, groups: x.groups }))
      .concat(vatShifts(ledger, r).map((x) => ({ day: x.day, i: ledger.byId.get(x.credit_id)!.invoice, s: 1, groups: x.groups.filter((g) => g.ht !== 0 || g.tva !== 0) })));
  const buys = expenses.filter((e) => inRange(e.paid_on, r) && (e.reverse_charge ? !prefs.outside : !prefs.vat_exempt)).sort((a, b) => a.paid_on!.localeCompare(b.paid_on!) || a.id.localeCompare(b.id));
  return [
    ["Sens", "Date", "Pièce", "Client ou fournisseur", "Taux", "Base HT", "TVA"],
    ...sales.sort((a, b) => a.day.localeCompare(b.day) || a.i.number.localeCompare(b.i.number, "fr", { numeric: true })).flatMap(({ day, i, s, groups }) => groups.map((g) => ["Collectée", fr(day), i.number, client.get(i.client_id) ?? null, pct(g.pct), s * g.ht, s * g.tva])),
    ...buys.filter((e) => !e.reverse_charge).map((e) => [e.vat_amount ? "Récupérable" : "Achat sans TVA", fr(e.paid_on), e.label, e.supplier, null, e.amount_ht, e.vat_amount]),
    ...buys.filter((e) => e.reverse_charge).map((e) => (prefs.vat_exempt ? ["Autoliquidée : à payer", fr(e.paid_on), e.label, e.supplier, pct(REVERSE_PCT), e.amount_ht, reverseVat(e)] : ["Autoliquidée : due et récupérée", fr(e.paid_on), e.label, e.supplier, null, e.amount_ht, null])),
  ];
}

/* ─── Fichiers prêts à télécharger ─────────────────────────────────────── */

type Reads = readonly (keyof typeof FINANCE_READ)[];
/** Les téléchargements de la page « TVA et exports », dans l'ordre, et ce que chacun demande de pouvoir lire. */
export const EXPORTS = {
  factures: { label: "Factures et avoirs", hint: "Chaque pièce émise, TVA par taux, encaissé et reste dû.", needs: ["factures", "paiements", "coordonnees"] },
  encaissements: { label: "Encaissements", hint: "Chaque paiement reçu, avec sa part de TVA.", needs: ["factures", "paiements", "coordonnees"] },
  depenses: { label: "Dépenses", hint: "Chaque dépense datée de la période, payée ou non.", needs: ["depenses"] },
  ventes: { label: "Ventes signées", hint: "Les ventes de Marketing : facturé, encaissé, reste.", needs: ["ventes", "factures", "paiements"] },
  clients: { label: "Clients", hint: "Coordonnées de facturation, facturé, encaissé, reste dû.", needs: ["factures", "paiements", "coordonnees"] },
  tva: { label: "Détail de la TVA", hint: "Ligne par ligne, ce qui compte dans le calcul de la période.", needs: ["factures", "paiements", "depenses"] },
  justificatifs: { label: "Justificatifs", hint: "Les fichiers des dépenses de la période, avec leur liste.", needs: ["depenses", "justificatifs"] },
} as const satisfies Record<string, { label: string; hint: string; needs: Reads }>;
export type ExportKey = keyof typeof EXPORTS;
export const isExportKey = (key: string): key is ExportKey => Object.hasOwn(EXPORTS, key);

type Rights = Parameters<typeof canRead>[0];
/** Ce compte peut-il télécharger ce fichier ? La page n'affiche que ceux-là, et le serveur le vérifie de nouveau. */
export const canExport = (profile: Rights, key: ExportKey): boolean => canAccess(profile, "finance_exports") && EXPORTS[key].needs.every((what) => canRead(profile, what));

export interface ExportFile { filename: string; type: string; body: string | ReadableStream<Uint8Array> }
/** Fabrique un fichier d'export. Un droit manquant ou une lecture impossible lève une erreur : jamais un fichier vide à la place. */
export async function exportFile(store: FinanceStore, key: ExportKey, p: Period, today: string): Promise<ExportFile> {
  if (!canExport(store.session.profile, key)) throw refuse(FINANCE_ERRORS.forbidden_module);
  const books = async () => { const [invoices, payments] = await Promise.all([store.invoices(), store.payments()]); return buildLedger(invoices, payments, today); };
  const names = async (): Promise<Names> => { const [clients, billing] = await Promise.all([store.clients(), store.billing()]); return { clients, billing }; };
  const file = (table: Table): ExportFile => ({ filename: `${key === "tva" ? "detail-tva" : key}-${p.key}.csv`, type: "text/csv; charset=utf-8", body: csv(table) });

  if (key === "factures" || key === "encaissements" || key === "clients") {
    const [ledger, n] = await Promise.all([books(), names()]);
    return file((key === "factures" ? invoicesTable : key === "encaissements" ? receiptsTable : clientsTable)(ledger, n, p));
  }
  if (key === "ventes") { const [ledger, sales] = await Promise.all([books(), store.sales()]); return file(salesTable(sales.map((s) => saleView(s, ledger)), p)); }
  if (key === "tva") { const [ledger, expenses, clients, { prefs }] = await Promise.all([books(), store.expenses(), store.clients(), store.settings()]); return file(vatTable(ledger, expenses, { clients }, p, prefs)); }

  const [expenses, clients] = await Promise.all([store.expenses(), store.clients()]), table = expensesTable(expenses, { clients }, p);
  if (key === "depenses") return file(table);
  const files = receiptNames(expenses, p);
  if (!files.size) throw refuse(`Aucun justificatif n'est rattaché aux dépenses de cette période (${p.label.toLowerCase()}).`);
  return { filename: `justificatifs-${p.key}.zip`, type: "application/zip", body: zipStream(receiptEntries(store, ofPeriod(expenses, p).filter((e) => files.has(e.id)), files, { name: `depenses-${p.key}.csv`, text: csv(table), day: p.to })) };
}

/** Le tableau des dépenses, puis chaque justificatif, lu un par un ; en dernier, la liste de ceux qui n'ont pas pu l'être. */
async function* receiptEntries(store: FinanceStore, expenses: readonly Expense[], files: Map<string, string>, list: { name: string; text: string; day: string }): AsyncGenerator<ZipEntry> {
  const encode = (text: string) => new TextEncoder().encode(text), missing: string[] = [];
  let size = 0;
  yield { name: list.name, data: encode(list.text), day: list.day };
  for (const e of expenses) {
    const name = files.get(e.id)!, lost = (why: string) => missing.push(`${name} : ${e.supplier}, ${fmt.eurCents(e.amount_ttc)}. ${why}`);
    if (size > ZIP_MAX_BYTES - 20 * 1024 * 1024) { lost("L'archive est pleine : télécharge une période plus courte."); continue; }
    try { const data = await store.receiptBytes(e.receipt_path!); size += data.length; yield { name, data, day: e.expense_date }; }
    catch (err) { lost((financeError(err) as Error).message); }
  }
  if (missing.length) yield { name: "A-LIRE-justificatifs-manquants.txt", day: list.day, data: encode(`\uFEFFCes justificatifs n'ont pas pu être ajoutés à l'archive :\r\n\r\n${missing.join("\r\n")}\r\n`) };
}
