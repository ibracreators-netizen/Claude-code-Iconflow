/**
 * Montants : un seul calcul pour Studio, Finance, le portail client et l'API.
 * Module pur (aucun import) : tout est ramené en centimes entiers avant d'additionner, pour qu'aucun total ne dérive.
 * Même arrondi que la base (fonction SQL invoice_ttc) : au centime le plus proche, le demi-centime vers l'extérieur.
 */

/** Euros → centimes entiers. Une valeur illisible vaut 0. */
export function cents(euros: number): number {
  if (!Number.isFinite(euros)) return 0;
  // toPrecision efface le bruit du calcul flottant : 1,005 € × 100 vaut 100,4999… en mémoire, 100,5 pour nous.
  const c = Math.round(Number((Math.abs(euros) * 100).toPrecision(15)));
  return euros < 0 && c !== 0 ? -c : c;
}

/** Arrondi au centime, en euros. */
export const round2 = (euros: number): number => cents(euros) / 100;

/** Part `num / den` d'un montant en centimes, arrondie au centime (demi vers l'extérieur). */
export function share(amount: number, num: number, den: number): number {
  if (!den) return 0;
  const v = Number(((Math.abs(amount) * Math.abs(num)) / Math.abs(den)).toPrecision(15));
  const r = Math.round(v), sign = Math.sign(amount) * Math.sign(num) * Math.sign(den);
  return r === 0 ? 0 : sign * r;
}

export interface VatGroup { pct: number; ht: number; tva: number }
export interface Amounts { ht: number; tva: number; ttc: number; groups: VatGroup[] }
type Line = { qty: number; unit_price: number; vat_pct: number };

/** Total HT d'une ligne, au centime. */
export const lineHt = (l: Pick<Line, "qty" | "unit_price">): number => round2(l.qty * l.unit_price);

/** Totaux d'une liste de lignes : HT, TVA (par taux) et TTC, en euros au centime. */
export function amounts(lines: readonly Line[]): Amounts {
  const byRate = new Map<number, number>();
  for (const l of lines) {
    const pct = Number.isFinite(l.vat_pct) ? l.vat_pct : 0;
    byRate.set(pct, (byRate.get(pct) ?? 0) + cents(l.qty * l.unit_price));
  }
  const groups = [...byRate].sort((a, b) => b[0] - a[0]).map(([pct, ht]) => ({ pct, ht, tva: share(ht, pct, 100) }));
  const ht = groups.reduce((a, g) => a + g.ht, 0), tva = groups.reduce((a, g) => a + g.tva, 0);
  return { ht: ht / 100, tva: tva / 100, ttc: (ht + tva) / 100, groups: groups.map((g) => ({ pct: g.pct, ht: g.ht / 100, tva: g.tva / 100 })) };
}

/** Partage un montant en `n` parts égales au centime près ; les centimes restants vont sur les premières parts. */
export function splitAmount(total: number, n: number): number[] {
  const parts = Math.max(1, Math.floor(n)), c = cents(total), base = Math.trunc(c / parts), rest = c - base * parts, step = Math.sign(rest);
  return Array.from({ length: parts }, (_, i) => (base + (i < Math.abs(rest) ? step : 0)) / 100);
}
