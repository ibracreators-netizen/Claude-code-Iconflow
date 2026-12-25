/**
 * Chaque chiffre du cockpit, période par période : la valeur, celle d'avant, ta normale, les douze dernières périodes. Aucune
 * phrase ici (sentences.ts), aucune note (grade.ts). Un chiffre qu'on ne connaît pas vaut null, jamais 0.
 */
import { cents } from "@/lib/data/money";
import { addDays, addMonths, type Range } from "@/lib/finance/calc";
import { round } from "./grade";
import type { Series, Sources } from "./sources";
import { monthly, rolling, span, spanLabel, type Slice } from "./time";
import { WINDOWS, type CockpitFacts, type MeasureKey, type MetricKey, type Point } from "./types";
import { gain, liquid, net } from "./wealth";

/** Une période lue. `n` et `of` : numérateur et dénominateur d'un rapport (la normale les additionne avant de diviser). */
export interface Reading { value: number | null; n?: number; of?: number }
/** Une période : ses jours, et les mêmes à l'heure près pour ce qui est daté à l'heure (leads, rendez-vous, ventes). */
export interface Span { r: Range; t: Slice }
/** Pourquoi il n'y a pas de valeur. `panne` : la source ne se lit pas. */
export type Gap = "panne" | "absent" | "vide" | "solde" | "depenses" | "budget" | "compte" | "montant" | "rien_du" | "une" | "resultats" | "maj" | "dette" | "releve";
export interface Raw {
  key: MetricKey; days: number; value: number | null; before: number | null; usual: number | null; n: number | null; of: number | null; gap: Gap | null;
  /** Relevé trop ancien, trop peu de cas ou trop peu de jours : affiché, pas jugé. */
  weak: "ancien" | "peu" | "semaine" | "attente" | "transfert" | "court" | "muet" | null;
  history: Point[];
  /** Les jours lus. */
  r: Range;
  /** La valeur à noter, quand ce n'est pas celle affichée : les vues des seuls comptes qu'on peut comparer. */
  judged: number | null;
  /** Rien contre rien d'habitude, alors qu'il y a déjà eu de l'activité : c'est un arrêt, pas une absence de repère. */
  stopped: boolean;
  /** Santé : valeur de la dernière semaine notée, gardée deux semaines au plus. Dernier jour noté. */
  asOf: string | null;
  /** Argent qui tombe une fois par mois : ce qu'il y a eu sur un mois, et la dernière fois. */
  month: number; lastDay: string | null;
  /** Comptes Instagram suivis depuis peu, et ceux qui n'envoient plus rien. */
  fresh: string[]; silent: { name: string; day: string }[];
}

/** En dessous, un taux ne veut rien dire : une vente sur deux appels n'est pas « 50 % de closing ». */
export const MIN_CASES = 5;
/** Il faut au moins une semaine de pub pour parler de coût par lead. */
export const MIN_COVER = 7;
/** Une note de santé garde sa dernière valeur connue deux semaines. */
export const KEEP_DAYS = 14;
const LEAD_RATES: readonly MetricKey[] = ["taux_rdv", "taux_presence", "taux_closing"];
export const HEALTH_KEYS = ["sommeil", "recuperation", "vfc", "fc_repos", "activite", "pas", "energie"] as const satisfies readonly MeasureKey[];
const isHealth = (key: MetricKey): boolean => (HEALTH_KEYS as readonly MetricKey[]).includes(key);
/** Les pas d'aujourd'hui sont en train de se faire : la semaine lue s'arrête hier, sinon chaque matin ferait baisser la moyenne. */
export const lastDay = (key: MetricKey, today: string): string => (key === "pas" ? addDays(today, -1) : today);
/** Il faut au moins deux jours notés pour parler de moyenne. */
export const MIN_DAYS = 2;
/** L'argent se lit de mois en mois. */
const MONEY: readonly MetricKey[] = ["encaisse", "retard", "marge", "treso", "verse", "epargne", "liberte", "fortune"];

/** La période numéro `i` d'un chiffre (0 : celle en cours). */
export function spanOf(key: MetricKey, facts: Pick<CockpitFacts, "today" | "now" | "window">, s: Sources, i = 0): Span {
  const { today } = facts, W = Number(facts.window);
  if (isHealth(key)) return { r: span(lastDay(key, today), 7, i), t: rolling(facts.now, 7, i) };
  const end = key === "ig_vues" ? viewsEnd(s.measure?.("ig_vues") ?? null, today) : key === "pub_depense" || key === "cout_lead" ? s.spendEnd : today;
  return { r: MONEY.includes(key) && W >= 30 ? monthly(today, W / 30, i) : span(end, W, i), t: rolling(facts.now, W, i) };
}
/** Les vues d'aujourd'hui ne sont pas finies : on s'arrête hier, sauf si tu les as saisies toi-même ou si tout commence aujourd'hui. */
const viewsEnd = (x: Series | null, today: string) => (x && (x.since === today || (x.last === today && x.source === "toi")) ? today : addDays(today, -1));

interface Def { read: (p: Span) => Reading; since: string | null; scale?: number }

function defs(facts: CockpitFacts, s: Sources): Record<MetricKey, Def> {
  const { marketing: m, finance: f, books: b, measure } = s, spend = facts.settings.prefs.monthly_spend, none: Reading = { value: null };
  const rate = (n: number, of: number, scale = 100): Reading => ({ value: of > 0 ? round((n / of) * scale, scale === 100 ? 1 : 2) : null, n, of });
  const latest = (...d: (string | null | undefined)[]) => (d.some((x) => !x) ? null : (d as string[]).sort().at(-1)!);
  const flow = (key: MeasureKey): Def => { const x = measure?.(key); return { since: x?.since ?? null, read: ({ r }) => { const l = x?.days(r) ?? []; return { value: l.length ? round(l.reduce((a, d) => a + d.value, 0)) : null }; } }; };
  const body = (key: MeasureKey, total = false): Def => { const x = measure?.(key); return { since: x?.since ?? null, read: ({ r }) => { const l = x?.days(r) ?? [], all = l.reduce((a, d) => a + d.value, 0); return { value: l.length >= MIN_DAYS ? round(total ? all : all / l.length) : null }; } }; };
  const has = (r: Range, since: string | null) => !!since && since <= r.to;
  return {
    ig_vues: flow("ig_vues"),
    ig_abonnes: { since: measure?.("ig_abonnes").since ?? null, read: ({ r }) => ({ value: measure?.("ig_abonnes").state(r.to).total ?? null }) },
    pub_depense: { since: s.spendSince, read: ({ r }) => ({ value: s.spend(r) }) },
    leads: { since: m?.since ?? null, read: ({ r, t }) => (m && has(r, m.since) ? { value: m.funnel(t).leads } : none) },
    cout_lead: { since: latest(m?.since, s.spendSince), scale: 1, read: ({ r }) => { const x = s.adCost(r); return x?.spent && x.leads !== null ? rate(x.spent, x.leads, 1) : none; } },
    taux_rdv: { since: m?.since ?? null, read: ({ t }) => { if (!m) return none; const x = m.funnel(t); return rate(x.booked, x.leads); } },
    taux_presence: { since: m?.since ?? null, read: ({ t }) => { if (!m) return none; const x = m.closing(t); return { value: x.showRate, n: x.shown, of: x.shown + x.noShow }; } },
    taux_closing: { since: m?.since ?? null, read: ({ t }) => { if (!m) return none; const x = m.closing(t); return { value: x.closeRate, n: x.signed, of: x.held }; } },
    signe: { since: m?.since ?? null, read: ({ r, t }) => {
      if (!m || !has(r, m.since)) return none;
      const list = m.dealsIn(t), known = list.filter((d) => d.amount !== null);
      return { value: list.length && !known.length ? null : known.reduce((a, d) => a + cents(d.amount!), 0) / 100 };
    } },
    encaisse: { since: f?.since ?? null, read: ({ r }) => (f && has(r, f.since) ? { value: f.collected(r).ht } : none) },
    retard: { since: f?.since ?? null, read: ({ r }) => { if (!f || !has(r, f.since)) return none; const o = f.onTime(r.to); return o.due > 0 ? rate((cents(o.of) - cents(o.late)) / 100, o.of) : { value: null, n: 0, of: 0 }; } },
    marge: { since: latest(f?.since, f?.sinceExpenses), read: ({ r }) => { if (!f || !f.sinceExpenses || !has(r, f.sinceExpenses)) return none; const x = f.result(r); return rate(x.result, x.collectedHt); } },
    treso: { since: latest(s.till?.since, f?.sinceExpenses), read: ({ r }) => { const held = s.till && s.till.on(r.to), burn = f?.burn(r.to); return { value: held !== null && burn ? round(held / burn.month) : null }; } },
    verse: { since: measure?.("verse").since ?? null, read: ({ r }) => { const x = measure?.("verse"); return x && has(r, x.since) ? { value: round(x.days(r).reduce((a, d) => a + d.value, 0)) } : none; } },
    epargne: { since: b?.first.perso ?? null, read: ({ r }) => (b ? { value: gain(b, r).value } : none) },
    liberte: { since: b?.first.liquid ?? null, read: ({ r }) => { const l = b && liquid(b, r.to); return { value: l !== null && spend && spend > 0 ? round(l / spend) : null }; } },
    fortune: { since: b?.first.perso ?? null, read: ({ r }) => ({ value: b && net(b, r.to) }) },
    sommeil: body("sommeil"), recuperation: body("recuperation"), vfc: body("vfc"), fc_repos: body("fc_repos"), activite: body("activite", true), pas: body("pas"), energie: body("energie"),
  };
}

/** Moyenne des trois périodes d'avant (un mois de dépenses sans rien encaisser compte dans la marge habituelle) ; pour un rapport, tous les numérateurs sur tous les dénominateurs. */
function usualOf(key: MetricKey, def: Def, past: { p: Span; x: Reading }[]): number | null {
  const valid = past.filter(({ p, x }) => !!def.since && def.since <= p.r.from && (x.value !== null || x.of !== undefined)).map(({ x }) => x);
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
    const def = all[key], periods = Array.from({ length: 12 }, (_, i) => { const p = spanOf(key, facts, s, i); return { p, x: def.since && p.r.to < def.since ? ({ value: null } as Reading) : def.read(p) }; });
    const now = periods[0].x, prev = periods[1], raw: Raw = {
      key, days: isHealth(key) ? 7 : W, value: now.value, before: def.since && def.since <= prev.p.r.from && !(LEAD_RATES.includes(key) && (prev.x.of ?? 0) < MIN_CASES) ? prev.x.value : null, usual: usualOf(key, def, periods.slice(1, 4)),
      n: now.of !== undefined ? now.n! : null, of: now.of !== undefined ? now.of : null, gap: null, weak: null,
      history: [...periods].reverse().map(({ p, x }) => ({ label: spanLabel(p.r), day: p.r.to, value: x.value })),
      r: periods[0].p.r, judged: now.value, stopped: false, asOf: null, month: 0, lastDay: null, fresh: [], silent: [],
    };
    if (raw.value === null && isHealth(key)) keepLast(raw, def, s);
    adjust(raw, facts, s, periods.slice(1, 4).map((x) => x.p.r));
    if (raw.judged === null || raw.value === null) raw.judged = raw.value;
    return [key, raw];
  })) as Record<MetricKey, Raw>;
}

/** Tu as arrêté de noter : la dernière semaine connue reste deux semaines, datée. Sinon, ne plus noter une mauvaise forme ferait monter la note. */
function keepLast(x: Raw, def: Def, s: Sources): void {
  for (let j = 1; j <= KEEP_DAYS; j++) {
    const r = { from: addDays(x.r.from, -j), to: addDays(x.r.to, -j) }, value = def.read({ r, t: { from: "", to: "" } }).value;
    if (value === null) continue;
    x.value = value; x.r = r; x.asOf = s.measure!(x.key as MeasureKey).days(r).at(-1)!.day; x.before = null;
    return;
  }
}

/** Vues : on note les comptes suivis aujourd'hui ET dans les périodes d'avant. Un compte ajouté n'est pas une hausse, un compte qui se tait n'est pas une baisse. */
function compareAccounts(x: Raw, all: Series, past: readonly Range[]): void {
  const total = (l: { value: number }[]) => l.reduce((a, d) => a + d.value, 0);
  let judged = 0, usual = 0, before = 0, known = 0, early = 0;
  for (const { name, series: a } of all.each) {
    if (a.last! < past.at(-1)!.from) continue;
    if (a.dormant) { x.silent.push({ name, day: a.last! }); continue; }
    const cur = a.days(x.r), valid = past.filter((r) => a.since! <= r.from).map((r) => a.days(r)).filter((l) => l.length);
    if (!valid.length) { x.fresh.push(name); continue; }
    if (!cur.length) continue;
    known++; judged += total(cur); usual += valid.reduce((n, l) => n + total(l), 0) / valid.length;
    if (a.since! <= past[0].from) { early++; before += total(a.days(past[0])); }
  }
  // Aucun compte à comparer : un point de départ, pas une hausse.
  if (!known) { x.usual = null; x.before = null; x.fresh = []; return; }
  x.judged = round(judged); x.usual = round(usual); x.before = early === known ? round(before + x.value! - judged) : null;
}

/** Les jours où l'argent (ou une vente) est tombé. */
function eventsOf(key: MetricKey, s: Sources): { day: string; amount: number }[] {
  if (key === "verse") return s.measure?.("verse").days({ from: "0001-01-01", to: "9999-12-31" }).filter((d) => d.value > 0).map((d) => ({ day: d.day, amount: d.value })) ?? [];
  if (key === "signe") return s.marketing?.signedDays ?? [];
  return key === "encaisse" || key === "marge" ? (s.finance?.ledger.receipts.filter((x) => x.amount > 0).map((x) => ({ day: x.paid_on, amount: x.ht })) ?? []) : [];
}

/** Ce qui manque, ce qui est trop ancien ou trop mince pour être jugé, et les évolutions qui se liraient de travers. */
function adjust(x: Raw, facts: CockpitFacts, s: Sources, past: readonly Range[]): void {
  const { key, r } = x, { marketing: m, finance: f, books: b, measure } = s, { today } = facts;
  const lost = (...ok: unknown[]) => ok.some((y) => !y);
  // Rien contre rien d'habitude : si la source a déjà vécu, c'est un arrêt.
  const idle = x.value === 0 && x.usual === 0;
  switch (key) {
    case "ig_vues": case "ig_abonnes":
      if (lost(measure)) x.gap = "panne"; else if (x.value === null) x.gap = measure!(key).since ? "vide" : "absent";
      if (key === "ig_vues" && x.value !== null) {
        const all = measure!(key);
        if (all.dormant) { x.weak = "ancien"; break; }
        if (all.accounts > 1) compareAccounts(x, all, past);
        const goal = facts.settings.targets.ig_vues; if (x.silent.length && goal && x.value < (goal * x.days) / 30) x.weak = "muet";
        x.stopped = idle && all.days({ from: "0001-01-01", to: today }).some((d) => d.value > 0);
      }
      // Un compte ajouté en route n'est pas « 5 000 abonnés de plus » : on compare les comptes déjà suivis.
      if (key === "ig_abonnes" && x.value !== null) { const then = measure!(key).state(span(today, x.days, 1).to).by, now = measure!(key).state(today).by; x.before = then.size ? round(x.value - [...then].reduce((a, [k, v]) => a + (now.get(k)! - v), 0)) : null; x.usual = null; }
      break;
    case "pub_depense": case "cout_lead":
      if (x.value === null) x.gap = key === "cout_lead" && lost(m) ? "panne" : s.spendSince ? (key === "cout_lead" && s.spend(r) ? "resultats" : "vide") : lost(measure, m) ? "panne" : "absent";
      else if (key === "cout_lead") x.weak = s.spendDormant ? "ancien" : s.adCost(r)!.days < MIN_COVER ? "court" : null;
      break;
    case "leads": case "taux_rdv": case "taux_presence": case "taux_closing": case "signe":
      if (lost(m)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = !m!.since ? "absent" : key === "signe" ? "montant" : "vide";
      else if (LEAD_RATES.includes(key)) {
        // Zéro, mais un seul cas de plus ramènerait à d'habitude ou au-dessus : c'est le hasard d'une petite période, pas une chute.
        if (x.of! < MIN_CASES || (x.n === 0 && x.usual !== null && x.usual > 0 && 100 / x.of! >= x.usual)) x.weak = "peu";
        // En sept jours, personne n'a encore eu le temps de réserver ou de signer : zéro comme d'habitude n'est pas un arrêt.
        x.stopped = idle && (key === "taux_presence" || x.days >= 30);
      } else { x.stopped = idle && (key === "leads" || m!.deals.length > 0); if (key === "signe") rhythm(x, s, today, past); }
      break;
    case "encaisse": case "retard": case "marge":
      if (lost(f)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = !f!.since ? "absent" : key === "retard" ? "rien_du" : key === "marge" && !f!.sinceExpenses ? "depenses" : "vide";
      else if (key !== "retard") { x.stopped = key === "encaisse" && idle && f!.ledger.receipts.length > 0; rhythm(x, s, today, past); }
      break;
    case "treso":
      if (lost(f, b, s.till)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = s.till!.on(today) !== null ? "depenses" : s.bank ? "releve" : !b!.accounts.some((a) => a.kind === "pro" && (!a.closed_on || a.closed_on > today)) ? "compte" : "solde";
      break;
    case "verse":
      if (lost(measure)) { x.gap = "panne"; break; }
      if (x.value === null) x.gap = "absent"; else { x.stopped = idle && eventsOf(key, s).length > 0; rhythm(x, s, today, past); }
      break;
    case "epargne": case "fortune": case "liberte": {
      if (lost(b)) { x.gap = "panne"; break; }
      const g = gain(b!, r), some = net(b!, today) !== null;
      if (key === "fortune") { x.before = x.value !== null && g.value !== null ? round(x.value - g.value) : null; x.usual = null; }
      if (x.value === null) x.gap = !b!.accounts.some((a) => a.kind !== "pro") ? "absent" : key === "epargne" ? (!some ? "solde" : g.owed.length && !g.stale ? "dette" : g.stale ? "maj" : "vide") : key === "liberte" && liquid(b!, today) !== null ? "budget" : "solde";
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
/**
 * L'argent tombe souvent une fois par mois. Sept jours ne se jugent que s'il en tombe chaque semaine ; et un mois sans rien attend
 * une semaine de plus, le temps qu'un virement en retard de quelques jours arrive.
 */
function rhythm(x: Raw, s: Sources, today: string, past: readonly Range[]): void {
  const events = eventsOf(x.key, s).filter((e) => e.day <= today), month = events.filter((e) => e.day > addMonths(today, -1));
  x.month = round(month.reduce((a, e) => a + e.amount, 0)); x.lastDay = events.map((e) => e.day).sort().at(-1) ?? null;
  const steady = past.every((r) => events.some((e) => e.day >= r.from && e.day <= r.to)), empty = x.value === 0 && x.key !== "marge";
  if (x.days === 7) { if (month.length && (empty || !steady)) x.weak = "semaine"; }
  else if (x.days === 30 && empty && x.key !== "signe" && x.lastDay && x.lastDay > addDays(today, -37)) x.weak = "attente";
}
export const windowLabel = (days: number): string => WINDOWS[String(days) as keyof typeof WINDOWS] ?? `${days} jours`;
