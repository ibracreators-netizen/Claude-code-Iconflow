/**
 * Le catalogue du cockpit : chaque chiffre, sa place dans la chaîne, son sens et son poids. Une seule source pour le calcul,
 * l'écran, les réglages et la documentation.
 */
import type { MetricKey, Pillar, StageKey, Unit } from "./types";

export interface MetricDef {
  label: string; pillar: Pillar; stage: StageKey | null; unit: Unit;
  /** Le sens qui est bon. null : une information, jamais jugée ni comptée. */
  better: "plus" | "moins" | null;
  /** Poids dans son étape (business) ou dans son pilier (santé, argent). */
  weight: number;
  /** Repère utilisé tant que tu n'as pas choisi d'objectif. Seulement quand il existe une référence reconnue. */
  reference: { value: number; why: string } | null;
  /**
   * Forme de la note (voir `grade` dans engine.ts). `floor` : la valeur qui vaut 0 % (dormir 4 h 30 n'est pas « 64 % » de 7 h).
   * `power` : sensibilité face à ta normale (le cœur au repos bouge peu : un petit écart compte).
   */
  curve?: { floor?: number; power?: number };
  /** Peut-on fixer un objectif ? Et le texte du champ. */
  target: string | null;
  /** Info-bulle : comment c'est calculé. */
  rule: string;
}

/** Poids des étapes dans le score Business, et des piliers entre eux (voir engine.ts pour la règle du score). */
export const STAGE_WEIGHT: Record<Exclude<StageKey, "toi">, number> = { attirer: 25, vendre: 35, encaisser: 40 };

export const METRICS: Record<MetricKey, MetricDef> = {
  // ── Attirer
  ig_vues: { label: "Vues Instagram", pillar: "business", stage: "attirer", unit: "nombre", better: "plus", weight: 1, reference: null, target: "Vues par mois", rule: "Vues de tes contenus sur la période, tous tes comptes suivis additionnés, jusqu'à hier : aujourd'hui n'est pas fini. La note ne compare que les comptes déjà suivis avant." },
  ig_abonnes: { label: "Abonnés Instagram", pillar: "business", stage: "attirer", unit: "nombre", better: null, weight: 0, reference: null, target: null, rule: "Dernier nombre d'abonnés relevé, tous tes comptes suivis additionnés." },
  pub_depense: { label: "Budget pub", pillar: "business", stage: "attirer", unit: "eur", better: null, weight: 0, reference: null, target: null, rule: "Dépense de tes comptes publicitaires sur la période, jusqu'à hier. Dépenser plus n'est ni bon ni mauvais : c'est le coût par lead qui le dit." },
  leads: { label: "Leads", pillar: "business", stage: "attirer", unit: "nombre", better: "plus", weight: 2, reference: null, target: "Leads par mois", rule: "Prospects arrivés dans Marketing sur la période." },
  cout_lead: { label: "Coût par lead", pillar: "business", stage: "attirer", unit: "eur", better: "moins", weight: 2, reference: null, target: "Coût par lead à ne pas dépasser", rule: "Budget pub divisé par tous les leads arrivés depuis le premier jour de dépense connu, qu'ils viennent de la pub ou non. Jugé à partir de 7 jours." },
  // ── Vendre
  taux_rdv: { label: "Prise de rendez-vous", pillar: "business", stage: "vendre", unit: "pct", better: "plus", weight: 1, reference: null, target: "Part des leads qui prennent rendez-vous", rule: "Leads de la période qui ont au moins un rendez-vous, sur tous les leads de la période. Tes périodes d'avant sont lues telles qu'elles étaient à leur dernier jour, pour laisser à chacune le même temps." },
  taux_presence: { label: "Présence", pillar: "business", stage: "vendre", unit: "pct", better: "plus", weight: 1, reference: null, target: "Part de présents", rule: "Présents sur les rendez-vous passés dont le résultat est noté. Annulés et reportés à part, comme dans Marketing › KPI." },
  taux_closing: { label: "Closing", pillar: "business", stage: "vendre", unit: "pct", better: "plus", weight: 2, reference: null, target: "Part de ventes parmi les présents", rule: "Ventes signées sur les rendez-vous tenus de la période, comme dans Marketing › KPI. Tes périodes d'avant sont lues telles qu'elles étaient à leur dernier jour, pour laisser à chacune le même temps." },
  signe: { label: "Signé HT", pillar: "business", stage: "vendre", unit: "eur", better: "plus", weight: 2, reference: null, target: "Montant signé par mois", rule: "Montant HT des ventes signées sur la période, à la date de signature." },
  // ── Encaisser
  encaisse: { label: "Encaissé HT", pillar: "business", stage: "encaisser", unit: "eur", better: "plus", weight: 3, reference: null, target: "Encaissé par mois", rule: "Paiements reçus dans Finance, hors taxes : la TVA n'est pas à toi. 30 jours vont du même jour au même jour, d'un mois à l'autre." },
  retard: { label: "Payé à l'heure", pillar: "business", stage: "encaisser", unit: "pct", better: "plus", weight: 1, reference: { value: 100, why: "une facture en retard, c'est ton argent chez quelqu'un d'autre" }, target: null, rule: "Sur ce que tes clients ont payé depuis un mois et ce qu'ils te doivent encore, la part qui n'est pas en retard aujourd'hui." },
  marge: { label: "Marge", pillar: "business", stage: "encaisser", unit: "pct", better: "plus", weight: 2, reference: null, target: "Part de l'encaissé qui reste", rule: "Encaissé HT moins dépenses payées, sur l'encaissé HT de la période (Finance)." },
  treso: { label: "Trésorerie de l'agence", pillar: "business", stage: "encaisser", unit: "mois", better: "plus", weight: 1, reference: { value: 3, why: "trois mois de dépenses d'avance" }, target: "Mois de dépenses d'avance", rule: "Dernier solde des comptes de l'agence, divisé par tes dépenses payées en moyenne par mois (trois derniers mois complets, au plus). Un mois compte si tes dépenses y sont notées dès le début." },
  // ── Pour toi
  verse: { label: "Versé pour toi", pillar: "argent", stage: "toi", unit: "eur", better: "plus", weight: 2, reference: null, target: "Ce que tu veux te verser par mois", rule: "Ce que tu as noté comme arrivé sur ton compte perso pendant la période. 30 jours vont du même jour au même jour, d'un mois à l'autre." },
  epargne: { label: "Fortune gagnée", pillar: "argent", stage: "toi", unit: "eur", better: "plus", weight: 3, reference: null, target: "Ce que tu veux ajouter par mois", rule: "Ta fortune nette aujourd'hui, moins celle du début de la période, sur les comptes déjà connus à ce moment-là. Une dette ajoutée en route suspend le calcul : un prêt reçu n'est pas un gain." },
  liberte: { label: "Mois de liberté", pillar: "argent", stage: "toi", unit: "mois", better: "plus", weight: 5, reference: { value: 6, why: "six mois de dépenses de côté" }, target: "Mois de côté", rule: "Ton argent disponible (comptes courants et épargne), divisé par ce que tu dépenses par mois pour vivre." },
  fortune: { label: "Fortune nette", pillar: "argent", stage: "toi", unit: "eur", better: null, weight: 0, reference: null, target: null, rule: "Tout ce que tu possèdes moins tes dettes, au dernier solde connu de chaque compte. Le compte de l'agence n'est pas compté." },
  // ── Santé (7 derniers jours)
  sommeil: { label: "Sommeil", pillar: "sante", stage: null, unit: "heures", better: "plus", weight: 40, reference: { value: 7, why: "au moins 7 heures par nuit pour un adulte" }, curve: { floor: 4.5 }, target: "Heures par nuit", rule: "Durée moyenne de tes nuits sur les 7 derniers jours. Si tu arrêtes de noter, la dernière moyenne reste deux semaines, datée." },
  recuperation: { label: "Récupération", pillar: "sante", stage: null, unit: "pct", better: "plus", weight: 30, reference: null, target: null, rule: "Moyenne du score de récupération de ta montre ou de ton bracelet sur 7 jours. Le pourcentage est le sien." },
  vfc: { label: "Variabilité cardiaque", pillar: "sante", stage: null, unit: "ms", better: "plus", weight: 15, reference: null, curve: { power: 1.5 }, target: null, rule: "VFC moyenne sur 7 jours, comparée à ta normale à toi. Elle ne se compare pas à celle des autres." },
  fc_repos: { label: "Cœur au repos", pillar: "sante", stage: null, unit: "bpm", better: "moins", weight: 15, reference: null, curve: { power: 4 }, target: null, rule: "Fréquence cardiaque au repos, moyenne sur 7 jours, comparée à ta normale à toi." },
  activite: { label: "Activité", pillar: "sante", stage: null, unit: "minutes", better: "plus", weight: 15, reference: { value: 150, why: "150 minutes d'activité modérée par semaine (OMS)" }, target: "Minutes par semaine", rule: "Minutes d'activité des 7 derniers jours." },
  // Même effort que l'activité, mesuré autrement (l'iPhone seul compte les pas) : un seul des deux compte dans le score.
  pas: { label: "Pas", pillar: "sante", stage: null, unit: "pas", better: "plus", weight: 15, reference: { value: 7000, why: "autour de 7 000 pas par jour, l'essentiel du bénéfice est là (The Lancet Public Health, 2025)" }, target: "Pas par jour", rule: "Moyenne par jour sur tes 7 dernières journées entières : aujourd'hui n'est pas fini, il comptera demain. Ne compte pas dans ton score si ton activité y est déjà." },
  energie: { label: "Énergie", pillar: "sante", stage: null, unit: "note", better: "plus", weight: 15, reference: null, target: null, rule: "La note que tu te donnes le matin, sur 5, en moyenne sur 7 jours." },
};
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
/** Chiffres qui peuvent compter dans un score. */
export const JUDGED = METRIC_KEYS.filter((k) => METRICS[k].better !== null);
/** Chiffres pour lesquels un objectif se règle. */
export const TARGETABLE = METRIC_KEYS.filter((k) => METRICS[k].target !== null);
