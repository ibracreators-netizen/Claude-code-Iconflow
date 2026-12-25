/** Écrire un chiffre comme on le dit. Espaces insécables partout où une valeur ne doit pas être coupée. */
import { fmt } from "@/lib/utils";

const S = "\u00a0", dec = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
/** « 1 234 € » ; les petits montants gardent leurs centimes (« 4,35 € »). */
export const eur = (n: number): string => (Math.abs(n) < 20 && !Number.isInteger(n) ? fmt.eurCents(n) : fmt.eur(n || 0));
export const whole = (n: number): string => fmt.num(Math.round(n) || 0);
export const one = (n: number): string => dec.format(n || 0);
export const pc = (n: number): string => `${whole(n)}${S}%`;
/** 0 et 1 au singulier, 2 au pluriel. */
export const s = (n: number, plural = "s", single = ""): string => (Math.abs(n) >= 2 ? plural : single);
export const pl = (n: number, one: string, many = `${one}s`): string => `${whole(n)}${S}${Math.abs(Math.round(n)) >= 2 ? many : one}`;
/** 7,33 → « 7 h 20 ». */
export const hm = (hours: number): string => { const m = Math.round(hours * 60), h = Math.floor(m / 60); return m % 60 ? `${h}${S}h${S}${String(m % 60).padStart(2, "0")}` : `${h}${S}h`; };
/** Ce qui manque pour faire le compte, dit simplement. */
export const lacking = (hours: number): string => {
  const m = Math.round(hours * 60);
  if (m < 10) return "quelques minutes";
  if (m < 23) return "un quart d'heure";
  if (m < 40) return "une demi-heure";
  if (m < 50) return "trois quarts d'heure";
  if (m < 60) return "presque une heure";
  if (m < 70) return "une heure";
  if (m >= 105 && m < 120) return "presque deux heures";
  return hm(hours);
};
/** 0,6 → « 3 semaines », 1,6 → « 1 mois et demi », 4,1 → « 4 mois ». */
export const months = (n: number): string => {
  if (n <= 0) return `0${S}mois`;
  if (n < 0.9) { const w = Math.round(n * 4.345); return w < 1 ? "quelques jours" : `${w}${S}semaine${s(w)}`; }
  if (n >= 24) return `${Math.floor(n / 12)}${S}ans`;
  const half = Math.round(n * 2) / 2;
  return half < 6 && half % 1 ? `${Math.floor(half)}${S}mois et demi` : `${Math.round(n)}${S}mois`;
};
const NUMBERS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];
export const inWords = (n: number): string => NUMBERS[n] ?? whole(n);
export const join = (list: readonly string[]): string => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} et ${list.at(-1)}`);
/** Zéro se dit : « aucune facture », pas « 0 facture ». */
export const some = (n: number, one: string, many = `${one}s`, feminine = false): string => (n ? pl(n, one, many) : `${feminine ? "aucune" : "aucun"} ${one}`);
/** « le 12 déc. » en fin de phrase : un seul point. */
export const stops = (t: string): string => t.replace(/(\p{L})\.\.(?!\.)/gu, "$1.");
export const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
