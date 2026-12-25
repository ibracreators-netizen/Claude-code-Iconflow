/**
 * Les périodes du cockpit : des jours civils à Paris qui se suivent sans trou, aujourd'hui compris dans la dernière.
 */
import { addDays, dayOf, type Range } from "@/lib/finance/calc";

/** Période numéro `i` (0 : la période en cours, 1 : la précédente…) de `days` jours. */
export const span = (today: string, days: number, i = 0): Range => { const to = addDays(today, -i * days); return { from: addDays(to, 1 - days), to }; };

/** L'instant (ISO, UTC) où commence un jour à Paris. L'heure change toujours après minuit : un seul des deux décalages convient. */
export function parisStart(day: string): string {
  const noon = Date.parse(`${day}T00:00:00Z`), summer = noon - 2 * 3_600_000;
  return new Date(dayOf(summer) === day ? summer : noon - 3_600_000).toISOString();
}
/** Les mêmes jours, en instants : [from, to[, comme l'attendent les calculs de Marketing. */
export const instants = (r: Range): { from: string; to: string } => ({ from: parisStart(r.from), to: parisStart(addDays(r.to, 1)) });

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** « 24 déc. », « 1er janv. » */
export const shortDay = (day: string): string => { const [, m, d] = day.split("-").map(Number); return `${d === 1 ? "1er" : d}\u00a0${MONTHS[m - 1]}`; };
/** « 18–24 déc. », « 25 nov.–24 déc. » */
export const spanLabel = (r: Range): string => (r.from.slice(0, 7) === r.to.slice(0, 7) ? `${Number(r.from.slice(8))}–${Number(r.to.slice(8))}\u00a0${MONTHS[Number(r.to.slice(5, 7)) - 1]}` : `${shortDay(r.from)}–${shortDay(r.to)}`);

/** Lundi de la semaine d'un jour. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
/** Les `count` dernières semaines complètes (lundi à dimanche), la plus ancienne d'abord. La semaine en cours n'est jamais complète. */
export const fullWeeks = (today: string, count: number): Range[] => { const monday = mondayOf(today); return Array.from({ length: count }, (_, i) => { const from = addDays(monday, -7 * (count - i)); return { from, to: addDays(from, 6) }; }); };
