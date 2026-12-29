/**
 * IconFlow Cockpit par le jeton : lire la vue, noter des mesures et des soldes, écrire la lecture du jour. Partagé par l'API
 * REST (ressources « cockpit… ») et par les outils MCP cockpit_*. Le cockpit est celui que voit le compte du jeton.
 *
 * Santé et argent personnel ne sortent que si le réglage « Claude peut lire ma santé et mon argent » est allumé. Éteint, ces
 * faits sont retirés AVANT le calcul : aucune phrase, aucun score, aucun levier ne peut les laisser deviner. Écrire reste
 * possible, et la réponse ne dit alors rien de ce qui est déjà noté.
 */
import { z } from "zod";
import { METRICS } from "@/lib/cockpit/catalogue";
import { buildCockpit } from "@/lib/cockpit/engine";
import { OLD_BASE, cockpitMessage, isOldBase } from "@/lib/cockpit/errors";
import { fold, recordBalances, recordMeasures } from "@/lib/cockpit/operations";
import type { CockpitStore } from "@/lib/cockpit/store";
import { DEFAULT_COCKPIT_PREFS, MEASURES, PILLARS, STAGES, WINDOWS, type CockpitFacts, type Metric, type MetricKey, type MeasureKey, type Score, type WindowKey } from "@/lib/cockpit/types";
import { dayOf } from "@/lib/finance/calc";
import { cleanText } from "@/lib/marketing/payments";
import { ApiError, badRequest } from "./errors";

/** Accès au Cockpit du compte du jeton. */
export interface CockpitPort { store: CockpitStore; facts: (window?: WindowKey) => Promise<CockpitFacts> }

export const WHERE_TO_ALLOW = "Ta santé et ton argent personnel ne sont pas lus : allume « Claude peut lire ma santé et mon argent » dans Cockpit › Connexions.";
const portOf = (port: CockpitPort | undefined): CockpitPort => { if (!port) throw new ApiError(503, "indisponible", "Le Cockpit n'est pas disponible sur ce serveur."); return port; };
/** Une erreur du Cockpit → statut et phrase. Le texte de la base ne sort jamais. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (e) {
    if (e instanceof ApiError) throw e;
    const code = String((e as { code?: unknown })?.code ?? "");
    if (code === "STORE") throw badRequest(cockpitMessage(e));
    throw isOldBase(code) ? new ApiError(503, "indisponible", OLD_BASE) : new ApiError(500, "erreur_interne", cockpitMessage(e));
  }
}

/* ─── Lire ─────────────────────────────────────────────────────────────── */

/** Les faits sans la santé ni l'argent personnel : il reste l'agence, et le compte de l'agence (sa trésorerie). */
export function publicFacts(f: CockpitFacts): CockpitFacts {
  const p = f.personal, pro = new Set(p.ok ? p.data.accounts.filter((a) => a.kind === "pro").map((a) => a.id) : []);
  return {
    ...f,
    personal: p.ok ? { ok: true, data: { measures: p.data.measures.filter((m) => MEASURES[m.key].scope === "agence"), accounts: p.data.accounts.filter((a) => pro.has(a.id)), balances: p.data.balances.filter((b) => pro.has(b.account_id)), read: null, connections: [] } } : p,
    settings: {
      targets: Object.fromEntries(Object.entries(f.settings.targets).filter(([k]) => METRICS[k as MetricKey].pillar === "business")),
      prefs: { ...structuredClone(DEFAULT_COCKPIT_PREFS), off: f.settings.prefs.off.filter((k) => METRICS[k].pillar === "business"), accounts_off: f.settings.prefs.accounts_off },
    },
  };
}
const scoreOut = (s: Score) => ({ pourcentage: s.value, couleur: s.zone, calcule_sur: `${s.known} chiffres sur ${s.total}`, dit: s.says });
const metricOut = (m: Metric) => ({
  cle: m.key, nom: m.label, pilier: PILLARS[m.pillar], etape: m.stage ? STAGES[m.stage] : null, valeur: m.value, unite: m.unit, pourcentage: m.pct, couleur: m.zone, dit: m.says, detail: m.detail,
  sur: m.counts ? `${m.counts.n} sur ${m.counts.of}` : null, periode_precedente: m.before, d_habitude: m.usual, objectif: m.target, compare_a: m.basis, compte_dans_le_score: m.counted, regle: m.rule,
  courbe: m.history.map((p) => p.value), manque: m.missing?.text ?? null, source: { nom: m.source.label, le: m.source.at },
});

export async function cockpitView(port: CockpitPort | undefined, window?: WindowKey) {
  return guarded(async () => {
    const facts = await portOf(port).facts(window), open = facts.settings.prefs.claude_private, v = buildCockpit(open ? facts : publicFacts(facts)), metrics = Object.values(v.metrics);
    const weak = v.weak && (open || METRICS[v.weak.key].pillar === "business") ? v.weak : null;
    return {
      jour: v.today, fenetre: { jours: Number(v.window), choix: Object.keys(WINDOWS).map(Number) },
      ...(open ? { score: scoreOut(v.score), phrase_du_jour: v.says } : {}),
      piliers: open ? { sante: scoreOut(v.pillars.sante), business: scoreOut(v.pillars.business), argent: scoreOut(v.pillars.argent) } : { business: scoreOut(v.pillars.business) },
      maillon_faible: weak && { cle: weak.key, nom: weak.label, pourcentage: weak.pct, dit: weak.says, levier: weak.lever && { signe_ht: weak.lever.signed, encaisse_ht: weak.lever.cash, ...(open ? { pour_toi: weak.lever.you } : {}), dit: weak.lever.says } },
      chaine: v.chain, passages: v.passages.map((p) => ({ de: p.from, a: p.to, nombre: p.n, sur: p.of, taux: p.rate })), delais_jours: { signature: v.speed.sign, encaissement: v.speed.cash, dit: v.speed.says },
      chiffres: metrics.filter((m) => open || m.pillar === "business").map(metricOut),
      ...(open ? {
        fortune: { nette: v.wealth.net, disponible: v.wealth.liquid, dettes: v.wealth.debts, au: v.wealth.asOf, par_type: v.wealth.byKind.map((k) => ({ type: k.label, montant: k.amount })), comptes: v.wealth.accounts.map((a) => ({ nom: a.account.name, type: a.account.kind, solde: a.amount, le: a.day, ...(a.replaced ? { remplace_par_le_compte_relie: true } : {}) })) },
        sante_et_business: { dit: v.links.says, liens: v.links.found.map((l) => ({ sante: MEASURES[l.health].label, resultat: l.outcome, semaines: l.weeks, solide: l.solid, dit: l.says })) },
        point_du_matin: v.day.checkin, lecture_du_jour: v.read && { jour: v.read.day, texte: v.read.body, auteur: v.read.source },
      } : {}),
      // Même règle que la trésorerie : c'est le compte de l'agence. Ni payeur ni libellé ici.
      ...(v.bank ? { compte_relie: { nom: v.bank.label, solde: v.bank.balance?.amount ?? null, le: v.bank.balance?.day ?? null, releve: v.bank.readAt, autres_devises: v.bank.others.map((o) => ({ devise: o.currency, solde: o.amount })), sans_facture: { virements: v.bank.waiting.count, montant: v.bank.waiting.amount }, repris_par_la_banque: v.bank.taken, erreur: v.bank.error, dit: v.bank.says } } : {}),
      // Whop : des totaux, ni client ni produit.
      ...(v.whop ? { whop: { ce_mois: v.whop.readAt ? { paiements: v.whop.month.count, paye: v.whop.month.amount, frais: v.whop.month.unknown ? null : v.whop.month.fee, reste: v.whop.month.unknown ? null : v.whop.month.net, autres_devises: v.whop.month.others.map((o) => ({ devise: o.currency, paye: o.amount, frais: o.fee })) } : null, sans_facture: { paiements: v.whop.waiting.count, montant: v.whop.waiting.amount }, rembourses_a_corriger: v.whop.taken + v.whop.changed, contestes: v.whop.dispute, releve: v.whop.readAt, erreur: v.whop.error, dit: v.whop.says } } : {}),
      rendez_vous_aujourdhui: v.day.appointments,
      sources: v.sources.filter((s) => open || (s.key !== "sante" && s.key !== "argent")).map((s) => ({ nom: s.label, etat: s.state, detail: s.detail, le: s.at })),
      prive: open ? { sante: true, argent: true } : { sante: false, argent: false, message: facts.personal.ok ? WHERE_TO_ALLOW : facts.personal.message },
    };
  });
}

/* ─── Écrire ───────────────────────────────────────────────────────────── */

const day = z.iso.date();
const amount = z.union([z.number(), z.string().max(40)]);
export const MEASURES_MAX = 500;
export const measuresBody = z.strictObject({
  mesures: z.array(z.strictObject({ cle: z.enum(Object.keys(MEASURES) as [MeasureKey, ...MeasureKey[]]), valeur: amount, jour: day.optional(), compte: z.string().max(200).nullish() })).min(1).max(MEASURES_MAX),
});
export const balancesBody = z.strictObject({ jour: day.optional(), soldes: z.array(z.strictObject({ compte: z.string().min(1).max(200), montant: amount })).min(1).max(100) });
export const READ_MAX = 1200;
export const readBody = z.strictObject({ texte: z.string().max(4000).transform((s) => cleanText(s, true)).refine((s) => s.length > 0, "ne peut pas être vide.").refine((s) => s.length <= READ_MAX, `fait ${READ_MAX} caractères au plus.`) });

const canRead = async (store: CockpitStore) => (await store.settings()).prefs.claude_private;
const KEPT = "Ce que tu as saisi toi-même n'est jamais remplacé.";
const s = (n: number) => (n > 1 ? "s" : "");

export async function cockpitRecord(port: CockpitPort | undefined, body: z.output<typeof measuresBody>, now: Date) {
  return guarded(async () => {
    const { store } = portOf(port), r = await recordMeasures(store, body.mesures.map((m) => ({ key: m.cle, value: m.valeur, day: m.jour, account: m.compte })), "claude", { today: dayOf(now) }), open = await canRead(store);
    // Sans le droit de lire, dire « déjà saisi ce jour-là » serait déjà une lecture : on ne le dit que pour l'agence.
    const kept = r.kept.filter((k) => open || MEASURES[k.key].scope === "agence").map((k) => ({ cle: k.key, jour: k.day, ...(k.account ? { compte: k.account } : {}) }));
    return { recues: body.mesures.length, ...(kept.length ? { deja_saisies_par_toi: kept } : {}), message: `${body.mesures.length} mesure${s(body.mesures.length)} reçue${s(body.mesures.length)}. ${KEPT}` };
  });
}
export async function cockpitBalances(port: CockpitPort | undefined, body: z.output<typeof balancesBody>, now: Date) {
  return guarded(async () => {
    const { store } = portOf(port), open = await canRead(store), names = body.soldes.map((x) => fold(x.compte));
    if (new Set(names).size !== names.length) throw badRequest("Le même compte est cité deux fois : envoie un seul solde par compte.");
    const r = await recordBalances(store, body.soldes.map((x) => ({ account: x.compte, amount: x.montant })), { day: body.jour, canList: open }, { today: dayOf(now) });
    return { recus: body.soldes.length, jour: body.jour ?? dayOf(now), ...(open && r.kept.length ? { deja_saisis_par_toi: r.kept } : {}), message: `${body.soldes.length} solde${s(body.soldes.length)} reçu${s(body.soldes.length)}. ${KEPT}` };
  });
}
export async function cockpitRead(port: CockpitPort | undefined, body: z.output<typeof readBody>, now: Date) {
  return guarded(async () => {
    const { store } = portOf(port), jour = dayOf(now);
    if (!(await store.saveRead({ day: jour, body: body.texte, source: "claude" }))) throw new ApiError(409, "conflit", "Tu as déjà écrit ta propre phrase aujourd'hui : elle reste.");
    return { jour, message: "Ta lecture du jour est en haut du Cockpit." };
  });
}
