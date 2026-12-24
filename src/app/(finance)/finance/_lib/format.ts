/** Écritures communes des pages de Finance : montants, dates, nombres. Ce qui manque s'écrit « — », jamais 0. Module pur. */
import { cents, round2 } from "@/lib/data/money";
import { fmt } from "@/lib/utils";

export const NONE = "—";

/** « 1 234,50 € », ou « — ». */
export const euros = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? NONE : fmt.eurCents(n));
/** « 24 déc. 2026 », ou « — ». Accepte un jour (AAAA-MM-JJ) ou un instant. */
export const dateFr = (d: string | Date | null | undefined): string => (d ? fmt.date(d, { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" }) : NONE);
/** « 1 facture », « 3 factures », « 2 avoirs émis » (`many` quand il ne suffit pas d'ajouter un s). */
export const plural = (n: number, one: string, many = `${one}s`): string => `${fmt.num(n)} ${Math.abs(n) > 1 ? many : one}`;
/** « 20 % », « 5,5 % ». */
export const rate = (pct: number): string => `${String(pct).replace(".", ",")} %`;

const signedPct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });
const signedEur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", signDisplay: "exceptZero" });
/**
 * Évolution entre deux montants. En pourcentage quand il a un sens (départ positif, arrivée positive ou nulle), sinon en euros :
 * « +300 % » d'un résultat négatif à un résultat positif ne veut rien dire. null si l'un des deux manque.
 */
export function evolution(now: number | null | undefined, before: number | null | undefined): { way: "up" | "down" | "flat"; text: string } | null {
  if (now === null || now === undefined || before === null || before === undefined) return null;
  const a = cents(now), b = cents(before), way = a > b ? "up" : a < b ? "down" : "flat";
  if (way === "flat") return { way, text: "Stable" };
  if (b > 0 && a >= 0 && Math.round((Math.abs(a - b) / b) * 100) > 0) return { way, text: signedPct.format((a - b) / b) };
  return { way, text: signedEur.format(round2(now - before)) };
}
