/**
 * Ce que dit chaque chiffre. Une ou deux phrases courtes : d'abord où tu en es (face à ton objectif ou à d'habitude), puis, si
 * c'est orange ou rouge, ce que ça change pour le maillon suivant. Aucun reproche, aucun conseil médical ou d'investissement,
 * aucune valeur qui ne vienne pas des faits. Chaque phrase a été écrite pour son chiffre : garde-les vivantes si tu les touches.
 */
import type { Gap, Raw } from "./metrics";
import { shortDay } from "./time";
import type { Basis, MetricKey, Zone } from "./types";
import { cap, eur, hm, inWords, join, lacking, months, one, pc, pl, s, stops, whole } from "./words";

/** Ce que les phrases savent du reste de la chaîne. */
export interface Around {
  /** Jours médians : du lead à la signature, de la signature à l'argent. */
  sign: number | null; cash: number | null;
  /** Leads et dépense sur les mêmes jours ; `since` : premier jour de dépense connu, s'il tombe en cours de période. */
  leads: number | null; spend: number | null; since: string | null;
  /** Dernier jour payé d'une pub arrêtée depuis, et les leads arrivés après lui. */
  stop: { day: string; leads: number | null } | null;
  deals: number; noAmount: number; toBill: number; signedEver: number; payments: number;
  pending: number; upcoming: number; absent: number;
  due: number; late: number; result: number | null;
  burn: number | null; held: number | null;
  liquid: number | null; monthly: number | null; debts: number;
  added: string[]; owed: string[]; transfers: number;
  subscribers: number | null; accounts: number; lastSeen: string | null;
  /** Banque reliée à Finance : ce qui est arrivé et attend encore sa facture (jamais compté dans l'encaissé). Absent : pas de banque. */
  bank?: { waiting: number; count: number; error: boolean };
}
export interface Said { x: Raw; ref: number | null; basis: Basis | null; zone: Zone | null; pct: number | null; around: Around; noted: number }

type Show = (n: number) => string;
const leadsOf = (n: number) => pl(n, "lead");
const inDays = (d: Said) => `en ${d.x.days}\u00a0jours`;
/** Moins de 5 % d'écart, ou le même chiffre une fois arrondi : c'est pareil. */
const same = (d: Said, show: Show) => d.ref !== null && d.x.value !== null && (show(d.x.value) === show(d.ref) || Math.abs(d.x.value - d.ref) < 0.05 * Math.abs(d.ref));
const goal = (d: Said, show: Show, scaled = true) => `${show(d.ref!)}${scaled && d.x.days !== 30 ? ` sur ${d.x.days}\u00a0jours` : ""}`;
/** L'écart, dit après une virgule. */
function gapTo(d: Said, show: Show, scaled = true): string {
  const v = d.x.value!, r = d.ref!;
  if (d.basis === "objectif") return v >= r ? `ton objectif de ${goal(d, show, scaled)} est tenu` : `il ${show === whole ? "en " : ""}manque ${show(r - v)} pour ton objectif de ${goal(d, show, scaled)}`;
  if (r <= 0) return "mieux que les périodes d'avant";
  if (same(d, show)) return v < r && d.zone !== "vert" ? "à peine moins que d'habitude" : "comme d'habitude";
  return v > r ? `${show(v - r)} de plus que d'habitude` : `${show(r - v)} de moins que d'habitude`;
}
/** « contre 42 % d'habitude » ou « pour un objectif de 50 % ». */
const against = (d: Said, show: Show) => (d.basis === "objectif" ? `pour un objectif de ${show(d.ref!)}` : d.ref! < 0 ? `contre ${show(-d.ref!)} de baisse d'habitude` : d.ref === 0 ? "comme les périodes d'avant" : `contre ${show(d.ref!)} d'habitude`);
/** Une fois dit en mois, l'objectif est atteint. */
const reached = (d: Said) => d.x.value! >= d.ref! || months(d.x.value!) === months(d.ref!);
const barely = (d: Said, show: Show) => d.basis === "normale" && same(d, show);
/** Sous ce niveau, « tu tiens » ne veut pas encore dire « tu choisis » : six mois pour toi, trois pour l'agence. */
const FREE = { toi: 6, agence: 3 } as const;
/** Énergie de 2 sur 5 ou moins : les mots du point du matin (1 « à plat », 2 « fatigué »), partout où l'on en parle. */
export const FLAT = 2;
export const lowEnergy = (v: number): string => (v < 1.5 ? "à plat" : "fatigué");
const names = (list: string[]) => (list.length > 2 ? `${list.length}\u00a0comptes` : join(list.map((n) => (n.trim() ? `« ${n.length > 22 ? `${n.slice(0, 21)}…` : n} »` : "un compte sans nom"))));
/** Les vues, quand un compte vient d'arriver ou se tait : la comparaison se fait sans lui, et ça se dit. */
function uneven(d: Said): string | null {
  const { silent, fresh, judged } = d.x; if (d.basis !== "normale" || judged === null || (!silent.length && !fresh.length)) return null;
  const same = { ...d, x: { ...d.x, value: judged } }, rest = `${pl(judged, "vue")}, ${gapTo(same, whole)}`;
  return silent.length ? `${cap(names(silent.map((x) => x.name)))} ${silent.length >= 2 ? "n'envoient" : "n'envoie"} plus rien depuis le ${shortDay(silent.map((x) => x.day).sort().at(-1)!)}. Sans ${silent.length >= 2 ? "eux" : "lui"} : ${rest}.` : `${pl(d.x.value!, "vue")}. Sans ${names(fresh)}, suivi${s(fresh.length)} depuis peu : ${rest}.`;
}
/** Un mois sans rien, mais le dernier argent est tout récent. */
const soon = (d: Said, what: string) => `${what} depuis le ${shortDay(d.x.lastDay!)}. C'est peut-être une question de jours : j'attends un peu avant de juger.`;
const days = (n: number) => pl(Math.max(1, n), "jour");

/** Les cas communs, dans l'ordre : rien à montrer, trop peu, pas de repère, puis la couleur. */
interface Lines {
  gap: Partial<Record<Gap, string | ((d: Said) => string)>> & { panne: string };
  weak?: (d: Said) => string; bare: (d: Said) => string;
  vert: (d: Said) => string; orange: (d: Said) => string; rouge: (d: Said) => string;
}

const LINES: Record<MetricKey, Lines> = {
  ig_vues: {
    gap: { panne: "Les relevés Instagram ne se lisent pas pour le moment.", absent: "Instagram n'est pas encore relié. C'est pourtant là que tout commence.", vide: (d) => `Pas de vues relevées ${inDays(d)} : le dernier relevé date du ${shortDay(d.around.lastSeen!)}.` },
    weak: (d) => d.x.weak === "muet" ? `${pl(d.x.value!, "vue")}, mais ${names(d.x.silent.map((x) => x.name))} ${d.x.silent.length >= 2 ? "n'envoient" : "n'envoie"} plus rien. Trop incomplet pour juger.` : `${pl(d.x.value!, "vue")}, mais plus de relevé depuis le ${shortDay(d.around.lastSeen!)}. Trop ancien pour juger.`,
    bare: (d) => (d.x.value ? `${pl(d.x.value, "vue")} ${inDays(d)}. C'est ton point de départ, je comparerai à la prochaine période.` : `Aucune vue relevée ${inDays(d)}.`),
    vert: (d) => uneven(d) ?? `${pl(d.x.value!, "vue")}, ${gapTo(d, whole)}. ${d.basis === "normale" && !same(d, whole) ? "Plus de monde te découvre." : "Le haut de la chaîne est nourri."}`,
    orange: (d) => uneven(d) ?? (barely(d, whole) ? `${pl(d.x.value!, "vue")}, à peine moins que d'habitude.` : `${pl(d.x.value!, "vue")}, ${gapTo(d, whole)}. Moins de monde te découvre, et les leads le sentiront.`),
    rouge: (d) => uneven(d) ?? `${d.x.value ? pl(d.x.value, "vue") : `Aucune vue ${inDays(d)}`}, ${against(d, whole)}. Peu de gens te voient : les leads risquent de suivre.`,
  },
  ig_abonnes: {
    gap: { panne: "Tes abonnés ne se lisent pas pour le moment.", absent: "Relie Instagram et tu verras ici ta communauté grandir." },
    bare: (d) => { const n = pl(d.x.value!, "abonné"), e = d.around.subscribers; return e === null ? `${n} au dernier relevé. L'évolution viendra avec le suivant.` : e === 0 ? `${n}, ni plus ni moins qu'il y a ${d.x.days}\u00a0jours.` : `${n}, ${whole(Math.abs(e))} de ${e > 0 ? "plus" : "moins"} qu'il y a ${d.x.days}\u00a0jours.`; },
    vert: () => "", orange: () => "", rouge: () => "",
  },
  pub_depense: {
    gap: { panne: "La dépense publicitaire ne se lit pas pour le moment.", absent: "Relie ta publicité et je te dirai ce que chaque lead te coûte.", vide: (d) => `Aucune dépense de pub relevée ${inDays(d)}. La dernière date du ${shortDay(d.around.lastSeen!)}.` },
    bare: (d) => { const n = d.around.leads, when = d.around.since ? `depuis le ${shortDay(d.around.since)}` : inDays(d); return !d.x.value ? (n ? `Pas un euro de pub ${when} : tes leads viennent d'ailleurs.` : n === 0 ? `Pas un euro de pub ${when}, et aucun lead non plus.${d.around.stop ? ` Ta dernière dépense date du ${shortDay(d.around.stop.day)}.` : ""}` : `Pas un euro de pub ${when}.`) : n === null ? `${eur(d.x.value)} de pub ${when}.` : n === 0 ? `${eur(d.x.value)} de pub ${when}, et aucun lead pour l'instant.` : `${eur(d.x.value)} de pub ${when}. Sur les mêmes jours, ${leadsOf(n)} ${n >= 2 ? "sont arrivés" : "est arrivé"}.`; },
    vert: () => "", orange: () => "", rouge: () => "",
  },
  leads: {
    gap: { panne: "Marketing ne répond pas : impossible de compter tes leads pour l'instant.", absent: "Pas encore de prospect dans Marketing. Le premier arrivé allumera toute la chaîne." },
    bare: (d) => halted(d) ? `${d.x.value ? leadsOf(d.x.value) : "Aucun lead"} ${inDays(d)}${d.x.value ? ", mais" : " :"} ${halted(d)}.` : (d.x.value ? `${leadsOf(d.x.value)} ${inDays(d)}. ${d.x.usual === null ? "Encore un peu de recul et je saurai te dire si c'est bien." : "C'est nouveau, continue de regarder."}` : `Aucun lead ${inDays(d)}. Sans eux, la suite de la chaîne s'arrête.`),
    vert: (d) => `${leadsOf(d.x.value!)} ${inDays(d)}, ${gapTo(d, whole, false)}. ${halted(d) ? `Mais ${halted(d)}.` : d.basis === "normale" && same(d, whole) ? "La chaîne est bien nourrie." : "De quoi remplir ton agenda."}`,
    orange: (d) => halted(d) ? `${leadsOf(d.x.value!)}, ${gapTo(d, whole)} : ${halted(d)}.` : `${leadsOf(d.x.value!)}, ${gapTo(d, whole)}.${barely(d, whole) ? "" : d.around.sign ? ` Moins de leads aujourd'hui, c'est moins de ventes dans ${days(d.around.sign)}.` : " Moins de leads aujourd'hui, c'est moins de rendez-vous demain."}`,
    rouge: (d) => halted(d) ? `${d.x.value ? leadsOf(d.x.value) : "Aucun lead"} ${inDays(d)}, ${against(d, whole)} : ${halted(d)}.` : (d.x.value ? `${leadsOf(d.x.value)} ${inDays(d)}, ${against(d, whole)}. ${d.around.sign ? `Tes ventes dans ${days(d.around.sign)} se jouent ici.` : "C'est ici que se jouent tes prochaines ventes."}` : `Aucun lead ${inDays(d)}, ${against(d, whole)}. Sans leads, l'agenda va se vider.`),
  },
  cout_lead: {
    gap: { panne: "Marketing ne répond pas : le coût par lead reviendra avec lui.", absent: "Sans budget pub relié, je ne peux pas te dire ce que coûte un lead.", vide: (d) => `Pas de dépense de pub relevée ${inDays(d)}, donc pas de coût par lead.`, resultats: (d) => `${eur(d.around.spend!)} de pub ${inDays(d)} et aucun lead arrivé. À regarder avant de dépenser plus.` },
    weak: (d) => d.x.weak === "court" ? `Autour de ${eur(d.x.value!)} le lead, sur quelques jours de pub seulement${d.around.since ? ` (depuis le ${shortDay(d.around.since)})` : ""}. Il me faut une semaine pour juger.` : `Autour de ${eur(d.x.value!)} le lead, mais plus de dépense relevée depuis le ${shortDay(d.around.lastSeen!)}. Trop ancien pour juger.`,
    bare: (d) => `Un lead te coûte ${eur(d.x.value!)}. Fixe le prix à ne pas dépasser et je te dirai si c'est bon.`,
    vert: (d) => `Un lead te coûte ${eur(d.x.value!)}, ${d.basis === "objectif" ? (d.x.value! <= d.ref! ? `sous ton plafond de ${eur(d.ref!)}. Ta pub fait son travail.` : `juste au-dessus de ton plafond de ${eur(d.ref!)}.`) : same(d, eur) ? "comme d'habitude. Ton budget travaille normalement." : `contre ${eur(d.ref!)} d'habitude : le même budget t'amène plus de monde.`}`,
    orange: (d) => `Un lead te coûte ${eur(d.x.value!)}, ${d.basis === "objectif" ? `au-dessus de ton plafond de ${eur(d.ref!)}` : barely(d, eur) ? "à peine plus que d'habitude" : `contre ${eur(d.ref!)} d'habitude`}.${barely(d, eur) ? "" : " Le même budget t'amène moins de monde."}`,
    rouge: (d) => `Un lead te coûte ${eur(d.x.value!)}, ${d.basis === "objectif" ? `loin de ton plafond de ${eur(d.ref!)}` : `contre ${eur(d.ref!)} d'habitude`}. À ce prix, chaque vente te laisse moins.`,
  },
  taux_rdv: {
    gap: { panne: "Marketing ne répond pas : la prise de rendez-vous reviendra avec lui.", absent: "Dès ton premier prospect, je te dirai combien prennent rendez-vous.", vide: (d) => `Aucun lead arrivé ${inDays(d)} : personne à qui proposer un rendez-vous.` },
    weak: (d) => `${booked(d)}. C'est trop peu pour juger.`,
    bare: (d) => (d.x.usual === 0 ? `${booked(d)}. C'est courant sur ${d.x.days}\u00a0jours : regarde plutôt sur 30.` : `${booked(d)}. Bon ou pas ? Encore une période et je pourrai comparer.`),
    vert: (d) => `${booked(d)}, ${rateGap(d)}. Tes leads passent bien à l'étape suivante.`,
    orange: (d) => `${booked(d)}, ${rateGap(d)}.${barely(d, pc) ? "" : " Ceux qui restent attendent peut-être juste un appel."}`,
    rouge: (d) => `${booked(d)}, ${rateGap(d)}. Sans rendez-vous, un bon lead refroidit vite.`,
  },
  taux_presence: {
    gap: { panne: "Marketing ne répond pas : la présence reviendra avec lui.", absent: "Quand tes premiers rendez-vous seront passés, tu verras ici qui est venu.", vide: (d) => waiting(d, "ta présence") ?? `Aucun rendez-vous passé ${inDays(d)}. La présence se lira après le prochain.` },
    weak: (d) => `${shown(d)}. Il en faut au moins cinq pour en tirer quelque chose.`,
    bare: (d) => `${shown(d)}. Je n'ai pas encore ta normale, elle se construit rendez-vous après rendez-vous.`,
    vert: (d) => `${shown(d)}, ${rateGap(d)}. On vient à tes rendez-vous.`,
    orange: (d) => `${shown(d)}, ${rateGap(d)}.${barely(d, pc) ? "" : " Chaque absent est une vente qui n'a pas eu sa chance."}`,
    rouge: (d) => `${shown(d)}, ${rateGap(d)}. Un mot la veille ramène souvent du monde.`,
  },
  taux_closing: {
    gap: { panne: "Marketing ne répond pas : ton closing reviendra avec lui.", absent: "Ton closing apparaîtra après tes premiers appels.", vide: (d) => waiting(d, "ton closing") ?? `Aucun appel tenu ${inDays(d)} : rien à signer, donc rien à mesurer.` },
    weak: (d) => `${closed(d)}. C'est trop peu d'appels pour juger.`,
    bare: (d) => (d.x.usual === 0 ? `${closed(d)}. D'habitude non plus en ${d.x.days}\u00a0jours : une signature prend plus de temps.` : `${closed(d)}. Encore une période d'appels et je saurai si c'est ton niveau.`),
    vert: (d) => `${closed(d)}, ${rateGap(d)}. Tes appels se transforment en argent.`,
    orange: (d) => `${closed(d)}, ${rateGap(d)}.${barely(d, pc) ? "" : " Le même nombre d'appels te rapporte moins."}`,
    rouge: (d) => `${closed(d)}, ${rateGap(d)}. C'est entre l'appel et la signature que l'argent se perd.`,
  },
  signe: {
    gap: { panne: "Marketing ne répond pas : tes ventes signées reviendront avec lui.", absent: "Ta première vente signée dans Marketing s'affichera ici.", montant: (d) => (d.around.deals >= 2 ? `${cap(inWords(d.around.deals))} ventes signées, mais aucun montant saisi. Ajoute-les : la suite en dépend.` : "Une vente signée, mais son montant n'est pas saisi. Ajoute-le : la suite en dépend.") },
    weak: (d) => `${d.x.value ? `${eur(d.x.value)} signés` : "Rien de signé"} ces 7\u00a0jours, ${eur(d.x.month)} sur le mois. Tes ventes ne tombent pas chaque semaine : regarde sur 30\u00a0jours.`,
    bare: (d) => (d.x.value ? `${eur(d.x.value)} signés ${inDays(d)}. Prochaine étape : ${d.around.toBill ? "la facture" : "l'encaissement"}.` : `Rien de signé ${inDays(d)}${d.around.upcoming ? `, mais ${pl(d.around.upcoming, "rendez-vous", "rendez-vous")} ${d.around.upcoming >= 2 ? "arrivent" : "arrive"}` : ""}.`),
    vert: (d) => `${eur(d.x.value!)} signés, ${gapTo(d, eur)}.${d.around.cash ? ` L'argent suit en général ${days(d.around.cash)} après.` : " De quoi encaisser bientôt."}`,
    orange: (d) => `${eur(d.x.value!)} signés, ${gapTo(d, eur)}.${barely(d, eur) ? "" : d.around.cash ? ` Tu le sentiras sur le compte dans ${days(d.around.cash)}.` : " Les encaissements suivront la même pente."}`,
    rouge: (d) => `${d.x.value ? `${eur(d.x.value)} signés` : `Rien de signé ${inDays(d)}`}, ${against(d, eur)}. ${d.around.upcoming ? `${cap(inWords(d.around.upcoming))} rendez-vous ${d.around.upcoming >= 2 ? "arrivent" : "arrive"} : tout n'est pas joué.` : "Le compte de l'agence le sentira bientôt."}`,
  },
  encaisse: {
    gap: { panne: "Finance ne répond pas : l'encaissé reviendra avec elle.", absent: (d) => loose(d) ? (d.around.bank!.count >= 2 ? `${eur(loose(d))} sont arrivés en ${inWords(d.around.bank!.count)} virements, sans facture. Crée-les dans Finance, rattache-les, et ça comptera.` : `${came(d)} sans facture. Crée-la dans Finance, rattache-la au virement, et ça comptera.`) : (d.around.signedEver >= 2 ? `Aucune facture dans Finance. Tes ${inWords(d.around.signedEver)} ventes signées attendent la leur pour devenir de l'argent.` : d.around.signedEver ? "Aucune facture dans Finance. Ta vente signée attend la sienne pour devenir de l'argent." : "Aucune facture dans Finance pour l'instant. La première allumera ce chiffre.") },
    weak: (d) => (d.x.weak === "attente" ? (loose(d) ? `Rien d'encaissé depuis le ${shortDay(d.x.lastDay!)}, mais ${came(d)} sans facture. ${toCount(d)}` : soon(d, "Rien d'encaissé")) : `${d.x.value ? `${eur(d.x.value)} encaissés` : "Rien d'encaissé"} ces 7\u00a0jours, ${eur(d.x.month)} sur le mois. ${loose(d) ? `Et ${unbilled(d)}.` : "L'encaissé se juge au mois, pas à la semaine."}`),
    bare: (d) => (d.x.value! < 0 ? refunded(d) : loose(d) ? (d.x.value ? `${eur(d.x.value)} encaissés ${inDays(d)}. Et ${unbilled(d)} : rattache-les, ils compteront aussi.` : `${came(d)}, sans facture encore. ${toCount(d)}`) : d.x.value ? `${eur(d.x.value)} encaissés ${inDays(d)}. Je comparerai dès que j'aurai une période d'avance.` : `Rien d'encaissé ${inDays(d)}.${d.around.due ? ` Tes clients te doivent ${eur(d.around.due)}.` : ""}`),
    vert: (d) => `${eur(d.x.value!)} encaissés, ${gapTo(d, eur)}. ${loose(d) ? `Et ${unbilled(d)}.` : d.around.late ? `Il reste ${eur(d.around.late)} en retard à récupérer.` : "L'agence respire."}`,
    orange: (d) => `${eur(d.x.value!)} encaissés, ${gapTo(d, eur)}.${loose(d) ? ` Mais ${unbilled(d)}.` : barely(d, eur) ? "" : d.around.late ? ` Il y a ${eur(d.around.late)} en retard chez tes clients.` : " Moins d'argent qui entre, c'est moins à te verser."}`,
    rouge: (d) => d.x.value! < 0 ? refunded(d) : loose(d) ? (d.x.value! > 0 ? `${eur(d.x.value!)} encaissés, ${against(d, eur)}. Mais ${unbilled(d)} : commence par là.` : `Rien d'encaissé ${inDays(d)}, mais ${came(d)} sans facture. ${toCount(d)}`) : `${d.x.value! > 0 ? `${eur(d.x.value!)} encaissés` : `Rien d'encaissé ${inDays(d)}`}, ${against(d, eur)}. ${d.around.due ? `On te doit ${eur(d.around.due)} : c'est la première porte à pousser.` : "Les charges, elles, tombent quand même."}`,
  },
  retard: {
    gap: { panne: "Finance ne répond pas : les retards de paiement reviendront avec elle.", absent: "Pas encore de facture, donc pas de retard à surveiller.", rien_du: "Personne ne te doit d'argent." },
    bare: () => "Personne ne te doit d'argent.",
    vert: (d) => (d.around.late ? `${eur(d.around.late)} en retard, ${d.x.value! >= 90 ? "peu à côté de ce que tu encaisses" : "le reste est payé ou dans les temps"}. Une relance suffit.` : "Tout ce qu'on te doit est dans les temps."),
    orange: (d) => `${eur(d.around.late)} en retard. Une relance, et c'est de la trésorerie en plus.`,
    rouge: (d) => (d.around.late >= d.around.due ? `Tout ce qu'on te doit est en retard : ${eur(d.around.late)}. Ton argent dort chez tes clients.` : `${eur(d.around.late)} en retard, ${d.around.late >= d.around.due / 2 ? "la plus grosse" : "une grosse"} part de ce qu'on te doit. Ton argent dort chez tes clients.`),
  },
  marge: {
    gap: { panne: "Finance ne répond pas : ta marge reviendra avec elle.", absent: "Ta marge apparaîtra avec tes premiers encaissements.", depenses: "Aucune dépense notée dans Finance : une marge de 100\u00a0% te mentirait.", vide: (d) => (d.around.result && d.around.result < 0 ? `Rien d'encaissé ${inDays(d)}, et ${eur(-d.around.result)} de dépenses payées. Pas de marge à calculer.` : `Rien d'encaissé ${inDays(d)} : pas de marge à calculer.`) },
    weak: (d) => (d.x.value! < 0 ? overspent(d) : `Sur 100\u00a0€ encaissés cette semaine, ${kept(d)}. La marge se juge au mois, pas à la semaine.`),
    bare: (d) => (d.x.value! < 0 ? overspent(d) : d.x.value! < 1 ? "Tout ce qui est entré est ressorti en dépenses." : `Sur 100\u00a0€ encaissés, ${kept(d)} à l'agence. Fixe la part que tu veux garder et je jugerai.`),
    vert: (d) => `Sur 100\u00a0€ encaissés, ${kept(d)} à l'agence, ${rateGap(d)}. C'est de là que vient ta part.`,
    orange: (d) => d.x.value! < 0 ? `Tu as payé ${eur(-(d.around.result ?? 0))} de plus que tu n'as encaissé. C'est encore une perte, mais moins que d'habitude.` : `Sur 100\u00a0€ encaissés, ${kept(d)} à l'agence, ${rateGap(d)}.${barely(d, pc) ? "" : " Moins il en reste, moins tu peux te verser."}`,
    rouge: (d) => (d.x.value! < 0 ? overspent(d) : d.x.value! < 1 ? "Tout ce qui est entré est ressorti en dépenses. Il ne reste rien à te verser." : `Sur 100\u00a0€ encaissés, ${kept(d)} à l'agence, ${rateGap(d)}. Les dépenses mangent ta part.`),
  },
  treso: {
    gap: { panne: "Il me manque Finance ou tes soldes pour calculer l'avance de l'agence.", compte: "Ajoute le compte de l'agence et je te dirai combien de mois elle peut tenir.", solde: "Le compte de l'agence n'a pas encore de solde.", depenses: (d) => d.around.bank && d.around.held! < 0 ? `Le compte de l'agence est à découvert de ${eur(-d.around.held!)}. Le prochain encaissement passe avant tout.` : `${eur(d.around.held ?? 0)} sur le compte de l'agence. Avec un mois complet de dépenses, je te dirai combien de temps ça tient.`,
      releve: (d) => (d.around.bank?.error ? "Le compte de l'agence est relié, mais son solde ne se lit pas encore. Je réessaie tout seul." : "Le compte de l'agence est relié. Son premier solde arrive dans quelques minutes.") },
    bare: (d) => `L'agence tiendrait ${months(d.x.value!)} sans rien encaisser.`,
    vert: (d) => `L'agence tiendrait ${months(d.x.value!)} sans rien encaisser. ${reached(d) ? (d.x.value! >= FREE.agence ? "Tu peux choisir tes clients sans urgence." : `Ton objectif de ${months(d.ref!)} est tenu.`) : `Presque ${months(d.ref!)} d'avance.`}`,
    orange: (d) => `L'agence tiendrait ${months(d.x.value!)} sans rien encaisser. À ${months(d.ref!)}, un mauvais mois ne fait plus peur.`,
    rouge: (d) => (d.x.value! < 0 ? "Le compte de l'agence est à découvert. Le prochain encaissement passe avant tout." : d.x.value! < 0.1 ? "Le compte de l'agence est presque à zéro. Le prochain encaissement passe avant tout." : `L'agence a ${months(d.x.value!)} devant elle, pas plus. Un paiement en retard, et ça se sent tout de suite.`),
  },
  verse: {
    gap: { panne: "Tes versements ne se lisent pas pour le moment.", absent: "Note ce que tu te verses : c'est le pont entre l'agence et ta vie." },
    weak: (d) => (d.x.weak === "attente" ? soon(d, "Rien versé pour toi") : `${d.x.value ? `${eur(d.x.value)} arrivés chez toi` : "Rien"} ces 7\u00a0jours, ${eur(d.x.month)} sur le mois. Un versement ne se juge pas à la semaine.`),
    bare: (d) => (d.x.value ? `${eur(d.x.value)} arrivés chez toi ${inDays(d)}. Dis-moi ce que tu vises et je te dirai si c'est assez.` : `Rien versé pour toi ${inDays(d)}.`),
    vert: (d) => `${eur(d.x.value!)} arrivés chez toi, ${gapTo(d, eur)}. ${d.basis === "normale" && same(d, eur) ? "L'agence te paie régulièrement." : "Le travail arrive jusqu'à toi."}`,
    orange: (d) => `${eur(d.x.value!)} arrivés chez toi, ${gapTo(d, eur)}.${barely(d, eur) ? "" : " Ce sera moins à mettre de côté."}`,
    rouge: (d) => `${d.x.value ? `${eur(d.x.value)} arrivés chez toi` : `Rien versé pour toi ${inDays(d)}`}, ${against(d, eur)}. ${d.around.result !== null && d.around.result < 0 ? "L'agence dépense plus qu'elle n'encaisse : ta part attend." : d.around.result ? "L'agence tourne, mais ta part reste en route." : "Ta part reste en route."}`,
  },
  epargne: {
    gap: { panne: "Tes soldes ne se lisent pas : la fortune gagnée attendra.", absent: "Ajoute tes comptes et je suivrai ce que ta fortune gagne vraiment.", solde: "Donne un premier solde à tes comptes : l'évolution se calcule à partir de là.", vide: "Il me faut un solde au début et un à la fin. Le prochain que tu notes lancera le compteur.", maj: (d) => `Aucun solde mis à jour ${inDays(d)}. Rafraîchis-les pour voir ce que tu as gagné.`, dette: (d) => `${d.around.owed.length === 1 ? `${names(d.around.owed)} vient d'être ajouté aux dettes` : "Des dettes viennent d'être ajoutées"} : un prêt reçu n'est pas un gain. Je reprends le compte à la période suivante.` },
    weak: (d) => `${eur(-d.x.value!)} de moins, mais sans compter ${d.around.added.length >= 2 ? `${inWords(d.around.added.length)} comptes ajoutés en route` : named(d.around.added)}. L'argent a peut-être juste changé de compte.`,
    bare: (d) => (d.x.value === 0 ? `Ta fortune n'a pas bougé ${inDays(d)}.` : d.x.value! > 0 ? `Ta fortune a pris ${eur(d.x.value!)} ${inDays(d)}. Choisis un rythme et je te dirai si tu y es.` : backwards(d)),
    vert: (d) => `Ta fortune a pris ${eur(d.x.value!)} ${inDays(d)}${d.ref! > 0 ? `, ${gapTo(d, eur, false)}` : ""}. Ton travail devient du patrimoine.`,
    orange: (d) => (d.x.value! > 0 ? `Ta fortune a pris ${eur(d.x.value!)} ${inDays(d)}, ${gapTo(d, eur, false)}.` : d.x.value === 0 ? `Ta fortune n'a pas bougé ${inDays(d)}, ${against(d, eur)}. C'est déjà mieux.` : `Ta fortune a reculé de ${eur(-d.x.value!)} ${inDays(d)}, ${against(d, eur)}. C'est déjà mieux.`),
    rouge: (d) => (d.x.value! > 0 ? `Ta fortune a pris ${eur(d.x.value!)} ${inDays(d)}, ${against(d, eur)}. L'argent passe, mais il reste peu.` : d.x.value === 0 ? `Ta fortune n'a pas bougé ${inDays(d)}, ${against(d, eur)}.` : backwards(d)),
  },
  liberte: {
    gap: { panne: "Tes soldes ne se lisent pas : tes mois de liberté attendront.", absent: "Ajoute tes comptes et je te dirai combien de temps tu pourrais vivre sans travailler.", solde: "Il me faut le solde de ton compte courant ou de ton épargne.", budget: (d) => `${eur(d.around.liquid ?? 0)} disponibles. Dis-moi ce que tu dépenses par mois et j'en ferai des mois de liberté.` },
    bare: (d) => `Tu tiendrais ${months(d.x.value!)} sans rentrée d'argent.`,
    vert: (d) => `Tu tiendrais ${months(d.x.value!)} sans rentrée d'argent. ${d.around.owed.length ? "Argent emprunté compris : tes dettes viennent de grossir." : reached(d) ? (d.x.value! >= FREE.toi ? "Tu travailles par choix, pas par urgence." : `Ton objectif de ${months(d.ref!)} est tenu.`) : `Plus très loin de ${months(d.ref!)}.`}`,
    orange: (d) => `Tu tiendrais ${months(d.x.value!)} sans rentrée d'argent. À ${months(d.ref!)}, tu dis non plus facilement.`,
    rouge: (d) => (d.x.value! <= 0 ? "Tes comptes disponibles sont à zéro ou en dessous. Le premier mois de côté change déjà tout." : `Tu tiendrais ${months(d.x.value!)} sans rentrée d'argent. Chaque versement de côté t'achète du calme.`),
  },
  fortune: {
    gap: { panne: "Tes comptes ne se lisent pas pour le moment.", absent: "Ajoute tes comptes, deux minutes suffisent. C'est ici que finit la chaîne.", solde: "Tes comptes sont là, il leur manque un solde." },
    // Ce qu'elle a gagné est dit par « Fortune gagnée » : ici, ce qu'on peut en faire.
    bare: (d) => { const v = d.x.value!, all = v + d.around.debts, free = d.around.liquid; return v < 0 ? `Tes dettes dépassent ce que tu possèdes de ${eur(-v)}. Chaque remboursement te rapproche de zéro.` : `Tout ce qui est à toi${d.around.debts ? ", dettes déduites" : ""}. ${free !== null && free > 0 && all > 0 ? (free >= 0.99 * all ? "Tout est disponible tout de suite." : `Sur 100\u00a0€ que tu possèdes, ${whole(Math.max(1, (100 * free) / all))}\u00a0€ sont disponibles tout de suite.`) : "Voilà où arrive ta chaîne."}`; },
    vert: () => "", orange: () => "", rouge: () => "",
  },
  sommeil: {
    gap: { panne: "Tes nuits ne se lisent pas pour le moment.", absent: "Note ta nuit ce matin : tout le reste repose dessus.", vide: "Aucune nuit notée cette semaine. Dix secondes ce matin suffisent.", une: "Une seule nuit notée. Encore une et je calcule ta moyenne." },
    bare: (d) => `${hm(d.x.value!)} par nuit en moyenne.`,
    vert: (d) => `${hm(d.x.value!)} par nuit${d.x.value! >= d.ref! ? " : ton corps a son compte. Une bonne base pour vendre" : d.ref! - d.x.value! < 0.6 ? `, tout près de tes ${hm(d.ref!)}. Une bonne base pour vendre` : ` : il te manque ${lacking(d.ref! - d.x.value!)}. Ça passe, mais sans réserve`}.`,
    orange: (d) => `${hm(d.x.value!)} par nuit : il te manque ${lacking(d.ref! - d.x.value!)}. La semaine se fera un peu plus lourde.`,
    rouge: (d) => `${hm(d.x.value!)} par nuit : il te manque ${lacking(d.ref! - d.x.value!)}. À ce rythme, tes journées le paient.`,
  },
  recuperation: {
    gap: { panne: "Ta récupération ne se lit pas pour le moment.", absent: "Relie ta montre ou ton bracelet, et ta récupération guidera tes journées.", vide: "Pas de récupération reçue cette semaine. Ta montre s'est peut-être déconnectée.", une: "Un seul jour reçu. Encore un et je calcule ta moyenne." },
    bare: (d) => `Récupération à ${pc(d.x.value!)}.`,
    vert: (d) => `Récupération à ${pc(d.x.value!)} : tu as de quoi pousser cette semaine.`,
    orange: (d) => `Récupération à ${pc(d.x.value!)} : tu avances, sans marge. Garde le meilleur pour tes rendez-vous.`,
    rouge: (d) => `Récupération à ${pc(d.x.value!)} : tu tournes sur la réserve. Allège ce qui peut attendre.`,
  },
  vfc: {
    gap: { panne: "Ta variabilité cardiaque ne se lit pas pour le moment.", absent: "Ta montre peut m'envoyer ta variabilité cardiaque chaque matin.", vide: "Pas de variabilité cardiaque reçue cette semaine.", une: "Une seule mesure de VFC cette semaine. Il m'en faut deux." },
    bare: (d) => `${whole(d.x.value!)}\u00a0ms cette semaine. Je construis ta normale : elle ne ressemble qu'à toi.`,
    vert: (d) => `${whole(d.x.value!)}\u00a0ms, ${same(d, whole) ? "ta normale" : d.x.value! >= d.ref! ? `mieux que ta normale (${whole(d.ref!)})` : `tout près de ta normale (${whole(d.ref!)})`}. Rien à signaler.`,
    orange: (d) => `${whole(d.x.value!)}\u00a0ms, ${same(d, whole) ? "à peine" : d.x.value! >= 0.85 * d.ref! ? "un peu" : "nettement"} sous ta normale (${whole(d.ref!)}). À suivre, sans s'inquiéter.`,
    rouge: (d) => `${whole(d.x.value!)}\u00a0ms, bien en dessous de ta normale (${whole(d.ref!)}). À regarder ces prochains jours.`,
  },
  fc_repos: {
    gap: { panne: "Ton cœur au repos ne se lit pas pour le moment.", absent: "Ta montre peut m'envoyer ton cœur au repos chaque matin.", vide: "Pas de cœur au repos reçu cette semaine.", une: "Une seule mesure du cœur au repos cette semaine. Il m'en faut deux." },
    bare: (d) => `${whole(d.x.value!)} battements par minute au repos. Encore une semaine et je connaîtrai ta normale.`,
    vert: (d) => `${whole(d.x.value!)} battements par minute au repos, ${same(d, whole) || d.x.value! >= d.ref! ? "ta normale" : `plus calme que ta normale (${whole(d.ref!)})`}. Rien à signaler.`,
    orange: (d) => `${whole(d.x.value!)} battements par minute au repos, ${same(d, whole) ? "à peine plus que" : "un peu au-dessus de"} ta normale (${whole(d.ref!)}). À regarder ces prochains jours.`,
    rouge: (d) => `${whole(d.x.value!)} battements par minute au repos, nettement au-dessus de ta normale (${whole(d.ref!)}). À regarder ces prochains jours.`,
  },
  activite: {
    gap: { panne: "Ton activité ne se lit pas pour le moment.", absent: "Note tes minutes d'activité, ou laisse ton téléphone le faire.", vide: "Aucune activité notée cette semaine.", une: "Un seul jour d'activité noté. Il m'en faut deux pour lire ta semaine." },
    bare: (d) => `${pl(d.x.value!, "minute")} d'activité en 7\u00a0jours.`,
    vert: (d) => `${pl(d.x.value!, "minute")} d'activité en 7\u00a0jours${d.x.value! >= d.ref! ? ", le compte y est" : `, presque les ${whole(d.ref!)}`}. Garde ce rythme.`,
    orange: (d) => `${pl(d.x.value!, "minute")} d'activité en 7\u00a0jours. ${walks(d)}`,
    rouge: (d) => (d.x.value ? `${pl(d.x.value, "minute")} d'activité en 7\u00a0jours, loin des ${whole(d.ref!)}. Une marche entre deux appels compte déjà.` : "Pas d'activité ces 7\u00a0derniers jours. Une marche entre deux appels compte déjà."),
  },
  pas: {
    gap: { panne: "Impossible de lire tes pas pour le moment.", absent: "Ton iPhone compte déjà tes pas. Relie Apple Santé et ils arrivent ici tout seuls.", vide: "Aucun pas reçu cette semaine. Ton iPhone n'a sans doute rien pu envoyer.", une: "Tes premiers pas arrivent. Encore une journée entière et je calcule ta moyenne." },
    bare: (d) => `${pl(d.x.value!, "pas", "pas")} par jour en moyenne.`,
    vert: (d) => `${pl(d.x.value!, "pas", "pas")} par jour${d.x.value! >= d.ref! ? ` : tu passes la barre des ${whole(d.ref!)}` : `, pas loin des ${whole(d.ref!)}`}. Tu n'es pas resté vissé à ta chaise.`,
    orange: (d) => `${pl(d.x.value!, "pas", "pas")} par jour. Pour arriver à ${whole(d.ref!)}, il manque environ ${stroll(d)} de marche chaque jour.`,
    rouge: (d) => `${pl(d.x.value!, "pas", "pas")} par jour, loin des ${whole(d.ref!)}. Prends ton prochain appel en marchant, ça monte vite.`,
  },
  energie: {
    gap: { panne: "Ton énergie ne se lit pas pour le moment.", absent: "Comment tu te sens ce matin ? Une note sur 5, et je fais le lien avec tes ventes.", vide: "Pas de note d'énergie cette semaine. Une par matin suffit.", une: "Une seule note cette semaine. Encore une et je calcule ta moyenne." },
    bare: (d) => `${one(d.x.value!)} sur 5.`,
    vert: (d) => `${one(d.x.value!)} sur 5 : tu te sens en forme. Bonne semaine pour les appels importants.`,
    orange: (d) => `${one(d.x.value!)} sur 5 : ${d.x.value! <= FLAT ? `tu te sens ${lowEnergy(d.x.value!)}` : "ça va, sans plus"}. Ta nuit de ce soir compte double.`,
    rouge: (d) => `${one(d.x.value!)} sur 5 : tu te sens ${lowEnergy(d.x.value!)}. Regarde ce qui peut attendre la semaine prochaine.`,
  },
};

/* ─── Morceaux ─────────────────────────────────────────────────────────── */

function booked(d: Said): string { const n = d.x.n!, of = d.x.of!; return n === 0 ? `Aucun rendez-vous pris sur ${leadsOf(of)}` : of === 1 ? "Ton seul lead a pris rendez-vous" : n === of ? `Tes ${inWords(of)}\u00a0leads ont ${of > 2 ? "tous " : ""}pris rendez-vous` : `${leadsOf(n)} sur ${whole(of)} ${n >= 2 ? "ont" : "a"} pris rendez-vous`; }
function shown(d: Said): string { const n = d.x.n!, of = d.x.of!; return n === 0 ? (of === 1 ? "Personne n'est venu à ton seul rendez-vous" : `Personne n'est venu sur ${pl(of, "rendez-vous", "rendez-vous")}`) : n === of ? (of === 1 ? "Ton seul rendez-vous a bien eu lieu" : `Tout le monde est venu, sur ${pl(of, "rendez-vous", "rendez-vous")}`) : `${pl(n, "présent")} sur ${pl(of, "rendez-vous", "rendez-vous")}`; }
function closed(d: Said): string { const n = d.x.n!, of = d.x.of!; return n === 0 ? `Pas encore de vente sur ${pl(of, "appel tenu", "appels tenus")}` : `${pl(n, "vente")} sur ${pl(of, "appel tenu", "appels tenus")}`; }
/** Un taux face à sa référence : « contre 48 % d'habitude », « au-dessus de ton objectif de 50 % ». */
function rateGap(d: Said): string {
  const v = d.x.value!, r = d.ref!;
  if (d.basis === "objectif") return pc(v) === pc(r) ? "pile ton objectif" : `${v > r ? "au-dessus de" : "sous"} ton objectif de ${pc(r)}`;
  if (r <= 0) return "mieux que les périodes d'avant";
  if (same(d, pc)) return v < r && d.zone !== "vert" ? "à peine moins que d'habitude" : "comme d'habitude";
  return v > r ? `mieux que d'habitude (${pc(r)})` : `contre ${pc(r)} d'habitude`;
}
/** Des rendez-vous passés sans résultat : c'est ça qui manque, pas des rendez-vous. */
/** La pub s'est arrêtée et plus aucun lead n'est arrivé depuis : deux faits datés, mis côte à côte. */
export const halted = (d: Said): string | null => (d.around.stop && d.around.stop.leads === 0 ? `plus rien depuis l'arrêt de ta pub, le ${shortDay(d.around.stop.day)}` : null);
function waiting(d: Said, what: string): string | null {
  const n = d.around.pending;
  return !n ? null : n === 1 ? `Un rendez-vous passé attend son résultat. Note-le et ${what} apparaît.` : `${cap(n <= 10 ? inWords(n) : whole(n))} rendez-vous passés attendent leur résultat. Note-les et ${what} apparaît.`;
}
const kept = (d: Said) => { const n = Math.round(d.x.value!); return `${whole(n)}\u00a0€ ${n >= 2 ? "restent" : "reste"}`; };
/** Arrivé en banque, pas encore rattaché à une facture : en euros. Ce n'est pas de l'encaissé, on le dit à côté. */
const loose = (d: Said) => d.around.bank?.waiting ?? 0;
const came = (d: Said) => `${eur(loose(d))} ${s(loose(d), "sont arrivés", "est arrivé")}`;
const unbilled = (d: Said) => `${eur(loose(d))} de plus ${s(loose(d), "attendent leur", "attend sa")} facture`;
const toCount = (d: Said) => s(loose(d), "Rattache-les et ils compteront.", "Rattache-le et il comptera.");
const refunded = (d: Said) => `Tu as remboursé ${eur(-d.x.value!)} de plus que tu n'as encaissé ${inDays(d)}.`;
const overspent = (d: Said) => `Tu as payé ${eur(-(d.around.result ?? 0))} de plus que tu n'as encaissé. Le compte de l'agence comble l'écart.`;
const backwards = (d: Said) => `Ta fortune a reculé de ${eur(-d.x.value!)} ${inDays(d)}. Un achat ou un placement qui bouge peut l'expliquer.`;
const named = (list: string[]) => (list.length > 2 ? `${list.length} comptes ajoutés en route` : `${join(list.map((n) => `« ${n.length > 24 ? `${n.slice(0, 23)}…` : n} »`))}, ajouté${s(list.length)} en route`);
const walks = (d: Said) => { const miss = Math.max(1, Math.round(d.ref! - d.x.value!)), n = Math.ceil(miss / 30); return `Il en manque ${whole(miss)} : ${n === 1 ? "une marche d'une demi-heure" : n <= 6 ? `${inWords(n)} marches d'une demi-heure` : "un peu chaque jour"}, et c'est fait.`; };
/** Cent pas à la minute, à peu près. */
const stroll = (d: Said) => { const m = Math.max(10, Math.ceil((d.ref! - d.x.value!) / 500) * 5); return m < 60 ? `${m}\u00a0minutes` : hm(m / 60); };

/** Le dernier chiffre de santé connu, quand la semaine en cours n'en a pas. */
const HELD: Partial<Record<MetricKey, (v: number) => string>> = {
  sommeil: (v) => `${hm(v)} par nuit`, recuperation: (v) => `Récupération à ${pc(v)}`, vfc: (v) => `${whole(v)}\u00a0ms`, fc_repos: (v) => `${whole(v)} battements par minute au repos`,
  activite: (v) => `${pl(v, "minute")} d'activité en 7\u00a0jours`, pas: (v) => `${pl(v, "pas", "pas")} par jour`, energie: (v) => `${one(v)} sur 5`,
};

/** La phrase d'un chiffre. Jamais vide. */
export const say = (d: Said): string => stops(line(d));
function line(d: Said): string {
  const l = LINES[d.x.key];
  if (d.x.value === null) { const g = (d.x.gap && l.gap[d.x.gap]) ?? l.gap.absent ?? l.gap.panne; return typeof g === "function" ? g(d) : g; }
  if (d.x.weak && l.weak) return l.weak(d);
  if (d.x.asOf) return `${HELD[d.x.key]!(d.x.value)}, mais plus rien de noté depuis le ${shortDay(d.x.asOf)}. Je garde ce chiffre deux semaines, pas plus.`;
  return d.zone ? l[d.zone](d) : l.bare(d);
}

/** La précision à côté du chiffre. */
export function precise(d: Said): string | null {
  const { x, around: a } = d, multi = a.accounts >= 2 ? `${a.accounts}\u00a0comptes` : null;
  if (x.value === null) return x.key === "signe" && a.deals ? `${pl(a.deals, "vente")} sans montant` : null;
  if (x.asOf) return `dernier relevé le ${shortDay(x.asOf)}`;
  switch (x.key) {
    case "ig_vues": return x.weak === "ancien" ? `relevé arrêté le ${shortDay(a.lastSeen!)}` : multi;
    case "ig_abonnes": return a.subscribers ? `${a.subscribers > 0 ? "+" : "−"}${whole(Math.abs(a.subscribers))} en ${x.days}\u00a0jours` : multi;
    case "cout_lead": return a.spend !== null && a.leads ? `${eur(a.spend)} pour ${leadsOf(a.leads)}` : null;
    // « 12 sur 18 » est déjà dans la phrase (et dans `counts`) : ici, seulement ce qu'elle ne dit pas.
    case "taux_presence": return a.pending ? `${pl(a.pending, "résultat")} à noter` : null;
    case "signe": return a.deals ? `${pl(a.deals, "vente")}${a.deals - a.noAmount >= 2 ? `, panier moyen ${eur(Math.round(x.value / (a.deals - a.noAmount)))}` : ""}${a.noAmount ? `, dont ${whole(a.noAmount)} sans montant` : ""}` : null;
    case "encaisse": return a.payments ? pl(a.payments, "paiement") : null;
    case "retard": return `${eur(a.due)} TTC à recevoir`;
    case "marge": return a.result === null ? null : a.result < 0 ? `${eur(-a.result)} de perte` : `${eur(a.result)} de résultat`;
    case "treso": return a.held !== null && a.burn ? `${eur(a.held)} en compte, ${eur(Math.round(a.burn))} dépensés par mois` : null;
    case "verse": return a.transfers ? pl(a.transfers, "versement") : null;
    case "epargne": return a.added.length ? `sans compter ${named(a.added)}` : null;
    case "liberte": return a.liquid !== null && a.monthly ? `${eur(a.liquid)} disponibles, ${eur(a.monthly)} par mois` : null;
    case "fortune": return a.debts ? `${eur(a.debts)} de dettes déduites` : null;
    case "sommeil": return `${pl(d.noted, "nuit notée", "nuits notées")} sur 7`;
    case "recuperation": case "vfc": case "fc_repos": case "activite": case "pas": case "energie": return `${pl(d.noted, "jour noté", "jours notés")} sur 7`;
    default: return null;
  }
}
