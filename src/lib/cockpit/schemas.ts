/**
 * Contrôle de saisie du Cockpit (zod) et lecture des nombres et des jours. Module pur : les formulaires peuvent s'en servir.
 * Rien n'est cru sur parole côté serveur : chaque action, l'API et le lien santé repassent par ici avant d'écrire.
 */
import { z } from "zod";
import { round2 } from "@/lib/data/money";
import { cleanText } from "@/lib/marketing/payments";
import { METRICS, METRIC_KEYS, TARGETABLE } from "./catalogue";
import { refuse } from "./errors";
import { ACCOUNT_KINDS, DEFAULT_COCKPIT_PREFS, MEASURES, WINDOWS, type AccountKind, type CockpitPrefs, type CockpitSettings, type MeasureKey, type MetricKey, type Provider, type Targets, type Unit, type WindowKey } from "./types";

/* ─── Nombres et jours ─────────────────────────────────────────────────── */

const strip = (raw: string) => raw.replace(/[\s\u00A0\u202F€%]|EUR/gi, "").replace(/[\u2212\u2013]/g, "-");
/**
 * « 1 234,5 », « 1234.5 », « 1.234,50 », « −12 » → nombre ; null si ce n'est pas clair. « 1.234 » : mille ou un virgule deux ?
 * Refusé quand `whole` est vrai (un montant, un nombre de vues), accepté pour une durée ou une note.
 */
export function parseNumber(raw: number | string, whole = false): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let s = strip(raw);
  if (/^-?\d{1,3}(\.\d{3})+,\d{1,4}$/.test(s)) s = s.replace(/\./g, "");
  if (whole && /^-?\d{1,3}\.\d{3}$/.test(s)) return null;
  return /^-?\d{1,15}([.,]\d{1,4})?$/.test(s) ? Number(s.replace(",", ".")) : null;
}
/** « 7h30 », « 7 h 05 », « 7:30 », « 45 min » ou « 7,5 » → heures. */
export function parseHours(raw: number | string): number | null {
  if (typeof raw === "string") {
    const s = strip(raw).toLowerCase(), hm = /^(\d{1,2})(?:h|:)(\d{1,2})?(?:min|mn|m)?$/.exec(s), only = /^(\d{1,4})(?:min|mn)$/.exec(s);
    if (hm) return Number(hm[2] ?? 0) < 60 ? Number(hm[1]) + Number(hm[2] ?? 0) / 60 : null;
    if (only) return Number(only[1]) / 60;
  }
  return parseNumber(raw);
}

/** Plus petite valeur qui a un sens : une fréquence cardiaque de 0 est une erreur de lecture, jamais une mesure. */
const MIN: Partial<Record<MeasureKey, number>> = { energie: 1, fc_repos: 20, vfc: 1 };
const WHOLE: readonly Unit[] = ["nombre", "pas", "eur"];
const fr = (n: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n);
const tidy = (unit: Unit, n: number) => (unit === "eur" ? round2(n) : unit === "nombre" || unit === "pas" ? Math.round(n) : Math.round(n * 10_000) / 10_000);

export const isMeasure = (key: string): key is MeasureKey => Object.hasOwn(MEASURES, key);
/** Valeur d'une mesure, lue, bornée et arrondie comme la base la garde ; sinon la phrase à montrer. */
export function readMeasure(key: MeasureKey, raw: number | string): { value: number; error: null } | { value: null; error: string } {
  const m = MEASURES[key], n = m.unit === "heures" ? parseHours(raw) : parseNumber(raw, WHOLE.includes(m.unit)), min = MIN[key] ?? 0;
  if (n === null) return { value: null, error: `${m.label} : ce nombre n'est pas lisible. Écris par exemple ${m.unit === "heures" ? "7,5 ou 7h30" : m.unit === "eur" ? "1500 ou 1 500,50" : "42"}.` };
  if (n < min || n > m.max) return { value: null, error: `${m.label} : entre ${fr(min)} et ${fr(m.max)}${m.unit === "heures" ? " heures" : ""}.` };
  return { value: tidy(m.unit, n), error: null };
}
/** Solde ou montant personnel, en euros au centime. */
export function readAmount(raw: number | string, what = "Ce montant"): number {
  const n = parseNumber(raw, true);
  if (n === null) throw refuse(`${what} n'est pas lisible : écris par exemple 1500 ou 1 500,50.`);
  if (Math.abs(n) > 1e9) throw refuse(`${what} dépasse un milliard d'euros.`);
  return round2(n);
}

export const FIRST_DAY = "2015-01-01";
export const isDay = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
/** Un jour passé ou aujourd'hui (heure de Paris) ; sinon la phrase à montrer. */
export function pastDay(day: string, today: string): string {
  if (!isDay(day)) throw refuse("Cette date n'est pas valide.");
  if (day > today) throw refuse("Cette date est à venir : choisis aujourd'hui ou un jour passé.");
  if (day < FIRST_DAY) throw refuse("Cette date est trop ancienne : le Cockpit commence en 2015.");
  return day;
}
export const windowOf = (raw: unknown): WindowKey | undefined => (typeof raw === "string" && Object.hasOwn(WINDOWS, raw) ? (raw as WindowKey) : undefined);

/**
 * Nom d'un compte Instagram ou publicitaire, écrit toujours pareil : « iconflow », « @IconFlow » et le lien du profil sont le
 * même compte. Sans cela, le même chiffre serait compté deux fois.
 */
export function accountName(key: MeasureKey, raw: string | null | undefined): string {
  const text = cleanText(raw ?? "");
  if (!text) return "";
  if (MEASURES[key].scope !== "agence") throw refuse("Le compte ne sert que pour Instagram et la publicité.");
  const name = key.startsWith("ig_") ? `@${text.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@+/, "").replace(/\s/g, "").toLowerCase()}` : text;
  if (name === "@") throw refuse("Ce nom de compte n'est pas lisible.");
  if (name.length > 80) throw refuse("Le nom du compte fait 80 caractères au plus.");
  return name;
}

/* ─── Ce que les actions acceptent ─────────────────────────────────────── */

const raw = z.union([z.number(), z.string().max(40)], { error: "Ce nombre n'est pas lisible." });
const value = raw.nullable();
const day = z.string({ error: "Choisis une date." }).trim().refine(isDay, "Cette date n'est pas valide.");
const id = z.uuid({ error: "Recharge la page avant de recommencer." });
const profile = z.string({ error: "Choisis un compte." }).regex(/^[A-Za-z0-9_-]{1,64}$/, "Choisis un compte.");
const oneOf = <K extends string>(list: Record<K, unknown>, message: string) => z.string({ error: message }).refine((v): v is K => Object.hasOwn(list, v), message);
const kind = oneOf<AccountKind>(ACCOUNT_KINDS, "Choisis le type de compte.");
const name = z.string({ error: "Donne un nom à ce compte." }).transform((v) => cleanText(v)).refine((v) => v.length > 0, "Donne un nom à ce compte.").refine((v) => v.length <= 80, "Le nom du compte fait 80 caractères au plus.");

export const checkinSchema = z.object({ day, sommeil: value.optional(), energie: value.optional(), activite: value.optional() });
export const measureSchema = z.object({ key: oneOf<MeasureKey>(MEASURES, "Cette mesure n'existe pas."), day, value, account: z.string().max(200).nullish() });
export const accountSchema = z.object({ id, name, kind, amount: value.optional(), day: day.optional() });
export const closeSchema = z.object({ id, closed_on: day.nullable() });
export const idSchema = z.object({ id });
export const balancesSchema = z.object({ day, items: z.array(z.object({ account_id: id, amount: raw })).min(1, "Écris au moins un solde.").max(100, "100 comptes au plus.") });
export const targetsSchema = z.object({ targets: z.record(z.string(), value.optional()) });
export const prefsSchema = z.object({
  off: z.array(z.string().max(40)).max(60).optional(), accounts_off: z.array(z.string().max(80)).max(100).optional(),
  monthly_spend: value.optional(), claude_private: z.boolean().optional(),
});
const PROVIDERS: Record<Provider, true> = { sante: true, whoop: true, meta: true };
export const providerSchema = z.object({ provider: oneOf<Provider>(PROVIDERS, "Cette connexion n'existe pas.") });
export const profileSchema = z.object({ profile_id: profile });

/** Saisie contrôlée, ou refus avec la première phrase utile. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const message = r.error.issues[0]?.message ?? "";
  // Les messages d'origine de zod sont en anglais : ils ne s'affichent jamais.
  throw refuse(/^(invalid|unrecognized|too (big|small)|expected)/i.test(message) || !message ? "Une des valeurs n'est pas lisible : recharge la page et recommence." : message);
}

/* ─── Objectifs et préférences ─────────────────────────────────────────── */

const TARGET_MAX: Partial<Record<Unit, number>> = { pct: 100, heures: 24, minutes: 10_080, mois: 600, note: 5, eur: 1e9, nombre: 1e9, pas: 100_000 };
/** Objectifs saisis : null efface. Un chiffre sans objectif possible est refusé. */
export function readTargets(input: Record<string, number | string | null | undefined>): Partial<Record<MetricKey, number | null>> {
  const out: Partial<Record<MetricKey, number | null>> = {};
  for (const [key, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if (!TARGETABLE.includes(key as MetricKey)) throw refuse("Ce chiffre n'a pas d'objectif à régler.");
    const k = key as MetricKey, m = METRICS[k], max = TARGET_MAX[m.unit] ?? 1e9;
    if (v === null || (typeof v === "string" && !v.trim())) { out[k] = null; continue; }
    const n = m.unit === "heures" ? parseHours(v) : parseNumber(v, WHOLE.includes(m.unit));
    if (n === null) throw refuse(`${m.label} : cet objectif n'est pas lisible.`);
    if (n <= 0 || n > max) throw refuse(`${m.label} : l'objectif est plus grand que zéro, et de ${fr(max)} au plus.`);
    out[k] = Math.round(n * 100) / 100;
  }
  return out;
}
const object = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const texts = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 80))] : []);
/** Réglages lus en base : une valeur absente ou d'une autre forme vaut le réglage par défaut. « Claude lit » n'est vrai que s'il est exactement vrai. */
export function readSettings(row: { targets?: unknown; prefs?: unknown } | null): CockpitSettings {
  const t = object(row?.targets), p = object(row?.prefs), targets: Targets = {};
  for (const k of TARGETABLE) { const n = t[k]; if (typeof n === "number" && Number.isFinite(n) && n > 0) targets[k] = n; }
  const prefs: CockpitPrefs = {
    off: texts(p.off).filter((k): k is MetricKey => METRIC_KEYS.includes(k as MetricKey)), accounts_off: texts(p.accounts_off),
    monthly_spend: typeof p.monthly_spend === "number" && Number.isFinite(p.monthly_spend) && p.monthly_spend > 0 ? p.monthly_spend : DEFAULT_COCKPIT_PREFS.monthly_spend,
    claude_private: p.claude_private === true,
  };
  return { targets, prefs };
}
export function readPrefs(input: z.output<typeof prefsSchema>): Partial<CockpitPrefs> {
  const out: Partial<CockpitPrefs> = {};
  if (input.off) out.off = [...new Set(input.off)].map((k) => { if (!METRIC_KEYS.includes(k as MetricKey)) throw refuse("Ce chiffre n'existe pas."); return k as MetricKey; });
  if (input.accounts_off) out.accounts_off = [...new Set(input.accounts_off.map((a) => cleanText(a)).filter(Boolean))];
  if (input.claude_private !== undefined) out.claude_private = input.claude_private;
  if (input.monthly_spend !== undefined) {
    const empty = input.monthly_spend === null || (typeof input.monthly_spend === "string" && !input.monthly_spend.trim());
    const n = empty ? null : readAmount(input.monthly_spend!, "Ce que tu dépenses par mois");
    if (n !== null && n <= 0) throw refuse("Ce que tu dépenses par mois est plus grand que zéro.");
    out.monthly_spend = n;
  }
  return out;
}
