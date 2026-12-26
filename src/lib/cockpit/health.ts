/**
 * Lien santé : la clé, et la lecture de ce que l'iPhone envoie. Module pur (node:crypto seulement), vérifié hors ligne.
 *
 * Trois formats :
 *  - celui de l'app « Health Auto Export », documenté par son éditeur (relevé le 25/12/2026) :
 *    https://help.healthyapps.dev/en/health-auto-export/export-format/ (forme générale, dates « 2024-02-06 14:30:00 -0800 »)
 *    et https://help.healthyapps.dev/en/health-auto-export/export-format/health-metrics (sleep_analysis et les autres) ;
 *    le wiki github.com/Lybron/health-auto-export renvoie à ces pages ;
 *  - un format simple : { "jour": "2026-12-25", "sommeil": 7.4, "vfc": 52 }, seul ou en liste ;
 *  - celui du Raccourci iPhone : les mêmes champs, mais chacun est un texte, une ligne par relevé (« début | fin | phase » pour
 *    le sommeil, « début | valeur » pour le reste). Tout le calcul se fait ici, le Raccourci ne fait que recopier.
 *
 * Jours : la date écrite par le téléphone, à l'heure du lieu où il se trouve, sans la convertir. « 2026-12-25 00:00:00 +0400 »
 * est le 25, alors qu'il est encore le 24 à Paris à cet instant.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { addDays } from "@/lib/finance/calc";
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
/** Clé de l'en-tête « Authorization » ou « x-cle ». Le mot « Bearer » oublié ou en trop n'empêche rien : c'est la clé qui compte. */
export function keyOf(headers: Headers): string | null {
  for (const name of ["authorization", "x-cle"]) { const k = (headers.get(name) ?? "").trim().replace(/^Bearer[\s:]+/i, ""); if (looksLikeKey(k)) return k; }
  return null;
}

/* ─── Ce qui est reçu ──────────────────────────────────────────────────── */

export const HEALTH_KEYS = (Object.keys(MEASURES) as MeasureKey[]).filter((k) => MEASURES[k].scope === "sante");
/** `max` : total du jour d'un envoi automatique, peut-être partiel ; il ne fait jamais baisser ce qui est déjà noté. */
export interface HealthRow { key: MeasureKey; day: string; value: number; max: boolean; /** Moyenne d'un jour dont il manque peut-être le début : elle complète un vide, sans remplacer ce qui est noté. */ fill?: boolean }
/** Ce qui n'a pas pu être noté, et pourquoi. `short` : pour l'écran Connexions. `fix` : un réglage du Raccourci est à corriger. */
export interface HealthNote { text: string; short: string; fix: boolean }
export interface HealthPayload {
  rows: HealthRow[];
  /** Le format est reconnu, mais ne contient aucune mesure (envoi vide, normal quand rien n'a changé). */
  empty: boolean;
  /** Format du Raccourci : tous les champs sont là, et vides. L'iPhone était verrouillé, ou Santé n'est pas autorisé. */
  blank: boolean;
  /** Lignes illisibles, laissées de côté. */
  skipped: number;
  notes: HealthNote[];
}
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const n = (v: unknown): number | null => { const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN; return Number.isFinite(x) ? x : null; };

interface Stamp { day: string; hour: number; at: number; /** L'heure est écrite. */ timed: boolean }
const MONTHS: [RegExp, string][] = [[/^jan/, "01"], [/^f[eé]/, "02"], [/^mar/, "03"], [/^a[vp]r/, "04"], [/^ma[iy]/, "05"], [/^(juin|jun)/, "06"], [/^jui?l/, "07"], [/^a[ou][uû]?[tg]/, "08"], [/^sep/, "09"], [/^oct/, "10"], [/^nov/, "11"], [/^d[eé]c/, "12"]];
const TIME = String.raw`(?:[\s,]*(?:à|a|at)?\s*(\d{1,2})\s*[:h]\s*(\d{2})(?::(\d{2}))?)?$`;
const NUMERIC = new RegExp(String.raw`^(\d{1,2})[/.](\d{1,2})[/.](\d{4})${TIME}`), WRITTEN = new RegExp(String.raw`^(?:\p{L}+\.?,?\s+)?(\d{1,2})(?:er)?\s+(\p{L}+)\.?\s+(\d{4})${TIME}`, "u");
/** « 25/12/2026 00:12 » et « 25 déc. 2026 à 00:12 » : ce qu'écrit un iPhone français quand le format ISO 8601 n'a pas été choisi. */
function french(v: string): string | null {
  const a = NUMERIC.exec(v), b = a ? null : WRITTEN.exec(v.normalize("NFC").toLowerCase()), m = a ?? b; if (!m) return null;
  const month = a ? a[2].padStart(2, "0") : MONTHS.find(([re]) => re.test(b![2]))?.[1]; if (!month) return null;
  return `${m[3]}-${month}-${m[1].padStart(2, "0")}${m[4] ? ` ${m[4]}:${m[5]}:${m[6] ?? "00"}` : ""}`;
}
/** « 2024-02-06 14:30:00 -0800 » (aussi ISO 8601, ou « 2:30:00 PM ») : le jour et l'heure du lieu, et l'instant réel. */
export function stamp(v: unknown): Stamp | null {
  const text = typeof v === "string" ? v.trim() : "", m = text ? /^(\d{4}-\d{2}-\d{2})(?:[T\s\u202F]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?[\s\u202F]*([AP]M)?[\s\u202F]*(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(french(text) ?? text) : null;
  if (!m || !isDay(m[1])) return null;
  let hour = Number(m[2] ?? 0);
  if (m[5]) hour = (hour % 12) + (/pm/i.test(m[5]) ? 12 : 0);
  if (hour > 23 || Number(m[3] ?? 0) > 59) return null;
  const z = m[6] && !/^z$/i.test(m[6]) ? m[6].replace(":", "") : "+0000", shift = (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5))) * (z[0] === "-" ? -1 : 1);
  return { day: m[1], hour, timed: m[2] !== undefined, at: Date.parse(`${m[1]}T00:00:00Z`) + (hour * 60 + Number(m[3] ?? 0) - shift) * 60_000 + Number(m[4] ?? 0) * 1000 };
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

/** Phase de sommeil, en français, en anglais ou par son code HealthKit (0 au lit, 1 endormi, 2 éveil, 3 lent, 4 profond, 5 paradoxal). null : illisible. */
export function phase(v: unknown): "lit" | "eveil" | "dort" | null {
  const s = String(v ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^\d$/.test(s)) return s === "0" ? "lit" : s === "2" ? "eveil" : "1345".includes(s) ? "dort" : null;
  if (/\bau lit\b|in ?bed/.test(s)) return "lit";
  if (/eveil|awake/.test(s)) return "eveil";
  return /asleep|endormi|sommeil|paradoxal|\b(core|deep|rem|lent|profond|leger)\b/.test(s) ? "dort" : null;
}
/**
 * Sommeil en morceaux (« Summarize Data » éteint). Par appareil : les morceaux qui se recouvrent ne comptent qu'une fois, ceux
 * que moins de quatre heures séparent font la même nuit, et la nuit compte pour le jour où elle finit.
 */
function sleepPieces(points: Json[]): Map<string, Map<string, number>> {
  const bySource = new Map<string, { from: Stamp; to: Stamp }[]>(), out = new Map<string, Map<string, number>>();
  for (const p of points) {
    const from = stamp(p.start ?? p.startDate ?? p.date), to = stamp(p.end ?? p.endDate);
    if (phase(p.value) !== "dort" || !from || !to || to.at <= from.at || to.at - from.at > 24 * HOUR) continue;
    const source = String(p.source ?? ""), list = bySource.get(source); if (list) list.push({ from, to }); else bySource.set(source, [{ from, to }]);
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
  for (const p of points) { const t = stamp(p.date ?? p.start), v = n(p.qty) ?? n(p.Avg) ?? n(p.avg); if (t && v !== null && v > 0) { const l = all.get(t.day); if (l) l.push(v); else all.set(t.day, [v]); } }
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

/* ─── Le Raccourci iPhone : des lignes de texte ────────────────────────── */

/** « 6 240 », « 52,3 ms », « 1 h 12 min » : le nombre et son unité. Un espace, même insécable ou fin, ne coupe pas un nombre. */
export function quantity(text: string, key: MeasureKey): number | null {
  const long = /^(\d+)\s*h[a-z]*\s*(\d{1,2})\s*(?:min|mn|m)?[a-z]*\.?$/i.exec(text.trim());
  if (long && key === "activite") return Number(long[1]) * 60 + Number(long[2]);
  const m = /^(\d[\d\s\u00A0\u202F.,'’]*)(.*)$/.exec(text.trim()); if (!m) return null;
  let s = m[1].replace(/[\s\u00A0\u202F'’]/g, "").replace(/[.,]$/, "");
  // Des pas sont entiers : « 6,240 » ou « 6.240 » est six mille deux cent quarante. Ailleurs, le dernier signe est la virgule.
  if (key === "pas" && /^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  const cut = Math.max(s.lastIndexOf(","), s.lastIndexOf(".")); if (cut >= 0) s = `${s.slice(0, cut).replace(/[.,]/g, "")}.${s.slice(cut + 1)}`;
  const v = Number(s), unit = m[2].trim(); if (!Number.isFinite(v)) return null;
  return key === "activite" ? hours(v, unit, "min") * 60 : key === "vfc" && /^s(ec\w*)?\.?$/i.test(unit) ? v * 1000 : v;
}
const NOTE = {
  lit: { text: "Sommeil non noté : ton iPhone n'a envoyé que du temps « au lit », pas du sommeil. Note ta nuit dans Mon point du matin.", short: "sommeil non noté, seulement du temps « au lit »", fix: false },
  heure: { text: "Sommeil non noté : les dates arrivent sans l'heure. Dans le Raccourci, choisis le format ISO 8601 et allume « Inclure l'heure ».", short: "sommeil non noté, dates sans l'heure", fix: true },
  jour: (what: string): HealthNote => ({ text: `${what} : non noté. Dans le Raccourci, choisis « Regrouper par : jour », sinon l'iPhone et la montre comptent deux fois.`, short: `${what.toLowerCase()} à regrouper par jour`, fix: true }),
} as const;
/** Au-delà, ce ne sont plus des totaux par jour ni par heure : l'iPhone et la montre se mélangent, le total serait faux. */
const MAX_SLOTS = 24;
/** Les lignes d'une mesure → une valeur par jour. Le calcul est celui de Health Auto Export (morceaux de nuit, totaux, moyennes). */
function readLines(key: MeasureKey, text: string): { days: (readonly [string, number])[]; skipped: number; note: HealthNote | null } {
  const lines = text.split(/[\r\n\u2028]+/).map((l) => l.trim()).filter(Boolean).map((l) => l.split("|").map((x) => x.trim()));
  let skipped = 0;
  if (key === "sommeil") {
    const pieces: Json[] = []; let bed = 0, dateless = 0;
    for (const l of lines) {
      const [start, end] = [stamp(l[0]), stamp(l[1])], what = l.length === 3 ? phase(l[2]) : null;
      if (!start || !end || !what || end.at < start.at) { skipped++; continue; }
      if (!start.timed || !end.timed) { skipped++; dateless++; continue; }
      if (what === "lit") bed++; else if (what === "dort") pieces.push({ start: l[0], end: l[1], value: "asleep" });
    }
    return { days: best(sleepPieces(pieces)), skipped, note: pieces.length ? null : dateless ? NOTE.heure : bed ? NOTE.lit : null };
  }
  const total = key === "activite" || key === "pas", points: Json[] = [], seen = new Map<number, Json>(), slots = new Map<string, number>();
  for (const l of lines) {
    const t = l.length >= 2 ? stamp(l[0]) : null, qty = t ? quantity(l[l.length - 1], key) : null;
    if (!t || qty === null) { skipped++; continue; }
    const point = { date: l[0], qty }, twin = total ? seen.get(t.at) : undefined;
    // Le même créneau deux fois (deux appareils, ou un envoi collé deux fois) : le plus grand, jamais la somme.
    if (total && (!twin || !t.timed)) slots.set(t.day, (slots.get(t.day) ?? 0) + 1);
    if (twin) { twin.qty = Math.max(twin.qty as number, qty); continue; }
    if (total) seen.set(t.at, point);
    points.push(point);
  }
  if ([...slots.values()].some((x) => x > MAX_SLOTS)) return { days: [], skipped, note: NOTE.jour(MEASURES[key].label) };
  return { days: total ? dayTotals(points, (v) => v) : dayMeans(points), skipped, note: null };
}

/** Ce que contient l'envoi, ou null si le format n'est pas reconnu. `today` : le jour à Paris, `last` : dernier jour accepté par la base. */
export function readHealth(body: unknown, { today, last }: { today: string; last: string }): HealthPayload | null {
  const rows = new Map<string, HealthRow>();
  /** Une valeur hors bornes, un jour à venir ou trop ancien : la ligne est laissée de côté, le reste passe. */
  const push = (key: MeasureKey, day: string, raw: number | string, max: boolean, fill = false): boolean => {
    const r = readMeasure(key, raw), ok = r.error === null && day >= FIRST_DAY && day <= last;
    if (ok) rows.set(`${key}|${day}`, { key, day, value: r.value!, max, ...(fill ? { fill } : {}) });
    return ok;
  };
  const data = isObject(body) && isObject(body.data) ? body.data : null;
  if (data) {
    const metrics = Array.isArray(data.metrics) ? data.metrics.filter(isObject) : [];
    for (const m of metrics) { const f = metric(m); if (f) for (const [day, v] of f.days) push(f.key, day, Math.round(v * 1000) / 1000, f.max); }
    return { rows: [...rows.values()], empty: metrics.every((m) => !Array.isArray(m.data) || !m.data.length), blank: false, skipped: 0, notes: [] };
  }
  const list = Array.isArray(body) ? body : isObject(body) && Array.isArray(body.mesures) ? body.mesures : [body];
  if (!list.length || list.length > 1000 || !list.every(isObject)) return null;
  let known = false, filled = false, skipped = 0; const notes: HealthNote[] = [], yesterday = addDays(today, -1);
  for (const item of list as Json[]) {
    const day = item.jour === undefined ? today : stamp(item.jour)?.day;
    for (const [k, raw] of Object.entries(item)) {
      if (!isMeasure(k) || !HEALTH_KEYS.includes(k)) continue;
      known = true;
      // Une variable du Raccourci laissée en liste arrive en tableau : c'est le même texte, ligne par ligne.
      const v = Array.isArray(raw) && raw.every((x) => typeof x === "string") ? raw.join("\n") : raw;
      if (v === null || (typeof v === "string" && !v.trim())) continue;
      filled = true;
      if (typeof v === "string" && (v.includes("|") || /[\r\n]/.test(v.trim()))) {
        const got = readLines(k, v), total = k === "sommeil" || k === "activite" || k === "pas"; skipped += got.skipped; if (got.note) notes.push(got.note);
        // Le Raccourci lit « les 2 derniers jours » : avant-hier est coupé au milieu, sa moyenne ne remplace pas celle déjà notée.
        for (const [d, x] of got.days) if (!push(k, d, Math.round(x * 1000) / 1000, total, !total && d < yesterday)) skipped++;
        continue;
      }
      if (day && (typeof v === "number" || (typeof v === "string" && v.trim() && v.length <= 40))) push(k, day, v, false);
    }
  }
  return known ? { rows: [...rows.values()], empty: false, blank: !filled, skipped, notes } : null;
}
