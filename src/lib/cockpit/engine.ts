/**
 * IconFlow Cockpit : des faits à l'écran. Fonction pure (ni base, ni horloge : le jour est donné), vérifiée par
 * `pnpm dlx tsx scripts/cockpit-selfcheck.ts`.
 *
 *   sources.ts   range les faits            metrics.ts    lit chaque chiffre, période par période
 *   grade.ts     pourcentage et couleur     sentences.ts  ce que dit chaque chiffre
 *   scores.ts    piliers, maillon faible    links.ts      santé et agence, semaine par semaine
 *   wealth.ts    comptes et fortune         missing.ts    ce qui manque et le geste qui l'apporte
 *
 * Chaque source peut manquer sans éteindre les autres : la vue est toujours complète, et rien n'y est inventé.
 */
import { BANK_PROVIDERS } from "@/lib/finance/bank-types";
import { addDays, dayOf, daysBetween } from "@/lib/finance/calc";
import { bankSource, bankView, TRANSFERS_HREF, WHOP_HREF, whopView } from "./bank";
import { METRIC_KEYS, METRICS } from "./catalogue";
import { grade, median, round, zoneOf } from "./grade";
import { healthLinks } from "./links";
import { HEALTH_KEYS, MIN_COVER, readAll, type Gap, type Raw } from "./metrics";
import { HREF, missingFor } from "./missing";
import { scores, stageScores, weakest, type Pace } from "./scores";
import { FLAT, lowEnergy, precise, say, type Around, type Said } from "./sentences";
import { gather, type Sources } from "./sources";
import { parisStart, rolling, shortDay, span, type Slice } from "./time";
import { MEASURE_SOURCES, PILLARS, type Basis, type CockpitFacts, type CockpitView, type DailyRead, type MeasureKey, type Metric, type MetricKey, type Passage, type Pillar, type Score, type SourceState, type WeakLink, type WindowKey } from "./types";
import { cap, eur, hm, inWords, join, pc, pl, some, stops, whole } from "./words";
import { gain, liquid, NO_WEALTH, wealth } from "./wealth";

/** Objectifs fixés « par mois » : ramenés à la durée de la période. */
export const MONTHLY: readonly MetricKey[] = ["ig_vues", "leads", "signe", "encaisse", "verse", "epargne"];
/** Un retard de paiement devient un maillon à partir de trois jours. */
const LATE_DAYS = 3;
const WATCH_ONLY: readonly MetricKey[] = ["recuperation", "vfc", "fc_repos", "activite"];
const BY_ITSELF: readonly MetricKey[] = ["recuperation", "energie"];

export function buildCockpit(facts: CockpitFacts): CockpitView {
  const { today, settings } = facts, W = Number(facts.window), s = gather(facts), raw = readAll(facts, s), m = s.marketing, f = s.finance;
  const speed = speedOf(s, today), common = around(facts, s, raw, speed);

  const said = {} as Record<MetricKey, Said>, metrics = {} as Record<MetricKey, Metric>;
  const off = new Set(settings.prefs.off), used = (key: MetricKey) => raw[key].value !== null && !off.has(key), heart = used("recuperation");
  // Sans montre, l'iPhone ne donne que les pas : ce qu'elle seule mesure n'existe pour personne tant que rien n'est jamais arrivé.
  const never = (key: MetricKey) => WATCH_ONLY.includes(key) && !s.measure?.(key as MeasureKey).since;
  // Un même effort ne compte qu'une fois : l'activité si elle est mesurée, sinon les pas ; sans rien, une seule case à remplir.
  const moves: MetricKey = used("activite") ? "activite" : used("pas") || never("activite") || off.has("activite") ? "pas" : "activite";
  const twice = (key: MetricKey) => (key === "vfc" || key === "fc_repos" ? heart : (key === "pas" || key === "activite") && key !== moves);
  const watch = facts.personal.ok && facts.personal.data.connections.some((c) => c.provider === "sante" && c.last_sync_at);
  for (const key of METRIC_KEYS) {
    const x = raw[key], def = METRICS[key], target = targetOf(facts, key, x.days);
    const ref = BY_ITSELF.includes(key) ? null : (target ?? def.reference?.value ?? x.usual), basis: Basis | null = BY_ITSELF.includes(key) ? "mesure" : target !== null ? "objectif" : def.reference ? "repere" : x.usual !== null ? "normale" : null;
    // Ton objectif porte sur tous tes comptes ; ta normale, sur ceux qu'on peut comparer.
    const pct = x.weak || !basis ? null : basis === "normale" && x.stopped ? 0 : grade(key, basis === "normale" ? x.judged : x.value, { basis, ref }), zone = zoneOf(pct);
    const d: Said = { x, ref, basis, zone, pct, around: { ...common, ...seen(key, s, raw) }, noted: (HEALTH_KEYS as readonly MetricKey[]).includes(key) ? (s.measure?.(key as MeasureKey).days(x.r).length ?? 0) : 0 };
    said[key] = d;
    metrics[key] = {
      key, label: def.label, pillar: def.pillar, stage: def.stage, unit: def.unit, value: x.value, before: x.before, usual: x.usual, target, basis: pct === null ? null : basis, pct, zone,
      counts: x.of && ["taux_rdv", "taux_presence", "taux_closing"].includes(key) ? { n: x.n!, of: x.of } : null,
      asOf: x.asOf, detail: precise(d), says: say(d), rule: def.rule, history: x.history, source: sourceOf(key, facts, s), missing: missingFor(key, x.gap, common.pending > 0, watch),
      hidden: never(key), counted: def.better !== null && !off.has(key) && !twice(key) && !never(key),
    };
  }

  // Un ou deux jours de retard sont un virement en route, pas un maillon qui casse.
  const pace = paceOf(s, facts), weak = weakest(metrics, said, pace, common.late, f?.lateFor(LATE_DAYS) ?? 0);
  // Une santé déjà notée, puis plus rien depuis plus de deux semaines : elle manque, et la note le dit.
  const measuredOnce = HEALTH_KEYS.some((k) => (s.measure?.(k).days({ from: "0001-01-01", to: today }).length ?? 0) >= 2), { score, pillars } = scores(metrics, raw, weak, !m || !f, measuredOnce);
  const now = new Date(facts.now).toISOString(), next = parisStart(addDays(today, 1)), booked = m ? m.appointments.filter((a) => a.starts_at >= parisStart(today) && a.starts_at < next && a.status !== "annule" && a.result !== "annule" && a.result !== "reporte") : [], appointments = booked.length;
  const ahead = booked.filter((a) => a.starts_at >= now && a.result !== "present" && a.result !== "absent").length, body = HEALTH_KEYS.map((k) => metrics[k]).filter((x) => x.pct !== null && x.counted);
  const noted = (key: MeasureKey, day: string) => s.measure?.(key).days({ from: day, to: day })[0]?.value ?? null, morning = (day: string) => ({ day, sommeil: noted("sommeil", day), energie: noted("energie", day), activite: noted("activite", day) });
  const mornings = [0, -1, -2].map((n) => morning(addDays(today, n))), { sommeil, energie, activite } = mornings[0], checkin = { sommeil, energie, activite };
  const read = facts.personal.ok ? facts.personal.data.read : null, fresh: DailyRead | null = read && read.body.trim() && read.day <= today && read.day >= addDays(today, -1) ? read : null;

  const sold = facts.finance.ok ? facts.finance.data.whop : null;

  return {
    today, window: facts.window, score, pillars, read: fresh, weak, metrics, speed,
    stages: stageScores(metrics),
    says: stops(dayLine({ score, pillars, weak, appointments: ahead, done: appointments - ahead, checkin, gaps: { fortune: raw.fortune.gap, liberte: raw.liberte.gap }, nights: s.measure?.("sommeil").days(span(today, 7)).length ?? 0, old: body.length && body.every((x) => x.asOf) ? body.map((x) => x.asOf!).sort().at(-1)! : null, silent: measuredOnce && pillars.sante.value === null, recovery: s.measure?.("recuperation").days(span(today, 1)).at(-1)?.value ?? null, marketing: !!m && !!m.since, personal: !!s.measure })),
    chain: chainOf(s, facts), passages: passagesOf(s, rolling(facts.now, W), raw), links: healthLinks(s.measure, m, today),
    wealth: s.books ? wealth(s.books, today, raw.fortune.history, s.till?.replaced) : NO_WEALTH(raw.fortune.history),
    ...(s.bank ? { bank: bankView(s.bank, today) } : {}), ...(sold ? { whop: whopView(sold, today) } : facts.finance.ok && facts.finance.data.whop_off ? { whop_off: true } : {}),
    day: { appointments, checkin, mornings, steps: !!s.measure?.("pas").since }, sources: sourcesOf(facts, s),
  };
}

/** La période à montrer quand rien n'est choisi : 30 jours dès qu'un chiffre d'agence y a déjà sa normale, sinon 7. */
export function defaultWindow(facts: Omit<CockpitFacts, "window">): WindowKey {
  const at30 = { ...facts, window: "30" as const }, raw = readAll(at30, gather(at30));
  return METRIC_KEYS.some((k) => METRICS[k].pillar === "business" && METRICS[k].better !== null && raw[k].usual !== null) ? "30" : "7";
}

/** Ton objectif, sur la durée affichée. null : pas d'objectif, ou une valeur qui n'en est pas une. */
function targetOf(facts: CockpitFacts, key: MetricKey, days: number): number | null {
  const t = facts.settings.targets[key];
  return METRICS[key].target === null || typeof t !== "number" || !Number.isFinite(t) || t <= 0 ? null : round(MONTHLY.includes(key) ? (t * days) / 30 : t);
}

/* ─── La chaîne ────────────────────────────────────────────────────────── */

const MIN_DEALS = 3;
/** Médianes sur les ventes de l'année écoulée dont la date de signature est connue. */
function speedOf(s: Sources, today: string): CockpitView["speed"] {
  const since = parisStart(addDays(today, -365)), deals = (s.marketing?.deals ?? []).filter((d) => d.dated && d.at >= since && d.at >= d.arrived);
  const sign = deals.map((d) => daysBetween(dayOf(d.arrived), dayOf(d.at))), paid = deals.flatMap((d) => { const first = s.finance?.firstPaid(d.id); return first ? [Math.max(0, daysBetween(dayOf(d.at), first))] : []; });
  const mid = (l: number[]) => (l.length >= MIN_DEALS ? Math.round(median(l)!) : null), a = mid(sign), b = mid(paid), days = (n: number) => pl(n, "jour");
  const first = a === null ? null : a === 0 ? "Un lead signe en général le jour même" : `Il se passe ${days(a)} entre l'arrivée d'un lead et sa signature`;
  const then = b === null ? null : b === 0 ? "l'argent arrive aussitôt" : `il faut ${days(b)} de plus pour voir l'argent`;
  return { sign: a, cash: b, says: first ? `${first}${then ? `, et ${then}` : ""}.` : then ? `Après une signature, ${b === 0 ? "l'argent arrive aussitôt" : `il faut ${days(b!)} pour voir l'argent`}.` : null };
}

/** « Pour 10 leads : 4 rendez-vous, 3 présents, 1 vente, 1 500 € signés. » Sur 90 jours, chaque lead suivi jusqu'où il est allé. */
export const MIN_CHAIN = 10;
function chainOf(s: Sources, facts: CockpitFacts): string | null {
  const m = s.marketing, r = rolling(facts.now, 90); if (!m) return null;
  const x = m.funnel(r), n = x.leads; if (n < MIN_CHAIN) return null;
  // Rien ne doit disparaître dans l'arrondi : si une étape tombe sous 1 pour 10 leads, on compte sur 100, ou sur les vrais leads.
  const c = m.closing(r), told = x.showed + c.noShow, met = m.firstAppointment !== null || x.booked > 0, seen = told > 0 && c.pending <= told, parts = [met ? x.booked : 0, seen ? x.showed : 0, x.signed].filter((v) => v > 0);
  const base = parts.some((v) => (v / n) * 10 < 0.95) ? (n >= 100 ? 100 : n) : 10, per = (v: number) => (v / n) * base;
  const list = [met ? pl(per(x.booked), "rendez-vous", "rendez-vous") : "", met && seen ? pl(per(x.showed), "présent") : "", met || x.signed ? (x.signed ? pl(per(x.signed), "vente") : "pas encore de vente") : "", x.signed && x.amount > 0 ? `${eur(Math.round(per(x.amount)))} signés` : ""].filter(Boolean);
  if (!list.length) return null;
  // Seulement les leads arrivés pendant que la dépense était connue, et au moins une semaine.
  const pub = s.adCost(span(s.spendEnd, 90)), came = pub && pub.days >= MIN_COVER ? (pub.leads ?? 0) : 0, spend = pub?.spent ?? 0, per100 = came > 0 && spend > 0 ? (100 * came) / spend : null;
  const ads = per100 === null ? "" : per100 >= 1.5 ? ` Et 100\u00a0€ de pub t'amènent ${pl(per100, "lead")}.` : ` Chaque lead te coûte ${eur(Math.round(spend / came))} de pub.`;
  return `${base === n && n !== 10 ? `Sur tes ${whole(n)} leads` : `Pour ${base} leads`} : ${list.join(", ")}.${ads}`;
}

/** Les quatre passages, sur la période affichée. `rate` : la part qui passe, de 0 à 1 ; null quand il n'y a personne à faire passer. */
function passagesOf(s: Sources, t: Slice, raw: Record<MetricKey, Raw>): Passage[] {
  const step = (from: Passage["from"], to: Passage["to"], n: number, of: number): Passage => ({ from, to, n, of, rate: of > 0 ? round(n / of, 3) : null });
  const of = (k: MetricKey) => [raw[k].n ?? 0, raw[k].of ?? 0] as const, deals = s.marketing?.dealsIn(t) ?? [];
  return [step("leads", "rdv", ...of("taux_rdv")), step("rdv", "presents", ...of("taux_presence")), step("presents", "ventes", ...of("taux_closing")), step("ventes", "encaisse", s.finance ? deals.filter((d) => s.finance!.firstPaid(d.id)).length : 0, s.finance ? deals.length : 0)];
}

/** Le rythme des 90 derniers jours, pour estimer ce que rapporterait un maillon remis en état. */
function paceOf(s: Sources, { today, now }: CockpitFacts): Pace {
  const r = span(today, 90), covered = (since: string | null | undefined) => (since ? Math.min(90, Math.max(30, daysBetween(since, today) + 1)) / 30 : 3), deals = s.marketing?.dealsIn(rolling(now, 90)).filter((d) => d.amount !== null) ?? [], verse = s.measure?.("verse");
  const books = s.finance?.since ? s.finance.result(r) : null;
  return { months: covered(s.marketing?.since), cashMonths: covered(s.finance?.since), signed: deals.length ? deals.reduce((a, d) => a + d.amount!, 0) : null, collected: books ? books.collectedHt : null, result: books && s.finance!.sinceExpenses ? books.result : null, paid: verse?.since ? verse.days(r).reduce((a, d) => a + d.value, 0) : null };
}

/* ─── Ce que les phrases savent ────────────────────────────────────────── */

function around(facts: CockpitFacts, s: Sources, raw: Record<MetricKey, Raw>, speed: CockpitView["speed"]): Around {
  const { today } = facts, t = rolling(facts.now, Number(facts.window)), r = raw.encaisse.r, { marketing: m, finance: f, books: b, measure } = s, closing = m?.closing(t), deals = m?.dealsIn(t) ?? [], owed = f?.owed(today), burn = f?.burn(today) ?? null, now = new Date(facts.now).toISOString();
  const billed = new Set(f?.ledger.views.filter((v) => v.invoice.type === "facture" && v.invoice.status !== "annulee").map((v) => v.invoice.prospect_id)), verse = measure?.("verse");
  return {
    sign: speed.sign, cash: speed.cash, leads: raw.leads.value, spend: null, since: null, stop: s.spendStop, deals: deals.length, noAmount: deals.filter((d) => d.amount === null).length, toBill: f ? (m?.deals.filter((d) => !billed.has(d.id)).length ?? 0) : 0, signedEver: m?.deals.length ?? 0,
    payments: f?.collected(r).count ?? 0, pending: closing?.pending ?? 0, absent: closing?.noShow ?? 0, upcoming: m?.appointments.filter((a) => a.starts_at >= now && a.status !== "annule" && a.result !== "annule" && a.result !== "reporte" && a.result !== "present" && a.result !== "absent").length ?? 0,
    due: owed?.due ?? 0, late: owed?.late ?? 0, result: f && f.sinceExpenses ? f.result(r).result : null,
    burn: burn?.month ?? null, held: s.till?.on(today) ?? null, liquid: b ? liquid(b, today) : null, monthly: facts.settings.prefs.monthly_spend, debts: b ? wealth(b, today, []).debts : 0, ...(b ? (({ added, owed }) => ({ added, owed }))(gain(b, r)) : { added: [], owed: [] }), transfers: verse?.days(r).filter((d) => d.value > 0).length ?? 0, subscribers: null, accounts: 0, lastSeen: null,
    ...(s.bank ? { bank: { waiting: s.bank.summary.waiting.amount, count: s.bank.summary.waiting.count, error: !!s.bank.summary.error } } : {}),
  };
}
/** Ce qui dépend du relevé lui-même : combien de comptes, jusqu'à quand. */
function seen(key: MetricKey, s: Sources, raw: Record<MetricKey, Raw>): Partial<Around> {
  if (key === "ig_vues" || key === "ig_abonnes") { const x = s.measure?.(key); return { accounts: x?.accounts ?? 0, lastSeen: x?.last ?? null, subscribers: raw.ig_abonnes.value !== null && raw.ig_abonnes.before !== null ? raw.ig_abonnes.value - raw.ig_abonnes.before : null }; }
  if (key !== "pub_depense" && key !== "cout_lead") return {};
  const { r } = raw[key], x = s.adCost(r); return { lastSeen: s.spendLast, spend: x?.spent ?? null, leads: x ? x.leads : raw.leads.value, since: x && x.from > r.from ? x.from : null };
}

function sourceOf(key: MetricKey, facts: CockpitFacts, s: Sources): Metric["source"] {
  const href = HREF[key], live = (label: string, ok: boolean) => ({ label, href, at: ok ? facts.now : null });
  switch (key) {
    case "leads": case "taux_rdv": case "taux_presence": case "taux_closing": case "signe": return live("Marketing", !!s.marketing);
    case "encaisse": case "retard": case "marge": return live("Finance", !!s.finance);
    case "pub_depense": case "cout_lead": { const typed = s.measure?.("pub_depense"); return s.spendFrom === "mesure" && typed ? { label: MEASURE_SOURCES[typed.source!], href, at: typed.at } : { label: "Publicité", href, at: s.spendLast }; }
    case "treso": case "epargne": case "liberte": case "fortune": { const list = facts.personal.ok ? facts.personal.data.accounts.filter((a) => (a.kind === "pro") === (key === "treso") && !s.till?.replaced.has(a.id)).flatMap((a) => s.books!.last(a, facts.today)?.updated_at ?? []) : [], linked = key === "treso" && s.till?.read ? s.bank!.summary : null, typed = list.length > 0; if (linked?.readAt) list.push(linked.readAt); return { label: linked ? `${BANK_PROVIDERS[linked.provider]}${typed ? ", tes soldes" : ""} et Finance` : key === "treso" ? "Tes soldes et Finance" : "Tes soldes", href, at: list.sort().at(-1) ?? null }; }
    default: { const x = s.measure?.(key as MeasureKey); return { label: x?.source ? MEASURE_SOURCES[x.source] : "Pas encore relié", href, at: x?.at ?? null }; }
  }
}

/* ─── La phrase du jour ────────────────────────────────────────────────── */

interface Today {
  score: Score; pillars: Record<Pillar, Score>; weak: WeakLink | null; checkin: CockpitView["day"]["checkin"]; recovery: number | null; marketing: boolean;
  /** Rendez-vous d'aujourd'hui encore à venir, et ceux déjà passés. */
  appointments: number; done?: number;
  /** Santé et argent se lisent. */ personal: boolean;
  /** Ce qui manque à l'argent, et combien de nuits sont notées cette semaine : le geste proposé est le bon, pas un geste déjà fait. */
  gaps?: { fortune: Gap | null; liberte: Gap | null }; nights?: number;
  /** Santé plus notée : depuis ce jour (elle garde sa dernière note), ou depuis si longtemps qu'elle n'en a plus. */
  old?: string | null; silent?: boolean;
}
/** Elle part du corps et de l'agenda du jour, puis du pilier qui tient ou qui tire les autres. */
export function dayLine(t: Today): string {
  const n = t.appointments, still = t.done ? "encore " : "", calls = `${still}${inWords(n)} rendez-vous`, today = n ? ` ${cap(calls)} aujourd'hui.` : "";
  const tired = t.recovery !== null && t.recovery < 34 ? `Petite récupération ce matin (${pc(t.recovery)})` : t.checkin.sommeil !== null && t.checkin.sommeil < 6 ? `Nuit courte (${hm(t.checkin.sommeil)})` : t.checkin.energie !== null && t.checkin.energie <= FLAT ? `Tu te sens ${lowEnergy(t.checkin.energie)} ce matin` : null;
  if (tired) return n ? `${tired} et ${calls} aujourd'hui : garde ton énergie pour ${n >= 2 ? "eux" : "lui"}, le reste peut attendre.` : t.done ? `${tired}, et tes rendez-vous du jour sont derrière toi : tu peux souffler.` : `${tired}, et aucun rendez-vous à l'agenda : bonne journée pour souffler un peu.`;
  const { sante, business, argent } = t.pillars, green = (s: Score) => s.zone === "vert", weak = t.weak ? `« ${t.weak.label} »` : null;
  if (!t.personal) return `${business.value !== null ? `L'agence est notée : ${pc(business.value)}.` : t.marketing ? "Tes chiffres d'agence sont là." : "Peu de choses se lisent pour l'instant."}${today} Ta santé et ton argent reviendront dès qu'ils se liront.`;
  if (t.score.value !== null && t.old) return `Ta santé n'est plus notée depuis le ${shortDay(t.old)}. Je garde ta dernière note (${pc(sante.value!)}), le temps que tu reprennes : dix secondes ce matin.${today}`;
  if (t.score.value !== null && t.silent) return `Ta santé n'est plus notée : sans elle, je ne peux pas te dire que tout va bien. Note ta nuit, dix secondes suffisent.${today}`;
  if (t.score.value === null) {
    const money = argent.value !== null ? null : t.gaps?.fortune === "solde" || (t.gaps?.liberte === "solde" && t.gaps.fortune !== null) ? "note le solde de tes comptes" : t.gaps?.liberte === "budget" ? "dis-moi ce que tu dépenses par mois" : t.gaps && t.gaps.fortune === null ? "ajoute ton compte courant" : "ajoute tes comptes";
    const night = sante.value !== null ? null : t.checkin.sommeil === null && t.checkin.energie === null ? (t.nights ? "note encore ta nuit" : "note ta nuit") : "note encore ta nuit demain";
    const todo = [money, night].filter((x): x is string => !!x);
    if (business.value !== null) return `L'agence est notée : ${pc(business.value)}.${today} ${cap(todo.join(" ou "))}, et je te dirai comment tout ça se tient.`;
    if (!todo.length) return `Santé et argent sont là. Il manque l'agence pour relier les deux.${today}`;
    return `${t.marketing ? "Tes premiers chiffres d'agence sont là." : "Tout est prêt, il manque les chiffres."}${today} ${cap(todo.join(", "))} : je relierai le reste au fil des jours.`;
  }
  const list = (Object.keys(PILLARS) as Pillar[]).filter((p) => t.pillars[p].value !== null), low = list.reduce((a, p) => (t.pillars[p].value! < t.pillars[a].value! ? p : a));
  if (green(t.pillars[low]) && !green(t.score)) return `${cap(join(list.map((p) => MINE[p])))} : au vert. Dans l'agence, regarde ${weak ?? "ce qui bloque"} avant tout.${today}`;
  if (green(t.pillars[low])) return `${list.length === 3 ? "Tout est au vert : ta santé, ton agence et ton argent." : `${cap(join(list.map((p) => MINE[p])))} : au vert.`}${today}`;
  if (low === "sante") return green(business) ? `L'agence va bien. Toi, un peu moins : ta santé est à ${pc(sante.value!)}. Commence par là.${today}` : `Ta santé est à ${pc(sante.value!)}, le plus bas de tes piliers. Commence par là.${today}`;
  if (low === "argent") return green(business) ? `L'agence va bien, mais l'argent n'arrive pas encore assez jusqu'à toi (${pc(argent.value!)}).${today}` : weak ? `Ton argent perso est à ${pc(argent.value!)}, et la source est plus haut : regarde ${weak} dans l'agence.${today}` : `${green(sante) ? "Tu es en forme, mais" : "Aujourd'hui,"} ton argent perso est à ${pc(argent.value!)}. C'est lui qui retient ta note.${today}`;
  return `${green(sante) ? "Tu es en forme, c'est l'agence qui freine" : "C'est l'agence qui freine"} (${pc(business.value!)}).${weak ? ` À regarder d'abord : ${weak}.` : ""}${today}`;
}
const MINE: Record<Pillar, string> = { sante: "ta santé", business: "ton agence", argent: "ton argent" };

/* ─── D'où viennent les chiffres ───────────────────────────────────────── */

function sourcesOf(facts: CockpitFacts, s: Sources): SourceState[] {
  const { today } = facts, { marketing: m, finance: f, books: b } = s, down = (p: CockpitFacts["marketing"] | CockpitFacts["finance"] | CockpitFacts["personal"]) => (p.ok ? "" : p.message.trim() || "Lecture impossible pour le moment.");
  const age = (day: string) => daysBetween(day, today), when = (day: string) => (age(day) <= 0 ? "aujourd'hui" : age(day) === 1 ? "hier" : `le ${shortDay(day)}`), personal = (key: SourceState["key"], label: string, href: string): SourceState => ({ key, label, state: "panne", detail: down(facts.personal), at: null, href });
  const measured = (key: SourceState["key"], label: string, keys: readonly MeasureKey[], limit: number, none: string): SourceState => {
    const href = "/cockpit/connexions"; if (!s.measure) return personal(key, label, href);
    const all = keys.map((k) => s.measure!(k)).filter((x) => x.last), last = all.map((x) => x.last!).sort().at(-1), at = all.map((x) => x.at!).sort().at(-1) ?? null, link = key === "sante" && facts.personal.ok ? facts.personal.data.connections.find((c) => c.provider !== "meta" && c.last_error) : undefined;
    if (!last) return { key, label, state: "absent", detail: none, at: null, href };
    const n = Math.max(...all.map((x) => x.accounts)), old = age(last) > limit;
    return { key, label, state: old ? "ancien" : "ok", detail: `${old ? "Rien reçu depuis" : "Dernier relevé"} ${when(last)}${key !== "sante" && n >= 2 ? `, ${n}\u00a0comptes` : ""}.${link && old ? ` ${link.last_error}` : ""}`, at, href };
  };
  const pub = (): SourceState => {
    const base = { key: "pub" as const, label: "Publicité", href: "/cockpit/connexions" };
    if (!s.spendLast) return !s.measure ? personal("pub", base.label, base.href) : { ...base, state: "absent", detail: "Pas encore reliée. Claude peut l'envoyer, ou toi à la main.", at: null };
    const old = age(s.spendLast) > 7;
    return { ...base, state: old ? "ancien" : "ok", detail: `${old ? "Pas de dépense relevée depuis" : "Dernière dépense relevée"} ${when(s.spendLast)}.`, at: s.spendFrom === "mesure" ? s.measure!("pub_depense").at : s.spendLast };
  };
  const money = (): SourceState => {
    const base = { key: "argent" as const, label: "Argent perso", href: "/cockpit/argent" }; if (!b) return personal("argent", base.label, base.href);
    const open = b.accounts.filter((a) => (!a.closed_on || a.closed_on > today) && !s.till?.replaced.has(a.id)), known = open.flatMap((a) => b.last(a, today) ?? []), days = known.map((x) => x.day).sort(), at = known.map((x) => x.updated_at).sort().at(-1) ?? null;
    if (!open.length) return { ...base, state: "absent", detail: "Aucun compte pour l'instant. Deux minutes suffisent.", at: null };
    if (!known.length) return { ...base, state: "absent", detail: `${pl(open.length, "compte")}, sans solde pour l'instant.`, at: null };
    const old = age(days[0]) > 35, bare = open.length - known.length;
    return { ...base, state: old ? "ancien" : "ok", detail: `${old ? `Un solde date encore du ${shortDay(days[0])}` : `${pl(known.length, "solde")} à jour`}${bare ? `, ${whole(bare)} à saisir` : ""}.`, at };
  };
  const pieces = f?.ledger.views.filter((v) => v.invoice.type === "facture").length ?? 0;
  // La banque reliée se dit sur la ligne de Finance : l'heure du relevé, ou seulement ce qui l'empêche. Le reste n'en souffre pas.
  const withBank = (x: SourceState): SourceState => {
    if (!f || !facts.finance.ok) return x;
    const b = facts.finance.data.bank_down ? { ok: false, detail: "Le compte relié ne se lit pas pour le moment. Factures et dépenses, elles, sont là." } : s.bank ? bankSource(s.bank, today) : null;
    return b ? { ...x, state: b.ok ? "ok" : "ancien", detail: b.ok ? `${x.detail} ${b.detail}` : b.detail, href: b.ok ? x.href : TRANSFERS_HREF } : x;
  };
  // Whop en panne se dit aussi là, sans couvrir une banque déjà en panne.
  const withWhop = (x: SourceState): SourceState => { const error = facts.finance.ok ? facts.finance.data.whop?.error : null; return error && x.state === "ok" ? { ...x, state: "ancien", detail: error, href: WHOP_HREF } : x; };
  const list: SourceState[] = [
    { key: "marketing", label: "Marketing", href: "/marketing/accueil", at: m ? facts.now : null, state: !m ? "panne" : m.since ? "ok" : "absent", detail: !m ? down(facts.marketing) : m.since ? `${pl(m.prospects.length, "prospect")} et ${some(m.appointments.length, "rendez-vous", "rendez-vous")}, lus en direct.` : "Pas encore de prospect." },
    withWhop(withBank({ key: "finance", label: "Finance", href: "/finance", at: f ? facts.now : null, state: !f ? "panne" : f.since || f.sinceExpenses ? "ok" : "absent", detail: !f ? down(facts.finance) : f.since || f.sinceExpenses ? `${cap(some(pieces, "facture", "factures", true))} et ${some(facts.finance.ok ? facts.finance.data.expenses.length : 0, "dépense", "dépenses", true)}, lues en direct.` : "Pas encore de facture ni de dépense." })),
    measured("instagram", "Instagram", ["ig_vues", "ig_abonnes", "ig_visites"], 7, "Pas encore relié. Claude peut l'envoyer, ou toi à la main."), pub(),
    measured("sante", "Santé", ["sommeil", "recuperation", "vfc", "fc_repos", "activite", "pas", "energie"], 3, "Rien de noté pour l'instant. Ton point du matin suffit pour commencer."), money(),
  ];
  return list.map((x) => ({ ...x, detail: stops(x.detail) }));
}
