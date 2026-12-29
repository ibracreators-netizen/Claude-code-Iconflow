/**
 * Ce que les pages de Finance lisent et écrivent dans l'adresse : période (?p=2026-12), filtres (?etat=…), recherche (?q=…),
 * nombre de lignes affichées (?n=100). Module pur, serveur et navigateur. Une valeur inconnue est ignorée, jamais une erreur.
 */
import { inRange, period, type Period } from "@/lib/finance/calc";

/** `await searchParams` d'une page. */
export type Params = Record<string, string | string[] | undefined>;

/** Première valeur d'un paramètre, sans blancs autour ; "" s'il est absent. */
export function param(params: Params, key: string): string {
  const v = params[key];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, 120);
}
/** Valeur d'un filtre si elle fait partie des choix connus, sinon null (« tout »). */
export const choice = <K extends string>(params: Params, key: string, allowed: readonly K[]): K | null => allowed.find((a) => a === param(params, key)) ?? null;

/** Ceux de ces filtres qui sont posés dans l'adresse : `filters` de <DataList>, pour dire « aucun résultat » plutôt que « aucune facture ». */
export const posed = (params: Params, keys: readonly string[]): string[] => keys.filter((k) => param(params, k));

/* ─── Période ──────────────────────────────────────────────────────────── */

export type PeriodKind = Period["kind"];
/** Le mois, le trimestre ou l'année qui contient ce jour. */
export const periodAt = (day: string, kind: PeriodKind): Period =>
  period(kind === "mois" ? day.slice(0, 7) : kind === "trimestre" ? `${day.slice(0, 4)}-T${Math.ceil(Number(day.slice(5, 7)) / 3)}` : day.slice(0, 4))!;

/** Période de l'adresse (?p=), sinon la période en cours. */
export const readPeriod = (params: Params, today: string, kind: PeriodKind = "mois"): Period => period(param(params, "p")) ?? periodAt(today, kind);

/** Clé de « toutes les dates » dans l'adresse. */
export const ALL_DATES = "tout";
/** Comme readPeriod, pour une page qui peut tout montrer : null = toutes les dates (c'est aussi le choix sans ?p=, sauf si `kind` est donné). */
export function readPeriodOrAll(params: Params, today: string, kind?: PeriodKind): Period | null {
  const key = param(params, "p");
  if (key === ALL_DATES) return null;
  return period(key) ?? (kind ? periodAt(today, kind) : null);
}
/** Ce jour est-il dans la période ? Toutes les dates : toujours oui. */
export const inPeriod = (day: string | null | undefined, p: Period | null): boolean => !p || inRange(day, p);
/** « Décembre 2026 », « 4e trimestre 2026 », « Année 2026 », « Toutes les dates ». */
export const periodTitle = (p: Period | null): string => (p ? p.label.charAt(0).toUpperCase() + p.label.slice(1) : "Toutes les dates");

/** Nom court d'une période dans « +12 % depuis … » : « novembre », « le 3e trimestre », « 2025 ». */
export const sinceName = (p: Period): string => (p.kind === "annee" ? p.key : p.kind === "trimestre" ? `le ${p.label.replace(/ \d{4}$/, "")}` : p.label.replace(/ \d{4}$/, ""));

/* ─── Recherche ────────────────────────────────────────────────────────── */

/** Sans accents ni majuscules ; « 1 200,50 », « 1200.50 » et « 1200,50 » deviennent le même texte. */
export const plain = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/(\d)[\s\u00A0\u202F]+(?=\d{3}(?!\d))/g, "$1").replace(/(\d)\.(?=\d)/g, "$1,");
/** Tous les mots cherchés sont-ils quelque part dans ces textes ? Recherche vide : oui. */
export function matches(q: string, ...texts: (string | null | undefined)[]): boolean {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = plain(texts.filter(Boolean).join(" · "));
  return words.every((w) => hay.includes(w));
}

/* ─── Longues listes ───────────────────────────────────────────────────── */

export const PAGE_SIZE = 50;
/** Nombre de lignes à montrer (?n=) : 50, puis 50 de plus à chaque appui sur « Afficher plus ». */
export const readShown = (params: Params): number => Math.min(5000, Math.max(PAGE_SIZE, Math.trunc(Number(param(params, "n"))) || PAGE_SIZE));

/* ─── Écrire l'adresse ─────────────────────────────────────────────────── */

export type Patch = Record<string, string | null | undefined>;
/**
 * Adresse avec ces paramètres changés, les autres gardés. "" ou null retire le paramètre. Changer un filtre revient au début
 * de la liste (?n= est oublié).
 */
export function withParams(pathname: string, current: URLSearchParams | string, patch: Patch): string {
  const next = new URLSearchParams(current.toString());
  if (!("n" in patch)) next.delete("n");
  for (const [key, value] of Object.entries(patch)) if (value) next.set(key, value); else next.delete(key);
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}
