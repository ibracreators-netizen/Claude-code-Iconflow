import { amounts, round2, type Amounts } from "@/lib/data/money";
import type { InvoiceLine } from "@/lib/data/types";
import { joinNote, linkError, splitNote } from "@/lib/finance/paylink";
import { amountText, rateText, readAmount, readQuantity, readRate } from "../../_lib/amount";

/** Une ligne pendant la saisie : du texte, tel que tapé. `minus` : une remise, saisie en positif (le clavier d'un téléphone n'a pas de signe moins). */
export interface Row { id: string; label: string; qty: string; price: string; vat: string; minus: boolean }
export interface Draft { client_id: string; prospect_id: string | null; issue_date: string; due_date: string; notes: string; /** Lien où le client paie (facture seulement). */ link: string; rows: Row[] }
/** Ce que l'éditeur sait de la pièce enregistrée. */
export interface SavedPiece { id: string; type: "facture" | "devis" | "avoir"; updated_at: string; client_id: string; prospect_id: string | null; issue_date: string; due_date: string; notes: string | null; lines: InvoiceLine[] }

export const blankRow = (id: string, vat: string, minus = false): Row => ({ id, label: minus ? "Remise" : "", qty: "1", price: "", vat, minus });
const toRow = (l: InvoiceLine): Row => ({ id: l.id, label: l.label, qty: rateText(l.qty), price: amountText(Math.abs(l.unit_price)), vat: rateText(l.vat_pct), minus: l.unit_price < 0 });
export function draftOf(i: SavedPiece, vat: string): Draft {
  const note = i.type === "facture" ? splitNote(i.notes) : { link: null, text: i.notes ?? "" };
  return { client_id: i.client_id, prospect_id: i.prospect_id, issue_date: i.issue_date, due_date: i.due_date, notes: note.text, link: note.link ?? "", rows: i.lines.length ? i.lines.map(toRow) : [blankRow("premiere", vat)] };
}

/** Une ligne sans désignation ni prix n'est pas encore une ligne : elle ne s'enregistre pas. */
const empty = (r: Row): boolean => !r.label.trim() && !r.price.trim();
/** La ligne lue, ou null si un nombre ne se lit pas. Une quantité ou un prix pas encore saisi vaut 0 dans l'aperçu. */
export function readRow(r: Row): { qty: number; unit_price: number; vat_pct: number } | null {
  const price = r.price.trim() ? readAmount(r.price) : 0, qty = r.qty.trim() ? readQuantity(r.qty) : 0, vat = readRate(r.vat);
  return price === null || qty === null || vat === null ? null : { qty, unit_price: r.minus ? -Math.abs(price) : price, vat_pct: vat };
}
/** Total HT d'une ligne pendant la saisie ; null : illisible. */
export const rowHt = (r: Row): number | null => { const l = readRow(r); return l && round2(l.qty * l.unit_price); };
/** Totaux pendant la saisie ; null si une ligne ne se lit pas : un total faux serait pire que pas de total. */
export function draftTotals(rows: readonly Row[]): Amounts | null {
  const lines = rows.filter((r) => !empty(r)).map(readRow);
  return lines.every((l) => l !== null) ? amounts(lines) : null;
}

/** Ce qui part au serveur, ou la première chose à corriger. */
export function draftPayload(d: Draft): { error: string } | { error: null; lines: { id: string; label: string; qty: number; unit_price: number; vat_pct: number }[] } {
  const lines = [];
  for (const [n, r] of d.rows.entries()) {
    if (empty(r)) continue;
    const at = d.rows.length > 1 ? `Ligne ${n + 1} : ` : "";
    if (!r.price.trim()) return { error: `${at}complète le prix (0 si c'est offert).` };
    if (!r.qty.trim()) return { error: `${at}complète la quantité.` };
    const l = readRow(r);
    if (!l) return { error: `${at}un nombre n'est pas lisible. Écris par exemple 1 500,50.` };
    lines.push({ id: r.id === "premiere" ? "" : r.id, label: r.label, ...l });
  }
  const link = linkError(d.link);
  return link ? { error: link } : { error: null, lines };
}
/** Empreinte de la saisie : deux écritures du même contenu (« 1500 » et « 1 500,00 ») donnent la même. */
export const printOf = (d: Draft): string => JSON.stringify([d.client_id, d.prospect_id, d.issue_date, d.due_date, joinNote(d.notes, d.link), d.link.trim(), d.rows.filter((r) => !empty(r)).map((r) => { const l = readRow(r); return [r.label.trim(), ...(l && r.price.trim() && r.qty.trim() ? [l.qty, l.unit_price, l.vat_pct] : [r.qty, r.price, r.vat])]; })]);
