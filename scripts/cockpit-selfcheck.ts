/**
 * Vérification hors ligne du calcul du Cockpit : valeurs, normale, pourcentages, scores, maillon faible, chaîne, liens santé
 * et agence, phrases. Les attendus sont calculés à la main (le détail est à côté).
 * Lancer : pnpm dlx tsx scripts/cockpit-selfcheck.ts          (ajoute « phrases » pour relire toutes les phrases)
 */
import { existsSync, readFileSync } from "node:fs";
import { bankSource, isLinked } from "../src/lib/cockpit/bank";
import { METRIC_KEYS, METRICS } from "../src/lib/cockpit/catalogue";
import { buildCockpit, dayLine, defaultWindow } from "../src/lib/cockpit/engine";
import { grade, median, ratio, twoDigits, zoneOf } from "../src/lib/cockpit/grade";
import { chance, ranks, relate, spearman } from "../src/lib/cockpit/links";
import { fullWeeks, instants, mondayOf, monthly, parisStart, rolling, span, spanLabel } from "../src/lib/cockpit/time";
import { DEFAULT_COCKPIT_PREFS, type Account, type AccountKind, type Balance, type BankFacts, type CockpitFacts, type CockpitPrefs, type CockpitView, type Measure, type MeasureKey, type MetricKey, type Targets } from "../src/lib/cockpit/types";
import type { Gap } from "../src/lib/cockpit/metrics";
import { HREF, missingFor } from "../src/lib/cockpit/missing";
import { ACT } from "../src/lib/cockpit/scores";
import { precise, say, type Around, type Said } from "../src/lib/cockpit/sentences";
import { eur, hm, lacking, months, pl } from "../src/lib/cockpit/words";
import { round2 } from "../src/lib/data/money";
import { DEMO_IDS } from "../src/lib/data/demo-data";
import { demoSession } from "../src/lib/data/demo-store";
import { addDays, addMonths, buildLedger, cashResult, collected, dayOf, monthlySeries, outstanding } from "../src/lib/finance/calc";
import { DemoFinance } from "../src/lib/finance/demo-store";
import { DEFAULT_PREFS, type Expense, type FinanceInvoice, type Payment } from "../src/lib/finance/types";
import { sampleMarketingData } from "../src/lib/marketing/demo-sample";
import { buildFunnel, type AdInsight, type FactAppointment, type FactProspect } from "../src/lib/marketing/funnel";
import { buildKpi } from "../src/lib/marketing/kpi";
import type { Stage } from "../src/lib/marketing/types";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra: unknown = "") => { if (cond) pass++; else { fail++; console.log(`ÉCHEC ${name} ${typeof extra === "string" ? extra : JSON.stringify(extra)}`); } };
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)}`);
const near = (name: string, a: number, b: number, e = 1e-6) => ok(name, Math.abs(a - b) <= e, `obtenu ${a}, attendu ${b}`);
/** Espaces insécables ramenés à des espaces, pour comparer des phrases lisiblement. */
const plain = (t: string | null | undefined) => (t ?? "").replace(/[\u00a0\u202f]/g, " ");
const reads = (name: string, a: string | null | undefined, b: string) => ok(name, plain(a) === b, `\n   obtenu  ${plain(a)}\n   attendu ${b}`);

/* ─── Fabrique ─────────────────────────────────────────────────────────── */

const today = "2026-12-24", D = (n: number) => addDays(today, n), at = (day: string, h = 10) => `${day}T${String(h).padStart(2, "0")}:00:00Z`;
const STAGES = [{ id: "ouvert", kind: "ouvert" }, { id: "gagne", kind: "gagne" }, { id: "perdu", kind: "perdu" }] as Stage[];
let n = 0; const id = (p: string) => `${p}${++n}`;
const lead = (day: string, over: Partial<FactProspect> = {}): FactProspect => ({ id: id("p"), created_at: at(day), opted_in_at: null, source: null, site: null, landing_page: null, utm: null, stage_id: "ouvert", stage_changed_at: null, call_result: null, outcome: null, signed_amount: null, value: null, setter_id: null, closer_id: null, ...over });
const rdv = (p: FactProspect, day: string, result: string | null = "present", over: Partial<FactAppointment> = {}): FactAppointment => ({ id: id("a"), prospect_id: p.id, starts_at: at(day, 14), created_at: p.created_at, status: "confirme", result, source: null, setter_id: null, closer_id: null, ...over });
const signed = (p: FactProspect, day: string, amount: number | null) => Object.assign(p, { stage_id: "gagne", stage_changed_at: at(day, 15), outcome: "signe", signed_amount: amount });
const ad = (day: string, spend: number): AdInsight => ({ day, campaign_id: "c", campaign_name: "C", spend, impressions: 0, clicks: 0 });
const invoice = (key: string, ht: number, day: string, due: string, over: Partial<FinanceInvoice> = {}): FinanceInvoice => ({ id: key, number: key, type: "facture", client_id: "c1", status: "envoyee", issue_date: day, due_date: due, lines: [{ id: "l", label: "Ligne", qty: 1, unit_price: ht, vat_pct: 20 }], notes: null, paid_at: null, created_by: null, created_at: at(day), updated_at: at(day), prospect_id: null, origin_id: null, ...over });
const paid = (invoice_id: string, ttc: number, day: string): Payment => ({ id: id("v"), invoice_id, amount: ttc, paid_on: day, method: "virement", reference: null, note: null, created_by: null, created_at: at(day) });
const cost = (ht: number, day: string, over: Partial<Expense> = {}): Expense => ({ id: id("d"), supplier: "Outil", label: null, category: "logiciels", expense_date: day, due_date: null, amount_ht: ht, vat_amount: 0, amount_ttc: ht, reverse_charge: false, status: "payee", paid_on: day, method: "carte", recurrence: "aucune", receipt_path: null, receipt_name: null, client_id: null, note: null, created_by: null, created_at: at(day), updated_at: at(day), ...over });
const mes = (key: MeasureKey, day: string, value: number, account = "", source: Measure["source"] = "toi"): Measure => ({ key, account, day, value, source, updated_at: at(day, 7) });
const account = (name: string, kind: AccountKind, closed_on: string | null = null): Account => ({ id: name, name, kind, position: ++n, closed_on, created_at: at(D(-400)), updated_at: at(D(-400)) });
const bal = (account_id: string, day: string, amount: number): Balance => ({ account_id, day, amount, source: "toi", updated_at: at(day) });

interface Kit { now?: string; window?: CockpitFacts["window"]; today?: string; prospects?: FactProspect[]; appointments?: FactAppointment[]; insights?: AdInsight[]; invoices?: FinanceInvoice[]; payments?: Payment[]; expenses?: Expense[]; measures?: Measure[]; accounts?: Account[]; balances?: Balance[]; targets?: Targets; prefs?: Partial<CockpitPrefs>; bank?: BankFacts | null; bankDown?: boolean; down?: ("marketing" | "finance" | "personal")[]; read?: { day: string; body: string } }
function facts(k: Kit = {}): CockpitFacts {
  const day = k.today ?? today, bad = { ok: false as const, message: "La base ne répond pas." };
  return {
    today: day, now: k.now ?? at(day, 11), window: k.window ?? "30", settings: { targets: k.targets ?? {}, prefs: { ...DEFAULT_COCKPIT_PREFS, ...k.prefs } },
    marketing: k.down?.includes("marketing") ? bad : { ok: true, data: { prospects: k.prospects ?? [], appointments: k.appointments ?? [], stages: STAGES, insights: k.insights ?? [] } },
    finance: k.down?.includes("finance") ? bad : { ok: true, data: { ledger: buildLedger(k.invoices ?? [], k.payments ?? [], day), expenses: k.expenses ?? [], sales: [], prefs: DEFAULT_PREFS, ...("bank" in k ? { bank: k.bank } : {}), ...(k.bankDown ? { bank_down: true } : {}) } },
    personal: k.down?.includes("personal") ? bad : { ok: true, data: { measures: k.measures ?? [], accounts: k.accounts ?? [], balances: k.balances ?? [], connections: [], read: k.read ? { ...k.read, source: "claude", updated_at: at(k.read.day) } : null } },
  };
}
/** Le compte relié : ses soldes (jour, montant), et ce qui change dans son résumé. */
const linked = (balances: [string, number][], over: Partial<BankFacts["summary"]> = {}): BankFacts => ({ label: "Airwallex", balances: balances.map(([day, amount]) => ({ day, amount })), summary: { provider: "airwallex", label: "Airwallex", balance: balances.length ? { day: balances.at(-1)![0], amount: balances.at(-1)![1] } : null, others: [], waiting: { count: 0, amount: 0, oldest: null }, own: { count: 0, amount: 0 }, foreign: 0, taken: 0, changed: 0, unread: 0, readAt: balances.length ? "2026-12-24T07:12:00Z" : null, error: null, ...over } });
const times = <T,>(c: number, make: (i: number) => T): T[] => Array.from({ length: c }, (_, i) => make(i));

/** Ce que toute vue doit respecter, quelle que soit la situation. */
const every: { where: string; key: string; text: string }[] = [];
function sound(where: string, v: CockpitView): CockpitView {
  for (const key of METRIC_KEYS) {
    const m = v.metrics[key], t = m.says; every.push({ where, key, text: plain(t) });
    ok(`${where} : ${key} parle`, t.trim().length > 0 && t.length <= 140, `${t.length} signes : ${t}`);
    ok(`${where} : ${key} sans trou`, !/NaN|undefined|null|Infinity|-0|  | ,|\.\./.test(t + (m.detail ?? "")), t + m.detail);
    ok(`${where} : ${key} nombres finis`, [m.value, m.before, m.usual, m.target, m.pct].every((x) => x === null || Number.isFinite(x)), m);
    ok(`${where} : ${key} 12 périodes`, m.history.length === 12 && (m.history.at(-1)!.value === m.value || (!!m.asOf && m.history.at(-1)!.value === null)));
    ok(`${where} : ${key} note et couleur`, (m.pct === null) === (m.zone === null) && (m.pct === null) === (m.basis === null) && (m.pct === null || (m.pct >= 0 && m.pct <= 100 && Number.isInteger(m.pct))), m.pct);
    ok(`${where} : ${key} vide = un geste`, m.value !== null ? m.missing === null : m.pct === null && (m.missing !== null || (key === "retard" && plain(t) === "Personne ne te doit d'argent.")), m);
    ok(`${where} : ${key} un espace insécable devant € et %`, !/\d (€|%|h\b|leads?\b)/.test(t), t);
  }
  for (const [k, s] of [["général", v.score], ...Object.entries(v.pillars)] as [string, CockpitView["score"]][]) { every.push({ where, key: `note ${k}`, text: plain(s.says) }); ok(`${where} : note ${k} parle`, s.says.length > 0 && s.says.length <= 170 && s.known <= s.total && !/NaN|undefined|null/.test(s.says), s); }
  every.push({ where, key: "PHRASE DU JOUR", text: plain(v.says) }, { where, key: "chaîne", text: plain(v.chain ?? "—") }, { where, key: "vitesse", text: plain(v.speed.says ?? "—") }, { where, key: "liens", text: plain(v.links.says) });
  for (const l of v.links.found) every.push({ where, key: "lien", text: plain(l.says) });
  if (v.weak) every.push({ where, key: "maillon", text: plain(`${v.weak.label} ${v.weak.pct} % : ${v.weak.says}`) }, { where, key: "levier", text: plain(v.weak.lever?.says ?? "—") });
  for (const s of v.sources) every.push({ where, key: `source ${s.label}`, text: `${s.state} : ${plain(s.detail)}` });
  ok(`${where} : phrase du jour`, v.says.length > 0 && v.says.length <= 200 && !/NaN|undefined|null/.test(v.says), v.says);
  ok(`${where} : 4 passages, 6 sources`, v.passages.length === 4 && v.sources.length === 6 && v.sources.every((s) => s.detail.length > 0));
  ok(`${where} : ni tiret long ni jargon`, every.filter((e) => e.where === where && e.text !== "—").every((e) => !/—|\bROI\b|funnel|\bKPI\b|\bdata\b|cash/i.test(e.text)), every.filter((e) => e.where === where && /—|KPI|cash/.test(e.text)));
  return v;
}
const build = (where: string, k: Kit = {}) => sound(where, buildCockpit(facts(k)));

/* ─── Mots ─────────────────────────────────────────────────────────────── */
eq("accords à 0, 1, 2", [0, 1, 2].map((x) => plain(pl(x, "lead"))), ["0 lead", "1 lead", "2 leads"]);
eq("euros", [1234, 4.35, 12, 0, 1999.6].map((x) => plain(eur(x))), ["1 234 €", "4,35 €", "12 €", "0 €", "2 000 €"]);
eq("heures", [6.1667, 7, 7.999, 0.5].map((x) => plain(hm(x))), ["6 h 10", "7 h", "8 h", "0 h 30"]);
eq("ce qui manque", [0.1, 0.3, 0.5, 0.75, 0.84, 1.05, 1.33, 1.9].map((x) => plain(lacking(x))), ["quelques minutes", "un quart d'heure", "une demi-heure", "trois quarts d'heure", "presque une heure", "une heure", "1 h 20", "presque deux heures"]);
eq("mois", [0.05, 0.25, 0.7, 1, 1.5, 4.1, 7.6, 30].map((x) => plain(months(x))), ["quelques jours", "1 semaine", "3 semaines", "1 mois", "1 mois et demi", "4 mois", "8 mois", "2 ans"]);

/* ─── Périodes ─────────────────────────────────────────────────────────── */
eq("30 jours, aujourd'hui compris", span(today, 30), { from: "2026-11-25", to: today });
eq("les périodes se suivent sans trou", span(today, 30, 1), { from: "2026-10-26", to: "2026-11-24" });
eq("passage d'année", [span("2027-01-02", 7), spanLabel(span("2027-01-02", 7)).replace(/\u00a0/g, " ")], [{ from: "2026-12-27", to: "2027-01-02" }, "27 déc.–2 janv."]);
eq("minuit à Paris, hiver puis été", [parisStart("2026-12-24"), parisStart("2026-07-14")], ["2026-12-23T23:00:00.000Z", "2026-07-13T22:00:00.000Z"]);
eq("jours du changement d'heure : 23 h au printemps, 25 h à l'automne", ["2026-03-29", "2026-10-25"].map((d) => { const x = instants({ from: d, to: d }); return (Date.parse(x.to) - Date.parse(x.from)) / 3_600_000; }), [23, 25]);
eq("semaines complètes : celle en cours est exclue, même un dimanche", [mondayOf("2026-12-24"), fullWeeks("2026-12-24", 2), fullWeeks("2026-12-27", 1)], ["2026-12-21", [{ from: "2026-12-07", to: "2026-12-13" }, { from: "2026-12-14", to: "2026-12-20" }], [{ from: "2026-12-14", to: "2026-12-20" }]]);

/* ─── Le pourcentage ───────────────────────────────────────────────────── */
const vs = (basis: "objectif" | "repere" | "normale", ref: number) => ({ basis, ref });
eq("comme d'habitude = 67, juste au vert", [grade("leads", 12, vs("normale", 12)), zoneOf(67), zoneOf(66), zoneOf(34), zoneOf(33)], [67, "vert", "orange", "orange", "rouge"]);
eq("9 leads contre 12 d'habitude : 67 × 0,75 = 50", grade("leads", 9, vs("normale", 12)), 50);
eq("deux fois mieux : plafonné à 100", grade("leads", 24, vs("normale", 12)), 100);
eq("objectif : 100 × r^1,5 (0,75 → 65 ; 0,77 → 68 ; 0,5 → 35 ; 0,45 → 30)", [75, 77, 50, 45, 100, 140].map((v) => grade("leads", v, vs("objectif", 100))), [65, 68, 35, 30, 100, 100]);
eq("coût : plus bas est mieux (30 contre 45 → 100 ; 60 contre 45 → 100 × 0,75^1,5 = 65)", [grade("cout_lead", 30, vs("objectif", 45)), grade("cout_lead", 60, vs("objectif", 45)), grade("cout_lead", 0, vs("objectif", 45))], [100, 65, 100]);
eq("sommeil : (6 − 4,5) / (7 − 4,5) = 60 ; 4 h 30 et moins = 0", [6, 7, 4.5, 3, 12].map((v) => grade("sommeil", v, vs("repere", 7))), [60, 100, 0, 0, 100]);
eq("sommeil : un objectif sous le plancher ne casse rien", grade("sommeil", 5, vs("objectif", 4)), 100);
eq("cœur au repos : 58 contre 55 → 67 × (55/58)^4 = 54", grade("fc_repos", 58, vs("normale", 55)), 54);
eq("VFC : 50 contre 60 → 67 × (50/60)^1,5 = 51", grade("vfc", 50, vs("normale", 60)), 51);
eq("récupération et énergie : leur propre mesure", [grade("recuperation", 71.4, { basis: "mesure", ref: null }), grade("energie", 3.4, { basis: "mesure", ref: null }), grade("energie", 3, { basis: "mesure", ref: null })], [71, 68, 60]);
eq("sans repère, ou information : pas de note", [grade("leads", 4, null), grade("fortune", 4, vs("normale", 2)), grade("leads", null, vs("normale", 2))], [null, null, null]);
eq("d'habitude zéro : rien contre rien ne se juge pas ici ; quelque chose, si ; perdre deux fois moins : 34 + 32 × 0,5 = 50", [grade("leads", 0, vs("normale", 0)), grade("leads", 3, vs("normale", 0)), grade("marge", -10, vs("normale", -20)), grade("marge", 5, vs("normale", -20)), grade("marge", -10, vs("normale", 30))], [null, 100, 50, 100, 0]);
eq("moins de 5 % d'écart : comme d'habitude ; au-delà, ça compte", [grade("leads", 96, vs("normale", 100)), grade("leads", 104, vs("normale", 100)), grade("leads", 94, vs("normale", 100)), grade("leads", 96, vs("objectif", 100))], [67, 67, 63, 94]);
eq("habitude négative : pareil ou pire = 0, revenu à zéro = 66, gagner = 100", [-500, -900, 0, 10].map((v) => grade("epargne", v, vs("normale", -500))), [0, 0, 66, 100]);
eq("zéro lead face à une normale : 0, sans division par zéro", [grade("leads", 0, vs("normale", 12)), ratio(0, 12, "plus")], [0, 0]);
eq("deux chiffres significatifs", [1637, 85, 7, 0, 12345, -1637].map(twoDigits), [1600, 85, 7, 0, 12000, -1600]);
eq("médiane", [median([]), median([3]), median([1, 9]), median([5, 1, 3])], [null, 3, 5, 3]);

/* ─── Premier jour, rien du tout, tout en panne ────────────────────────── */
{
  const v = build("rien du tout");
  eq("rien : aucune valeur inventée", METRIC_KEYS.filter((k) => v.metrics[k].value !== null), []);
  eq("rien : aucune note", [v.score.value, v.pillars.sante.value, v.pillars.business.value, v.pillars.argent.value, v.weak, v.chain, v.wealth.net], [null, null, null, null, null, null, null]);
  ok("rien : toutes les sources absentes", v.sources.every((s) => s.state === "absent"), v.sources);
  const b = build("tout en panne", { down: ["marketing", "finance", "personal"] });
  ok("panne : toutes les sources le disent, avec le message", b.sources.every((s) => s.state === "panne" && s.detail === "La base ne répond pas."), b.sources);
  eq("panne : jamais zéro", METRIC_KEYS.filter((k) => b.metrics[k].value !== null), []);
}
{
  // L'agence aujourd'hui : 12 prospects depuis un mois, 14 rendez-vous, une vente signée, rien d'autre.
  const prospects = times(12, (i) => lead(D(-31 + Math.floor(i * 2.6)))), appointments = [...prospects.flatMap((p, i) => [rdv(p, D(-28 + Math.floor(i * 2.6)), i < 5 ? "present" : i < 7 ? "absent" : i < 10 ? "a_venir" : null)]), rdv(prospects[0], D(1), "a_venir"), rdv(prospects[11], D(3), "a_venir")];
  signed(prospects[2], D(-14), 1500);
  const k: Kit = { prospects, appointments }, v = build("l'agence aujourd'hui", k), w = build("l'agence aujourd'hui, 7 jours", { ...k, window: "7" });
  eq("agence : 11 leads sur 30 jours (un est arrivé il y a 31 jours), pas encore de normale", [v.metrics.leads.value, v.metrics.leads.usual, v.metrics.leads.pct], [11, null, null]);
  eq("agence : la vente", [v.metrics.signe.value, v.metrics.signe.detail], [1500, "1\u00a0vente"]);
  eq("agence : présence 5 sur 7", v.metrics.taux_presence.counts, { n: 5, of: 7 });
  reads("agence : la facture est l'étape d'après", v.metrics.encaisse.says, "Aucune facture dans Finance. Ta vente signée attend la sienne pour devenir de l'argent.");
  eq("agence : à 7 jours il y a déjà une normale", w.metrics.leads.usual !== null, true);
  eq("agence : la période par défaut est donc 7 jours", defaultWindow(facts(k)), "7");
  eq("agence : pas encore de note, et on dit pourquoi", [v.score.value, v.pillars.business.value], [null, null]);
  eq("agence : 2 leads au lieu de 3 ne font pas un maillon, ni des euros promis", [build("un lead de moins", { prospects: [...times(3, (i) => lead(D(-8 - i))), ...times(3, (i) => lead(D(-15 - i))), ...times(3, (i) => lead(D(-22 - i))), lead(D(-2)), lead(D(-3)), lead(D(-40))], window: "7" }).weak], [null]);
  ok("agence : la chaîne se lit déjà", v.chain !== null, v.chain);
}

/* ─── Une agence en route : tout à la main ─────────────────────────────── */
// 30 leads par période de 30 jours pendant 4 périodes, sauf la dernière. Chaque lead sur 2 prend rendez-vous le jour même.
const period = (i: number) => span(today, 30, i);
const flow = (i: number, count: number, booked: number, present: number, sold: number, amount: number) => {
  const r = period(i), prospects = times(count, (j) => lead(addDays(r.from, Math.min(24, j)))), appointments = prospects.slice(0, booked).map((p, j) => rdv(p, dayOf(p.created_at), j < present ? "present" : "absent"));
  prospects.slice(0, sold).forEach((p) => signed(p, addDays(dayOf(p.created_at), 5), amount));
  return { prospects, appointments };
};
const mix = (...l: { prospects: FactProspect[]; appointments: FactAppointment[] }[]) => ({ prospects: l.flatMap((x) => x.prospects), appointments: l.flatMap((x) => x.appointments) });
const steady = [4, 3, 2, 1].map((i) => flow(i, 20, 10, 8, 2, 2000));
{
  const sales = mix(...steady, flow(0, 15, 9, 6, 2, 1500)), v = build("en route", sales), m = v.metrics;
  eq("leads : 15 contre 20 → 67 × 0,75 = 50", [m.leads.value, m.leads.before, m.leads.usual, m.leads.pct, m.leads.basis], [15, 20, 20, 50, "normale"]);
  eq("prise de rendez-vous : 9/15 = 60 % contre 30/60 = 50 % → 80", [m.taux_rdv.value, m.taux_rdv.usual, m.taux_rdv.pct, m.taux_rdv.counts], [60, 50, 80, { n: 9, of: 15 }]);
  eq("présence : 6/9 = 66,7 % contre 24/30 = 80 % → 56", [m.taux_presence.value, m.taux_presence.usual, m.taux_presence.pct], [66.7, 80, 56]);
  eq("closing : 2/6 = 33,3 % contre 6/24 = 25 % → 89", [m.taux_closing.value, m.taux_closing.usual, m.taux_closing.pct], [33.3, 25, 89]);
  eq("signé : 3 000 € contre 4 000 € → 50 ; 2 ventes, panier 1 500 €", [m.signe.value, m.signe.usual, m.signe.pct, plain(m.signe.detail)], [3000, 4000, 50, "2 ventes, panier moyen 1 500 €"]);
  // Attirer : 50. Vendre : (80 + 56 + 2×89 + 2×50) / 6 = 414/6 = 69. Business : (25×50 + 35×69) / 60 = 61.
  eq("business : 61, sur 5 chiffres", [v.pillars.business.value, v.pillars.business.zone, v.pillars.business.known], [61, "orange", 5]);
  // Total possible : 4 (attirer : vues, leads, coût ; vendre : 4 ; encaisser : 4) = 11.
  eq("business : 11 chiffres possibles", v.pillars.business.total, 11);
  // Maillon : leads 50, présence 56 → leads. Sur 90 jours : 2 périodes à 4 000 + 3 000 = 11 000 / 3 mois = 3 666,67 × (20/15 − 1) = 1 222 → 1 200 €.
  eq("maillon faible : les leads, 1 200 € signés de plus par mois", [v.weak?.key, v.weak?.pct, v.weak?.lever?.from, v.weak?.lever?.to, v.weak?.lever?.signed, v.weak?.lever?.cash, v.weak?.lever?.you], ["leads", 50, 15, 20, 1200, null, null]);
  reads("levier en une phrase", v.weak?.lever?.says, "Revenir à ton niveau habituel (20 leads), c'est environ 1 200 € signés de plus par mois sur tes chiffres.");
  eq("vitesse : 5 jours du lead à la signature", [v.speed.sign, v.speed.cash], [5, null]);
  reads("leads en orange : la suite de la chaîne est datée", m.leads.says, "15 leads, 5 de moins que d'habitude. Moins de leads aujourd'hui, c'est moins de ventes dans 5 jours.");
  // 90 jours : 55 leads, 29 rendez-vous, 22 présents, 6 ventes, 11 000 € → pour 10 : 5,3 ; 4 ; 1,1 ; 2 000 €.
  reads("la chaîne en une phrase", v.chain, "Pour 10 leads : 5 rendez-vous, 4 présents, 1 vente, 2 000 € signés.");
  eq("passages", v.passages.map((p) => [p.from, p.to, p.n, p.of, p.rate]), [["leads", "rdv", 9, 15, 0.6], ["rdv", "presents", 6, 9, 0.667], ["presents", "ventes", 2, 6, 0.333], ["ventes", "encaisse", 0, 2, 0]]);
  eq("période par défaut : 30 jours, la normale existe", defaultWindow(facts(sales)), "30");
  // Même chose avec l'argent derrière : encaissé 90 jours 5 500 (part 0,5), résultat 2 200 (marge 40 %), versé 1 100.
  const rich = build("levier jusqu'à la poche", { ...sales, invoices: [invoice("F1", 5500, D(-85), D(-55))], payments: [paid("F1", 6600, D(-20))], expenses: [cost(3300, D(-15))], measures: [mes("verse", D(-10), 1100)] });
  // 1 222,22 signés → × 5 500/11 000 = 611 → 610 encaissés ; × 40 % × (1 100/2 200) = 122 → 120 pour toi.
  eq("levier : signé, encaissé, pour toi", [rich.weak?.lever?.signed, rich.weak?.lever?.cash, rich.weak?.lever?.you], [1200, 610, 120]);
  const goal = build("objectifs", { ...sales, targets: { leads: 30, taux_closing: 50, signe: 3000 } });
  eq("objectif du mois : 15 sur 30 → 35 ; closing 33,3 sur 50 → 54 ; signé atteint → 100", [goal.metrics.leads.pct, goal.metrics.taux_closing.pct, goal.metrics.signe.pct, goal.metrics.leads.basis], [35, 54, 100, "objectif"]);
  const week = buildCockpit(facts({ ...sales, window: "7", targets: { leads: 30 } }));
  eq("objectif par mois ramené à 7 jours : 30 × 7/30 = 7", week.metrics.leads.target, 7);
  eq("objectif absurde ignoré", buildCockpit(facts({ ...sales, targets: { leads: 0, signe: Number.NaN } as Targets })).metrics.leads.basis, "normale");
  const off = buildCockpit(facts({ ...sales, prefs: { off: ["leads"] } }));
  eq("ne pas compter : la note reste, le score change, le maillon aussi", [off.metrics.leads.pct, off.metrics.leads.counted, off.pillars.business.value, off.weak?.key], [50, false, null, "taux_presence"]);
}
{
  // Démarrage en milieu d'historique : les périodes d'avant le premier lead ne sont pas des zéros.
  const v = build("deux périodes seulement", mix(flow(1, 20, 10, 8, 2, 2000), flow(0, 20, 10, 8, 2, 2000)));
  eq("normale : une seule période valable, pas (20+0+0)/3", [v.metrics.leads.usual, v.metrics.leads.pct, v.metrics.leads.zone], [20, 67, "vert"]);
  eq("aucun maillon faible : on le dit", [v.weak, v.pillars.business.says.startsWith("Rien ne coince")], [null, true]);
  const partial = buildCockpit(facts({ prospects: times(10, () => lead(D(-40))).concat(lead(D(-2))) }));
  eq("source née au milieu de la période d'avant : pas de normale, pas d'évolution", [partial.metrics.leads.usual, partial.metrics.leads.before], [null, null]);
  eq("l'historique montre la vérité : rien avant", partial.metrics.leads.history.map((p) => p.value), [...times(10, () => null), 10, 1]);
}
{
  // Peu de cas : affiché, pas jugé.
  const few = build("trop peu", mix(...steady, flow(0, 3, 2, 1, 1, 2000)));
  eq("3 leads, 2 rendez-vous, 1 appel : valeurs sans note", (["taux_rdv", "taux_presence", "taux_closing"] as const).map((k) => [few.metrics[k].value, few.metrics[k].pct]), [[66.7, null], [50, null], [100, null]]);
  const zero = build("zéro lead", mix(...steady));
  eq("aucun lead ces 30 jours : 0 pour les leads, aucun taux inventé", [zero.metrics.leads.value, zero.metrics.leads.pct, zero.metrics.taux_rdv.value, zero.metrics.cout_lead.value], [0, 0, null, null]);
  eq("maillon à zéro : nommé, sans euros promis", [zero.weak?.key, zero.weak?.lever], ["leads", null]);
  const none = build("ventes sans montant", mix(...steady.slice(0, 3), (() => { const f = flow(0, 12, 6, 5, 2, 0); f.prospects.slice(0, 2).forEach((p) => { p.signed_amount = null; }); return f; })()));
  eq("deux ventes sans montant : inconnu, pas 0 €", [none.metrics.signe.value, none.metrics.signe.missing?.label, plain(none.metrics.signe.detail)], [null, "Saisir le montant", "2 ventes sans montant"]);
  const lost = flow(0, 12, 6, 5, 0, 0); Object.assign(lost.prospects[0], { outcome: "signe", signed_amount: 9000, stage_id: "perdu" });
  eq("signée puis perdue : ne compte pas", buildCockpit(facts(lost)).metrics.signe.value, 0);
  const by = lead(D(-60), { outcome: "signe", signed_amount: 800 });
  eq("sans date d'étape : le jour de l'appel", buildCockpit(facts({ prospects: [by], appointments: [rdv(by, D(-3))] })).metrics.signe.value, 800);
}
{
  // Un rendez-vous à 23 h 30 à Paris un 24 décembre est bien du 24 ; un lead à 0 h 10 est du 25.
  const p = lead(today, { created_at: "2026-12-24T22:30:00+00:00" }), q = lead(today, { created_at: "2026-12-24T23:10:00+00:00" });
  eq("minuit à Paris", [buildCockpit(facts({ prospects: [p, q], now: "2026-12-24T22:50:00Z" })).metrics.leads.value, buildCockpit(facts({ prospects: [p, q], today: "2026-12-25", window: "7" })).metrics.leads.value], [1, 2]);
  const v = buildCockpit(facts({ prospects: [p], appointments: [rdv(p, today, "a_venir", { starts_at: "2026-12-24T07:00:00Z" }), rdv(p, today, "a_venir", { starts_at: "2026-12-24T22:59:00Z" }), rdv(p, today, "a_venir", { starts_at: "2026-12-24T23:01:00Z" }), rdv(p, today, "annule")] }));
  eq("rendez-vous du jour : deux, l'annulé et celui de demain à part", v.day.appointments, 2);
}

/* ─── Publicité et Instagram ───────────────────────────────────────────── */
{
  const base = mix(...steady, flow(0, 20, 10, 8, 2, 2000)), daily = times(121, (i) => ad(D(-i), i <= 30 ? 20 : 10)); // les 30 jours lus s'arrêtent hier
  const v = build("pub reliée", { ...base, insights: daily, measures: [mes("pub_depense", D(-2), 999, "act_1")] });
  eq("pub reliée : 600 €, jamais additionnée au relevé", [v.metrics.pub_depense.value, v.metrics.pub_depense.source.label], [600, "Publicité"]);
  eq("coût par lead : 600/20 = 30 € contre 900/60 = 15 € → 67 × 0,5 = 34", [v.metrics.cout_lead.value, v.metrics.cout_lead.usual, v.metrics.cout_lead.pct], [30, 15, 34]);
  // 90 jours : 600 + 600 = 1 200 € pour 60 leads : 100 € → 5 leads. S = 12 000/3 = 4 000 ; × (30/15 − 1) = 4 000.
  reads("la pub dans la chaîne", v.chain, "Pour 10 leads : 5 rendez-vous, 4 présents, 1 vente, 2 000 € signés. Et 100 € de pub t'amènent 5 leads.");
  eq("levier du coût par lead", [v.weak?.key, v.weak?.lever?.signed], ["cout_lead", 4000]);
  const typed = build("pub à la main", { ...base, measures: times(40, (i) => mes("pub_depense", D(-3 * i), 30, "act_1", "claude")).concat(times(40, (i) => mes("pub_depense", D(-3 * i), 1000, "act_2"))), prefs: { accounts_off: ["act_2"] } });
  eq("pub relevée : le compte écarté ne compte pas (10 relevés de 30 €)", [typed.metrics.pub_depense.value, typed.metrics.pub_depense.source.label], [300, "Claude"]);
  const nobody = build("pub sans lead", { ...mix(...steady), insights: [ad(D(-3), 250)] });
  eq("dépense sans lead : pas de coût, et on le dit", [nobody.metrics.cout_lead.value, plain(nobody.metrics.cout_lead.says)], [null, "250 € de pub en 30 jours et aucun lead arrivé. À regarder avant de dépenser plus."]);
  const ig = build("instagram", { ...base, measures: [...times(130, (i) => mes("ig_vues", D(-i), 100, "@un")), ...times(130, (i) => mes("ig_vues", D(-i), 50, "@deux")), mes("ig_vues", D(-1), 9e6, "@perso"), mes("ig_abonnes", D(-60), 1000, "@un"), mes("ig_abonnes", D(-1), 1120, "@un"), mes("ig_abonnes", D(-5), 5000, "@deux")], prefs: { accounts_off: ["@perso"] } });
  eq("vues : deux comptes additionnés, le troisième écarté", [ig.metrics.ig_vues.value, ig.metrics.ig_vues.usual, ig.metrics.ig_vues.pct, plain(ig.metrics.ig_vues.detail)], [4500, 4500, 67, "2 comptes"]);
  eq("abonnés : 6 120, mais +120 seulement (le second compte vient d'arriver)", [ig.metrics.ig_abonnes.value, ig.metrics.ig_abonnes.before, plain(ig.metrics.ig_abonnes.detail)], [6120, 6000, "+120 en 30 jours"]);
  const old = build("instagram arrêté", { ...base, measures: times(100, (i) => mes("ig_vues", D(-12 - i), 100, "@un")) });
  eq("relevé arrêté depuis 12 jours : montré, pas jugé", [old.metrics.ig_vues.value, old.metrics.ig_vues.pct, old.sources.find((s) => s.key === "instagram")?.state], [1900, null, "ancien"]);
  const monthly = buildCockpit(facts({ measures: times(6, (i) => mes("ig_vues", D(-20 - 30 * i), 3000, "@un")) }));
  eq("relevé une fois par mois : normal, donc jugé", [monthly.metrics.ig_vues.value, monthly.metrics.ig_vues.pct], [3000, 67]);
}

/* ─── Finance ──────────────────────────────────────────────────────────── */
{
  // Tous les 30 jours : 3 000 € HT encaissés, 1 500 € payés. Dernière période : 2 400 € encaissés, 1 800 € payés.
  const invoices = [...times(6, (i) => invoice(`F${i}`, i === 0 ? 2400 : 3000, addDays(period(i).from, 1), addDays(period(i).from, 20))), invoice("R1", 1000, D(-40), D(-10)), invoice("R2", 3000, D(-20), D(10)), invoice("B", 9999, D(-3), D(3), { status: "brouillon" })];
  const payments = times(6, (i) => paid(`F${i}`, i === 0 ? 2880 : 3600, addDays(period(i).from, 5))), expenses = times(6, (i) => cost(i === 0 ? 1800 : 1500, addDays(period(i).from, 10)));
  const v = build("finance", { invoices, payments, expenses }), m = v.metrics;
  eq("encaissé HT : 2 400 contre 3 000 → 67 × 0,8 = 54", [m.encaisse.value, m.encaisse.usual, m.encaisse.pct], [2400, 3000, 54]);
  eq("marge : 600/2 400 = 25 % contre 50 % → 34", [m.marge.value, m.marge.usual, m.marge.pct, plain(m.marge.detail)], [25, 50, 34, "600 € de résultat"]);
  // Payé depuis un mois : 2 880 TTC. Dû : 1 200 + 3 600 = 4 800, dont 1 200 en retard → 6 480 / 7 680 = 84,4 % → 100 × 0,844^1,5 = 78.
  eq("payé à l'heure : 84,4 % → 78", [m.retard.value, m.retard.pct, m.retard.basis, plain(m.retard.detail)], [84.4, 78, "repere", "4 800 € TTC à recevoir"]);
  eq("retard d'il y a 30 jours : R1 et la dernière facture n'étaient pas en retard", m.retard.before, 100);
  const slow = build("retard en maillon", { invoices: [invoice("R1", 1000, D(-40), D(-10))], payments: [], expenses: [] });
  eq("tout en retard : 0 %, et 1 200 € à encaisser tout de suite", [slow.metrics.retard.pct, slow.weak?.key, slow.weak?.lever?.cash, slow.weak?.lever?.signed], [0, "retard", 1200, null]);
  const clear = build("rien de dû", { invoices: [invoice("F1", 1000, D(-60), D(-30))], payments: [paid("F1", 1200, D(-35))] });
  eq("rien de dû : pas de note, pas de manque", [clear.metrics.retard.value, plain(clear.metrics.retard.says), clear.metrics.retard.missing], [null, "Personne ne te doit d'argent.", null]);
  eq("aucune dépense notée : pas de marge à 100 %", [clear.metrics.marge.value, clear.metrics.marge.missing?.label], [null, "Noter une dépense"]);
  const loss = build("perte", { invoices: [invoice("F1", 1000, D(-10), D(20))], payments: [paid("F1", 1200, D(-5))], expenses: [cost(5000, D(-6))] });
  eq("perte : −400 %, dite en euros", [loss.metrics.marge.value, plain(loss.metrics.marge.says)], [-400, "Tu as payé 4 000 € de plus que tu n'as encaissé. Le compte de l'agence comble l'écart."]);
  const back = build("remboursement", { invoices: [invoice("F1", 1000, D(-70), D(-40))], payments: [paid("F1", 1200, D(-60)), paid("F1", -600, D(-3))] });
  eq("remboursé : −500 € HT, dit comme tel", [back.metrics.encaisse.value, plain(back.metrics.encaisse.says)], [-500, "Tu as remboursé 500 € de plus que tu n'as encaissé en 30 jours."]);
  // Il y a deux périodes : 1 500 € dépensés, rien encaissé. Normale : (3 000 − 1 500 − 1 500) / 3 000 = 0 %, pas 50 %.
  const holes = buildCockpit(facts({ invoices: [invoice("F0", 1, D(-119), D(-100)), invoice("F1", 3000, period(1).from, D(-20)), invoice("F2", 1000, D(-20), D(10))], payments: [paid("F1", 3600, period(1).from), paid("F2", 1200, D(-5))], expenses: [cost(1, D(-119)), cost(1500, period(1).from), cost(1500, addDays(period(2).from, 4)), cost(500, D(-5))] }));
  eq("marge habituelle : un mois sans encaisser compte ses dépenses", [holes.metrics.marge.value, holes.metrics.marge.usual], [50, 0]);
  const marked = build("marquée payée", { invoices: [invoice("M", 1000, D(-70), D(-50), { status: "payee", paid_at: at(D(-10)) })], expenses: [] });
  eq("facture marquée payée il y a 10 jours : en retard il y a 30 jours, réglée aujourd'hui", [marked.metrics.retard.history.at(-2)?.value, marked.metrics.retard.value, marked.metrics.encaisse.value], [0, null, 1000]);
  // Maillon marge : encaissé 90 jours 8 400 / 3 = 2 800 par mois × (50 − 25) % = 700.
  eq("levier de la marge : 700 € par mois", [v.weak?.key, v.weak?.lever?.cash, v.weak?.lever?.signed], ["marge", 700, null]);
}
{
  // Trésorerie : dépenses de sept., oct., nov. = 1 000, 2 000, 3 000 → 2 000 par mois ; décembre ne compte pas. 5 000 € → 2,5 mois.
  const expenses = [cost(1000, "2026-09-03"), cost(2000, "2026-10-10"), cost(3000, "2026-11-10"), cost(9000, "2026-12-10")], agence = account("Agence", "pro");
  const v = build("trésorerie", { expenses, accounts: [agence], balances: [bal("Agence", D(-1), 5000)] });
  eq("trésorerie : 2,5 mois → 100 × (2,5/3)^1,5 = 76", [v.metrics.treso.value, v.metrics.treso.pct, v.metrics.treso.basis], [2.5, 76, "repere"]);
  eq("le compte de l'agence n'est pas ta fortune", [v.metrics.fortune.value, v.wealth.net, v.wealth.accounts.length], [null, null, 1]);
  const young = buildCockpit(facts({ expenses: [cost(3000, "2026-11-03")], accounts: [agence], balances: [bal("Agence", D(-1), 6000)] }));
  eq("dépenses connues depuis novembre : un mois, pas trois dont deux vides", young.metrics.treso.value, 2);
  eq("aucun mois complet de dépenses", buildCockpit(facts({ expenses: [cost(3000, "2026-12-02")], accounts: [agence], balances: [bal("Agence", D(-1), 6000)] })).metrics.treso.missing?.href, "/finance/depenses");
  build("découvert", { expenses, accounts: [agence], balances: [bal("Agence", D(-1), -300)] });
}

/* ─── Argent personnel ─────────────────────────────────────────────────── */
{
  const accounts = [account("Courant", "courant"), account("Livret", "epargne"), account("PEA", "placement"), account("Crédit", "dette"), account("Vieux livret", "epargne"), account("Agence", "pro"), account("Fermé", "courant", D(-200))];
  const balances = [bal("Courant", D(-100), 2000), bal("Courant", D(-2), 3000), bal("Livret", D(-100), 5000), bal("Livret", D(-2), 5400), bal("PEA", D(-100), 8000), bal("Crédit", D(-100), 4000), bal("Crédit", D(-2), 3800), bal("Vieux livret", D(-4), 10000), bal("Agence", D(-100), 50000), bal("Fermé", D(-300), 7777)];
  const v = build("argent", { accounts, balances, prefs: { monthly_spend: 2000 }, measures: [mes("verse", D(-45), 2000), mes("verse", D(-75), 2000), mes("verse", D(-105), 2000), mes("verse", D(-12), 2500)] }), m = v.metrics;
  // Net : 3 000 + 5 400 + 8 000 + 10 000 − 3 800 = 22 600. Gagné : 1 000 + 400 + 0 + 200 de dette en moins = 1 600 (sans le vieux livret).
  eq("fortune nette : dettes déduites, ni l'agence ni le compte fermé", [m.fortune.value, v.wealth.debts, v.wealth.liquid], [22600, 3800, 18400]);
  eq("fortune gagnée : 1 600, le vieux livret est dit mais pas compté", [m.epargne.value, plain(m.epargne.detail)], [1600, "sans compter « Vieux livret », ajouté en route"]);
  eq("évolution de la fortune : le gain, pas l'ajout", m.fortune.before, 21000);
  eq("mois de liberté : 18 400 / 2 000 = 9,2 → 100", [m.liberte.value, m.liberte.pct], [9.2, 100]);
  eq("versé : 2 500 contre 2 000 → 84", [m.verse.value, m.verse.usual, m.verse.pct], [2500, 2000, 84]);
  eq("fortune : une information, jamais notée", [m.fortune.pct, m.fortune.counted], [null, false]);
  eq("répartition de ce que tu possèdes, dettes à part", v.wealth.byKind.map((k) => [k.kind, k.amount]), [["courant", 3000], ["epargne", 15400], ["placement", 8000]]);
  eq("tous les comptes sont là, l'agence et le fermé compris", v.wealth.accounts.length, 7);
  // Argent : versé 84 (poids 2), liberté 100 (poids 5) ; fortune gagnée sans normale (aucun solde neuf dans les périodes d'avant).
  eq("argent perso : (84×2 + 100×5) / 7 = 95", [v.pillars.argent.value, v.pillars.argent.known, v.pillars.argent.total], [95, 2, 3]);
  const moved = build("compte ouvert avec l'argent d'un autre", { accounts: [account("A", "courant"), account("B", "placement")], balances: [bal("A", D(-60), 10000), bal("A", D(-3), 1000), bal("B", D(-3), 9000)] });
  eq("argent déplacé : −9 000 montré, pas jugé", [moved.metrics.epargne.value, moved.metrics.epargne.pct], [-9000, null]);
  const shut = buildCockpit(facts({ accounts: [account("A", "courant"), account("B", "epargne", D(-5))], balances: [bal("A", D(-60), 1000), bal("B", D(-60), 4000), bal("A", D(-4), 5000)] }));
  eq("compte fermé, vidé sur l'autre : rien de gagné, rien de perdu", [shut.metrics.epargne.value, shut.metrics.fortune.value], [0, 5000]);
  const still = build("soldes pas mis à jour", { accounts: [account("A", "epargne")], balances: [bal("A", D(-60), 1000)] });
  eq("aucun solde neuf : inconnu, pas « 0 € gagné »", [still.metrics.epargne.value, still.metrics.epargne.missing?.label, still.metrics.fortune.value], [null, "Mettre à jour mes soldes", 1000]);
  const broke = build("dettes seulement", { accounts: [account("Prêt", "dette"), account("A", "courant")], balances: [bal("Prêt", D(-60), 9000), bal("Prêt", D(-1), 8500), bal("A", D(-60), 200), bal("A", D(-1), -50)], prefs: { monthly_spend: 1500 } });
  eq("fortune négative, et 250 € de gagnés quand même", [broke.metrics.fortune.value, broke.metrics.epargne.value, broke.metrics.liberte.pct], [-8550, 250, 0]);
  eq("dépenses du mois inconnues, ou à zéro", [undefined, 0].map((x) => buildCockpit(facts({ accounts, balances, prefs: { monthly_spend: x ?? null } })).metrics.liberte.missing?.href), ["/cockpit/objectifs", "/cockpit/objectifs"]);
  const week = build("versement du mois vu sur 7 jours", { window: "7", measures: [mes("verse", D(-45), 2000), mes("verse", D(-12), 2500)] });
  eq("versement mensuel : sept jours sans rien ne sont pas un rouge", [week.metrics.verse.value, week.metrics.verse.pct], [0, null]);
  const late = buildCockpit(facts({ accounts: [account("A", "courant")], balances: [bal("A", D(-1), 1500), bal("A", D(-90), 1000)] }));
  eq("solde ancien saisi après coup : il compte à sa date", late.metrics.epargne.value, 500);
}

/* ─── Santé ────────────────────────────────────────────────────────────── */
{
  const nights = (from: number, count: number, h: number) => times(count, (i) => mes("sommeil", D(from - i), h));
  const v = build("santé", { measures: [...nights(0, 5, 6.5), ...times(7, (i) => mes("activite", D(-i), 15)), ...times(28, (i) => mes("vfc", D(-i), i < 7 ? 50 : 60)), ...times(28, (i) => mes("fc_repos", D(-i), i < 7 ? 58 : 55)), ...times(3, (i) => mes("energie", D(-i), 4))] }), m = v.metrics;
  eq("sommeil : 6 h 30 → 80, 5 nuits sur 7", [m.sommeil.value, m.sommeil.pct, plain(m.sommeil.detail)], [6.5, 80, "5 nuits notées sur 7"]);
  eq("activité : 105 minutes → 100 × 0,7^1,5 = 59", [m.activite.value, m.activite.pct], [105, 59]);
  eq("VFC 51, cœur 54, énergie 80", [m.vfc.pct, m.fc_repos.pct, m.energie.pct], [51, 54, 80]);
  // (80×40 + 51×15 + 54×15 + 59×15 + 80×15) / 100 = 68,6 → 69.
  eq("santé sans récupération : 69 sur 5 chiffres", [v.pillars.sante.value, v.pillars.sante.known, v.pillars.sante.total], [69, 5, 5]);
  const r = build("santé avec récupération", { measures: [...nights(0, 5, 6.5), ...times(28, (i) => mes("vfc", D(-i), i < 7 ? 50 : 60)), ...times(7, (i) => mes("recuperation", D(-i), 40, "", "whoop"))] });
  // (80×40 + 40×30) / 70 = 62,9 → 63 : la VFC est déjà dans la récupération.
  eq("la récupération contient la VFC : comptée une fois", [r.pillars.sante.value, r.metrics.vfc.counted, r.metrics.vfc.pct, r.pillars.sante.known, r.pillars.sante.total], [63, false, 51, 2, 4]); // sommeil, récupération, énergie, pas
  // Les pas : 5 600 sur 7 000 → 100 × 0,8^1,5 = 72. Ceux d'aujourd'hui, pas finis, attendent demain.
  const walk = (from: number, count: number, n: number) => times(count, (i) => mes("pas", D(from - i), n)), only = build("iPhone seul", { measures: [...nights(0, 5, 6.5), mes("pas", D(0), 40), ...walk(-1, 7, 5600)] });
  eq("pas : moyenne des journées entières", [only.metrics.pas.value, only.metrics.pas.pct, plain(only.metrics.pas.detail)], [5600, 72, "7 jours notés sur 7"]);
  eq("sans activité, les pas comptent, et une seule fois", [only.metrics.pas.counted, only.metrics.activite.counted, only.pillars.sante.known, only.pillars.sante.total], [true, false, 2, 3]);
  eq("iPhone seul : ce qu'une montre mesure ne se montre pas, et ne manque pas", (Object.keys(only.metrics) as MetricKey[]).filter((k) => only.metrics[k].hidden), ["recuperation", "vfc", "fc_repos", "activite"]);
  eq("les pas arrivent : l'activité ne se demande plus ; trois matins à portée", [only.day.steps, v.day.steps, only.day.mornings?.map((x) => [x.day, x.sommeil])], [true, false, [[today, 6.5], [D(-1), 6.5], [D(-2), 6.5]]]);
  // (80×40 + 72×15) / 55 = 77,8 → 78.
  eq("santé avec les pas : 78", only.pillars.sante.value, 78);
  const both = build("pas et activité", { measures: [...times(7, (i) => mes("activite", D(-i), 15)), ...walk(-1, 7, 12_000)] });
  eq("activité mesurée : les pas s'affichent sans compter", [both.metrics.pas.pct, both.metrics.pas.counted, both.metrics.activite.counted, both.pillars.sante.value], [100, false, true, 59]);
  const swap = build("activité éteinte", { measures: [...times(7, (i) => mes("activite", D(-i), 15)), ...walk(-1, 7, 5600)], prefs: { off: ["activite"] } });
  eq("activité éteinte : les pas prennent la place", [swap.metrics.pas.counted, swap.pillars.sante.value], [true, 72]);
  eq("ni pas ni activité : une seule place à remplir", [build("rien ne bouge", { measures: nights(0, 5, 6.5) }).pillars.sante.total, only.metrics.pas.missing], [3, null]);
  eq("premier envoi, seulement aujourd'hui : on attend une journée entière", plain(build("premiers pas", { measures: [mes("pas", D(0), 900)] }).metrics.pas.says), "Tes premiers pas arrivent. Encore une journée entière et je calcule ta moyenne.");
  const single = build("une seule nuit", { measures: nights(0, 1, 7) });
  eq("une nuit : pas de moyenne", [single.metrics.sommeil.value, single.day.checkin.sommeil, single.pillars.sante.value], [null, 7, null]);
  eq("quatre comptes, une seule valeur par jour : la tienne d'abord", buildCockpit(facts({ measures: [mes("sommeil", D(0), 6, "", "toi"), mes("sommeil", D(0), 8, "montre", "sante"), mes("sommeil", D(-1), 6)] })).metrics.sommeil.value, 6);
  eq("la santé se lit sur 7 jours, même à 90", buildCockpit(facts({ window: "90", measures: nights(0, 30, 7) })).metrics.sommeil.detail?.replace(/\u00a0/g, " "), "7 nuits notées sur 7");
  build("valeurs extrêmes", { ...mix(flow(0, 200, 200, 200, 200, 9_999_999)), measures: [...times(7, (i) => mes("sommeil", D(-i), 24)), ...times(7, (i) => mes("activite", D(-i), 1440)), ...times(3, (i) => mes("ig_vues", D(-i), 1e9)), ...times(7, (i) => mes("energie", D(-i), 0.4))], accounts: [account("A", "crypto")], balances: [bal("A", D(-40), 1), bal("A", D(-1), 99_999_999)] });
}

/* ─── Score d'ensemble ─────────────────────────────────────────────────── */
{
  const sleep = (h: number) => times(7, (i) => mes("sommeil", D(-i), h)), money = (x: number) => ({ accounts: [account("A", "epargne")], balances: [bal("A", D(-60), x)], prefs: { monthly_spend: 1000 } });
  // Santé 100 (7 h), argent : 3 mois sur 6 → 35. (moyenne 67,5 + 35) / 2 = 51,25 → 51.
  const v = build("deux piliers", { measures: sleep(7), ...money(3000) });
  eq("le pilier le plus bas tire la note : 100 et 35 → 51", [v.pillars.sante.value, v.pillars.argent.value, v.score.value, v.score.zone], [100, 35, 51, "orange"]);
  const red = buildCockpit(facts({ measures: sleep(5), ...money(8000) }));
  // Santé 20, argent 100 : (60 + 20) / 2 = 40.
  eq("santé à 20 : 40, malgré l'argent au vert", [red.score.value, red.pillars.sante.value], [40, 20]);
  eq("un seul pilier : pas de note d'ensemble", build("un pilier", { measures: sleep(7) }).score.value, null);
  const line = (over: Partial<Parameters<typeof dayLine>[0]>) => plain(dayLine({ score: v.score, pillars: v.pillars, weak: null, appointments: 0, checkin: { sommeil: null, energie: null, activite: null }, recovery: null, marketing: true, personal: true, ...over }));
  eq("le corps et l'agenda", line({ recovery: 28, appointments: 3 }), "Petite récupération ce matin (28 %) et trois rendez-vous aujourd'hui : garde ton énergie pour eux, le reste peut attendre.");
  eq("un seul rendez-vous : accord", line({ checkin: { sommeil: 5.2, energie: null, activite: null }, appointments: 1 }), "Nuit courte (5 h 12) et un rendez-vous aujourd'hui : garde ton énergie pour lui, le reste peut attendre.");
}

/* ─── Santé et agence ──────────────────────────────────────────────────── */
{
  eq("rangs, ex æquo au milieu", ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  eq("Spearman : parfait, inverse, plat", [spearman([1, 2, 3, 4], [10, 20, 30, 90]), spearman([1, 2, 3], [3, 2, 1]), spearman([1, 1, 1], [1, 2, 3])], [1, -1, null]);
  near("Spearman à la main : 1 − 6×4/(5×24) = 0,8", spearman([1, 2, 3, 4, 5], [2, 1, 4, 3, 5])!, 0.8);
  near("Student : rho 0,8 sur 5 semaines, p = 0,1041", chance(0.8, 5), 0.10409, 1e-4);
  near("Student : rho 0,707107 sur 10, p = 0,02217", chance(Math.SQRT1_2, 10), 0.02217, 2e-4);
  near("rho nul : p = 1", chance(0, 12), 1);
  const w = times(10, (i) => ({ health: (i % 2 ? 7 : 6) + i / 100, outcome: i % 2 ? 4 : 2 }));
  // Une semaine sur deux. Rangs de 2 et 4 : 3 et 8 ; rho = 0,870. Moitié haute : 4, basse : 2.
  const r = relate(w, 6)!;
  eq("moitié haute contre moitié basse", [r.high.outcome, r.low.outcome, r.weeks, r.strength], [4, 2, 10, 0.87]);
  eq("solide seulement après division par les essais : p = 0,0011 × 6 = 0,0066 oui, × 12 non", [relate(w, 6)?.solid, relate(w, 12)?.solid], [true, false]);
  eq("moins de 8 semaines : rien", relate(w.slice(0, 7), 1), null);
  eq("moins de 20 % d'écart : rien", relate(times(10, (i) => ({ health: (i * 7) % 10, outcome: 100 + ((i * 7) % 10) })), 1), null);
  eq("deux choses qui ne font que monter avec le temps : rien", relate(times(16, (i) => ({ health: 6 + i / 10, outcome: 2 + i })), 1), null);
  // 12 semaines : une sur deux, 7 h 30 de sommeil et 4 rendez-vous tenus ; sinon 6 h et 2.
  const weeks = fullWeeks(today, 12), first = lead(weeks[0].from), people: FactProspect[] = [first], calls: FactAppointment[] = [];
  weeks.forEach((x, i) => times(i % 2 ? 4 : 2, () => { const p = lead(x.from); people.push(p); calls.push(rdv(p, addDays(x.from, 2))); }));
  const nights = weeks.flatMap((x, i) => times(5, (d) => mes("sommeil", addDays(x.from, d), (i % 2 ? 7.5 : 6) + i / 100))), v = build("lien santé", { prospects: people, appointments: calls, measures: nights });
  eq("12 semaines, un lien solide", [v.links.weeks, v.links.found.length, v.links.found[0]?.outcome, v.links.found[0]?.solid, v.links.found[0]?.high.outcome, v.links.found[0]?.low.outcome], [12, 1, "rdv", true, 4, 2]);
  reads("la phrase compare les deux moitiés", v.links.found[0]?.says, "Tes semaines à plus de 6 h 48 de sommeil : 4 rendez-vous tenus en moyenne, contre 2 les autres. Un lien, pas une preuve.");
  const soon = buildCockpit(facts({ prospects: people, appointments: calls, measures: nights.filter((m) => m.day >= weeks[9].from) }));
  reads("pas assez de semaines : combien il en manque", soon.links.says, "Encore cinq semaines de mesures et je pourrai te dire si ton sommeil joue sur tes ventes.");
  const two = buildCockpit(facts({ prospects: people, appointments: calls, measures: weeks.flatMap((x) => times(2, (d) => mes("sommeil", addDays(x.from, d), 7))) }));
  eq("deux jours par semaine : la semaine ne compte pas", two.links.weeks, 0);
}

/* ─── La pub s'arrête, les leads aussi ─────────────────────────────────── */
{
  // Chiffres inventés : cinq jours de pub il y a trois semaines, le dernier lead le dernier jour, puis plus rien.
  const people = times(12, (i) => lead(D(-33 + i))), paidDays = times(5, (i) => mes("pub_depense", D(-26 + i), 30, "act", "claude")), zeros = (from: number, to = -1) => times(to - from + 1, (i) => mes("pub_depense", D(from + i), 0, "act", "claude"));
  const v = build("pub arrêtée", { prospects: people, measures: [...paidDays, ...zeros(-21)], window: "7" }), month = build("pub arrêtée, 30 jours", { prospects: people, measures: [...paidDays, ...zeros(-21)] });
  reads("pub arrêtée : ni pub ni lead, avec la date", v.metrics.pub_depense.says, "Pas un euro de pub en 7 jours, et aucun lead non plus. Ta dernière dépense date du 2 déc.");
  ok("pub arrêtée : les leads le disent", plain(v.metrics.leads.says).startsWith("Aucun lead en 7 jours") && plain(v.metrics.leads.says).endsWith(" : plus rien depuis l'arrêt de ta pub, le 2 déc."), v.metrics.leads.says);
  reads("pub arrêtée : le maillon faible aussi", v.weak?.says, "Plus rien depuis l'arrêt de ta pub, le 2 déc. : c'est le premier maillon, tout ce qui suit en dépend.");
  reads("pub arrêtée : à 30 jours, les leads d'avant se voient", month.metrics.leads.says, "8 leads en 30 jours, mais plus rien depuis l'arrêt de ta pub, le 2 déc.");
  eq("pub arrêtée : pas de coût par lead à zéro euro", [v.metrics.cout_lead.value, v.metrics.pub_depense.value], [null, 0]);
  const silent = (name: string, k: Kit) => { const x = build(name, { prospects: people, window: "7", ...k }); ok(`${name} : aucun arrêt annoncé`, ![x.metrics.leads.says, x.metrics.pub_depense.says, x.weak?.says ?? ""].some((t) => /arrêt/.test(t)), [x.metrics.leads.says, x.weak?.says]); return x; };
  silent("relevé de pub coupé", { measures: paidDays });
  silent("un jour de pub inconnu", { measures: [...paidDays, ...zeros(-21, -12), ...zeros(-10)] });
  silent("pub arrêtée hier seulement", { measures: [...times(5, (i) => mes("pub_depense", D(-6 + i), 30, "act", "claude")), ...zeros(-1)] });
  silent("pub reliée qui n'envoie plus rien", { insights: times(5, (i) => ad(D(-26 + i), 30)) });
  const other = silent("des leads sans pub", { prospects: [...people, lead(D(-2))], measures: [...paidDays, ...zeros(-21)] });
  reads("des leads sans pub : ils viennent d'ailleurs", other.metrics.pub_depense.says, "Pas un euro de pub en 7 jours : tes leads viennent d'ailleurs.");
  // La plupart des appels passés n'ont pas de résultat : la chaîne ne compte pas de « présents ».
  const calls = (known: number) => people.map((p, i) => rdv(p, D(-32 + i), i < known ? "present" : "a_venir"));
  ok("chaîne : sans résultats, pas de présents", !/présent/.test(build("résultats d'appels manquants", { prospects: people, appointments: calls(3) }).chain ?? "présent"));
  ok("chaîne : avec les résultats, ils se comptent", /présents/.test(build("résultats d'appels notés", { prospects: people, appointments: calls(9) }).chain ?? ""));
}

/* ─── Chaque phrase possible, et des situations tirées au sort ─────────── */
{
  const calm: Around = { sign: null, cash: null, leads: 20, spend: 400, deals: 2, noAmount: 0, toBill: 0, signedEver: 3, payments: 2, pending: 0, upcoming: 0, absent: 2, due: 0, late: 0, result: 500, burn: 1000, held: 4000, liquid: 5000, monthly: 1500, debts: 0, added: [], owed: ["Prêt"], since: null, stop: null, transfers: 1, subscribers: 12, accounts: 1, lastSeen: D(-3) };
  const busy: Around = { ...calm, sign: 118, cash: 132, noAmount: 1, toBill: 2, signedEver: 1, pending: 12, upcoming: 14, due: 1_234_567, late: 234_567, result: -1_234_567, debts: 987_654, added: ["Assurance-vie de la banque de famille", "PEA"], owed: ["Un prêt immobilier au nom interminable", "Autre"], since: D(-3), stop: { day: D(-3), leads: 0 }, subscribers: -12_345, accounts: 3, lastSeen: today };
  const few: Around = { ...calm, held: -35.5, bank: { waiting: 1, count: 1, error: true } }, much: Around = { ...busy, held: 1_234_567, bank: { waiting: 1_234_567.89, count: 14, error: false } };
  const refs: Record<string, number> = { ig_vues: 12_345_678, ig_abonnes: 1000, pub_depense: 12_345, leads: 1234, cout_lead: 42.5, taux_rdv: 40, taux_presence: 40, taux_closing: 25, signe: 1_234_567, encaisse: 1_234_567, retard: 100, marge: 50, treso: 3, verse: 123_456, epargne: 123_456, liberte: 6, fortune: 1, sommeil: 7, recuperation: 0, vfc: 60, fc_repos: 55, activite: 150, pas: 7000, energie: 0 };
  const WEAK: Partial<Record<MetricKey, Said["x"]["weak"]>> = { verse: "semaine", epargne: "transfert", ig_vues: "ancien", cout_lead: "ancien" };
  let texts = 0;
  const check = (name: string, d: Said) => { const t = say(d) + "|" + (precise(d) ?? ""); texts++; every.push({ where: "chaque cas", key: d.x.key, text: plain(say(d)) }); ok(name, say(d).trim().length > 0 && say(d).length <= 140 && !/NaN|undefined|null|Infinity|  | ,|\.\.|«\s*»/.test(t), `${say(d).length} : ${t}`); };
  for (const key of METRIC_KEYS) for (const window of ["7", "90"] as const) for (const around of [calm, busy, few, much]) {
    const days = METRICS[key].pillar === "sante" ? 7 : Number(window), raw = (value: number | null, gap: Gap | null = null, weak: Said["x"]["weak"] = null): Said["x"] => ({ key, days, value, before: null, usual: null, n: value === null ? null : Math.round(value / 5), of: value === null ? null : 20, gap, weak, history: [], r: span(today, days), judged: value, stopped: false, asOf: null, month: 1500, lastDay: D(-31), fresh: [], silent: [] });
    for (const gap of ["panne", "absent", "vide", "solde", "depenses", "budget", "compte", "montant", "rien_du", "une", "resultats", "maj", "dette", "releve"] as Gap[]) check(`${key} · ${gap}`, { x: raw(null, gap), ref: null, basis: null, zone: null, pct: null, around, noted: 0 });
    const self = key === "recuperation" || key === "energie", bases = METRICS[key].better === null ? [] : self ? (["mesure"] as const) : (["objectif", "repere", "normale"] as const).filter((b) => (b !== "objectif" || METRICS[key].target) && (b !== "repere" || METRICS[key].reference) && (b !== "normale" || !METRICS[key].reference));
    for (const f of [0, 0.02, 0.2, 0.45, 0.6, 0.72, 0.8, 0.97, 1, 1.02, 1.3, 1.45, 2.4, 6]) {
      const value = round2(self ? Math.min(key === "energie" ? 5 : 100, f * (key === "energie" ? 1.6 : 40)) : refs[key] * f);
      check(`${key} · sans repère`, { x: raw(value), ref: null, basis: null, zone: null, pct: null, around, noted: 2 });
      check(`${key} · trop peu ou ancien`, { x: raw(key === "epargne" ? -value - 1 : value, null, WEAK[key] ?? "peu"), ref: null, basis: null, zone: null, pct: null, around: around.added.length ? around : { ...around, added: ["Livret A"] }, noted: 1 });
      for (const basis of bases) { const ref = self ? null : refs[key], pct = grade(key, value, { basis, ref }); if (pct !== null) check(`${key} · ${basis} · × ${f}`, { x: raw(value), ref, basis, zone: zoneOf(pct), pct, around, noted: 7 }); }
    }
    if (["epargne", "marge", "fortune", "encaisse", "treso", "liberte"].includes(key)) for (const zone of [null, "rouge"] as const) if (zone === null || METRICS[key].better) check(`${key} · négatif`, { x: raw(-1234.5), ref: zone && refs[key], basis: zone && "normale", zone, pct: zone && 0, around, noted: 0 });
  }
  ok("des milliers de cas de phrases", texts > 2000, texts);
}
{
  // Tirage reproductible : la vue tient debout quoi qu'il arrive.
  let seed = 20261224; const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648), int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), some = <T,>(max: number, make: (i: number) => T) => times(int(0, max), make), pick = <T,>(l: readonly T[]) => l[int(0, l.length - 1)];
  for (let r = 0; r < 80; r++) {
    const old = pick([3, 20, 60, 400]), when = () => D(-int(0, old)), prospects = some(60, () => { const p = lead(when()); if (rnd() < 0.3) signed(p, when(), pick([null, 0, 1500, 4000.55])); return p; }), accounts = some(6, (i) => account(`Compte ${i}`, pick(["pro", "courant", "epargne", "placement", "crypto", "immobilier", "autre", "dette"] as const), rnd() < 0.2 ? when() : null)), invoices = some(15, (i) => invoice(`I${r}-${i}`, int(1, 9000), when(), addDays(when(), 30), { status: pick(["envoyee", "envoyee", "payee", "brouillon", "annulee"] as const) }));
    const kit: Kit = {
      window: pick(["7", "30", "90"] as const), prospects, appointments: prospects.flatMap((p) => some(2, () => rdv(p, addDays(when(), int(-3, 9)), pick(["present", "absent", "a_venir", "annule", "reporte", null])))), insights: some(40, () => ad(when(), int(0, 90))), invoices, payments: invoices.filter(() => rnd() < 0.5).map((i) => paid(i.id, int(-200, 9000), when())), expenses: some(25, () => cost(int(-50, 3000), when())),
      measures: some(300, () => { const key = pick(["ig_vues", "ig_abonnes", "pub_depense", "sommeil", "recuperation", "vfc", "fc_repos", "activite", "energie", "verse"] as const); return mes(key, when(), pick([0, 1, 3.5, 5]) * (key === "energie" ? 1 : int(1, 20)), pick(["", "@a", "@b"])); }), accounts, balances: accounts.flatMap((a) => some(6, () => bal(a.id, when(), int(-500, 20000)))),
      targets: { leads: int(0, 40), signe: int(0, 9000), taux_rdv: int(0, 90), epargne: int(0, 900), sommeil: int(4, 9), liberte: int(0, 12) }, prefs: { monthly_spend: pick([null, 0, 1800]), off: some(3, () => pick(METRIC_KEYS)), accounts_off: some(1, () => "@b") }, down: some(1, () => pick(["marketing", "finance", "personal"] as const)),
    }, bare = build(`tirage ${r}`, kit);
    // Le même, avec une banque : seule la trésorerie change de valeur, seuls elle et l'encaissé changent de phrase.
    const c = r % 4, bank = linked(times(c * 3, (i) => [D(-7 * (c * 3 - i)), 700 * i - 900 * c] as [string, number]), { waiting: { count: c, amount: 1234.56 * c, oldest: c ? D(-9) : null }, taken: r % 7 ? 0 : 1, own: { count: r % 3, amount: 321.4 * (r % 3) }, foreign: r % 11 ? 0 : 2, error: r % 5 ? null : "Airwallex ne répond pas." }), tied = build(`tirage ${r}, relié`, { ...kit, accounts: r % 3 ? kit.accounts : kit.accounts!.map((a) => (a.kind === "pro" ? { ...a, name: `Airwallex ${a.name}` } : a)), bank });
    const same = (v: CockpitView, k: MetricKey) => { const m = v.metrics[k]; return [m.value, m.before, m.usual, m.pct, m.history, k === "encaisse" ? "" : m.says]; };
    eq(`tirage ${r}, relié : rien d'autre ne bouge`, METRIC_KEYS.filter((k) => k !== "treso" && JSON.stringify(same(bare, k)) !== JSON.stringify(same(tied, k))), []);
  }
}

/* ─── Relecture du 25/12 : chaque cas a donné un mauvais chiffre une fois ──── */
{
  // 1. La pub reliée depuis trois jours ne se compare pas à trente jours de leads.
  const daily = times(120, (i) => lead(D(-i))), three = [1, 2, 3].map((i) => ad(D(-i), 60));
  const c = build("pub reliée il y a 3 jours", { prospects: daily, insights: three, targets: { cout_lead: 30 } });
  eq("coût par lead : 180 € pour les 3 leads de ces jours-là, montré sans note", [c.metrics.cout_lead.value, c.metrics.cout_lead.pct, plain(c.metrics.cout_lead.detail)], [60, null, "180 € pour 3 leads"]);
  reads("et la phrase dit pourquoi", c.metrics.cout_lead.says, "Autour de 60 € le lead, sur quelques jours de pub seulement (depuis le 21 déc.). Il me faut une semaine pour juger.");
  ok("la chaîne ne promet rien sur trois jours de pub", !plain(c.chain).includes("pub"), c.chain);
  const c2 = build("pub saisie, puis reliée", { prospects: daily, insights: three, measures: times(120, (i) => mes("pub_depense", D(-1 - i), i < 3 ? 999 : 60, "act")), targets: { cout_lead: 30 } });
  eq("les deux sources se relaient jour par jour, sans s'additionner", [c2.metrics.pub_depense.value, c2.metrics.cout_lead.value, c2.metrics.cout_lead.usual, c2.metrics.cout_lead.pct], [1800, 60, 60, 35]);
  const week = build("pub reliée il y a 10 jours", { prospects: daily, appointments: daily.slice(0, 40).map((p) => rdv(p, D(0), "present", { starts_at: at(today, 9) })), insights: times(10, (i) => ad(D(-1 - i), 60)), targets: { cout_lead: 30 } });
  eq("dix jours de pub : jugé, sur dix leads", [week.metrics.cout_lead.value, week.metrics.cout_lead.pct], [60, 35]); ok("et la chaîne dit le vrai prix", plain(week.chain).endsWith("Et 100 € de pub t'amènent 2 leads."), week.chain);
  const now = build("première dépense saisie aujourd'hui", { prospects: daily, measures: [mes("pub_depense", D(0), 40, "act"), mes("ig_vues", D(0), 900, "@un")] });
  eq("ce qu'il vient de saisir se voit tout de suite", [now.metrics.pub_depense.value, now.metrics.ig_vues.value], [40, 900]);
}
{
  // 2, 14, 13. La fortune gagnée.
  const loan = build("prêt reçu", { targets: { epargne: 1000 }, accounts: [account("Courant", "courant"), account("Prêt", "dette")], balances: [bal("Courant", D(-60), 3000), bal("Courant", D(-5), 23000), bal("Prêt", D(-5), 20000)], prefs: { monthly_spend: 2000 } });
  eq("un prêt n'est pas un gain : inconnu, sans note, et la fortune n'a pas « bondi »", [loan.metrics.epargne.value, loan.metrics.epargne.pct, loan.metrics.epargne.missing?.text, loan.metrics.fortune.value, loan.metrics.fortune.before], [null, null, "Une dette ajoutée pendant la période", 3000, null]);
  const repaid = build("prêt déjà connu qui grossit", { accounts: [account("Courant", "courant"), account("Prêt", "dette")], balances: [bal("Courant", D(-60), 3000), bal("Prêt", D(-60), 5000), bal("Courant", D(-5), 23000), bal("Prêt", D(-5), 25000)] });
  eq("dette déjà suivie : +20 000 − 20 000 = 0", repaid.metrics.epargne.value, 0);
  eq("livret vidé et fermé : jamais 10 000 € gagnés, quel que soit le jour", [27, 28, 29, 30, 31, 32].map((w) => buildCockpit(facts({ accounts: [account("Courant", "courant"), account("Livret", "epargne", D(-w))], balances: [bal("Courant", D(-80), 1000), bal("Livret", D(-80), 10000), bal("Courant", D(-w), 11000)] })).metrics.epargne.value || 0), [0, 0, 0, 0, 0, 0]);
  const falls = (last: number) => build(`fortune qui baissait, ${last}`, { accounts: [account("C", "courant")], balances: [bal("C", D(-125), 10000), bal("C", D(-95), 9500), bal("C", D(-64), 9000), bal("C", D(-34), 8500), bal("C", D(-1), last)] }).metrics.epargne;
  eq("mieux qu'une perte habituelle : orange, pas rouge", [falls(8500), falls(8400), falls(7900)].map((x) => [x.value, x.usual, x.pct]), [[0, -500, 66], [-100, -500, 60], [-600, -500, 0]]);
  reads("et ça se dit", falls(8500).says, "Ta fortune n'a pas bougé en 30 jours, contre 500 € de baisse d'habitude. C'est déjà mieux.");
}
{
  // 3. Quarante euros notés le 28 ne font pas un mois.
  const cash = (day: string, amount: number, k: Expense[]) => build(`trésorerie ${day}`, { expenses: k, accounts: [account("Pro", "pro")], balances: [bal("Pro", D(-1), amount)] }).metrics.treso;
  eq("premier mois entamé : pas « 20 ans » d'avance", [cash("a", 10000, [cost(40, "2026-11-28"), cost(3000, "2026-12-05")]).value, cash("b", 6000, [cost(40, "2026-10-30"), cost(3000, "2026-11-05")]).value, cash("c", 6000, [cost(3000, "2026-11-06")]).value, cash("d", 6000, [cost(3000, "2026-11-05")]).value], [null, 2, null, 2]);
}
{
  // 4, 5, 15. Une agence régulière, lue à toute heure : 1 000 vues, 2 leads par jour, un rendez-vous trois jours après, une vente huit jours après l'appel.
  const people: FactProspect[] = [], calls: FactAppointment[] = []; let k = 0, h = 0;
  for (let i = 400; i >= 0; i--) for (let j = 0; j < 2; j++) { const p = lead(D(-i)); people.push(p); if (++k % 2 || i < 3) continue; const r = i - 6, came = (k / 2) % 5 !== 0; calls.push(rdv(p, D(-r), r > 0 ? (came ? "present" : "absent") : "a_venir", { created_at: at(D(3 - i)) })); if (r > 0 && came && ++h % 4 === 0 && r >= 9) signed(p, D(8 - r), 1500); }
  const views = times(400, (i) => mes("ig_vues", D(-1 - i), 1000, "@un", "claude"));
  for (const window of ["7", "30", "90"] as const) for (const hour of [6, 21]) {
    const f = { window, now: at(today, hour), prospects: people.filter((p) => p.created_at <= at(today, hour)), appointments: calls, measures: views }, v = build(`agence régulière, ${window} j, ${hour} h`, f), m = v.metrics;
    eq(`régulière ${window} j ${hour} h : vues et leads comme d'habitude, au vert`, [m.ig_vues.pct, m.leads.pct], [67, 67]);
    if (window !== "7") { eq(`régulière ${window} j ${hour} h : rendez-vous et closing à délai égal`, [m.taux_rdv.pct, m.taux_closing.pct], [67, 67]); eq(`régulière ${window} j ${hour} h : aucun maillon inventé, aucun euro promis`, v.weak, null); }
    if (window === "7") eq(`régulière 7 j ${hour} h : aucune étape de vente au rouge`, (["taux_rdv", "taux_presence", "taux_closing"] as const).filter((k) => m[k].zone === "rouge"), []);
    if (window === "7") ok("sept jours ne suffisent pas pour signer : montré, pas mis à zéro", m.taux_closing.value !== 0 || m.taux_closing.pct === null, m.taux_closing);
    const ms = Date.parse(f.now), page = buildKpi({ prospects: f.prospects, appointments: calls, tasks: [], entries: [], members: [], stages: STAGES, from: new Date(ms - Number(window) * 864e5).toISOString(), to: new Date(ms + 6e4).toISOString(), now: f.now }).closing;
    eq(`régulière ${window} j ${hour} h : le même closing et la même présence que la page Marketing › KPI`, [m.taux_closing.value, m.taux_presence.value], [page.closeRate, page.showRate]);
  }
}
{
  // 6. Une agence à l'arrêt ne redevient jamais verte.
  const stop = (since: number): Kit => {
    const people: FactProspect[] = [], calls: FactAppointment[] = [], invoices: FinanceInvoice[] = [], payments: Payment[] = [];
    for (let i = 300; i >= since; i--) { const p = lead(D(-i)); people.push(p); if (i % 2) continue; calls.push(rdv(p, D(-i), i % 10 ? "present" : "absent")); if (i % 6 === 0) { signed(p, D(-i), 1500); invoices.push(invoice(`f${since}-${i}`, 1500, D(-i), D(-i + 5))); payments.push(paid(`f${since}-${i}`, 1800, D(-i))); } }
    return { prospects: people, appointments: calls, invoices, payments, measures: times(7, (i) => mes("sommeil", D(-i), 7.5)), accounts: [account("C", "courant")], balances: [bal("C", D(-100), 14000)], prefs: { monthly_spend: 2000 } };
  };
  for (const window of ["7", "30"] as const) for (const since of [29, 31, 34, 38, 61, 91, 121, 200]) { const v = build(`arrêt depuis ${since} j, vue ${window}`, { ...stop(since), window }); if (window === "7" || since > 30) ok(`arrêt depuis ${since} jours, vue ${window} : jamais au vert`, v.score.zone !== "vert" && !/Tout est au vert/.test(v.says), [v.score, v.says]); if (since > 90) eq(`arrêt depuis ${since} jours, vue ${window} : l'agence compte, à 0 %`, v.pillars.business.value, 0); }
  eq("jamais eu de vente : toujours pas de note, et rien de rouge", (({ signe, encaisse }) => [signe.pct, encaisse.pct])(build("jamais vendu", { prospects: times(100, (i) => lead(D(-i))) }).metrics), [null, null]);
}
{
  // 7. Ne plus noter sa santé ne fait pas monter la note.
  const body = (gone: number): Kit => ({ measures: times(10, (i) => [mes("sommeil", D(-gone - i), 5.5), mes("energie", D(-gone - i), 2)]).flat(), accounts: [account("C", "courant")], balances: [bal("C", D(-1), 12000)], prefs: { monthly_spend: 2000 }, prospects: times(200, (i) => lead(D(-i), { call_result: "present" })), invoices: times(6, (i) => invoice(`g${gone}-${i}`, 5000, D(-30 * i - 2), D(-30 * i + 10))), payments: times(6, (i) => paid(`g${gone}-${i}`, 6000, D(-30 * i - 2))), expenses: times(6, (i) => cost(1000, D(-30 * i - 2))) });
  const seen = [0, 6, 7, 14, 15, 30].map((g) => build(`santé plus notée depuis ${g} j`, body(g)));
  ok("la note ne passe jamais au vert parce qu'il a cessé de noter", seen.every((v) => v.score.zone !== "vert"), seen.map((v) => v.score.value));
  eq("deux semaines avec la dernière note connue, puis plus de note", seen.map((v) => v.pillars.sante.value), [40, 40, 40, 40, 40, null]);
  reads("la phrase du jour le dit d'abord", seen[1].says, "Ta santé n'est plus notée depuis le 18 déc. Je garde ta dernière note (40 %), le temps que tu reprennes : dix secondes ce matin.");
  reads("le chiffre aussi", seen[1].metrics.sommeil.says, "5 h 30 par nuit, mais plus rien de noté depuis le 18 déc. Je garde ce chiffre deux semaines, pas plus.");
  reads("après deux semaines", seen[5].says, "Ta santé n'est plus notée : sans elle, je ne peux pas te dire que tout va bien. Note ta nuit, dix secondes suffisent.");
}
{
  // 8. Ce qui tombe une fois par mois y tombe toujours une fois.
  const firsts = times(15, (i) => addMonths("2027-02-01", -i)), monthlyPay = (day: string, window: "7" | "30" | "90"): Kit => { const l = firsts.filter((d) => d <= day); return { today: day, window, measures: l.map((d) => mes("verse", d, 2000)), invoices: l.map((d) => invoice(`m${d}`, 5000, d, d)), payments: l.map((d) => paid(`m${d}`, 6000, d)), expenses: l.map((d) => cost(2000, addDays(d, 4))).filter((e) => e.paid_on! <= day) }; };
  for (const window of ["7", "30", "90"] as const) { const all = times(75, (i) => addDays("2026-11-25", i)).map((day) => { const v = buildCockpit(facts(monthlyPay(day, window))); return [v.metrics.verse.pct, v.metrics.encaisse.pct]; }); eq(`payé le 1er de chaque mois, 75 jours de suite, vue ${window}`, [...new Set(all.flat())], [window === "7" ? null : 67]); }
  const gap = (last: number) => build(`un mois et ${last} jours sans versement`, { measures: [last, last + 30, last + 61, last + 91, last + 122, last + 152].map((n) => mes("verse", D(-n), 2000)) }).metrics.verse;
  eq("virement en retard de quelques jours : on attend ; ensuite, c'est rouge", [gap(33).pct, gap(36).pct, gap(40).pct], [null, null, 0]);
  const often = buildCockpit(facts({ window: "7", measures: times(20, (i) => mes("verse", D(-7 * i - 1), i ? 500 : 250)) })); eq("versé chaque semaine : la semaine se juge", often.metrics.verse.pct, 34);
}
{
  // 9. Le hasard ne passe pas pour un lien.
  let seed = 11; const rnd = () => ((seed = (seed * 1_664_525 + 1_013_904_223) >>> 0) / 2 ** 32), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.283185 * rnd());
  for (const n of [8, 12, 26]) { let any = 0; for (let t = 0; t < 400; t++) { const health = times(3, () => times(n, () => 7 + gauss() * 0.6)), out = times(2, () => times(n, () => Math.max(0, Math.round(3.5 + gauss() * 1.6)))); if (health.some((x) => out.some((y) => relate(x.map((v, i) => ({ health: v, outcome: y[i] })), 6)))) any++; } ok(`hasard pur, ${n} semaines : moins d'une fois sur douze`, any < 400 / 12, `${any} sur 400`); }
  const zero = (calls: number, usual: number) => { const l = [1, 2, 3].flatMap((i) => times(20, (j) => { const p = lead(D(-30 * i - 5 - j / 4 | 0)); if (j < usual) signed(p, dayOf(p.created_at), 1000); return p; })), now = times(calls, () => lead(D(-5))); return build(`zéro vente sur ${calls}, habitude ${usual * 5} %`, { prospects: [...l, ...now], appointments: [...l, ...now].map((p) => rdv(p, dayOf(p.created_at), "present", { starts_at: at(dayOf(p.created_at), 11) })) }).metrics.taux_closing.pct; };
  eq("zéro vente sur 6 appels quand on en signe 10 % : le hasard ; sur 20 : une vraie chute", [zero(6, 2), zero(20, 2)], [null, 0]);
  let trend = 0; for (let t = 0; t < 400; t++) if (relate(times(26, (i) => ({ health: 6 + (i * 1.2) / 26 + gauss() * 0.3, outcome: Math.max(0, Math.round(2 + (4 * i) / 26 + gauss())) })), 6)?.solid) trend++;
  ok("l'agence grandit pendant que le sommeil s'améliore : pas de « lien net »", trend <= 8, `${trend} sur 400`);
  let real = 0; for (let t = 0; t < 400; t++) if (relate(times(20, () => { const h = 7 + gauss() * 0.7; return { health: h, outcome: Math.max(0, Math.round(3.5 + (h - 7) * 2.5 + gauss() * 0.8)) }; }), 6)) real++;
  ok("un vrai lien se voit toujours", real > 360, `${real} sur 400`);
}
{
  // 10. Jamais un geste déjà fait.
  const base: Kit = { prospects: times(12, (i) => lead(D(-2 * i))) }, both = [account("C", "courant"), account("L", "epargne")], night = [mes("sommeil", D(0), 7), mes("energie", D(0), 4)];
  const k = build("comptes et nuit déjà notés", { ...base, measures: night, accounts: both, balances: [bal("C", D(0), 3000), bal("L", D(0), 9000)] });
  reads("le vrai geste", k.says, "Tes premiers chiffres d'agence sont là. Dis-moi ce que tu dépenses par mois, note encore ta nuit demain : je relierai le reste au fil des jours.");
  reads("sur la carte Argent aussi", k.pillars.argent.says, "Tes soldes sont là. Dis-moi ce que tu dépenses par mois pour vivre et je te donne une note.");
  ok("comptes sans solde : le solde, pas les comptes", /Note le solde de tes comptes/.test(build("comptes sans solde", { ...base, accounts: both }).says)); ok("rien encore : les deux premiers gestes", /Ajoute tes comptes, note ta nuit/.test(build("premier jour", base).says));
}
{
  // 11. Un compte Instagram qui arrive ou se tait.
  const one = times(200, (i) => mes("ig_vues", D(-1 - i), 1000, "@un", "claude")), two = (from: number, count: number, n: number) => times(count, (i) => mes("ig_vues", D(-from - i), n, "@deux", "claude"));
  const come = build("deuxième compte", { measures: [...one, ...two(1, 5, 20000)] }).metrics.ig_vues; eq("un compte ajouté n'est pas une hausse", [come.value, come.pct], [130000, 67]); reads("et ça se dit", come.says, "130 000 vues. Sans « @deux », suivi depuis peu : 30 000 vues, comme d'habitude.");
  const mute = build("compte muet", { measures: [...one, ...two(25, 170, 1000)] }).metrics.ig_vues; eq("un compte muet n'est pas une baisse", mute.pct, 67); reads("et ça se dit aussi", mute.says, "« @deux » n'envoie plus rien depuis le 29 nov. Sans lui : 30 000 vues, comme d'habitude.");
  eq("face à un objectif, un compte muet suspend la note", build("compte muet, objectif", { measures: [...one, ...two(25, 170, 1000)], targets: { ig_vues: 60000 } }).metrics.ig_vues.pct, null);
}
{
  // 12. Soixante euros en retard d'un jour.
  const invoices = [...times(5, (i) => invoice(`p${i}`, 5000, D(-30 * i - 2), D(-30 * i))), invoice("petit", 50, D(-15), D(-1))], payments = times(5, (i) => paid(`p${i}`, 6000, D(-30 * i - 2))), v = build("petit retard", { invoices, payments });
  eq("60 € face à 6 000 € payés : 99 %, pas un maillon", [v.metrics.retard.value, v.metrics.retard.zone, v.weak?.key ?? null], [99, "vert", null]);
  const fresh = build("gros retard d'un jour", { invoices: [invoice("g", 5000, D(-31), D(-1))] }), old = build("gros retard de cinq jours", { invoices: [invoice("g", 5000, D(-35), D(-5))] });
  eq("un jour de retard ne fait pas un maillon, cinq oui", [fresh.metrics.retard.zone, fresh.weak, old.weak?.key], ["rouge", null, "retard"]);
}
{
  // 16. Les phrases ne disent pas plus que ce qu'on sait.
  const low = build("petits objectifs", { targets: { liberte: 1, treso: 1 }, expenses: [cost(3000, "2026-10-01"), cost(3000, "2026-11-05")], accounts: [account("C", "courant"), account("P", "pro")], balances: [bal("C", D(0), 2100), bal("P", D(0), 3000)], prefs: { monthly_spend: 2000 } });
  reads("un mois d'avance n'est pas « par choix »", low.metrics.liberte.says, "Tu tiendrais 1 mois sans rentrée d'argent. Ton objectif de 1 mois est tenu."); reads("ni « sans urgence »", low.metrics.treso.says, "L'agence tiendrait 1 mois sans rien encaisser. Ton objectif de 1 mois est tenu.");
  const p = times(3, () => lead(D(-3))), evening = build("20 h, journée finie", { now: at(today, 19), prospects: p, appointments: p.map((x) => rdv(x, today)), measures: [mes("sommeil", today, 5)] });
  reads("trois rendez-vous déjà tenus ne sont plus à venir", evening.says, "Nuit courte (5 h), et tes rendez-vous du jour sont derrière toi : tu peux souffler."); eq("le décompte du jour reste entier", evening.day.appointments, 3);
  const loss = build("agence en perte, rien versé", { invoices: [invoice("F", 100, D(-12), D(5))], payments: [paid("F", 120, D(-10))], expenses: [cost(3000, D(-5))], measures: [40, 70, 100].map((x) => mes("verse", D(-x), 1500)) }).metrics.verse.says;
  ok("l'agence en perte ne « tourne » pas", /dépense plus qu'elle n'encaisse/.test(loss), loss);
  const low2 = build("énergie basse", { measures: times(5, (i) => mes("energie", D(-i), 2)) });
  ok("2 sur 5 se dit pareil partout : le mot du bouton touché", /tu te sens fatigué/.test(plain(low2.metrics.energie.says)) && /^Tu te sens fatigué ce matin/.test(low2.says), [low2.metrics.energie.says, low2.says]);
}
{
  // La frise : chaque étape en un pourcentage, et le levier vise d'abord ce que tu as déjà fait.
  const sales = mix(...steady, flow(0, 15, 9, 6, 2, 1500)), v = build("frise", sales);
  eq("étapes : 50 ; (80 + 56 + 2×89 + 2×50) / 6 = 69 ; rien", v.stages, { attirer: { pct: 50, zone: "orange", known: 1 }, vendre: { pct: 69, zone: "vert", known: 4 }, encaisser: { pct: null, zone: null, known: 0 }, toi: { pct: null, zone: null, known: 0 } });
  const far = build("objectif lointain", { ...sales, targets: { leads: 40 } });
  eq("levier : 15 → 20 leads (déjà faits), pas 40", [far.weak?.key, far.weak?.lever?.to, far.weak?.lever?.signed], ["leads", 20, 1200]); ok("et la phrase le dit", plain(far.weak?.lever?.says).startsWith("Revenir à ton niveau habituel (20 leads)"), far.weak?.lever?.says);
  const above = build("au-dessus de d'habitude, sous l'objectif", { ...mix(...steady, flow(0, 22, 11, 9, 3, 2000)), targets: { leads: 40 } });
  eq("déjà mieux que d'habitude : l'objectif", [above.weak?.key, above.weak?.lever?.to], ["leads", 40]); ok("et la phrase le dit aussi", plain(above.weak?.lever?.says).startsWith("Atteindre ton objectif (40 leads)"), above.weak?.lever?.says);
}

/* ─── Le compte de l'agence relié (Airwallex) ──────────────────────────── */
{
  const spent = [cost(2000, "2026-09-03"), cost(2000, "2026-10-03"), cost(2000, "2026-11-03")], pro = (name: string, day: string, amount: number, closed: string | null = null) => ({ accounts: [account(name, "pro", closed)], balances: [bal(name, day, amount)] });
  const treso = (name: string, k: Kit) => build(name, { expenses: spent, ...k }), of = (v: CockpitView) => [v.metrics.treso.value, v.metrics.treso.before, v.metrics.treso.usual];

  // Rien ne bouge sans banque : absente, nulle, ou des comptes qui portent son nom.
  const plain0 = { expenses: spent, ...pro("Airwallex", D(-60), 5000) };
  eq("sans banque : la même vue, à la virgule", buildCockpit(facts({ ...plain0, accounts: plain0.accounts, bank: null })), buildCockpit(facts(plain0)));
  ok("sans banque : aucun champ de plus", !("bank" in buildCockpit(facts(plain0))) && !buildCockpit(facts(plain0)).wealth.accounts.some((a) => "replaced" in a));
  eq("sans banque : un compte « Airwallex » saisi à la main compte", treso("compte à la main", plain0).metrics.treso.value, 2.5);

  // Reconnaître le même compte, sans avaler les autres.
  eq("le même compte, écrit vite", ["Airwallex", "AIRWALLEX €", "Air Wallex pro", "airwalex", "Aïrwallex"].map((x) => isLinked(x, "airwallex")), [true, true, true, true, true]);
  eq("un autre compte", ["Compte de l'agence", "Air France", "Wallet", "Qonto", ""].map((x) => isLinked(x, "airwallex")), [false, false, false, false, false]);

  // Le compte relié s'ajoute aux comptes saisis : 4 000 + 1 000 = 5 000 €, 2 000 € par mois → 2,5 mois.
  const both = treso("relié et un autre compte", { ...pro("Compte de l'agence", D(-200), 1000), bank: linked([[D(-150), 3000], [D(-1), 4000]]) });
  eq("relié + saisi : 5 000 € sur 2 000 € par mois ; il y a un mois 4 000 €", of(both).slice(0, 2), [2.5, 2]);
  eq("relié + saisi : la source le dit", [both.metrics.treso.source.label, both.metrics.treso.source.at], ["Airwallex, tes soldes et Finance", "2026-12-24T07:12:00Z"]);
  reads("relié + saisi : le détail", both.metrics.treso.detail, "5 000 € en compte, 2 000 € dépensés par mois");

  // Le même compte noté deux fois ne compte qu'une fois, et ne traîne plus dans les soldes « à rafraîchir ».
  const twice = treso("le même compte, deux fois", { accounts: [account("Airwalex", "pro"), account("Courant", "courant")], balances: [bal("Airwalex", D(-70), 3900), bal("Courant", D(-1), 500)], bank: linked([[D(-40), 3000], [D(-1), 4000]]) });
  eq("jamais deux fois : 4 000, pas 7 900 ; et l'ancien solde dit ce qu'il y avait avant", [twice.metrics.treso.value, twice.metrics.treso.history.at(-3)!.value], [2, 1.95]);
  eq("jamais deux fois : la page sait lequel est remplacé", twice.wealth.accounts.map((a) => a.replaced ?? false), [true, false]);
  eq("jamais deux fois : le vieux solde remplacé ne demande plus rien", twice.sources.find((x) => x.key === "argent")?.detail.replace(/\u00a0/g, " "), "1 solde à jour.");
  eq("fermé à la main avant le relevé : même total", treso("ancien fermé", { ...pro("Airwallex", D(-70), 3900, D(-50)), bank: linked([[D(-40), 3000], [D(-1), 4000]]) }).metrics.treso.value, 2);

  // Relié il y a dix jours : ce qu'il y avait avant n'est pas connu, donc rien n'est comparé.
  const young = treso("relié il y a dix jours", { ...pro("Compte de l'agence", D(-200), 1000), bank: linked([[D(-10), 3000], [D(-1), 4000]]) });
  eq("pas de comparaison entre une période relevée et une période sans relevé", of(young), [2.5, null, null]);
  eq("la courbe commence au premier relevé, sans fausse marche", young.metrics.treso.history.map((p) => p.value), [...times(11, () => null), 2.5]);
  const week = treso("relié il y a dix jours, vue 7 jours", { window: "7", bank: linked([[D(-10), 3000], [D(-1), 4000]]) });
  eq("7 jours : la semaine d'avant n'était pas entièrement relevée", [week.metrics.treso.before, week.metrics.treso.history.at(-2)!.value, week.metrics.treso.history.at(-3)!.value], [null, 1.5, null]);
  const older = treso("relié depuis longtemps", { bank: linked(times(8, (i) => [D(-230 + 30 * i), 1000 * (i + 1)] as [string, number])) });
  ok("relevé d'un bout à l'autre : là, on compare", of(older).every((x) => x !== null), of(older));

  // Le premier jour d'Ibra : un compte presque vide, aucune facture, aucune dépense.
  const first = build("premier jour, compte relié", { bank: linked([[today, 4.35]]) });
  reads("premier jour : le solde se dit", first.metrics.treso.says, "4,35 € sur le compte de l'agence. Avec un mois complet de dépenses, je te dirai combien de temps ça tient.");
  eq("premier jour : on demande une dépense, pas un compte", [first.metrics.treso.value, first.metrics.treso.missing?.href], [null, "/finance/depenses"]);
  reads("premier jour : calme", first.bank?.says, "Aucun virement n'attend sa facture."); reads("premier jour : l'encaissé ne change pas de phrase", first.metrics.encaisse.says, "Aucune facture dans Finance pour l'instant. La première allumera ce chiffre.");
  reads("premier jour : la source dit l'heure", first.sources[1].detail, "Pas encore de facture ni de dépense. Relevé Airwallex aujourd'hui à 8 h 12."); eq("et elle est à jour", first.sources[1].state, "ok");
  const wait = build("relié, rien de lu", { bank: linked([]) });
  reads("rien de lu encore", wait.metrics.treso.says, "Le compte de l'agence est relié. Son premier solde arrive dans quelques minutes."); eq("rien de lu : aucun montant inventé", [wait.metrics.treso.value, wait.bank?.balance, wait.metrics.treso.missing?.href], [null, null, "/cockpit/connexions#airwallex"]);
  eq("rien de lu : les comptes saisis comptent comme avant", treso("relié, pas encore lu, compte saisi", { ...pro("Airwallex", D(-1), 4000), bank: linked([]) }).metrics.treso.value, 2);

  // Un solde négatif se dit simplement.
  const red = treso("compte relié à découvert", { bank: linked([[D(-1), -35]]) }); reads("découvert", red.metrics.treso.says, "Le compte de l'agence est à découvert. Le prochain encaissement passe avant tout."); reads("découvert, sur la ligne du compte", red.bank?.says, "Le compte est à découvert de 35 €.");
  reads("découvert sans dépense connue", build("découvert, sans dépense", { bank: linked([[D(-1), -35]]) }).metrics.treso.says, "Le compte de l'agence est à découvert de 35 €. Le prochain encaissement passe avant tout.");

  // De l'argent sans facture : il se signale, il ne s'additionne jamais.
  const money = (count: number, amount: number) => linked([[D(-1), 5000]], { waiting: { count, amount, oldest: count ? D(-2) : null } }), old = [invoice("A", 1000, D(-150), D(-140))], none = build("rien d'encaissé, 1 200 € arrivés", { invoices: old, bank: money(1, 1200) });
  eq("sans facture : encaissé reste à zéro", none.metrics.encaisse.value, 0); reads("sans facture : et ça se dit", none.metrics.encaisse.says, "1 200 € sont arrivés, sans facture encore. Rattache-les et ils compteront.");
  const income: Kit = { invoices: times(5, (i) => invoice(`E${i}`, 3000, D(-30 * i - 5), D(-30 * i + 20))), payments: times(5, (i) => paid(`E${i}`, 3600, D(-30 * i - 5))) }, base = build("encaissé, sans banque", income), more = build("encaissé, et 1 200 € sans facture", { ...income, bank: money(1, 1200) });
  eq("sans facture : même montant, même note, même marge, même score", [more.metrics.encaisse.value, more.metrics.encaisse.pct, more.metrics.marge.value, more.pillars.business.value], [base.metrics.encaisse.value, base.metrics.encaisse.pct, base.metrics.marge.value, base.pillars.business.value]);
  reads("sans facture : à côté de l'encaissé", more.metrics.encaisse.says, "3 000 € encaissés, comme d'habitude. Et 1 200 € de plus attendent leur facture.");
  reads("rien n'attend : la phrase d'avant", build("encaissé, banque calme", { ...income, bank: money(0, 0) }).metrics.encaisse.says, plain(base.metrics.encaisse.says));
  reads("aucune facture dans Finance, un virement", build("un virement, aucune facture", { bank: money(1, 1200) }).metrics.encaisse.says, "1 200 € sont arrivés sans facture. Crée-la dans Finance, rattache-la au virement, et ça comptera.");
  reads("aucune facture dans Finance, deux virements", build("deux virements, aucune facture", { bank: money(2, 3400) }).metrics.encaisse.says, "3 400 € sont arrivés en deux virements, sans facture. Crée-les dans Finance, rattache-les, et ça comptera.");
  eq("accords à 0, 1, 2 virements, et à 1 €", [money(0, 0), money(1, 1200), money(2, 3400), money(1, 1)].map((bank) => plain(buildCockpit(facts({ bank })).bank?.says)), ["Aucun virement n'attend sa facture.", "1 200 € reçus attendent leur facture.", "3 400 € reçus en deux virements attendent leurs factures.", "1 € reçu attend sa facture."]);
  eq("repris par la banque : un, deux", [1, 2].map((taken) => plain(buildCockpit(facts({ bank: linked([[D(-1), 5000]], { taken }) })).bank?.says)), ["La banque a repris un virement qui payait une facture. Le paiement est à retirer.", "La banque a repris deux virements qui payaient des factures. Les paiements sont à retirer."]);

  // L'argent que l'agence se verse n'est jamais réclamé comme une facture ; les autres devises et les montants baissés se disent.
  const mine = build("premier jour, 5 000 € de l'agence à elle-même", { bank: linked([[D(-1), 5000]], { own: { count: 1, amount: 5000 } }) });
  reads("de toi à toi : aucune facture à créer", mine.metrics.encaisse.says, "Aucune facture dans Finance pour l'instant. La première allumera ce chiffre."); reads("de toi à toi : à ranger", mine.bank?.says, "On dirait que 5 000 € viennent de toi. Range-les dans Finance, d'un toucher.");
  eq("autre devise, montant baissé", [{ foreign: 1 }, { foreign: 2 }, { changed: 1 }, { changed: 2 }, { own: { count: 1, amount: 1 } }].map((over) => plain(buildCockpit(facts({ bank: linked([[D(-1), 5000]], over) })).bank?.says)), ["Un virement dans une autre devise est à saisir en euros.", "Deux virements dans une autre devise sont à saisir en euros.", "La banque a baissé le montant d'un virement. Son paiement est à refaire.", "La banque a baissé le montant de deux virements. Leurs paiements sont à refaire.", "On dirait que 1 € vient de toi. Range-le dans Finance, d'un toucher."]);
  eq("un virement illisible se dit dans les sources", [1, 2].map((unread) => plain(bankSource(linked([[D(-1), 1]], { unread }), today).detail).split(". ").at(-1)), ["Un virement n'a pas pu être lu : regarde dans Airwallex.", "Deux virements n'ont pas pu être lus : regarde dans Airwallex."]);

  // Une panne du relevé se voit sur la ligne Finance, sans rien éteindre.
  const refused = build("clé refusée", { ...income, bank: linked([[D(-3), 5000]], { error: "Airwallex refuse la clé", readAt: "2026-12-21T17:05:00Z" }) });
  eq("panne du relevé : Finance reste lue", [refused.sources[1].state, refused.sources[1].href, refused.metrics.encaisse.value, refused.bank?.balance?.amount], ["ancien", "/finance/encaissements?vue=virements", 3000, 5000]);
  reads("panne du relevé : elle se dit", refused.sources[1].detail, "Dernier relevé Airwallex le 21 déc. à 18 h 05. Airwallex refuse la clé.");
  eq("hier : encore à jour ; avant-hier : à rafraîchir", ["2026-12-23T22:30:00Z", "2026-12-22T10:00:00Z"].map((readAt) => { const x = bankSource(linked([[D(-3), 1]], { readAt }), today); return [x.ok, plain(x.detail)]; }), [[true, "Relevé Airwallex hier à 23 h 30."], [false, "Dernier relevé Airwallex le 22 déc. à 11 h 00."]]);
  const lost = treso("base de la banque illisible", { ...income, ...pro("Compte de l'agence", D(-200), 1000), bankDown: true });
  eq("base de la banque illisible : pas de trésorerie à moitié", [lost.metrics.treso.value, lost.metrics.treso.missing?.label, lost.metrics.encaisse.value, lost.sources[1].state], [null, "Réessayer", 3000, "ancien"]);
  eq("santé et argent illisibles : le compte relié se voit encore", (({ bank, metrics }) => [bank?.balance?.amount, metrics.treso.value])(build("personnel en panne, compte relié", { expenses: spent, bank: linked([[D(-1), 4000]]), down: ["personal"] })), [4000, null]);
}

/* ─── Volume : des années d'activité, sans attendre ────────────────────── */
{
  const people = times(6000, (i) => lead(D(-(i % 1100)))), calls = people.slice(0, 5000).map((p, i) => rdv(p, dayOf(p.created_at), i % 5 ? "present" : "absent"));
  people.filter((_, i) => i % 6 === 0).forEach((p) => signed(p, addDays(dayOf(p.created_at), 3), 1000));
  const f = facts({ prospects: people, appointments: calls, measures: times(1000, (i) => mes("sommeil", D(-i), 6 + (i % 5) / 4)) }), t = Date.now(); buildCockpit({ ...f, window: "90" }); const ms = Date.now() - t;
  ok("6 000 prospects et 5 000 rendez-vous : moins de deux secondes", ms < 2000, `${ms} ms`); console.log(`  (6 000 prospects : ${ms} ms)`);
}

/* ─── Une panne n'éteint pas les autres ────────────────────────────────── */
{
  const all: Kit = { ...mix(...steady, flow(0, 15, 9, 6, 2, 1500)), invoices: [invoice("F1", 3000, D(-20), D(10))], payments: [paid("F1", 3600, D(-10))], measures: times(7, (i) => mes("sommeil", D(-i), 7)) };
  eq("Finance en panne : Marketing et la santé restent", (() => { const v = build("finance en panne", { ...all, down: ["finance"] }); return [v.metrics.leads.value, v.metrics.encaisse.value, v.metrics.sommeil.value, v.passages[3].rate]; })(), [15, null, 7, null]);
  eq("Marketing en panne : Finance reste", (() => { const v = build("marketing en panne", { ...all, down: ["marketing"] }); return [v.metrics.leads.value, v.metrics.encaisse.value, v.chain]; })(), [null, 3000, null]);
  eq("personnel en panne : l'agence reste, la base n'est pas à jour", (() => { const v = build("personnel en panne", { ...all, down: ["personal"] }); return [v.metrics.leads.value, v.metrics.sommeil.value, v.wealth.net, v.sources.find((s) => s.key === "sante")?.state]; })(), [15, null, null, "panne"]);
  eq("mot du jour : hier oui, avant-hier non", [-1, -2, 0].map((x) => buildCockpit(facts({ read: { day: D(x), body: "Bonjour" } })).read?.body ?? null), ["Bonjour", null, "Bonjour"]);
  const day = build("trois jours seulement", { prospects: [lead(D(-2)), lead(D(-1))], measures: [mes("sommeil", D(-1), 7), mes("sommeil", D(0), 6)], accounts: [account("A", "courant")], balances: [bal("A", D(-1), 900)], window: "7" });
  eq("trois jours : des valeurs, aucune normale inventée", [day.metrics.leads.value, day.metrics.leads.usual, day.metrics.epargne.value, day.metrics.sommeil.value], [2, null, null, 6.5]);
}

/* ─── Les mêmes chiffres que Marketing et Finance, sur leurs démonstrations ── */
async function demo() {
  const now = new Date(), day = dayOf(now), data = sampleMarketingData(now), store = new DemoFinance(demoSession("agency")!);
  const prospects = data.prospects.map((p): FactProspect => ({ id: p.id, created_at: p.created_at, opted_in_at: p.opted_in_at, source: p.source, site: null, landing_page: null, utm: null, stage_id: p.stage_id ?? null, stage_changed_at: p.stage_changed_at ?? null, call_result: p.call_result ?? null, outcome: p.outcome ?? null, signed_amount: p.signed_amount ?? null, value: null, setter_id: null, closer_id: null }));
  const appointments = data.appointments.map((a): FactAppointment => ({ id: a.id, prospect_id: a.prospect_id!, starts_at: a.starts_at, created_at: a.created_at, status: a.status, result: a.result ?? null, source: null, setter_id: null, closer_id: null }));
  const [invoices, payments, expenses, settings, sales] = [await store.invoices(), await store.payments(), await store.expenses(), await store.settings(), await store.sales()], ledger = buildLedger(invoices, payments, day);
  ok("démo : il y a de quoi comparer", prospects.length > 30 && ledger.receipts.length > 3 && !!DEMO_IDS.ibra);
  for (const window of ["7", "30", "90"] as const) {
    const f: CockpitFacts = { today: day, now: now.toISOString(), window, settings: { targets: {}, prefs: DEFAULT_COCKPIT_PREFS }, personal: { ok: true, data: { measures: [], accounts: [], balances: [], read: null, connections: [] } }, marketing: { ok: true, data: { prospects, appointments, stages: data.stages, insights: [] } }, finance: { ok: true, data: { ledger, expenses, sales, prefs: settings.prefs } } };
    const v = sound(`démo ${window} jours`, buildCockpit(f)), r = window === "7" ? span(day, 7) : monthly(day, Number(window) / 30), t = rolling(f.now, Number(window)), k = buildKpi({ prospects, appointments, tasks: [], entries: [], members: [], stages: data.stages, ...t, now: f.now }).closing, fu = buildFunnel({ prospects, appointments, stages: data.stages, ...t, by: "landing_page" }).total, c = cashResult(ledger, expenses, r, settings.prefs), o = outstanding(ledger);
    eq(`démo ${window} : présence et closing de Marketing › KPI, au même instant`, [v.metrics.taux_presence.value, v.metrics.taux_closing.value], [k.showRate, k.closeRate]);
    const p = v.metrics.taux_presence.counts!; eq(`démo ${window} : le décompte redonne le même taux`, [p.of ? Math.round((p.n / p.of) * 1000) / 10 : null, p.of - p.n], [k.showRate, k.noShow]);
    eq(`démo ${window} : leads et rendez-vous de l'entonnoir`, [v.metrics.leads.value, v.metrics.taux_rdv.counts], [fu.leads, { n: fu.booked, of: fu.leads }]);
    eq(`démo ${window} : encaissé HT, résultat et retards de Finance`, [v.metrics.encaisse.value, v.metrics.marge.value, v.metrics.retard.value], [collected(ledger, r).ht, c.collectedHt ? Math.round((c.result / c.collectedHt) * 1000) / 10 : null, (({ ttc }) => Math.round(((ttc + o.due - o.late) / (ttc + o.due)) * 1000) / 10)(collected(ledger, monthly(day, 1)))]);
    const from = t.from, won = prospects.filter((x) => (x.stage_changed_at ?? "") >= from && x.outcome === "signe").reduce((a, x) => a + (x.signed_amount ?? 0), 0);
    eq(`démo ${window} : signé, au dernier changement d'étape, comme l'accueil de Marketing`, v.metrics.signe.value, won);
  }
  const series = monthlySeries(ledger, expenses, settings.prefs, day.slice(0, 7), 12); ok("démo : la série mensuelle de Finance reste lisible", series.length === 12);
}

/* ─── Relecture : un cas vert, un orange, un rouge ─────────────────────── */
function review() {
  const accounts = () => [account("Courant", "courant"), account("Livret", "epargne"), account("PEA", "placement"), account("Crédit", "dette"), account("Agence", "pro")];
  const body = (sommeil: number, recup: number, vfc: number, fc: number, act: number, energie: number) => [...times(28, (i) => [mes("sommeil", D(-i), sommeil), mes("recuperation", D(-i), recup, "", "whoop"), mes("vfc", D(-i), i < 7 ? vfc : 60, "", "whoop"), mes("fc_repos", D(-i), i < 7 ? fc : 55, "", "whoop"), mes("activite", D(-i), act / 7, "", "sante"), mes("energie", D(-i), energie)]).flat()];
  const agency = (now: Parameters<typeof flow> extends [number, ...infer R] ? R : never, views: number, spend: number, income: number, out: number, late: number, given: number): Kit => {
    const sales = mix(...steady, flow(0, ...now)), sold = sales.prospects.filter((p) => p.outcome === "signe");
    return { ...sales, insights: times(150, (i) => ad(D(-i), i < 30 ? spend / 30 : 20)), invoices: [...sold.map((p, i) => invoice(`S${i}`, 1, dayOf(p.stage_changed_at!), addDays(dayOf(p.stage_changed_at!), 30), { prospect_id: p.id })), ...times(5, (i) => invoice(`F${i}`, i ? 5000 : income, addDays(period(i).from, 1), addDays(period(i).from, 60))), invoice("L", 5000, D(-50), D(-8)), invoice("W", 4000, D(-3), D(27))], payments: [...sold.map((p, i) => paid(`S${i}`, 1.2, addDays(dayOf(p.stage_changed_at!), 12))), ...times(5, (i) => paid(`F${i}`, (i ? 5000 : income) * 1.2, addDays(period(i).from, 8))), paid("L", 6000 - late, D(-12))], expenses: times(5, (i) => cost(i ? 2500 : out, addDays(period(i).from, 12))), measures: [...times(150, (i) => mes("ig_vues", D(-i), i < 30 ? views / 30 : 400, "@iconflow", "claude")), mes("ig_abonnes", D(-40), 8300, "@iconflow", "claude"), mes("ig_abonnes", D(-1), 8420, "@iconflow", "claude"), ...times(5, (i) => mes("verse", addDays(period(i).from, 20), i ? 1500 : given))] };
  };
  const wealthy = (cur: number, liv: number, pea: number, debt: number, pro: number) => [bal("Courant", D(-130), 2000), bal("Livret", D(-130), 6000), bal("PEA", D(-130), 5000), bal("Crédit", D(-130), 5000), ...[3, 2, 1].map((i) => bal("Livret", period(i).to, 6000 + (4 - i) * 500)), bal("Courant", D(-1), cur), bal("Livret", D(-1), liv), bal("PEA", D(-1), pea), bal("Crédit", D(-1), debt), bal("Agence", D(-1), pro)];
  const add = (k: Kit, extra: Measure[], b: Balance[], calls: number): Kit => ({ ...k, measures: [...k.measures!, ...extra], accounts: accounts(), balances: b, prefs: { monthly_spend: 1800 }, appointments: [...k.appointments!, ...times(calls, () => rdv(k.prospects!.at(-1)!, today, "a_venir"))] });
  const vert = build("CAS VERT", add(agency([24, 14, 12, 4, 2200], 15000, 600, 6200, 2600, 0, 1800), body(7.4, 74, 64, 53, 190, 4.2), wealthy(3200, 11500, 5600, 4500, 9800), 2));
  const orange = build("CAS ORANGE", add(agency([15, 6, 4, 1, 2000], 8200, 700, 3700, 2400, 2400, 1000), body(6.17, 48, 54, 58, 95, 3.1), wealthy(1700, 5200, 5000, 4900, 5200), 3));
  const rouge = build("CAS ROUGE", add(agency([6, 1, 0, 0, 0], 2100, 620, 1200, 2300, 5400, 0), body(5.1, 27, 38, 67, 20, 1.4), wealthy(300, 1500, 4800, 5000, 900), 3));
  eq("cas vert : tout est au vert", [vert.score.zone, ...Object.values(vert.pillars).map((p) => p.zone)], ["vert", "vert", "vert", "vert"]);
  eq("cas orange", orange.score.zone, "orange"); eq("cas rouge", rouge.score.zone, "rouge");
  ok("cas vert : aucun chiffre jugé n'est orange ou rouge", METRIC_KEYS.every((k) => vert.metrics[k].zone === null || vert.metrics[k].zone === "vert"), METRIC_KEYS.filter((k) => vert.metrics[k].zone && vert.metrics[k].zone !== "vert").map((k) => [k, vert.metrics[k].pct]));
  return { vert, orange, rouge };
}

/* ─── Les liens mènent à des pages qui existent, et qui ne renvoient pas ailleurs ── */
{
  const groups: Record<string, string> = { marketing: "(marketing)", finance: "(finance)" }, hrefs = new Set([...METRIC_KEYS.map((k) => HREF[k]), ...Object.values(ACT), ...every.length ? METRIC_KEYS.flatMap((k) => (["absent", "vide", "solde", "depenses", "budget", "compte", "montant", "une", "resultats", "maj", "dette", "releve"] as Gap[]).map((g) => missingFor(k, g, true)!.href)) : []]);
  for (const h of hrefs) { const path = h.split(/[?#]/)[0], app = path.split("/")[1]; if (app === "cockpit") { ok(`lien ${h}`, ["/cockpit", "/cockpit/argent", "/cockpit/objectifs", "/cockpit/connexions"].includes(path)); continue; } const file = `src/app/${groups[app]}${path}/page.tsx`; ok(`lien ${h}`, existsSync(file) && !/export default function Page\(\) \{ redirect\(/.test(readFileSync(file, "utf8")), file); }
}

const print = (where: string, v: CockpitView) => {
  console.log(`\n━━ ${where} · ${v.score.value ?? "—"} % (santé ${v.pillars.sante.value ?? "—"}, business ${v.pillars.business.value ?? "—"}, argent ${v.pillars.argent.value ?? "—"})`);
  for (const e of every.filter((x) => x.where === where)) { const m = v.metrics[e.key as MetricKey]; console.log(`  ${(m ? METRICS[e.key as MetricKey].label : e.key).padEnd(24)} ${m ? `${m.pct === null ? "  — " : `${String(m.pct).padStart(3)}%`} ` : "     "}${e.text}${m?.detail ? `   [${plain(m.detail)}]` : ""}`); }
};

async function main() {
  await demo();
  const { vert, orange, rouge } = review();
  print("CAS VERT", vert); print("CAS ORANGE", orange); print("CAS ROUGE", rouge);
  if (process.argv.includes("phrases")) {
    const seen = new Set<string>();
    console.log("\n━━ Toutes les phrases rencontrées");
    for (const e of [...every].sort((a, b) => a.key.localeCompare(b.key))) if (!seen.has(e.key + e.text)) { seen.add(e.key + e.text); console.log(`  ${e.key.padEnd(20)} ${e.text}   (${e.where})`); }
  }
  // Les phrases d'un même écran ne commencent pas toutes pareil.
  for (const w of ["CAS VERT", "CAS ORANGE", "CAS ROUGE"]) { const starts = every.filter((e) => e.where === w && METRICS[e.key as MetricKey]).map((e) => e.text.split(/[\s,:]/)[0].replace(/^\d.*/, "#")), words = starts.filter((s) => s !== "#"); ok(`${w} : débuts variés`, new Set(words).size >= Math.ceil(words.length * 0.6), words); }
  console.log(`\n${pass} vérifications réussies, ${fail} échec${fail > 1 ? "s" : ""}.`);
  if (fail) process.exit(1);
}
void main();
