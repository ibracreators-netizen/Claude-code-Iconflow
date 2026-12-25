/** Écritures du cockpit : valeurs avec leur unité, évolutions, dates. Ce qui manque s'écrit « — », jamais 0. Module pur. */
import type { Metric, Unit, Zone } from "@/lib/cockpit/types";
import { fmt } from "@/lib/utils";

export const NONE = "—";
const one = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const field = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const S = "\u00a0"; // espace insécable : un nombre ne se sépare jamais de son unité

/** « 6 h 10 », « 7 h ». */
export function hours(v: number): string {
  const total = Math.round(v * 60), h = Math.trunc(total / 60), m = Math.abs(total % 60);
  return m ? `${h}${S}h${S}${String(m).padStart(2, "0")}` : `${h}${S}h`;
}
const big = (v: number) => (Math.abs(v) >= 1e6 ? compact.format(v) : whole.format(v));
/** Une valeur avec son unité : « 1 234 € », « 43 % », « 6 h 10 », « 3,4 mois ». */
export function valueText(v: number | null | undefined, unit: Unit): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NONE;
  switch (unit) {
    case "eur": return `${big(v)}${S}€`;
    case "pct": return `${whole.format(v)}${S}%`;
    case "heures": return hours(v);
    case "minutes": return `${whole.format(v)}${S}min`;
    case "mois": return `${one.format(v)}${S}mois`;
    case "note": return `${one.format(v)}${S}/${S}5`;
    case "bpm": return `${whole.format(v)}${S}bpm`;
    case "ms": return `${whole.format(v)}${S}ms`;
    case "jours": return `${one.format(v)}${S}j`;
    default: return big(v);
  }
}
/** Valeur coupée en deux pour l'affichage en grand : le nombre, puis l'unité en plus petit. « 6 h 10 » reste d'un bloc. */
export function valueParts(v: number | null, unit: Unit): [string, string] {
  const text = valueText(v, unit);
  if (v === null || unit === "heures" || unit === "nombre" || unit === "pas") return [text, ""];
  const cut = text.lastIndexOf(S, unit === "note" ? text.length - 3 : undefined);
  return cut < 0 ? [text, ""] : [text.slice(0, cut), text.slice(cut)];
}

/** Évolution depuis la période d'avant : en pour cent pour une quantité, en points pour un taux, dans son unité sinon. */
export function change(m: Pick<Metric, "value" | "before" | "unit">): { way: "up" | "down" | "flat"; text: string } | null {
  const { value: a, before: b, unit } = m;
  if (a === null || b === null) return null;
  const diff = a - b, way = (d: number) => (d > 0 ? "up" : d < 0 ? "down" : "flat");
  if (unit === "pct") { const p = Math.round(diff); return { way: way(p), text: p ? `${Math.abs(p)}${S}${Math.abs(p) > 1 ? "points" : "point"}` : "stable" }; }
  if (unit === "heures") { const p = Math.round(diff * 60); return { way: way(p), text: p ? (Math.abs(p) >= 60 ? hours(Math.abs(p) / 60) : `${Math.abs(p)}${S}min`) : "stable" }; }
  if (unit === "eur" || unit === "nombre" || unit === "minutes" || unit === "pas") {
    if (b > 0 && a >= 0) { const p = Math.round((diff / b) * 100); return { way: way(p), text: p ? `${whole.format(Math.abs(p))}${S}%` : "stable" }; }
    return { way: way(Math.round(diff)), text: Math.round(diff) ? valueText(Math.abs(diff), unit) : "stable" };
  }
  const p = Math.round(diff * 10) / 10;
  return { way: way(p), text: p ? one.format(Math.abs(p)) : "stable" };
}

export const ZONE_WORD: Record<Zone, string> = { vert: "Au vert", orange: "À surveiller", rouge: "Au rouge" };

/** « vendredi 25 décembre » pour un jour AAAA-MM-JJ, sans décalage de fuseau. */
export const longDay = (day: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
/** « 20 déc. », avec l'année si ce n'est pas celle-ci. */
export const shortDay = (day: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: day.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
/** « aujourd'hui à 8 h 12 », « hier à 23 h 05 », « le 20 déc. à 8 h 12 » : à l'heure de Paris. */
export function moment(at: string, now = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d), d = new Date(at), that = day(d);
  const [h, m] = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).split(":");
  return `${that === day(now) ? "aujourd'hui" : that === day(new Date(now.getTime() - 86_400_000)) ? "hier" : `le ${shortDay(that)}`} à ${Number(h)}${S}h${S}${m}`;
}
/** « à l'instant », « il y a 5 jours » : fraîcheur d'une source. */
export const ago = (at: string) => fmt.relative(at);
export const firstUp = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Un nombre et son unité ne se séparent pas en fin de ligne : « 10 000 € », « 6 h 10 », « 34 % ». */
export const tidy = (text: string) => text.replace(/(\d) (?=\d{3}(\D|$)|h\b|min\b|€|%)/g, `$1${S}`).replace(/(\bh) (?=\d)/g, `$1${S}`).replace(/ (?=[:;?!»])/g, S).replace(/« /g, `«${S}`);

/** Nombre → texte d'un champ (« 7,5 ») ; "" s'il manque. */
export const fieldText = (n: number | null | undefined) => (n === null || n === undefined ? "" : field.format(n));
/** « 1 234,5 » → nombre ; null si ce n'en est pas un. Le serveur revérifie. */
export function readNumber(text: string): number | null {
  const s = text.replace(/[\s\u00A0\u202F€%]/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
export const UNIT_SUFFIX: Record<Unit, string> = { eur: "€", nombre: "", pct: "%", heures: "h", minutes: "min", mois: "mois", note: "/ 5", bpm: "bpm", ms: "ms", pas: "pas", jours: "j" };
