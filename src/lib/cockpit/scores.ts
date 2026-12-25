/** Les notes d'ensemble, et le maillon qui freine la chaîne. */
import { cents } from "@/lib/data/money";
import { METRICS, STAGE_WEIGHT } from "./catalogue";
import { twoDigits, zoneOf } from "./grade";
import type { Said } from "./sentences";
import { PILLARS, STAGES, type Metric, type MetricKey, type Pillar, type Score, type StageKey, type WeakLink } from "./types";
import { eur, inWords, join, pc, pl, whole } from "./words";

type Metrics = Record<MetricKey, Metric>;
/** Chiffres qui peuvent compter dans un pilier : la VFC et le cœur au repos remplacent la récupération, jamais en plus. */
export function eligible(metrics: Metrics, pillar: Pillar): Metric[] {
  const heart = [metrics.vfc, metrics.fc_repos].some((m) => m.pct !== null && m.counted);
  return Object.values(metrics).filter((m) => m.pillar === pillar && m.counted && !(m.key === "recuperation" && m.value === null && heart) && !((m.key === "vfc" || m.key === "fc_repos") && !heart));
}
const mean = (list: readonly { pct: number; weight: number }[]): number => list.reduce((a, x) => a + x.pct * x.weight, 0) / list.reduce((a, x) => a + x.weight, 0);
const judged = (list: readonly Metric[]) => list.filter((m) => m.pct !== null).map((m) => ({ m, pct: m.pct!, weight: METRICS[m.key].weight }));
const BUSINESS = Object.keys(STAGE_WEIGHT) as Exclude<StageKey, "toi">[];
export const MIN_BUSINESS = { metrics: 3, stages: 2 } as const;

function pillarScore(metrics: Metrics, pillar: Pillar, weak: WeakLink | null, broken: boolean): Score {
  const all = eligible(metrics, pillar), known = judged(all), base = { known: known.length, total: all.length };
  if (pillar === "business") {
    const stages = BUSINESS.flatMap((stage) => { const l = known.filter((x) => x.m.stage === stage); return l.length ? [{ stage, pct: mean(l), weight: STAGE_WEIGHT[stage] }] : []; });
    if (known.length < MIN_BUSINESS.metrics || stages.length < MIN_BUSINESS.stages) {
      return { ...base, value: null, zone: null, says: broken ? "Une partie de l'agence ne se lit pas pour le moment. La note reviendra avec elle." : known.length === 0 ? "Pas encore de quoi noter l'agence. Encore une période de chiffres, ou un premier objectif, et c'est parti." : known.length >= MIN_BUSINESS.metrics ? `Je ne peux juger que « ${STAGES[stages[0].stage]} » pour l'instant. Il me faut une deuxième étape pour noter l'agence.` : `${known.length >= 2 ? `${known.length} chiffres jugés` : "Un seul chiffre jugé"} pour l'instant. Il m'en faut trois, dans deux étapes, pour noter l'agence.` };
    }
    const value = Math.round(mean(stages)), high = [...stages].sort((a, b) => b.pct - a.pct)[0], low = [...stages].sort((a, b) => a.pct - b.pct)[0], z = zoneOf(value), checked = known.some((x) => (LINKS as readonly MetricKey[]).includes(x.m.key));
    // Le maillon nommé ici est celui que montre l'écran, jamais un autre.
    const brake = weak ? `${weak.label.toLowerCase()}, à ${pc(weak.pct)}` : "", strong = weak && Math.round(high.pct) >= 67 && high.stage !== metrics[weak.key].stage;
    const says = !weak ? (checked ? `Rien ne coince dans la chaîne. ${z === "vert" ? "Continue comme ça." : "Ce sont les montants qui restent à faire monter."}` : `« ${STAGES[low.stage]} » est l'étape la plus basse (${pc(low.pct)}).`)
      : strong ? `« ${STAGES[high.stage]} » va bien. Ce qui freine : ${brake}.` : `Ce qui freine le plus : ${brake}.`;
    return { ...base, value, zone: z, says };
  }
  if (!known.length) return { ...base, value: null, zone: null, says: pillar === "sante" ? "Note deux nuits et ta santé entre dans la chaîne." : "Ajoute tes comptes et l'argent que tu gardes entre dans la chaîne." };
  const value = Math.round(mean(known)), low = [...known].sort((a, b) => a.pct - b.pct)[0], zone = zoneOf(value);
  const name = low.m.label.toLowerCase();
  const says = known.length === 1 ? `Un seul chiffre pour l'instant : ${name}, à ${pc(low.pct)}.`
    : low.pct >= 67 ? (pillar === "sante" ? "Tout suit : le corps porte l'agence." : "L'agence arrive bien jusqu'à toi.")
    : zone === "vert" ? `L'ensemble tient. Le point à surveiller : ${name} (${pc(low.pct)}).` : `Ce qui tire vers le bas : ${name} (${pc(low.pct)}).`;
  return { ...base, value, zone, says };
}

/** `broken` : Marketing ou Finance ne se lit pas aujourd'hui. */
export function scores(metrics: Metrics, weak: WeakLink | null, broken: boolean): { score: Score; pillars: Record<Pillar, Score> } {
  const pillars = Object.fromEntries((Object.keys(PILLARS) as Pillar[]).map((p) => [p, pillarScore(metrics, p, weak, broken)])) as Record<Pillar, Score>;
  const list = (Object.keys(PILLARS) as Pillar[]).flatMap((p) => (pillars[p].value === null ? [] : [{ p, v: pillars[p].value! }])), known = Object.values(pillars).reduce((a, s) => a + s.known, 0), total = Object.values(pillars).reduce((a, s) => a + s.total, 0);
  if (list.length < 2) {
    const wait = (Object.keys(PILLARS) as Pillar[]).filter((p) => pillars[p].value === null).map((p) => PILLARS[p]);
    return { pillars, score: { value: null, zone: null, known, total, says: list.length ? `${PILLARS[list[0].p]} est noté. Il me faut un deuxième pilier pour te donner ta note d'ensemble : ${wait.join(" ou ")}.` : "Il me faut deux piliers sur trois pour te donner une note d'ensemble." } };
  }
  const low = [...list].sort((a, b) => a.v - b.v)[0], value = Math.round((list.reduce((a, x) => a + x.v, 0) / list.length + low.v) / 2), zone = zoneOf(value);
  const missing = list.length === 2 ? ` Il manque encore ${PILLARS[(Object.keys(PILLARS) as Pillar[]).find((p) => pillars[p].value === null)!]}.` : "";
  const says = low.v >= 67 ? `Tes ${inWords(list.length)} piliers sont au vert.${missing}` : list.every((x) => x.v === low.v) ? `Tes piliers sont au même niveau.${missing}` : `Le plus bas de tes piliers tire la note vers lui : ${PILLARS[low.p]}, ${pc(low.v)}.${missing}`;
  return { pillars, score: { value, zone, known, total, says } };
}

/* ─── Le maillon faible ────────────────────────────────────────────────── */

/** De l'amont vers l'aval : à égalité, le premier passe devant, parce que tout le reste en dépend. */
export const LINKS = ["leads", "cout_lead", "taux_rdv", "taux_presence", "taux_closing", "retard", "marge"] as const satisfies readonly MetricKey[];
type LinkKey = (typeof LINKS)[number];
export const ACT: Record<LinkKey, string> = { leads: "/marketing/acquisition", cout_lead: "/marketing/acquisition", taux_rdv: "/marketing/crm", taux_presence: "/marketing/calendrier", taux_closing: "/marketing/kpi?onglet=closing", retard: "/finance/factures?etat=en_retard", marge: "/finance/depenses" };

/** Les 90 derniers jours : ce qu'un mois rapporte aujourd'hui, à chaque étape. */
export interface Pace {
  /** Mois couverts par les ventes, et par les encaissements (3, ou moins si la source vient de commencer). */
  months: number; cashMonths: number;
  signed: number | null; collected: number | null; result: number | null; paid: number | null;
}
/** Au-delà, l'estimation ne veut plus rien dire. */
export const MAX_LIFT = 3;

export function weakest(metrics: Metrics, said: Record<MetricKey, Said>, pace: Pace, late: number): WeakLink | null {
  const list = LINKS.map((k) => metrics[k]).filter((m) => m.counted && m.pct !== null && m.pct < 67);
  if (!list.length) return null;
  const m = list.reduce((low, x) => (x.pct! < low.pct! ? x : low)), key = m.key as LinkKey;
  return { key, label: m.label, pct: m.pct!, says: BRAKE[key](m, said[key]), lever: lever(key, m, said[key], pace, late), href: ACT[key] };
}

const per = (n: number | null, months: number) => (n === null ? null : n / months);
function lever(key: LinkKey, m: Metric, d: Said, pace: Pace, late: number): WeakLink["lever"] {
  const from = m.value!, to = d.ref; if (to === null) return null;
  if (key === "retard") return late > 0 ? { from, to, signed: null, cash: late, you: null, says: `${eur(late)} TTC à encaisser tout de suite, sans signer une vente de plus.` } : null;
  const up = key === "cout_lead" ? from / to : to / from;
  if (!Number.isFinite(up) || up <= 1 || up > MAX_LIFT) return null;
  // Ta part de ce qui est encaissé : la marge, puis ce que tu te verses du résultat (jamais plus que ce que l'agence a gagné).
  const share = pace.collected && pace.collected > 0 && pace.result && pace.result > 0 && pace.paid !== null ? Math.min(pace.paid, pace.result) / pace.collected : null;
  const tidy = (n: number | null) => (n === null ? null : twoDigits(cents(n) / 100));
  if (key === "marge") {
    const monthly = per(pace.collected, pace.cashMonths); if (!monthly || monthly <= 0) return null;
    const cash = (monthly * (to - from)) / 100, you = pace.result && pace.result > 0 && pace.paid !== null ? cash * Math.min(1, pace.paid / pace.result) : null;
    return { from, to, signed: null, cash: tidy(cash), you: tidy(you), says: `Garder ${pc(to)} de ce qui entre laisserait environ ${eur(tidy(cash)!)} de plus par mois à l'agence, sur tes chiffres.` };
  }
  const monthly = per(pace.signed, pace.months); if (!monthly || monthly <= 0) return null;
  const signed = monthly * (up - 1), cash = pace.collected === null ? null : signed * Math.min(1, Math.max(0, pace.collected) / pace.signed!), you = cash === null || share === null ? null : cash * share;
  const s = tidy(signed)!, c = tidy(cash), y = tidy(you), back = d.basis === "objectif" ? "Atteindre ton objectif" : "Revenir à ton niveau habituel";
  const tail = [c ? `environ ${eur(c)} encaissés` : "", y ? `${eur(y)} pour toi` : ""].filter(Boolean);
  return { from, to, signed: s, cash: c, you: y, says: `${back} (${GOAL[key](to)}), c'est environ ${eur(s)} signés de plus par mois sur tes chiffres${tail.length ? `, dont ${join(tail)}` : ""}.` };
}
const GOAL: Record<Exclude<LinkKey, "retard" | "marge">, (n: number) => string> = { leads: (n) => pl(n, "lead"), cout_lead: (n) => `${eur(n)} le lead`, taux_rdv: pc, taux_presence: pc, taux_closing: pc };

/** Pourquoi ce maillon-là, et ce qu'il retient derrière lui. */
const BRAKE: Record<LinkKey, (m: Metric, d: Said) => string> = {
  leads: (m, d) => `${m.value ? `${pl(m.value, "lead")} au lieu de ${whole(d.ref!)}` : "Aucun lead sur la période"} : c'est le premier maillon, tout ce qui suit en dépend.`,
  cout_lead: (m, d) => `${eur(m.value!)} le lead au lieu de ${eur(d.ref!)} : ta pub coûte plus cher pour remplir le même agenda.`,
  taux_rdv: (m) => `Des leads arrivent, mais ${m.counts && m.counts.n ? `${whole(m.counts.of - m.counts.n)} sur ${whole(m.counts.of)} n'ont pas pris rendez-vous` : "aucun n'a pris rendez-vous"}. La chaîne se coupe là.`,
  taux_presence: (m) => `Les rendez-vous sont pris, mais ${m.counts!.of - m.counts!.n >= 2 ? `${whole(m.counts!.of - m.counts!.n)} personnes ne sont pas venues` : "une personne n'est pas venue"}. Autant d'appels qui n'ont pas eu lieu.`,
  taux_closing: (m) => `Tu as les appels, ${m.counts && m.counts.n ? `mais ${pl(m.counts.n, "vente")} seulement sur ${whole(m.counts.of)}` : "pas encore les signatures"}. C'est l'offre ou l'appel qu'il faut regarder.`,
  retard: (m, d) => `Le travail est fait et vendu : ${eur(d.around.late)} attendent encore chez tes clients.`,
  marge: (m, d) => (m.value! < 0 ? "L'agence dépense plus qu'elle n'encaisse : rien ne peut arriver jusqu'à toi." : `L'argent entre, mais il n'en reste que ${pc(m.value!)}${d.ref !== null ? ` au lieu de ${pc(d.ref)}` : ""} une fois les dépenses payées.`),
};
