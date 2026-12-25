/**
 * Chaque chiffre du cockpit, période par période : la valeur, celle d'avant, ta normale, les douze dernières périodes. Aucune
 * phrase ici (sentences.ts), aucune note (grade.ts). Un chiffre qu'on ne connaît pas vaut null, jamais 0.
 */
import { cents } from "@/lib/data/money";
import { addDays, type Range } from "@/lib/finance/calc";
import { round } from "./grade";
import type { Sources } from "./sources";
import { span, spanLabel } from "./time";
import { WINDOWS, type CockpitFacts, type MeasureKey, type MetricKey, type Point } from "./types";
import { cash, gain, liquid, net } from "./wealth";

/** Une période lue. `n` et `of` : numérateur et dénominateur d'un rapport (la normale les additionne avant de diviser). */
export interface Reading { value: number | null; n?: number; of?: number }
/** Pourquoi il n'y a pas de valeur. `panne` : la source ne se lit pas. */
export type Gap = "panne" | "absent" | "vide" | "solde" | "depenses" | "budget" | "compte" | "montant" | "rien_du" | "une" | "resultats" | "maj";
export interface Raw {
  key: MetricKey; days: number; value: number | null; before: number | null; usual: number | null; n: number | null; of: number | null; gap: Gap | null;
  /** Relevé trop ancien, ou trop peu de cas : affiché, pas jugé. */
  weak: "ancien" | "peu" | "semaine" | "transfert" | null;
  history: Point[];
}

/** En dessous, un taux ne veut rien dire : une vente sur deux appels n'est pas « 50 % de closing ». */
export const MIN_CASES = 5;
const LEAD_RATES: readonly MetricKey[] = ["taux_rdv", "taux_presence", "taux_closing"];
export const HEALTH_KEYS = ["sommeil", "recuperation", "vfc", "fc_repos", "activite", "pas", "energie"] as const satisfies readonly MeasureKey[];
/** Les pas d'aujourd'hui sont en train de se faire : la semaine lue s'arrête hier, sinon chaque matin ferait baisser la moyenne. */
export const lastDay = (key: MetricKey, today: string): string => (key === "pas" ? addDays(today, -1) : today);
/** Il faut au moins deux jours notés pour parler de moyenne. */
export const MIN_DAYS = 2;

interface Def { read: (r: Range) => Reading; since: string | null; scale?: number; days?: number }

function defs(facts: CockpitFacts, s: Sources): Record<MetricKey, Def> {
  const { marketing: m, finance: f, books: b, measure } = s, spend = facts.settings.prefs.monthly_spend, none: Reading = { value: null };
  const rate = (n: number, of: number, scale = 100): Reading => ({ value: of > 0 ? round((n / of) * scale, scale === 100 ? 1 : 2) : null, n, of });
  const latest = (...d: (string | null | undefined)[]) => (d.some((x) => !x) ? null : (d as string[]).sort().at(-1)!);
  const flow = (key: MeasureKey): Def => { const x = measure?.(key); return { since: x?.since ?? null, read: (r) => { const l = x?.days(r) ?? []; return { value: l.length ? round(l.reduce((a, d) => a + d.value, 0)) : null }; } }; };
  const body = (key: MeasureKey, total = false): Def => { const x = measure?.(key); return { days: 7, since: x?.since ?? null, read: (r) => { const l = x?.days(r) ?? [], all = l.reduce((a, d) => a + d.value, 0); return { value: l.length >= MIN_DAYS ? round(total ? all : all / l.length) : null }; } }; };
  const has = (r: Range, since: string | null) => !!since && since <= r.to;
  return {
    ig_vues: flow("ig_vues"),
    ig_abonnes: { since: measure?.("ig_abonnes").since ?? null, read: (r) => ({ value: measure?.("ig_abonnes").state(r.to).total ?? null }) },
    pub_depense: { since: s.spendSince, read: (r) => ({ value: s.spend(r) }) },
    leads: { since: m?.since ?? null, read: (r) => (m && has(r, m.since) ? { value: m.funnel(r).leads } : none) },
    cout_lead: { since: latest(m?.since, s.spendSince), scale: 1, read: (r) => { const spent = s.spend(r); return m && spent ? rate(spent, m.funnel(r).leads, 1) : none; } },
    taux_rdv: { since: m?.since ?? null, read: (r) => { if (!m) return none; const x = m.funnel(r); return rate(x.booked, x.leads); } },
    taux_presence: { since: m?.since ?? null, read: (r) => { if (!m) return none; const x = m.closing(r); return { value: x.showRate, n: x.shown, of: x.shown + x.noShow }; } },
    taux_closing: { since: m?.since ?? null, read: (r) => { if (!m) return none; const x = m.closing(r); return { value: x.closeRate, n: x.signed, of: x.held }; } },
    signe: { since: m?.since ?? null, read: (r) => {
      if (!m || !has(r, m.since)) return none;
      const list = m.dealsIn(r), known = list.filter((d) => d.amount !== null);
      return { value: list.length && !known.length ? null : known.reduce((a, d) => a + cents(d.amount!), 0) / 100 };
    } },
    encaisse: { since: f?.since ?? null, read: (r) => (f && has(r, f.since) ? { value: f.collected(r).ht } : none) },
    retard: { since: f?.since ?? null, read: (r) => { if (!f || !has(r, f.since)) return none; const o = f.owed(r.to); return rate((cents(o.due) - cents(o.late)) / 100, o.due); } },
    marge: { since: latest(f?.since, f?.sinceExpenses), read: (r) => { if (!f || !f.sinceExpenses || !has(r, f.sinceExpenses)) return none; const x = f.result(r); return rate(x.result, x.collectedHt); } },
    treso: { since: latest(b?.first.pro, f?.sinceExpenses), read: (r) => { const held = b && cash(b, r.to), burn = f?.burn(r.to); return { value: held !== null && burn ? round(held / burn.month) : null }; } },
    verse: { since: measure?.("verse").since ?? null, read: (r) => { const x = measure?.("verse"); return x && has(r, x.since) ? { value: round(x.days(r).reduce((a, d) => a + d.value, 0)) } : none; } },
    epargne: { since: b?.first.perso ?? null, read: (r) => (b ? { value: gain(b, r).value } : none) },
    liberte: { since: b?.first.liquid ?? null, read: (r) => { const l = b && liquid(b, r.to); return { value: l !== null && spend && spend > 0 ? round(l / spend) : null }; } },
    fortune: { since: b?.first.perso ?? null, read: (r) => ({ value: b && net(b, r.to) }) },
    sommeil: body("sommeil"), recuperation: body("recuperation"), vfc: body("vfc"), fc_repos: body("fc_repos"), activite: body("activite", true), pas: body("pas"), energie: body("energie"),
  };
}

/** Moyenne des trois périodes d'avant (un mois de dépenses sans rien encaisser compte dans la marge habituelle) ; pour un rapport, tous les numérateurs sur tous les dénominateurs. */
function usualOf(key: MetricKey, def: Def, past: { r: Range; x: Reading }[]): number | null {
  const valid = past.filter(({ r, x }) => !!def.since && def.since <= r.from && (x.value !== null || x.of !== undefined)).map(({ x }) => x);
  if (!valid.length) return null;
  if (valid[0].of === undefined) return round(valid.reduce((a, x) => a + x.value!, 0) / valid.length);
  const n = valid.reduce((a, x) => a + x.n!, 0), of = valid.reduce((a, x) => a + x.of!, 0);
  if (of <= 0 || (LEAD_RATES.includes(key) && of < MIN_CASES)) return null;
  const scale = def.scale ?? 100;
  return round((n / of) * scale, scale === 100 ? 1 : 2);
}

export function readAll(facts: CockpitFacts, s: Sources): Record<MetricKey, Raw> {
  const all = defs(facts, s), W = Number(facts.window) as 7 | 30 | 90;
  return Object.fromEntries((Object.keys(all) as MetricKey[]).map((key) => {
    const def = all[key], days = def.days ?? W, periods = Array.from({ length: 12 }, (_, i) => { const r = span(lastDay(key, facts.today), days, i); return { r, x: def.since && r.to < def.since ? ({ value: null } as Reading) : def.read(r) }; });
    const now = periods[0].x, prev = periods[1], raw: Raw = {
      key, days, value: now.value, before: def.since && def.since <= prev.r.from && !(LEAD_RATES.includes(key) && (prev.x.of ?? 0) < MIN_CASES) ? prev.x.value : null, usual: usualOf(key, def, periods.slice(1, 4)),
      n: now.of !== undefined ? now.n! : null, of: now.of !== undefined ? now.of : null, gap: null, weak: null,
      history: [...periods].reverse().map(({ r, x }) => ({ label: spanLabel(r), day: r.to, value: x.value })),
    };
    adjust(raw, facts, s);
    return [key, raw];
  })) as Record<MetricKey, Raw>;
}

/** Ce qui manque, ce qui est trop ancien ou trop mince pour être jugé, et les évolutions qui se liraient de travers. */
function adjust(x: Raw, facts: CockpitFacts, s: Sources): void {
  const { key } = x, { marketing: m, finance: f, books: b, measure } = s, r = span(lastDay(key, facts.today), x.days);
  const lost = (...ok: unknown[]) => ok.some((y) => !y);
  switch (key) {
    case "ig_vues": case "ig_abonnes":
      if (lost(measure)) x.gap = "panne"; else if (x.value === null) x.gap = measure!(key).since ? "vide" : "absent";
      if (key === "ig_vues" && x.value !== null && measure!(key).dormant) x.weak = "ancien";
      // Un compte ajouté en route n'est pas « 5 000 abonnés de plus » : on compare les comptes déjà suivis.
      if (key === "ig_abonnes" && x.value !== null) { const then = measure!(key).state(span(facts.today, x.days, 1).to).by, now = measure!(key).state(facts.today).by; x.before = then.size ? round(x.value - [...then].reduce((a, [k, v]) => a + (now.get(k)! - v), 0)) : null; x.usual = null; }
      break;
    case "pub_depense": case "cout_lead":
      if (x.value === null) x.gap = key === "cout_lead" && lost(m) ? "panne" : s.spendSince ? (key === "cout_lead" && s.spend(r) ? "resultats" : "vide") : lost(measure, m) ? "panne" : "absent";
      else if (key === "cout_lead" && s.spendDormant) x.weak = "ancien";
      break;
    case "leads": case "taux_rdv": case "taux_presence": case "taux_closing": case "signe":
      if (lost(m)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = !m!.since ? "absent" : key === "signe" ? "montant" : "vide";
      else if (LEAD_RATES.includes(key) && x.of! < MIN_CASES) x.weak = "peu";
      break;
    case "encaisse": case "retard": case "marge":
      if (lost(f)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = !f!.since ? "absent" : key === "retard" ? "rien_du" : key === "marge" && !f!.sinceExpenses ? "depenses" : "vide";
      break;
    case "treso":
      if (lost(f, b)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = !b!.accounts.some((a) => a.kind === "pro" && (!a.closed_on || a.closed_on > facts.today)) ? "compte" : cash(b!, facts.today) === null ? "solde" : "depenses";
      break;
    case "verse": {
      if (lost(measure)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = "absent";
      // Un virement par mois : sept jours sans rien ne veulent rien dire tant qu'il y en a eu un dans le mois.
      else if (x.value === 0 && x.days < 30 && measure!("verse").days(span(facts.today, 30)).length) x.weak = "semaine";
      break;
    }
    case "epargne": case "fortune": case "liberte": {
      if (lost(b)) { x.gap = "panne"; break; }
      const g = gain(b!, r), some = net(b!, facts.today) !== null;
      if (key === "fortune") { x.before = x.value !== null && g.value !== null ? round(x.value - g.value) : null; x.usual = null; }
      if (x.value === null) x.gap = !b!.accounts.some((a) => a.kind !== "pro") ? "absent" : key === "epargne" ? (!some ? "solde" : g.stale ? "maj" : "vide") : key === "liberte" && liquid(b!, facts.today) !== null ? "budget" : "solde";
      // Un compte ouvert en route et une baisse ailleurs : l'argent a sans doute juste changé de place.
      else if (key === "epargne" && g.added.length && x.value < 0) x.weak = "transfert";
      break;
    }
    default: {
      if (lost(measure)) { x.gap = "panne"; break; }
      if (x.value === null) { const y = measure!(key); x.gap = !y.since ? "absent" : y.days(r).length || y.since > r.to ? "une" : "vide"; }
    }
  }
}
export const windowLabel = (days: number): string => WINDOWS[String(days) as keyof typeof WINDOWS] ?? `${days} jours`;
