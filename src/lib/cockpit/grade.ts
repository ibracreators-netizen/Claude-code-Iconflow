/**
 * De la valeur au pourcentage, du pourcentage à la couleur. Tout le cockpit passe par ici.
 *
 *  - face à un objectif ou à un repère : 100 % quand il est atteint, vert dès les trois quarts environ, rouge sous la moitié ;
 *  - face à ta normale : 67 % quand tu fais comme d'habitude (à moins de 5 % près), c'est-à-dire juste au vert ;
 *  - quand ta normale est une perte : perdre moins est orange, perdre autant ou plus reste rouge.
 */
import { ZONE_FROM, type Basis, type MetricKey, type Zone } from "./types";
import { METRICS, type MetricDef } from "./catalogue";

export const clamp = (n: number, min = 0, max = 100): number => Math.min(max, Math.max(min, n));
export const zoneOf = (pct: number | null): Zone | null => (pct === null ? null : pct >= ZONE_FROM.vert ? "vert" : pct >= ZONE_FROM.orange ? "orange" : "rouge");

/** Combien la valeur vaut face à sa référence : 1 = pareil, plus = mieux. null : la comparaison n'a pas de sens. */
export function ratio(value: number, ref: number, better: MetricDef["better"]): number | null {
  if (better === "moins") return value <= 0 ? Infinity : ref > 0 ? ref / value : null;
  if (ref > 0) return Math.max(0, value) / ref;
  // D'habitude rien, ou une perte : gagner est mieux, perdre reste une perte, et rien contre rien ne se compare pas.
  return value > 0 ? Infinity : ref < 0 || value < 0 ? 0 : null;
}

/** En dessous de 5 % d'écart, c'est comme d'habitude. */
export const SAME = 0.05;
export interface Reference { basis: Basis; ref: number | null }
/** Note de 0 à 100. `value` et `ref` dans la même unité et sur la même durée. */
export function grade(key: MetricKey, value: number | null, against: Reference | null): number | null {
  const { better, curve } = METRICS[key];
  if (value === null || better === null || !against) return null;
  if (against.basis === "mesure") return Math.round(clamp(key === "energie" ? (value / 5) * 100 : value));
  if (against.ref === null) return null;
  const floor = curve?.floor;
  if (against.basis !== "normale" && floor !== undefined && against.ref > floor) return Math.round(clamp((100 * (value - floor)) / (against.ref - floor)));
  if (against.basis === "normale" && better === "plus" && against.ref < 0 && value <= 0) { const gained = (value - against.ref) / -against.ref; return gained < SAME ? 0 : Math.round(34 + 32 * gained); }
  const r = ratio(value, against.ref, better);
  if (r === null) return null;
  if (against.basis !== "normale") return Math.round(clamp(100 * r ** 1.5));
  const kept = r ** (curve?.power ?? 1);
  return Math.abs(kept - 1) < SAME ? 67 : Math.round(clamp(67 * kept));
}

/** Deux chiffres significatifs : 1 637 → 1 600. Une estimation ne se donne pas à l'euro près. */
export function twoDigits(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / step) * step;
}
export const median = (list: readonly number[]): number | null => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** Arrondi d'affichage, sans « -0 ». */
export const round = (n: number, digits = 2): number => { const p = 10 ** digits; return Math.round((n + Number.EPSILON * Math.sign(n)) * p) / p || 0; };
