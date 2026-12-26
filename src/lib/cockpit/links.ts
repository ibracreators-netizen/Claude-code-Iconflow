/**
 * Ce qui va ensemble : la santé d'une semaine et l'agence de la même semaine. Une observation sur tes propres semaines,
 * jamais une preuve. Corrélation de rang (Spearman) : elle ne suppose rien sur la forme du lien et une semaine folle n'y pèse
 * pas plus qu'une autre. Deux choses qui montent ensemble au fil des mois (l'agence grandit, le sommeil s'améliore) ne sont pas
 * liées pour autant : la part du temps qui passe est retirée avant de conclure. Et rien ne s'affiche que le hasard expliquerait.
 */
import type { Range } from "@/lib/finance/calc";
import { cents } from "@/lib/data/money";
import { median, round } from "./grade";
import type { MarketingSource, Series } from "./sources";
import { fullWeeks, instants } from "./time";
import type { HealthLink, MeasureKey } from "./types";
import { eur, hm, inWords, one, pc, whole } from "./words";

export const LINK_WEEKS = { needed: 8, max: 26, days: 3 } as const;

/** Rangs, les ex æquo au rang moyen. */
export function ranks(list: readonly number[]): number[] {
  const order = list.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v), out = new Array<number>(list.length);
  for (let a = 0; a < order.length; ) { let b = a; while (b + 1 < order.length && order[b + 1].v === order[a].v) b++; for (let k = a; k <= b; k++) out[order[k].i] = (a + b) / 2 + 1; a = b + 1; }
  return out;
}
/** Corrélation de rang, de -1 à 1. null si l'une des deux listes ne bouge pas. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const a = ranks(x), b = ranks(y), n = a.length, m = (n + 1) / 2;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - m) * (b[i] - m); aa += (a[i] - m) ** 2; bb += (b[i] - m) ** 2; }
  return n > 2 && aa > 0 && bb > 0 ? Math.min(1, Math.max(-1, ab / Math.sqrt(aa * bb))) : null;
}
/** La même, une fois retiré ce que le temps qui passe explique (corrélation partielle, `x` et `y` dans l'ordre des semaines). */
export function steady(x: readonly number[], y: readonly number[]): number | null {
  const t = x.map((_, i) => i), xy = spearman(x, y), xt = spearman(x, t), yt = spearman(y, t); if (xy === null || xt === null || yt === null) return null;
  const rest = Math.sqrt((1 - xt * xt) * (1 - yt * yt));
  return rest < 1e-9 ? 0 : Math.min(1, Math.max(-1, (xy - xt * yt) / rest));
}
/** Chances d'obtenir au moins une telle corrélation par hasard (test bilatéral, loi de Student à n − 2 degrés, un de moins par variable retirée). */
export function chance(rho: number, n: number, removed = 0): number {
  const df = n - 2 - removed; if (df <= 0) return 1;
  if (Math.abs(rho) >= 1) return 0;
  // P(|T| > t) = I(df / (df + t²) ; df/2, 1/2), et df / (df + t²) vaut ici 1 − rho².
  return beta(1 - rho * rho, df / 2, 0.5);
}
/** Fonction bêta incomplète régularisée, par fraction continue. */
function beta(x: number, a: number, b: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x > (a + 1) / (a + b + 2)) return 1 - (front * fraction(1 - x, b, a)) / b;
  return (front * fraction(x, a, b)) / a;
}
function fraction(x: number, a: number, b: number): number {
  const tiny = 1e-30, fix = (n: number) => (Math.abs(n) < tiny ? tiny : n);
  let c = 1, d = 1 / fix(1 - ((a + b) * x) / (a + 1)), h = d;
  for (let m = 1; m <= 300; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / fix(1 + even * d); c = fix(1 + even / c); h *= d * c;
    d = 1 / fix(1 + odd * d); c = fix(1 + odd / c); const step = d * c; h *= step;
    if (Math.abs(step - 1) < 1e-14) break;
  }
  return h;
}
function logGamma(z: number): number {
  const g = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const x = z - 1, t = x + 7.5; let a = 0.9999999999998099; g.forEach((v, i) => { a += v / (x + i + 1); });
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

export interface Week { health: number; outcome: number }
/** Au-delà, une fois divisé par le nombre d'essais, c'est peut-être le hasard : on se tait. En dessous de `solid` : un lien net. */
export const CHANCE = { shown: 0.05, solid: 0.01 } as const;
/** Un lien entre deux séries de semaines (dans l'ordre), ou null. `tries` : nombre de liens essayés (plus on cherche, plus le hasard trouve). */
export function relate(weeks: readonly Week[], tries: number): Pick<HealthLink, "weeks" | "strength" | "solid" | "high" | "low"> & { above: number } | null {
  if (weeks.length < LINK_WEEKS.needed) return null;
  const a = weeks.map((w) => w.health), b = weeks.map((w) => w.outcome), rho = spearman(a, b), own = steady(a, b); if (rho === null || own === null || Math.abs(rho) < 0.5 || Math.sign(own) !== Math.sign(rho)) return null;
  const luck = Math.max(chance(rho, weeks.length), chance(own, weeks.length, 1)) * tries; if (luck >= CHANCE.shown) return null;
  // Moitié haute : au-dessus de la semaine du milieu. Les autres : le reste, pour que la phrase dise vrai de chaque semaine.
  const above = median(weeks.map((w) => w.health))!, top = weeks.filter((w) => w.health > above), rest = weeks.filter((w) => w.health <= above);
  if (top.length < 3 || rest.length < 3) return null;
  const avg = (l: readonly Week[], k: keyof Week) => l.reduce((a, w) => a + w[k], 0) / l.length, h = avg(top, "outcome"), l = avg(rest, "outcome");
  if (Math.max(h, l) < 1.2 * Math.min(h, l) || h === l || Math.sign(h - l) !== Math.sign(rho)) return null;
  return { weeks: weeks.length, strength: round(rho), solid: luck < CHANCE.solid, above, high: { health: round(avg(top, "health")), outcome: round(h) }, low: { health: round(avg(rest, "health")), outcome: round(l) } };
}

const WHEN: Partial<Record<MeasureKey, (n: number) => string>> = {
  sommeil: (n) => `à plus de ${hm(n)} de sommeil`, recuperation: (n) => `à plus de ${pc(n)} de récupération`, energie: (n) => `à plus de ${one(n)} d'énergie sur 5`, activite: (n) => `à plus de ${whole(n)}\u00a0minutes d'activité`, pas: (n) => `à plus de ${whole(n)}\u00a0pas par jour`,
};
const NAME: Partial<Record<MeasureKey, string>> = { sommeil: "ton sommeil", recuperation: "ta récupération", energie: "ton énergie", activite: "ton activité", pas: "la marche" };

export function healthLinks(measure: ((key: MeasureKey) => Series) | null, marketing: MarketingSource | null, today: string): { found: HealthLink[]; weeks: number; needed: number; says: string } {
  const needed = LINK_WEEKS.needed, none = { found: [] as HealthLink[], weeks: 0, needed };
  if (!measure || !marketing) return { ...none, says: !measure ? "Tes mesures de santé ne se lisent pas pour le moment. Je reprendrai la comparaison ensuite." : "Marketing ne répond pas : je reprendrai la comparaison avec tes ventes ensuite." };
  const weeks = fullWeeks(today, LINK_WEEKS.max).filter((r) => !!marketing.since && marketing.since <= r.from);
  // L'activité se dit par semaine : la moyenne des jours notés, sur sept jours.
  const average = (key: MeasureKey, r: Range) => { const l = measure(key).days(r); return l.length >= LINK_WEEKS.days ? (l.reduce((a, d) => a + d.value, 0) / l.length) * (key === "activite" ? 7 : 1) : null; };
  const pairs = (key: MeasureKey) => weeks.flatMap((r) => { const health = average(key, r); return health === null ? [] : [{ r, health }]; });
  const body = (pairs("recuperation").length ? "recuperation" : "energie") as MeasureKey, moves = (pairs("activite").length ? "activite" : "pas") as MeasureKey, keys: MeasureKey[] = ["sommeil", body, moves], ready = keys.map((key) => ({ key, rows: pairs(key) }));
  const count = Math.max(0, ...ready.map((x) => x.rows.length)), best = ready.reduce((a, x) => (x.rows.length > a.rows.length ? x : a)), outcomes = {
    rdv: (r: Range) => marketing.closing(instants(r)).held, signe: (r: Range) => marketing.dealsIn(instants(r)).reduce((a, d) => a + cents(d.amount ?? 0), 0) / 100,
  };
  const tests = ready.filter((x) => x.rows.length >= needed).flatMap(({ key, rows }) => (Object.keys(outcomes) as (keyof typeof outcomes)[]).map((outcome) => ({ key, outcome, weeks: rows.map(({ r, health }) => ({ health, outcome: outcomes[outcome](r) })) })));
  if (!tests.length) {
    const left = needed - count, what = NAME[best.key]!;
    return { ...none, weeks: count, says: !marketing.since ? "Il me faut des prospects dans Marketing et huit semaines de santé pour chercher un lien entre les deux." : count === 0 ? "Note trois jours de santé par semaine. Au bout de huit semaines, je te dirai ce qui joue sur tes ventes." : left === 1 ? `Encore une semaine de mesures et je pourrai te dire si ${what} joue sur tes ventes.` : `Encore ${inWords(left)} semaines de mesures et je pourrai te dire si ${what} joue sur tes ventes.` };
  }
  const found = tests.flatMap(({ key, outcome, weeks: w }): HealthLink[] => {
    const x = relate(w, tests.length); if (!x) return [];
    const { above, ...link } = x, value = (n: number) => (outcome === "rdv" ? one(n) : eur(Math.round(n))), what = outcome === "rdv" ? `rendez-vous tenu${link.high.outcome >= 2 ? "s" : ""} en moyenne` : "signés en moyenne";
    return [{ health: key, outcome, ...link, says: `Tes semaines ${WHEN[key]!(above)} : ${value(link.high.outcome)}${outcome === "rdv" ? "\u00a0" : " "}${what}, contre ${value(link.low.outcome)} les autres. ${link.solid ? "Un lien, pas une preuve." : "Une piste, pas une preuve."}` }];
  }).sort((a, b) => Number(b.solid) - Number(a.solid) || Math.abs(b.strength) - Math.abs(a.strength)).slice(0, 3);
  const proof = found.some((x) => x.solid) ? "Un lien, pas une preuve." : "Une piste, pas une preuve.";
  const says = found.length ? (found.length >= 2 ? `Sur ${count} semaines, ${inWords(found.length)} choses ressortent. ${proof}` : `Sur ${count} semaines, une chose ressort. ${proof}`) : `Sur ${count} semaines, rien de net entre ta santé et tes ventes. Je continue de regarder.`;
  return { found, weeks: count, needed, says };
}
