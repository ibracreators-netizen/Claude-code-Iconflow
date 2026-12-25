/**
 * Lien santé : la clé, et la lecture de ce que l'iPhone envoie. Module pur (node:crypto seulement), vérifié hors ligne.
 *
 * Deux formats :
 *  - celui de l'app « Health Auto Export », documenté par son éditeur (relevé le 25/12/2026) :
 *    https://help.healthyapps.dev/en/health-auto-export/export-format/ (forme générale, dates « 2024-02-06 14:30:00 -0800 »)
 *    et https://help.healthyapps.dev/en/health-auto-export/export-format/health-metrics (sleep_analysis et les autres) ;
 *    le wiki github.com/Lybron/health-auto-export renvoie à ces pages ;
 *  - un format simple pour un Raccourci iPhone : { "jour": "2026-12-25", "sommeil": 7.4, "vfc": 52 }, seul ou en liste.
 *
 * Jours : la date écrite par le téléphone, à l'heure du lieu où il se trouve, sans la convertir. « 2026-12-25 00:00:00 +0400 »
 * est le 25, alors qu'il est encore le 24 à Paris à cet instant.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { MEASURES, type MeasureKey } from "./types";
import { FIRST_DAY, isDay, isMeasure, readMeasure } from "./schemas";

/* ─── La clé ───────────────────────────────────────────────────────────── */

export const KEY_PREFIX = "ifs_";
const KEY_RE = /^ifs_[A-Za-z0-9_-]{43}$/;
/** 32 octets au hasard : une empreinte simple suffit, aucune liste de mots ne peut retrouver la clé. */
export const newHealthKey = (): string => KEY_PREFIX + randomBytes(32).toString("base64url");
export const looksLikeKey = (k: unknown): k is string => typeof k === "string" && KEY_RE.test(k);
export const hashKey = (key: string): string => createHash("sha256").update(key, "utf8").digest("hex");
export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}
/** Clé de l'en-tête « Authorization: Bearer … » ou « x-cle ». */
export function keyOf(headers: Headers): string | null {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(headers.get("authorization") ?? "")?.[1], k = bearer ?? headers.get("x-cle")?.trim();
  return looksLikeKey(k) ? k : null;
}

/* ─── Ce qui est reçu ──────────────────────────────────────────────────── */

export const HEALTH_KEYS = (Object.keys(MEASURES) as MeasureKey[]).filter((k) => MEASURES[k].scope === "sante");
/** `max` : total du jour d'un envoi automatique, peut-être partiel ; il ne fait jamais baisser ce qui est déjà noté. */
export interface HealthRow { key: MeasureKey; day: string; value: number; max: boolean }
export interface HealthPayload {
  rows: HealthRow[];
  /** Le format est reconnu, mais ne contient aucune mesure (envoi vide, normal quand rien n'a changé). */
  empty: boolean;
}
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const n = (v: unknown): number | null => { const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN; return Number.isFinite(x) ? x : null; };

interface Stamp { day: string; hour: number; at: number }
/** « 2024-02-06 14:30:00 -0800 » (aussi ISO 8601, ou « 2:30:00 PM ») : le jour et l'heure du lieu, et l'instant réel. */
export function stamp(v: unknown): Stamp | null {
  const m = typeof v === "string" ? /^(\d{4}-\d{2}-\d{2})(?:[T\s\u202F]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?[\s\u202F]*([AP]M)?[\s\u202F]*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(v.trim()) : null;
  if (!m || !isDay(m[1])) return null;
  let hour = Number(m[2] ?? 0);
  if (m[5]) hour = (hour % 12) + (/pm/i.test(m[5]) ? 12 : 0);
  if (hour > 23 || Number(m[3] ?? 0) > 59) return null;
  const z = m[6] && !/^z$/i.test(m[6]) ? m[6].replace(":", "") : "+0000", shift = (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5))) * (z[0] === "-" ? -1 : 1);
  return { day: m[1], hour, at: Date.parse(`${m[1]}T00:00:00Z`) + (hour * 60 + Number(m[3] ?? 0) - shift) * 60_000 + Number(m[4] ?? 0) * 1000 };
}

/** Durée → heures, selon l'unité annoncée ; `fallback` quand elle manque ou n'est pas reconnue. */
function hours(value: number, units: unknown, fallback: "h" | "min"): number {
  const u = String(units ?? "").trim().toLowerCase();
  const unit = /^(h|hr|hrs|hours?|heures?)$/.test(u) ? "h" : /^(min|mins|mn|minutes?)$/.test(u) ? "min" : /^(s|sec|secs|seconds?|secondes?)$/.test(u) ? "s" : fallback;
  return unit === "h" ? value : unit === "min" ? value / 60 : value / 3600;
}
const HOUR = 3_600_000;

/** Sommeil déjà résumé par jour (« Summarize Data » allumé). Une nuit compte pour le jour du réveil (sleepEnd). */
function sleepSummary(points: Json[], units: unknown): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const p of points) {
    const stages = ["asleep", "core", "deep", "rem"].map((k) => n(p[k]) ?? 0).reduce((a, b) => a + b, 0), total = n(p.totalSleep) || stages, day = (stamp(p.sleepEnd) ?? stamp(p.date))?.day;
    if (day && total > 0) add(out, day, String(p.source ?? ""), hours(total, units, "h"));
  }
  return out;
}
const add = (m: Map<string, Map<string, number>>, day: string, source: string, v: number) => { const d = m.get(day) ?? new Map<string, number>(); d.set(source, (d.get(source) ?? 0) + v); m.set(day, d); };

const ASLEEP = /^(core|deep|rem|asleep)$/i;
/**
 * Sommeil en morceaux (« Summarize Data » éteint). Par appareil : les morceaux qui se recouvrent ne comptent qu'une fois, ceux
 * que moins de quatre heures séparent font la même nuit, et la nuit compte pour le jour où elle finit.
 */
function sleepPieces(points: Json[]): Map<string, Map<string, number>> {
  const bySource = new Map<string, { from: Stamp; to: Stamp }[]>(), out = new Map<string, Map<string, number>>();
  for (const p of points) {
    const from = stamp(p.start ?? p.startDate ?? p.date), to = stamp(p.end ?? p.endDate);
    if (!ASLEEP.test(String(p.value ?? "").trim()) || !from || !to || to.at <= from.at || to.at - from.at > 24 * HOUR) continue;
    const source = String(p.source ?? ""); bySource.set(source, [...(bySource.get(source) ?? []), { from, to }]);
  }
  for (const [source, list] of bySource) {
    list.sort((a, b) => a.from.at - b.from.at);
    let slept = 0, end = list[0].to;
    // Finie après 20 h : c'est le début de la nuit suivante, pas encore terminée. Elle arrivera entière au prochain envoi.
    const close = () => { if (end.hour < 20) add(out, end.day, source, slept / HOUR); };
    let until = list[0].from.at;
    for (const { from, to } of list) {
      if (from.at - until > 4 * HOUR) { close(); slept = 0; end = to; }
      slept += Math.max(0, to.at - Math.max(until, from.at));
      if (to.at >= until) { until = to.at; end = to; }
    }
    close();
  }
  return out;
}
/** Deux appareils qui ont mesuré la même nuit : le plus complet, jamais la somme. */
const best = (m: Map<string, Map<string, number>>) => [...m].map(([day, sources]) => [day, Math.max(...sources.values())] as const);

/**
 * Total du jour (pas, activité), que l'envoi soit par jour, par heure ou échantillon par échantillon. Dans une même heure, le
 * téléphone et la montre comptent les mêmes pas : on garde l'appareil qui en a le plus, puis on additionne les heures.
 */
function dayTotals(points: Json[], read: (v: number) => number): (readonly [string, number])[] {
  const byHour = new Map<string, Map<string, number>>(), out = new Map<string, number>();
  for (const p of points) { const t = stamp(p.date ?? p.start), v = n(p.qty); if (t && v !== null && v >= 0) add(byHour, `${t.day}|${t.hour}`, String(p.source ?? ""), read(v)); }
  for (const [slot, sources] of byHour) { const day = slot.slice(0, 10); out.set(day, (out.get(day) ?? 0) + Math.max(...sources.values())); }
  return [...out];
}
function dayMeans(points: Json[]): (readonly [string, number])[] {
  const all = new Map<string, number[]>();
  for (const p of points) { const t = stamp(p.date ?? p.start), v = n(p.qty) ?? n(p.Avg) ?? n(p.avg); if (t && v !== null && v > 0) all.set(t.day, [...(all.get(t.day) ?? []), v]); }
  return [...all].map(([day, list]) => [day, list.reduce((a, b) => a + b, 0) / list.length] as const);
}

type Found = { key: MeasureKey; days: (readonly [string, number])[]; max: boolean };
function metric(m: Json): Found | null {
  const name = String(m.name ?? "").trim().toLowerCase(), points = Array.isArray(m.data) ? m.data.filter(isObject) : [];
  switch (name) {
    // Morceaux et résumé n'ont pas les mêmes champs : un morceau a une phase (`value`) et une fin (`end`).
    case "sleep_analysis": { const pieces = points.filter((p) => typeof p.value === "string"); return { key: "sommeil", days: best(pieces.length ? sleepPieces(pieces) : sleepSummary(points, m.units)), max: true }; }
    case "heart_rate_variability": case "heart_rate_variability_sdnn": return { key: "vfc", days: dayMeans(points), max: false };
    case "resting_heart_rate": return { key: "fc_repos", days: dayMeans(points), max: false };
    case "apple_exercise_time": return { key: "activite", days: dayTotals(points, (v) => hours(v, m.units, "min") * 60), max: true };
    case "step_count": return { key: "pas", days: dayTotals(points, (v) => v), max: true };
    default: return null; // calories, poids, fréquence cardiaque… : le Cockpit ne s'en sert pas.
  }
}

/** Ce que contient l'envoi, ou null si le format n'est pas reconnu. `today` : le jour à Paris, `last` : dernier jour accepté par la base. */
export function readHealth(body: unknown, { today, last }: { today: string; last: string }): HealthPayload | null {
  const rows = new Map<string, HealthRow>();
  /** Une valeur hors bornes, un jour à venir ou trop ancien : la ligne est laissée de côté, le reste passe. */
  const push = (key: MeasureKey, day: string, raw: number | string, max: boolean) => {
    const r = readMeasure(key, raw);
    if (r.error === null && day >= FIRST_DAY && day <= last) rows.set(`${key}|${day}`, { key, day, value: r.value, max });
  };
  const data = isObject(body) && isObject(body.data) ? body.data : null;
  if (data) {
    const metrics = Array.isArray(data.metrics) ? data.metrics.filter(isObject) : [];
    for (const m of metrics) { const f = metric(m); if (f) for (const [day, v] of f.days) push(f.key, day, Math.round(v * 1000) / 1000, f.max); }
    return { rows: [...rows.values()], empty: metrics.every((m) => !Array.isArray(m.data) || !m.data.length) };
  }
  const list = Array.isArray(body) ? body : isObject(body) && Array.isArray(body.mesures) ? body.mesures : [body];
  if (!list.length || list.length > 1000 || !list.every(isObject)) return null;
  let known = false;
  for (const item of list as Json[]) {
    const day = item.jour === undefined ? today : stamp(item.jour)?.day;
    for (const [k, v] of Object.entries(item)) {
      if (!isMeasure(k) || !HEALTH_KEYS.includes(k)) continue;
      known = true;
      if (day && (typeof v === "number" || (typeof v === "string" && v.trim() && v.length <= 40))) push(k, day, v, false);
    }
  }
  return known ? { rows: [...rows.values()], empty: false } : null;
}
