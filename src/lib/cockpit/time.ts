/**
 * Les périodes du cockpit. Une période en cours n'est jamais comparée à des périodes plus longues qu'elle :
 *  - les leads, les rendez-vous et les ventes ont une heure : la période s'arrête maintenant, et celles d'avant à la même heure ;
 *  - l'argent n'a qu'un jour, et tombe souvent une fois par mois : elle va du même jour au même jour, mois après mois ;
 *  - les relevés du jour (vues, pub, pas) attendent que la journée soit finie : elle s'arrête hier.
 */
import { addDays, addMonths, dayOf, type Range } from "@/lib/finance/calc";

/** Période numéro `i` (0 : la période en cours, 1 : la précédente…) de `days` jours. */
export const span = (today: string, days: number, i = 0): Range => { const to = addDays(today, -i * days); return { from: addDays(to, 1 - days), to }; };

/** Période numéro `i` de `months` mois, du même jour au même jour : ce qui tombe le 1er de chaque mois y est toujours une fois. */
export const monthly = (today: string, months: number, i = 0): Range => ({ from: addDays(addMonths(today, -(i + 1) * months), 1), to: addMonths(today, -i * months) });
/** Un morceau de temps, en instants : [from, to[. */
export interface Slice { from: string; to: string }
/** Les `days` derniers jours à l'heure près, comme Marketing › KPI (une minute de marge pour ce qui arrive à l'instant). */
export const rolling = (now: string, days: number, i = 0): Slice => { const at = (n: number) => new Date(Date.parse(now) - n * days * 86_400_000).toISOString(); return { from: at(i + 1), to: i ? at(i) : new Date(Date.parse(now) + 60_000).toISOString() }; };

/** L'instant (ISO, UTC) où commence un jour à Paris. L'heure change toujours après minuit : un seul des deux décalages convient. */
export function parisStart(day: string): string {
  const noon = Date.parse(`${day}T00:00:00Z`), summer = noon - 2 * 3_600_000;
  return new Date(dayOf(summer) === day ? summer : noon - 3_600_000).toISOString();
}
/** Les mêmes jours, en instants : [from, to[, comme l'attendent les calculs de Marketing. */
export const instants = (r: Range): Slice => ({ from: parisStart(r.from), to: parisStart(addDays(r.to, 1)) });

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** « 24 déc. », « 1er janv. » */
export const shortDay = (day: string): string => { const [, m, d] = day.split("-").map(Number); return `${d === 1 ? "1er" : d}\u00a0${MONTHS[m - 1]}`; };
const HOUR = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** « 8 h 12 », à l'heure de Paris. */
export const clock = (at: string): string => { const [h, m] = HOUR.format(new Date(at)).split(":"); return `${Number(h)}\u00a0h\u00a0${m}`; };
/** « 18–24 déc. », « 25 nov.–24 déc. » */
export const spanLabel = (r: Range): string => (r.from.slice(0, 7) === r.to.slice(0, 7) ? `${Number(r.from.slice(8))}–${Number(r.to.slice(8))}\u00a0${MONTHS[Number(r.to.slice(5, 7)) - 1]}` : `${shortDay(r.from)}–${shortDay(r.to)}`);

/** Lundi de la semaine d'un jour. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
/** Les `count` dernières semaines complètes (lundi à dimanche), la plus ancienne d'abord. La semaine en cours n'est jamais complète. */
export const fullWeeks = (today: string, count: number): Range[] => { const monday = mondayOf(today); return Array.from({ length: count }, (_, i) => { const from = addDays(monday, -7 * (count - i)); return { from, to: addDays(from, 6) }; }); };
