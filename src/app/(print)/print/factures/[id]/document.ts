/**
 * Ce qui s'imprime sur une facture, un devis ou un avoir, dans l'ordre de la page. Module pur : la page ne fait que le mettre en forme.
 * Un champ vide donne une ligne « à compléter » (`todo`), pour les comptes internes seulement : elle n'existe pas dans le document d'un client,
 * et la page ne l'imprime jamais.
 */
import { pieceLinks, pieceName, type InvoiceLedger, type PieceView } from "@/lib/data/invoices";
import { lineHt } from "@/lib/data/money";
import { INVOICE_TYPE } from "@/lib/data/types";
import { isIssued } from "@/lib/finance/calc";
import { splitNote } from "@/lib/finance/paylink";
import { displayNumber, isProvisional } from "@/lib/finance/rules";
import { isAbroad, paysByLink, type ClientBilling, type FinancePrefs, type Issuer } from "@/lib/finance/types";
import { fmt } from "@/lib/utils";

export interface DocInput {
  view: PieceView; ledger: InvoiceLedger;
  issuer: Issuer; prefs: Pick<FinancePrefs, "vat_basis" | "vat_exempt">; billing: ClientBilling | null;
  client: { name: string; city: string; email: string } | null;
  /** Signaler ce qui reste à compléter : comptes internes seulement. */
  hints: boolean;
}
/** `piece` : numéro cité en fin de ligne, à ne pas couper. */
export interface DocLine { text: string; piece?: string; todo?: true }
export interface DocRow { label: string; value: string }
export interface PieceDoc {
  /** « Facture F-2026-0001 » ou « Brouillon de facture » : pied de page et nom du fichier. */
  name: string; kind: string; number: string; subtitle: DocLine[]; watermark: string | null; facts: DocRow[];
  issuer: { name: string; lines: DocLine[] }; client: { name: string; lines: DocLine[] };
  /** Franchise de TVA : ni colonne TVA, ni « HT ». */
  exempt: boolean;
  rows: { id: string; label: string; qty: string; unit: string; vat: string; ht: string }[];
  totals: DocRow[]; total: DocRow;
  /** Avoirs et paiements, puis ce qu'il reste ; vide tant que rien n'a été payé ni déduit. */
  settled: DocRow[]; rest: DocRow | null;
  bank: { rows: DocRow[]; todo: DocLine[] } | null;
  /** Paiement par lien, tant qu'il reste quelque chose à payer. */
  online: { url: string | null; todo: DocLine[] } | null;
  notes: string | null; mentions: string[]; terms: DocLine[];
  /** Il reste quelque chose à compléter (toujours faux pour un client). */
  incomplete: boolean;
}

/** Conditions imprimées tant que Finance › Réglages n'en donne pas d'autres (texte d'origine de la page). */
export const DEFAULT_TERMS = "Paiement par virement bancaire. En cas de retard de paiement, pénalités au taux légal en vigueur et indemnité forfaitaire de recouvrement de 40 €. Pas d'escompte pour paiement anticipé.";
/** Les mêmes, pour des clients qui paient par lien. */
export const LINK_TERMS = DEFAULT_TERMS.replace("Paiement par virement bancaire.", "Paiement en ligne, par le lien indiqué sur la facture.");
export const defaultTerms = (e: Pick<Issuer, "pay_by">): string => (paysByLink(e) ? LINK_TERMS : DEFAULT_TERMS);

/** N° de TVA d'un pays de l'Union européenne : son titulaire déclare lui-même la TVA d'un prestataire étranger. */
const EU_VAT = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK)\s*[0-9A-Z]/i;
type Raw = string | null | undefined | false;
const text = (...values: Raw[]): DocLine[] => values.flatMap((v) => (v && v.trim() ? [{ text: v.trim() }] : []));
/** SIREN ou SIRET par groupes, IBAN par quatre ; une valeur d'une autre forme reste telle que saisie. */
export const companyId = (v: string): string => { const s = v.replace(/\s/g, ""), m = /^(\d{3})(\d{3})(\d{3})(\d{5})?$/.exec(s); return m ? m.slice(1).filter(Boolean).join(" ") : v.trim(); };
export const ibanText = (v: string): string => v.replace(/\s/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
const capitalText = (v: string) => (v.trim() ? `au capital de ${/€|eur/i.test(v) ? v.trim() : `${v.trim()} €`}` : "");
const place = (...parts: Raw[]) => parts.filter(Boolean).join(" ");
const abroad = (country: Raw) => isAbroad(country || null);
/** États-Unis, Canada, Royaume-Uni : la ville avant le code postal (« Austin, TX 73301 »). */
const town = (code: Raw, city: Raw, country: Raw) => (/^([ée]tats[- ]unis|usa|united states|canada|royaume[- ]uni|united kingdom)/i.test((country || "").trim()) ? [city, code].filter(Boolean).join(", ") : place(code, city));

export function pieceDocument({ view: v, ledger, issuer: e, prefs, billing: b, client, hints }: DocInput): PieceDoc {
  const i = v.invoice, invoice = i.type === "facture", draft = i.status === "brouillon", off = i.status === "annulee";
  const { origin, credits } = pieceLinks(v, ledger), exempt = prefs.vat_exempt && v.tva === 0, foreign = abroad(e.country);
  const todo = (label: string, ok: unknown): DocLine[] => (hints && !ok ? [{ text: `${label} à compléter`, todo: true }] : []);
  const euros = fmt.eurCents, day = fmt.dateLong;

  const issuer = { name: e.legal_name.trim() || "icon-flow", lines: [
    ...todo("Raison sociale", e.legal_name.trim()),
    ...text(place(e.legal_form.trim(), capitalText(e.capital)), ...e.address.split("\n"), town(e.postal_code, e.city, e.country), foreign && e.country),
    ...todo("Adresse", e.address.trim() && e.postal_code.trim() && e.city.trim()),
    ...(foreign ? [...text(e.rcs && `N° d'enregistrement : ${e.rcs.trim()}`, e.tax_id && `Identifiant fiscal : ${e.tax_id.trim()}`), ...todo("N° d'enregistrement", e.rcs.trim())] : [...text(e.siret && `SIRET ${companyId(e.siret)}`), ...todo("SIRET", e.siret.trim())]),
    ...text(!foreign && e.rcs && (/^r\.?c\.?s|^rm\b/i.test(e.rcs.trim()) ? e.rcs : `RCS ${e.rcs.trim()}`), e.vat_number && `N° TVA ${e.vat_number}`),
    ...(prefs.vat_exempt ? [] : todo("N° de TVA", e.vat_number.trim())),
    ...text(e.email || "contact@icon-flow.fr", e.phone),
  ] };
  const buyer = { name: b?.legal_name?.trim() || client?.name || "—", lines: [
    ...todo("Raison sociale", b?.legal_name?.trim()),
    ...text(...(b?.address ?? "").split("\n"), town(b?.postal_code, b?.city || client?.city, b?.country), abroad(b?.country) && b?.country),
    ...todo("Adresse", b?.address?.trim() && b.postal_code?.trim() && b.city?.trim()),
    ...text(b?.siren && `${b.siren.length > 9 ? "SIRET" : "SIREN"} ${companyId(b.siren)}`, b?.vat_number && `N° TVA ${b.vat_number}`),
    ...(abroad(b?.country) ? todo("N° de TVA", b?.vat_number?.trim()) : todo("SIREN", b?.siren?.trim())),
    // Un vendeur hors de France sans TVA : c'est le client professionnel qui la doit, avec son propre numéro.
    ...(foreign && exempt && !abroad(b?.country) ? todo("N° de TVA", b?.vat_number?.trim()) : []),
    ...text(b?.email || client?.email),
  ] };

  const from = origin ? displayNumber(origin) : null;
  const subtitle: DocLine[] = from ? [{ text: i.type === "avoir" ? "Avoir sur la facture" : "Suite au devis", piece: from }] : i.type === "avoir" ? todo("Facture corrigée", from) : [];
  const facts = [
    { label: "Date d'émission", value: day(i.issue_date) },
    ...(i.type === "avoir" ? [] : [{ label: i.type === "devis" ? "Valable jusqu'au" : "Échéance", value: day(i.due_date) }]),
    ...(i.type === "devis" && i.status === "payee" && i.paid_at ? [{ label: "Accepté le", value: day(i.paid_at) }] : []),
  ];

  // Avoirs et paiements se déduisent d'une facture émise ; un devis ou un avoir n'a rien à payer.
  const settled = invoice && !draft && !off ? [
    ...credits.filter((c) => isIssued(c.invoice)).map((c) => ({ label: `Avoir ${displayNumber(c.invoice)}`, value: euros(-c.ttc) })),
    ...v.receipts.map((r) => ({ label: `${r.amount < 0 ? "Remboursé" : "Payé"} le ${day(r.paid_on)}`, value: euros(-r.amount) })),
  ] : [];
  const note = invoice ? splitNote(i.notes) : { link: null, text: i.notes?.trim() ?? "" }, byLink = !!note.link || paysByLink(e);
  const online = invoice && !off && byLink && (draft || v.due > 0) ? { url: note.link, todo: todo("Lien de paiement", note.link) } : null;
  const bank = invoice && !off && !byLink ? {
    rows: [{ label: "IBAN", value: ibanText(e.iban) }, { label: "BIC", value: e.bic.trim() }, { label: "Banque", value: e.bank.trim() }, { label: "Référence", value: isProvisional(i.number) || !e.iban.trim() ? "" : i.number }].filter((r) => r.value),
    todo: todo("IBAN", e.iban.trim()),
  } : null;
  const terms = i.type === "avoir" ? [] : text(...(e.terms.trim() || defaultTerms(e)).split("\n"));

  const doc = {
    name: isProvisional(i.number) ? pieceName(i) : `${INVOICE_TYPE[i.type]} ${i.number}`, kind: INVOICE_TYPE[i.type], number: displayNumber(i), subtitle, facts, issuer, client: buyer, exempt,
    watermark: draft ? "Brouillon" : off && i.type !== "devis" ? (invoice ? "Annulée" : "Annulé") : null,
    rows: i.lines.map((l) => ({ id: l.id, label: l.label || "—", qty: fmt.num(l.qty), unit: euros(l.unit_price), vat: `${fmt.num(l.vat_pct)} %`, ht: euros(lineHt(l)) })),
    // En franchise, il n'y a ni HT ni TTC : un seul total, et la mention légale.
    totals: exempt ? [] : [{ label: "Total HT", value: euros(v.ht) }, ...v.groups.map((g) => ({ label: `TVA ${fmt.num(g.pct)} %${v.groups.length > 1 ? ` sur ${euros(g.ht)}` : ""}`, value: euros(g.tva) }))],
    total: { label: exempt ? "Total" : "Total TTC", value: euros(v.ttc) },
    settled, rest: settled.length ? (v.refund ? { label: "À rembourser", value: euros(v.refund) } : { label: "Reste dû", value: euros(v.due) }) : null,
    bank, online, notes: note.text || null,
    mentions: text("Prestation de services", exempt && !foreign && "TVA non applicable, article 293 B du CGI",
      // Hors de France, l'article 293 B ne s'applique pas. La mention choisie sur la fiche du client passe avant celle-ci.
      exempt && foreign && !b?.vat_note?.trim() && (EU_VAT.test((b?.vat_number ?? "").trim()) ? "Auto-liquidation : TVA due par le client" : "Sans TVA : prestataire établi hors de France"),
      prefs.vat_basis === "debits" && !prefs.vat_exempt && i.type !== "devis" && v.tva !== 0 && "Option pour le paiement de la taxe d'après les débits", b?.vat_note).map((l) => l.text),
    terms,
  };
  return { ...doc, incomplete: [...subtitle, ...issuer.lines, ...buyer.lines, ...(bank?.todo ?? []), ...(online?.todo ?? []), ...terms].some((l) => l.todo) };
}
