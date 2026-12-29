/** Virements reçus : les ranger par ce qu'ils demandent, écrire leur montant et l'heure du relevé. Module pur. */
import { cents } from "@/lib/data/money";
import { isShort, isTaken } from "@/lib/finance/bank";
import { FILED, type Bank, type Movement, type Suggestion } from "@/lib/finance/bank-types";
import { dayOf } from "@/lib/finance/calc";
import { worded, type WhopMonth } from "@/lib/finance/whop-bank";
import { dateFr, euros } from "./format";
import type { Payable } from "./payable";

export interface TransferGroups {
  /** Repris ou baissés par la banque alors qu'un paiement les compte : à corriger d'abord. */
  taken: Movement[];
  /** Reçus en euros, encore sans facture (ou pas en entier). */
  open: Movement[];
  /** De l'agence à elle-même, sans doute : à ranger, jamais à facturer. */
  own: Movement[];
  /** Reçus dans une autre devise : le paiement se saisit en euros, à la main. */
  foreign: Movement[];
  /** Arrivés, pas encore crédités. */
  pending: Movement[];
  /** Plus rien à faire. */
  filed: Movement[];
}
/** Chaque virement est dans un seul groupe, le plus récent d'abord. `isOwn` : voir load.ts, ownTransfers. */
export function transferGroups(bank: Pick<Bank, "movements">, isOwn: (m: Movement) => boolean = (m) => m.own === true): TransferGroups {
  const g: TransferGroups = { taken: [], open: [], own: [], foreign: [], pending: [], filed: [] };
  for (const m of [...bank.movements].sort((a, b) => b.received_on.localeCompare(a.received_on) || a.id.localeCompare(b.id))) {
    if (isTaken(m) || isShort(m)) g.taken.push(m);
    else if (m.status === "en_attente") g.pending.push(m);
    else if (m.status === "annule" || m.reason || m.left <= 0) g.filed.push(m);
    else (isOwn(m) ? g.own : m.currency !== "EUR" ? g.foreign : g.open).push(m); // « de toi à toi » d'abord : un versement en dollars ne se saisit pas comme un paiement
  }
  return g;
}
/** Ce qui attend un geste : le nombre de l'onglet. */
export const gestures = (g: TransferGroups): number => g.taken.length + g.open.length + g.own.length + g.foreign.length;
export const sumLeft = (list: readonly Movement[]): number => list.reduce((a, m) => a + cents(m.left), 0) / 100;

/** « 1 200,00 € », « 650,00 $US ». Une devise que le navigateur ne connaît pas s'écrit avec son code. */
export function money(amount: number, currency: string): string {
  if (currency === "EUR") return euros(amount);
  try { return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(amount); } catch { return `${amount} ${currency}`; }
}
/** Nom du payeur, tel que la banque le donne. */
export const payerName = (m: Pick<Movement, "payer">): string => m.payer?.trim() || "Payeur non précisé";
/** Pourquoi il est rangé. `payout` : un versement de Whop vers la banque. */
export const reasonLabel = (m: Movement, payout = false): string => (m.status === "annule" ? (m.provider === "whop" ? "Remboursé" : "Annulé par la banque") : m.reason === "moi" && payout ? "Versement de Whop" : m.reason ? worded(FILED[m.reason], m.provider === "whop") : "");
/** « 1 500,00 € », « 1 500,00 € + 1 000,00 $US » : une somme par devise, jamais mélangées. */
export function sums(list: readonly { amount: number; currency: string }[]): string {
  const by = new Map<string, number>(); for (const x of list) by.set(x.currency, (by.get(x.currency) ?? 0) + cents(x.amount));
  return [...by].sort(([a], [b]) => Number(b === "EUR") - Number(a === "EUR") || a.localeCompare(b)).map(([currency, n]) => money(n / 100, currency)).join(" + ") || euros(0);
}
/** Ce que les clients ont payé sur Whop dans le mois, ce que Whop a gardé, ce qui reste. null : des frais sont inconnus. */
export function whopFigures(m: WhopMonth): { paid: string; fee: string | null; net: string | null } {
  const all = [...(m.amount || !m.others.length ? [{ currency: "EUR", amount: m.amount, fee: m.unknown ? null : m.fee }] : []), ...m.others], known = all.every((x) => x.fee !== null);
  return { paid: sums(all), fee: known ? sums(all.map((x) => ({ currency: x.currency, amount: x.fee! }))) : null, net: known ? sums(all.map((x) => ({ currency: x.currency, amount: x.amount - x.fee! }))) : null };
}

const S = "\u00a0", clock = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** « aujourd'hui à 14 h 32 », « hier à 9 h 05 », « le 12 déc. 2026 à 8 h 00 », à l'heure de Paris. `short` : « à 14 h 32 » pour aujourd'hui. */
export function readMoment(at: string, short = false): string {
  const now = new Date(), day = dayOf(at), [h, m] = clock.format(new Date(at)).split(":");
  if (short && day === dayOf(now)) return `à ${Number(h)}${S}h${S}${m}`;
  return `${day === dayOf(now) ? "aujourd'hui" : day === dayOf(new Date(now.getTime() - 86400000)) ? "hier" : `le ${dateFr(day)}`} à ${Number(h)}${S}h${S}${m}`;
}

/** Deux factures du même client dont la somme fait exactement ce virement, proposées en tête : un seul appui suffit. */
export function exactPair(s: Suggestion, left: number, byId: ReadonlyMap<string, Payable>): [Payable, Payable] | null {
  if (s.kind !== "choix" || !s.pair) return null;
  const [a, b] = s.invoice_ids.slice(0, 2).map((id) => byId.get(id));
  return a && b && a.due > 0 && b.due > 0 && a.client !== null && a.client === b.client && cents(a.due) + cents(b.due) === cents(left) ? [a, b] : null;
}
