/**
 * Les faits, rangés pour le calcul : dates ramenées au même format, mesures sans les comptes écartés, ventes datées, et pour
 * chaque source le jour où elle commence. Avant ce jour, un zéro ne veut rien dire.
 */
import { cents } from "@/lib/data/money";
import { addDays, addMonths, buildLedger, cashResult, collected, dayOf, daysBetween, isIssued, monthlySeries, outstanding, shiftPeriod, period, type Ledger, type Range } from "@/lib/finance/calc";
import type { Expense, FinancePrefs } from "@/lib/finance/types";
import { isSigned } from "@/lib/marketing/crm";
import { buildFunnel, type AdInsight, type FactAppointment, type FactProspect } from "@/lib/marketing/funnel";
import { buildKpi, type ClosingKpi } from "@/lib/marketing/kpi";
import type { Stage } from "@/lib/marketing/types";
import { till, type Till } from "./bank";
import { median } from "./grade";

import { instants, type Slice } from "./time";
import type { BankFacts, CockpitFacts, Measure, MeasureKey } from "./types";
import { books, type Books } from "./wealth";

/** Même instant, même écriture : les calculs de Marketing comparent des chaînes. Une date illisible reste telle quelle. */
const iso = (s: string): string => { const t = Date.parse(s); return Number.isNaN(t) ? s : new Date(t).toISOString(); };
const isoOr = (s: string | null | undefined): string | null => (s ? iso(s) : null);

/* ─── Marketing ────────────────────────────────────────────────────────── */

/** Une vente signée : quand, combien (null : montant pas saisi), et le jour où le lead est arrivé. */
export interface Deal { id: string; at: string; amount: number | null; arrived: string; /** La date de signature est connue, pas déduite de l'arrivée. */ dated: boolean }
export interface MarketingSource {
  prospects: FactProspect[]; appointments: FactAppointment[]; stages: Stage[]; insights: AdInsight[]; deals: Deal[];
  /** Premier lead, premier rendez-vous (jours). */
  since: string | null; firstAppointment: string | null;
  /**
   * Les deux se lisent comme on les aurait lus à la fin du morceau : ce qui a été réservé ou signé après n'y est pas. Sans cela, un
   * mois passé, qui a eu deux mois pour signer, ferait toujours paraître le mois en cours plus faible.
   */
  funnel(t: Slice): { leads: number; booked: number; showed: number; signed: number; amount: number };
  closing(t: Slice): ClosingKpi & { shown: number };
  dealsIn(t: Slice): Deal[];
  /** Jour et montant de chaque vente signée. */
  signedDays: { day: string; amount: number }[];
}
export function marketingSource(facts: { prospects: FactProspect[]; appointments: FactAppointment[]; stages: Stage[]; insights: AdInsight[] }, now: string): MarketingSource {
  const prospects = facts.prospects.map((p) => ({ ...p, created_at: iso(p.created_at), opted_in_at: isoOr(p.opted_in_at), stage_changed_at: isoOr(p.stage_changed_at) }));
  const appointments = facts.appointments.map((a) => ({ ...a, starts_at: iso(a.starts_at), created_at: iso(a.created_at) })), { stages, insights } = facts;
  const byProspect = new Map<string, FactAppointment[]>();
  for (const a of appointments) { const l = byProspect.get(a.prospect_id); if (l) l.push(a); else byProspect.set(a.prospect_id, [a]); }
  const arrival = (p: FactProspect) => p.opted_in_at ?? p.created_at;
  const deals = prospects.filter((p) => isSigned(p, stages)).map((p): Deal => {
    const call = (byProspect.get(p.id) ?? []).filter((a) => a.result === "present").map((a) => a.starts_at).sort().at(-1), at = p.stage_changed_at ?? call ?? p.created_at, amount = Number(p.signed_amount) || 0;
    return { id: p.id, at, amount: amount ? cents(amount) / 100 : null, arrived: arrival(p), dated: !!(p.stage_changed_at ?? call) };
  });
  const earliest = (list: string[]) => { const f = list.filter(Boolean).reduce<string | null>((m, x) => (m === null || x < m ? x : m), null); return f ? dayOf(f) || null : null; };
  const closings = new Map<string, ClosingKpi & { shown: number }>(), funnels = new Map<string, ReturnType<MarketingSource["funnel"]>>();
  const signedAt = new Map(deals.map((d) => [d.id, d.at]));
  /** Les fiches telles qu'elles étaient à cet instant, pour ce qui est daté : signatures et prises de rendez-vous. */
  const asOf = (at: string) => ({ prospects: at > now ? prospects : prospects.map((p) => ((signedAt.get(p.id) ?? "") >= at ? { ...p, stage_id: null, outcome: null, signed_amount: null } : p)), appointments: at > now ? appointments : appointments.filter((a) => (a.created_at < a.starts_at ? a.created_at : a.starts_at) < at) });
  const memo = <T,>(m: Map<string, T>, r: Slice, make: () => T): T => { const k = `${r.from}/${r.to}`; let v = m.get(k); if (v === undefined) m.set(k, (v = make())); return v; };
  return {
    prospects, appointments, stages, insights, deals, since: earliest(prospects.map(arrival)), firstAppointment: earliest(appointments.map((a) => a.starts_at)),
    funnel: (r) => memo(funnels, r, () => buildFunnel({ ...asOf(r.to), stages, from: r.from, to: r.to, by: "campaign" }).total),
    closing: (r) => memo(closings, r, () => {
      const { from, to } = r, k = buildKpi({ ...asOf(to), tasks: [], entries: [], members: [], stages, from, to, now }).closing;
      // Présents : mêmes lignes que `showRate`, qui ne donne que le taux.
      const live = appointments.filter((a) => a.starts_at >= from && a.starts_at < to && a.status !== "annule" && a.result === "present").length;
      const noted = prospects.filter((p) => { const at = p.stage_changed_at ?? p.created_at; return p.call_result === "present" && at >= from && at < to && !byProspect.has(p.id); }).length;
      return { ...k, shown: live + noted };
    }),
    signedDays: deals.map((d) => ({ day: dayOf(d.at), amount: d.amount ?? 0 })),
    dealsIn: ({ from, to }) => deals.filter((d) => d.at >= from && d.at < to),
  };
}

/* ─── Finance ──────────────────────────────────────────────────────────── */

export interface FinanceSource {
  ledger: Ledger; since: string | null; sinceExpenses: string | null;
  collected(r: Range): { ht: number; count: number };
  result(r: Range): { collectedHt: number; paidCost: number; result: number };
  /** Ce que les clients doivent, tel que c'était ce jour-là. */
  owed(day: string): ReturnType<typeof outstanding>;
  /** Payé à l'heure, ce jour-là : ce qui n'est pas en retard, sur ce qui a été payé depuis un mois et ce qui reste dû (TTC). */
  onTime(day: string): { due: number; late: number; of: number };
  /** En retard depuis au moins `days` jours, aujourd'hui. */
  lateFor(days: number): number;
  /** Dépenses payées en moyenne par mois, sur les trois derniers mois complets connus. */
  burn(day: string): { month: number; months: number } | null;
  /** Encaissé d'une vente signée, au premier paiement. */
  firstPaid(prospectId: string): string | null;
}
export function financeSource(facts: { ledger: Ledger; expenses: Expense[]; prefs: FinancePrefs }, today: string): FinanceSource {
  const { ledger, expenses, prefs } = facts, pieces = ledger.views.filter((v) => v.invoice.type === "facture" && isIssued(v.invoice));
  const first = (days: (string | null)[]) => days.filter((d): d is string => !!d).sort()[0] ?? null;
  const since = first([...pieces.map((v) => v.invoice.issue_date), ledger.receipts.at(-1)?.paid_on ?? null]), sinceExpenses = first(expenses.map((e) => e.paid_on));
  // Des dépenses notées à partir du 28 ne font pas un mois : le premier compte s'il est connu dès ses tout premiers jours.
  const firstFull = !sinceExpenses ? null : Number(sinceExpenses.slice(8)) <= 5 ? sinceExpenses.slice(0, 7) : shiftPeriod(period(sinceExpenses.slice(0, 7))!, 1).key;
  const owed = (day: string) => {
      if (day >= today) return outstanding(ledger);
      // Le grand livre d'alors : les pièces déjà émises, les paiements déjà reçus. Une facture marquée payée plus tard ne l'était pas encore.
      const invoices = ledger.views.filter((v) => isIssued(v.invoice) && v.invoice.issue_date <= day).map((v) => (v.invoice.status === "payee" && !v.receipts.some((x) => x.implicit && x.paid_on <= day) ? { ...v.invoice, status: "envoyee" as const } : v.invoice));
      return outstanding(buildLedger(invoices, ledger.receipts.filter((x) => !x.implicit && x.paid_on <= day).map(({ id, invoice_id, amount, paid_on }) => ({ id, invoice_id, amount, paid_on })), day));
  };
  return {
    ledger, since, sinceExpenses, collected: (r) => collected(ledger, r), result: (r) => cashResult(ledger, expenses, r, prefs), owed,
    onTime: (day) => { const o = owed(day), paid = Math.max(0, collected(ledger, { from: addDays(addMonths(day, -1), 1), to: day }).ttc); return { due: o.due, late: o.late, of: (cents(o.due) + cents(paid)) / 100 }; },
    lateFor: (days) => ledger.views.filter((v) => v.due > 0 && v.state === "en_retard" && !!v.invoice.due_date && v.invoice.due_date <= addDays(today, -days)).reduce((a, v) => a + cents(v.due), 0) / 100,
    burn: (day) => {
      if (!firstFull) return null;
      const last = shiftPeriod(period(day.slice(0, 7))!, -1).key, months = monthlySeries(ledger, expenses, prefs, last, 3).filter((m) => m.key >= firstFull);
      const month = months.length ? months.reduce((s, m) => s + cents(m.spent), 0) / 100 / months.length : 0;
      return month > 0 ? { month, months: months.length } : null;
    },
    firstPaid: (id) => first(pieces.filter((v) => v.invoice.prospect_id === id).flatMap((v) => v.receipts.filter((x) => x.amount > 0).map((x) => x.paid_on))),
  };
}

/* ─── Mesures : Instagram, publicité, santé, versements ────────────────── */

export interface Series {
  since: string | null; last: string | null; at: string | null; source: Measure["source"] | null; accounts: number;
  /** Relevé trop ancien pour juger : plus de deux fois l'écart habituel entre deux relevés (et plus de trois jours). */
  dormant: boolean;
  /** Une valeur par jour, comptes additionnés. */
  days(r: Range): { day: string; value: number }[];
  /** Dernière valeur de chaque compte, ce jour-là. */
  state(day: string): { total: number | null; by: Map<string, number> };
  /** Chaque compte à part : l'un peut arriver ou se taire sans que le total le dise. */
  each: { name: string; series: Omit<Series, "each"> }[];
}
export function series(measures: readonly Measure[], key: MeasureKey, today: string, sum = true): Series {
  const names = [...new Set(measures.filter((m) => m.key === key && m.day <= today).map((m) => m.account))];
  return { ...one(measures, key, today, sum), each: names.map((name) => ({ name, series: one(measures.filter((m) => m.account === name), key, today, sum) })) };
}
function one(measures: readonly Measure[], key: MeasureKey, today: string, sum: boolean): Omit<Series, "each"> {
  const mine = measures.filter((m) => m.key === key && m.day <= today && Number.isFinite(m.value)).sort((a, b) => a.day.localeCompare(b.day) || a.updated_at.localeCompare(b.updated_at));
  const byDay = new Map<string, Measure[]>(), byAccount = new Map<string, Measure[]>();
  for (const m of mine) { const d = byDay.get(m.day); if (d) d.push(m); else byDay.set(m.day, [m]); const a = byAccount.get(m.account); if (a) a.push(m); else byAccount.set(m.account, [m]); }
  // Santé : une seule valeur par jour. La tienne l'emporte, sinon la dernière reçue.
  const valueOf = (l: Measure[]) => (sum ? l.reduce((s, m) => s + m.value, 0) : (l.filter((m) => m.source === "toi").at(-1) ?? l.at(-1)!).value);
  const days = [...byDay.keys()], last = mine.at(-1) ?? null, gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i])) / 86_400_000);
  const age = last ? (Date.parse(today) - Date.parse(last.day)) / 86_400_000 : 0;
  return {
    since: days[0] ?? null, last: last?.day ?? null, at: mine.reduce<string | null>((m, x) => (m === null || x.updated_at > m ? x.updated_at : m), null), source: last?.source ?? null, accounts: byAccount.size,
    dormant: !!last && age > Math.max(3, 2 * (median(gaps.slice(-12)) ?? 7)),
    days: (r) => days.filter((d) => d >= r.from && d <= r.to).map((day) => ({ day, value: valueOf(byDay.get(day)!) })),
    state: (day) => { const by = new Map([...byAccount].flatMap(([a, l]) => { const x = l.filter((m) => m.day <= day).at(-1); return x ? [[a, x.value] as const] : []; })); return { total: by.size ? [...by.values()].reduce((s, n) => s + n, 0) : null, by }; },
  };
}

/* ─── Tout ensemble ────────────────────────────────────────────────────── */

export interface Sources {
  marketing: MarketingSource | null; finance: FinanceSource | null; books: Books | null;
  /** Le compte de l'agence relié à Finance, et ce que l'agence a en caisse avec les comptes saisis. `till` null : un des deux ne se lit pas. */
  bank: BankFacts | null; till: Till | null;
  /** null : les mesures ne se lisent pas. */
  measure: ((key: MeasureKey) => Series) | null;
  /** Dépense publicitaire d'une période, jour par jour : celle reliée à Marketing, sinon le relevé de ce jour-là. Jamais les deux. */
  spend(r: Range): number | null;
  /** La même, avec les leads arrivés pendant que la dépense était connue. `from` : premier jour couvert ; `days` : jours couverts. */
  adCost(r: Range): { spent: number; leads: number | null; from: string; days: number } | null;
  /** Dernier jour à lire : hier, sauf si tu as saisi celui d'aujourd'hui ou si tout commence aujourd'hui. */
  spendEnd: string; spendSince: string | null; spendLast: string | null; spendFrom: "marketing" | "mesure" | null; spendDormant: boolean;
  /** La pub s'est arrêtée : son dernier jour payé, et les leads arrivés depuis. Seulement si chaque jour d'après est connu, à zéro, jusqu'à avant-hier au moins. */
  spendStop: { day: string; leads: number | null } | null;
}
const HEALTH: readonly MeasureKey[] = ["sommeil", "recuperation", "vfc", "fc_repos", "activite", "pas", "energie"];
export function gather(facts: CockpitFacts): Sources {
  const { today } = facts, m = facts.marketing.ok ? marketingSource(facts.marketing.data, iso(facts.now)) : null, f = facts.finance.ok ? financeSource(facts.finance.data, today) : null;
  const off = new Set(facts.settings.prefs.accounts_off), kept = facts.personal.ok ? facts.personal.data.measures.filter((x) => !off.has(x.account)) : null, cache = new Map<MeasureKey, Series>();
  const measure = kept && ((key: MeasureKey) => { let s = cache.get(key); if (!s) cache.set(key, (s = series(kept, key, today, !HEALTH.includes(key)))); return s; });
  const ads = (m?.insights ?? []).filter((i) => i.day <= today), typed = measure?.("pub_depense") ?? null, adDays = ads.map((i) => i.day).sort();
  const byDay = new Map<string, number>(); for (const i of ads) byDay.set(i.day, (byDay.get(i.day) ?? 0) + cents(Number(i.spend)));
  for (const x of typed?.days({ from: "0001-01-01", to: today }) ?? []) if (!byDay.has(x.day)) byDay.set(x.day, cents(x.value));
  const spendDays = [...byDay.keys()].sort(), usualGap = median(spendDays.slice(1).map((d, i) => daysBetween(spendDays[i], d)).slice(-12));
  const spend = (r: Range) => { const l = spendDays.filter((d) => d >= r.from && d <= r.to); return l.length ? l.reduce((a, d) => a + byDay.get(d)!, 0) / 100 : null; };
  const spendLast = [adDays.at(-1), typed?.last].filter((d): d is string => !!d).sort().at(-1) ?? null, spendSince = [adDays[0], typed?.since].filter((d): d is string => !!d).sort()[0] ?? null;
  const spendEnd = spendDays[0] === today || (kept ?? []).some((x) => x.key === "pub_depense" && x.day === today && x.source === "toi") ? today : addDays(today, -1);
  // Un jour sans relevé n'est pas un jour sans dépense : une lecture coupée ne doit pas passer pour une pub arrêtée.
  const paid = spendDays.filter((d) => byDay.get(d)! > 0).at(-1), idle = paid ? spendDays.filter((d) => d > paid) : [], known = idle.at(-1);
  const stopped = paid && known && idle.length >= 2 && idle.length === daysBetween(paid, known) && daysBetween(known, spendEnd) <= 1 ? paid : null;
  const b = facts.personal.ok ? books(facts.personal.data.accounts, facts.personal.data.balances) : null, money = facts.finance.ok ? facts.finance.data : null, bank = money?.bank ?? null;
  return {
    marketing: m, finance: f, books: b, bank, till: b && !money?.bank_down ? till(b, bank) : null, measure,
    spend,
    adCost: (r) => {
      const spent = spend(r); if (spent === null) return null;
      // Les leads d'avant le premier euro connu ne lui doivent rien. Un trou plus long que d'habitude compte comme un nouveau départ.
      const first = spendDays.find((d) => d >= r.from)!, eve = spendDays.filter((d) => d < r.from).at(-1), from = eve && daysBetween(eve, first) <= Math.max(14, 2 * (usualGap ?? 7)) ? r.from : first;
      return { spent, leads: m ? m.funnel(instants({ from, to: r.to })).leads : null, from, days: daysBetween(from, r.to) + 1 };
    },
    spendStop: stopped ? { day: stopped, leads: m ? m.funnel(instants({ from: addDays(stopped, 1), to: today })).leads : null } : null,
    spendEnd, spendSince, spendLast, spendFrom: adDays.length && adDays.at(-1) === spendLast ? "marketing" : typed?.last ? "mesure" : null,
    // Une campagne reliée qui s'arrête ne dépense plus : ce n'est pas un relevé en retard.
    spendDormant: !adDays.length && !!typed?.dormant,
  };
}
